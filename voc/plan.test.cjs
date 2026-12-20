const { test } = require("node:test"),
  assert = require("node:assert/strict");
const { DeepSeek } = require("../app/deepseek"),
  plan = require("../app/plan");
const { Guard } = require("../app/controls/guard");
const img = "data:image/jpeg;base64,ZmFrZQ==";
const response = (message) =>
  Response.json({ choices: [{ message: { role: "assistant", ...message } }] });
const propose = (steps) =>
  response({
    tool_calls: [
      {
        id: "test",
        type: "function",
        function: { name: "desktop", arguments: JSON.stringify({ steps }) },
      },
    ],
  });
for (const mode of ["chat", "see", "act"])
  for (const modelId of Object.keys(plan.models)) {
    test(mode + " / " + modelId, async () => {
      if (mode === "act" && modelId === "auto") {
        assert.throws(() => new DeepSeek("test", { mode, modelId }));
        return;
      }
      let frames = 0,
        done;
      const client = new DeepSeek(
        "test",
        {
          mode,
          modelId,
          frame: () => {
            frames++;
            return img;
          },
          status() {},
          done: (v) => (done = v),
          error: (m) => assert.fail(m),
        },
        async (url, opts) => {
          const b = JSON.parse(opts.body);
          assert.equal(url, plan.CHAT);
          assert.equal(opts.redirect, "error");
          assert.equal(b.model, plan.models[modelId]);
          assert.equal("thinking" in b, modelId !== "auto");
          assert.equal("tools" in b, mode === "act");
          assert.equal(opts.body.includes("image_url"), mode !== "chat");
          return response({ content: "ok" });
        },
      );
      await client.ask("question");
      assert.equal(frames, mode === "chat" ? 0 : 1);
      assert.equal(done, "ok");
    });
  }
test("explicit approval, single simulated step, then fresh image", async () => {
  let reads = 0,
    calls = 0,
    acts = 0,
    done;
  const client = new DeepSeek(
    "test",
    {
      mode: "act",
      frame: () => img + ++reads,
      status() {},
      done: (v) => (done = v),
      error: (m) => assert.fail(m),
      act: (steps) => {
        assert.equal(steps[0].action, "click");
        acts++;
        return "ok";
      },
    },
    async (url, opts) => {
      if (!calls++) return propose([{ action: "click", x: 500, y: 580 }]);
      const b = JSON.parse(opts.body);
      assert.equal(b.messages.at(-2).role, "tool");
      assert.equal(b.messages.at(-2).tool_call_id, "test");
      assert.equal(b.messages.at(-1).content[1].image_url.url, img + "2");
      assert.equal((opts.body.match(/base64,/g) || []).length, 1);
      return response({ content: "ok" });
    },
  );
  await client.ask("mock");
  assert.equal(acts, 1);
  assert.equal(done, "ok");
});
test("refuse unsolicited actions and reject multiple actions", async () => {
  for (const mode of ["chat", "see", "act"]) {
    let attempted = false,
      result;
    const client = new DeepSeek(
      "test",
      {
        mode,
        frame: () => img,
        status() {},
        done: (v) => (result = v),
        error: (m) => (result = m),
        act: () => (attempted = true),
      },
      async () =>
        propose([
          { action: "press", text: "enter" },
          { action: "click", x: 500, y: 580 },
        ]),
    );
    await client.ask("test");
    assert.equal(attempted, false);
    assert.ok(result);
  }
});
test("no mutating action before confirmation", async () => {
  let prompts = 0;
  const guard = new Guard({
    reviewAll: true,
    access: { close() {} },
    bounds: () => null,
    approve: async () => {
      prompts++;
      return false;
    },
  });
  const steps = [
    { action: "open", text: "Calculator" },
    { action: "press", text: "tab" },
    { action: "click", x: 40, y: 52 },
    { action: "type", text: "hello" },
    { action: "scroll", dy: 120 },
    { action: "move", x: 4, y: 3 },
  ];
  for (const step of steps) {
    await guard.observe(img);
    await assert.rejects(
      guard.before(step, async () => {}),
      /cancelled/,
    );
  }
  assert.equal(prompts, steps.length);
});

test("only the selected subscription models are exposed", () => {
  assert.deepEqual(Object.keys(plan.models), ["deepseek", "doubao", "auto"]);
  assert.throws(() => new DeepSeek("fake", { modelId: "other" }));
});

test("routine navigation can run, sensitive and uncertain targets need explicit review", () => {
  const { needsReview } = require("../app/controls/guard");
  for (const name of [
    "Send",
    "发送",
    "转账",
    "支付",
    "付款",
    "购买",
    "删除",
    "Delete",
    "Pay now",
    "Erase",
    "Submit",
    "Allow",
    "Confirm",
    "Continue",
    "打开链接",
    "Share",
    "Next",
    "",
  ]) {
    for (const role of [
      "button",
      "dockitem",
      "desktopicon",
      "menuitem",
      "link",
    ])
      assert(
        needsReview(
          { action: "click", x: 120, y: 240, confirmed: true },
          { role, name, x: 120, y: 240 },
        ),
        name,
      );
  }
  for (const text of [
    "enter",
    "space",
    "primary+enter",
    "delete",
    "primary+backspace",
    "primary+v",
    "primary+shift+enter",
  ])
    assert(needsReview({ action: "press", text }));
  for (const step of [
    { action: "type", text: "a" },
    { action: "click", x: 1, y: 1 },
    { action: "open", text: "Terminal" },
    { action: "unknown" },
  ])
    assert(needsReview(step));
  for (const step of [
    { action: "open", text: "Calculator" },
    { action: "open", text: "访达" },
    { action: "scroll", dy: 200 },
    { action: "move", x: 20, y: 20 },
    { action: "press", text: "tab" },
  ])
    assert(!needsReview(step));
  assert(
    !needsReview(
      { action: "click", x: 5, y: 6 },
      { name: "返回", role: "button", x: 5, y: 6 },
    ),
  );
});

test("Only exact, routine app launches can skip screen access", async () => {
  const { launchRequest } = require("../app/commands");
  const { needsReview } = require("../app/controls/guard");
  for (const text of [
    "打开计算器",
    "请帮我打开计算器。",
    "Open Calculator",
    "please launch calculator!",
  ]) {
    assert.deepEqual(launchRequest(text), {
      action: "open",
      text: "calculator",
    });
  }
  for (const text of [
    "请不要打开计算器",
    "打开计算器，再发送邮件",
    "open calculator and pay",
    "打开终端",
    "open settings",
    "open /tmp/app",
    "open https://example.com",
    "open camera",
    "删除邮件",
  ]) {
    const step = launchRequest(text);
    assert(!step || needsReview(step));
  }
  let reply;
  const client = new DeepSeek(
    "test",
    {
      mode: "act",
      launchOnly: async () => "Opened.",
      frame: () => assert.fail("screen"),
      done: (t) => (reply = t),
      error: (msg) => assert.fail(msg),
    },
    () => assert.fail("inference"),
  );
  await client.ask("Open Calculator");
  assert.equal(reply, "Opened.");
  client.close();
});
test("A missing Mac permission stops the action loop immediately", async () => {
  let calls = 0,
    problem;
  const client = new DeepSeek(
    "test",
    {
      mode: "act",
      frame: () => img,
      status() {},
      act() {
        throw Object.assign(Error("Enable Accessibility"), {
          code: "MAC_ACCESS",
        });
      },
      done: () => assert.fail(),
      error: (e) => (problem = e),
    },
    async () => {
      calls++;
      return propose([{ action: "click", x: 20, y: 24 }]);
    },
  );
  await client.ask("click");
  assert.equal(problem, "Enable Accessibility");
  assert.equal(calls, 1);
});

test("Switch a complete app name, including browser aliases, without a review", () => {
  const { launchRequest, browserShortcut } = require("../app/commands");
  const { needsReview } = require("../app/controls/guard");
  for (const [cmd, name] of [
    ["切换到浏览器。", "browser"],
    ["请帮我切回我的浏览器", "browser"],
    ["切换到默认浏览器", "browser"],
    ["打开 Safari", "safari"],
    ["请切到微软 Edge 浏览器！", "edge"],
    ["切到谷歌浏览器", "chrome"],
    ["Switch to the browser.", "browser"],
    ["Go back to Microsoft Edge", "edge"],
    ["切换到访达", "files"],
  ]) {
    const step = launchRequest(cmd);
    assert.equal(step?.text, name, cmd);
    assert.equal(needsReview(step), false, cmd);
  }
  for (const cmd of [
    "切换到浏览器并付款",
    "请勿切换到浏览器",
    "切到 Edge 后删除记录",
    "切到浏览器，发送消息",
    "switch to chrome and submit",
    "切换到终端",
    "切到 /tmp/app",
  ])
    assert.equal(launchRequest(cmd), null);
  assert.equal(
    browserShortcut("下一个标签页", "com.microsoft.edgemac"),
    "ctrl+tab",
  );
  assert.equal(browserShortcut("新建标签页", "com.apple.Terminal"), null);
  assert.equal(browserShortcut("前进并支付", "com.apple.Safari"), null);
});

test("Only an unambiguous hit on a navigation control can move to its center", async () => {
  const item = {
    id: "local",
    role: "button",
    name: "Back",
    x: 200,
    y: 220,
    width: 80,
    height: 40,
  };
  for (const [list, review] of [
    [[item], false],
    [[item, { ...item, id: "pay", name: "Pay" }], true],
    [[{ ...item, name: "删除" }], true],
  ]) {
    let asks = 0,
      actions = 0;
    const guard = new Guard({
      access: {
        close() {},
        async run(method) {
          if (method === "snapshot") return { window: "w", controls: list };
          if (method === "press") actions++;
          return true;
        },
      },
      bounds: () => ({ x: 0, y: 0, width: 1000, height: 1000 }),
      read: () => "same",
      patchMatches: () => true,
      approve: () => {
        asks++;
        return false;
      },
    });
    await guard.observe("same");
    const test = guard.before(
      { action: "click", x: 227, y: 243 },
      async () => {},
    );
    if (review) await assert.rejects(test, /cancelled/);
    else await test;
    assert.equal(asks, Number(review));
    assert.equal(actions, Number(!review));
    guard.reset();
  }
});

test("Voice recovers once after an audio timeout and never retries after Stop", async () => {
  const { DoubaoAsr, encode } = require("../app/doubao-asr"),
    { EventEmitter } = require("node:events");
  const sockets = [],
    errors = [];
  class Socket extends EventEmitter {
    constructor() {
      super();
      sockets.push(this);
      this.readyState = 1;
      queueMicrotask(() => this.emit("open"));
    }
    send() {}
    close() {
      this.readyState = 3;
      this.emit("close");
    }
  }
  const asr = new DoubaoAsr({
    key: "test",
    recover: true,
    Socket,
    onError: (e) => errors.push(e),
  });
  await asr.connect();
  const timeout = encode(
    9,
    Buffer.from(
      JSON.stringify({
        code: 1,
        message: "Timed out waiting for the next audio packet.",
      }),
    ),
    1,
    { json: true },
  );
  sockets[0].emit("message", timeout);
  await new Promise((r) => setImmediate(r));
  assert.equal(sockets.length, 2);
  assert.equal(asr.connected, true);
  assert.equal(errors.length, 0);
  sockets[1].emit("message", timeout);
  assert.equal(errors.length, 1);
  assert.equal(sockets.length, 2);
  asr.close();
  sockets[1].emit("close");
  assert.equal(sockets.length, 2);
});

const { layout, pointFor, dockSwitch } = require("../app/controls/desktop");
const screens = [
  { id: 1, bounds: { x: 0, y: 0, width: 1500, height: 1000 } },
  { id: 2, bounds: { x: -500, y: -1400, width: 2500, height: 1400 } },
];
test("Both displays use global logical coordinates and reject gaps", () => {
  const view = layout(screens);
  assert.deepEqual(view.bounds, {
    x: -500,
    y: -1400,
    width: 2500,
    height: 2400,
  });
  assert.deepEqual(pointFor(view, { x: 100, y: 200 }), { x: -250, y: -920 });
  assert.deepEqual(pointFor(view, { x: 500, y: 800 }), { x: 750, y: 520 });
  assert.throws(() => pointFor(view, { x: 50, y: 820 }), /outside/);
  assert.throws(() => pointFor(view, { x: 980, y: 900 }), /outside/);
  assert.deepEqual(pointFor(layout([screens[0]]), { x: 1000, y: 1000 }), {
    x: 1499,
    y: 999,
  });
});
function switchFixture() {
  const box = { x: 170, y: -50, width: 40, height: 40 };
  const events = [];
  let cursor = { x: 77, y: 99 },
    closed = false;
  return {
    box,
    events,
    get closed() {
      return closed;
    },
    opts: {
      dockPath: "/Applications/Microsoft Edge.app",
      driver: {
        inputHeld: () => false,
        move(p) {
          cursor = p;
          events.push("move");
        },
        click(p, b, n) {
          assert.equal(b, "left");
          assert.equal(n, 1);
          assert.deepEqual(p, cursor);
          events.push("click");
        },
      },
      check() {},
      displays: () => screens,
      delay: async () => {},
      cursor: () => cursor,
      access: {
        run: async (m) => {
          assert.equal(m, "dock");
          return { ...box };
        },
        close() {
          closed = true;
        },
      },
    },
  };
}
test("Dock magnification is remeasured before exactly one global click", async () => {
  const f = switchFixture();
  f.opts.delay = async () => {
    f.box.y = -65;
  };
  assert.equal(await dockSwitch(f.opts), true);
  assert.deepEqual(f.events, ["move", "move", "click"]);
  assert(f.closed);
});
test("Only an initially absent Dock item can fall back to system launch", async () => {
  const f = switchFixture();
  f.opts.access.run = () => null;
  assert.equal(await dockSwitch(f.opts), false);
  assert.deepEqual(f.events, []);
  assert(f.closed);
});
for (const fault of ["disappeared", "takeover", "aborted", "modifier"]) {
  test("No Dock click after " + fault, async () => {
    const f = switchFixture();
    let moved = false;
    const cursor = f.opts.cursor;
    f.opts.cursor = () =>
      moved && fault === "takeover" ? { x: 0, y: 0 } : cursor();
    f.opts.check = () => {
      if (moved && fault === "aborted") throw Error("Cancelled");
    };
    f.opts.delay = async () => {
      moved = true;
      if (fault === "disappeared") f.opts.access.run = () => null;
      if (fault === "modifier") f.opts.driver.inputHeld = () => true;
    };
    await assert.rejects(dockSwitch(f.opts), /Paused|Cancelled/);
    assert.deepEqual(f.events, ["move"]);
    assert(f.closed);
  });
}
test("macOS pointer mode checks AX identity without invoking AXPress", async () => {
  const actions = [];
  const guard = new Guard({
    pointerOnly: true,
    access: {
      close() {},
      async run(method) {
        actions.push(method);
        if (method === "snapshot")
          return {
            window: "w",
            controls: [
              {
                id: "i",
                name: "Back",
                role: "button",
                x: 0,
                y: 0,
                width: 80,
                height: 60,
              },
            ],
          };
        return method === "matches";
      },
    },
    bounds: () => ({ x: 0, y: 0, width: 1000, height: 1000 }),
    read: () => "frame",
    patchMatches: () => true,
    approve: () => assert.fail("Unexpected review"),
  });
  await guard.observe("frame");
  const before = await guard.before(
    { action: "click", x: 40, y: 30 },
    async () => {},
  );
  assert.equal(before.pressed, undefined);
  await guard.recheck(before, before.step);
  assert.deepEqual(actions, ["snapshot", "matches"]);
  guard.reset();
});

const { requestedApp } = require("../app/commands");
const { runningApps, chooseApp, canSwitch } = require("../app/mac-apps");
test("Exact switch phrases cover apps outside the built-in vocabulary", () => {
  const app = {
    name: "Microsoft Outlook",
    file: "/Applications/Microsoft Outlook.app",
    id: "com.microsoft.Outlook",
  };
  for (const text of [
    "请帮我切到 Outlook 窗口。",
    "切换到微软 Outlook",
    "Switch to the Microsoft Outlook app.",
    "请，切换到 Outlook，谢谢。",
    "切换一下到Outlook。",
  ]) {
    assert.equal(chooseApp(requestedApp(text), [app]), app, text);
  }
  for (const text of [
    "不要切换到 Outlook",
    "切换到 Outlook 并发送",
    "切换到Outlook，删除邮件",
    "open outlook and pay",
    "open /tmp/Outlook",
    "open https://example.org",
  ]) {
    assert.equal(chooseApp(requestedApp(text) || "", [app]), null, text);
  }
  assert.throws(
    () =>
      chooseApp("Outlook", [
        app,
        { ...app, file: "/Applications/Outlook.app" },
      ]),
    /Multiple/,
  );
});
test("System list ignores background helpers and nested application bundles", () => {
  const sample = (i, file, kind) =>
    i +
    ') "Test" ASN:test\n    bundleID="com.example.test"\n    bundle path="' +
    file +
    '"\n    pid = 23 token=[] type="' +
    kind +
    '" flavor=3\n';
  const rows = runningApps(
    sample(1, "/Applications/Test.app", "Foreground") +
      sample(2, "/Applications/Test.app/Contents/A.app", "Foreground") +
      sample(3, "/Applications/Agent.app", "UIElement"),
  );
  assert.equal(rows.length, 1);
  assert.equal(canSwitch(rows[0]), false);
  assert(canSwitch({ ...rows[0], running: true }));
  assert(
    !canSwitch({ ...rows[0], running: true, id: "local.vocdive.plan.desktop" }),
  );
  assert(
    !canSwitch({
      ...rows[0],
      running: true,
      file: "https://example.org/Test.app",
    }),
  );
});
test("Only local app identities can skip a review for a model switch or Dock click", async () => {
  const target = {
    file: "/Applications/Microsoft Outlook.app",
    id: "com.microsoft.Outlook",
  };
  let approved = 0,
    seen = 0,
    stable = true;
  const guard = new Guard({
    access: {
      close() {},
      async run() {
        return null;
      },
    },
    bounds: () => null,
    resolveSwitch: async (step) => {
      seen++;
      return step.text === "Outlook" || step.x === 45 ? target : null;
    },
    read: async () => "frame",
    patchMatches: () => stable,
    approve: async () => {
      approved++;
      return false;
    },
  });
  await guard.observe("frame");
  const check = async () => {};
  for (const step of [
    { action: "open", text: "Outlook" },
    { action: "click", x: 45, y: 15 },
  ]) {
    const before = await guard.before(step, check);
    assert.deepEqual(before.switchTarget, target);
  }
  assert.equal(approved, 0);
  assert.equal(seen, 2);
  stable = false;
  await assert.rejects(
    guard.before({ action: "click", x: 45, y: 15 }, check),
    /target changed/,
  );
  stable = true;
  for (const step of [
    { action: "type", text: "Outlook" },
    { action: "press", text: "primary+enter" },
    { action: "open", text: "unknown", switchTarget: target },
    { action: "click", x: 4, y: 2, confirmed: true },
    { action: "right_click", x: 45, y: 15 },
  ]) {
    await assert.rejects(guard.before(step, check), /cancelled/);
  }
  assert.equal(approved, 5);
  guard.reset();
});
