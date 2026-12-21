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
test("single simulated step, then fresh image", async () => {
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
test("routine actions do not require approval", async () => {
  let prompts = 0;
  const guard = new Guard({
    read: () => img,
    patchMatches: () => true,
    access: { close() {} },
    bounds: () => null,
    confirmSensitive: async () => {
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
    await guard.before(step, async () => {});
  }
  assert.equal(prompts, 0);
});

test("only the selected subscription models are exposed", () => {
  assert.deepEqual(Object.keys(plan.models), ["deepseek", "doubao", "auto"]);
  assert.throws(() => new DeepSeek("fake", { modelId: "other" }));
});

test("only positive risk indicators require confirmation", () => {
  const { reasonFor } = require("../app/controls/sensitive");
  const click = { action: "click", x: 330, y: 700 };
  for (const instruction of [
    "新建一个数据表",
    "退出 Excel",
    "切换到浏览器",
    "close this window",
    "Select cell A1",
  ])
    assert.equal(reasonFor(click, null, instruction), null);
  for (const instruction of [
    "帮我发送邮件",
    "删除这个文件",
    "支付账单",
    "Transfer money",
    "Submit the form",
  ])
    assert(reasonFor({ ...click, sensitive: false }, null, instruction));
  assert(reasonFor({ ...click, sensitive: true }));
  assert(reasonFor({ action: "press", text: "Primary + Backspace" }));
  assert(reasonFor({ action: "press", text: "primary+e", sensitive: true }));
  assert(reasonFor(click, null, "", [{ name: "Purchase" }]));
  assert(reasonFor({ action: "press", text: "enter" }, null, "发送"));
  assert.equal(reasonFor({ action: "type", text: "delete" }), null);
});
test("Only exact, routine app launches can skip screen access", async () => {
  const { launchRequest } = require("../app/commands");
  const { isRoutineLaunch } = require("../app/controls/guard");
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
    assert(!step || !isRoutineLaunch(step));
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
  const { isRoutineLaunch } = require("../app/controls/guard");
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
    assert.equal(isRoutineLaunch(step), true, cmd);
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
      confirmSensitive: () => {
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
    confirmSensitive: () => assert.fail("Unexpected review"),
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
test("Only local app identities can redirect a model switch or Dock click", async () => {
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
    confirmSensitive: async () => {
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
    if (step.action === "press")
      await assert.rejects(guard.before(step, check), /cancelled/);
    else
      assert.equal((await guard.before(step, check)).switchTarget, undefined);
  }
  assert.equal(approved, 1);
  guard.reset();
});

const {
  excelId,
  excelRequest,
  executeWindow,
  windowRequest,
} = require("../app/mac-window-command");
test("typed and spoken Excel commands distinguish a workbook from the process", () => {
  for (const [intent, phrases] of Object.entries({
    focus: [
      "切换到 Excel 窗口。",
      "请帮我把窗口切换到1EXCEL。",
      "把 Excel 的窗口调出来。",
      "请帮我切到微软 Excel 表格。",
    ],
    close: [
      "关掉 Excel 窗口。",
      "帮我把这个Excel窗口关掉",
      "退出Excel窗口",
      "帮我把 Excel 的窗口关掉。",
      "请你关一下 Excel 窗口吧",
      "Close the Excel window",
      "关闭当前的 Excel 工作簿",
      "关闭 Microsoft Excel",
    ],
    quit: [
      "退出 Excel 应用。",
      "退出Excel这个应用",
      "退出 Excel 一下",
      "请你退出微软 Excel 应用程序。",
      "Quit Microsoft Excel",
      "请帮我退出Excel",
      "关闭 Excel 应用",
      "把Excel程序退出",
    ],
  }))
    for (const phrase of phrases)
      assert.equal(excelRequest(phrase), intent, phrase);
  for (const phrase of [
    "不要退出Excel",
    "退出Excel吗？",
    "关掉Excel窗口，然后删除",
    "关掉Excel窗口并且发送",
    "关闭全部Excel窗口",
    "强制退出 Excel",
    "退出Excel不保存",
    "close excel and pay",
    "close Word",
    "delete Excel",
    "Excel",
    "Quit Excel\nSend",
    "关闭Excel工作表并付款",
  ])
    assert.equal(excelRequest(phrase), null, phrase);
});
const executeExcel = (kind, ops) => executeWindow({ kind, id: excelId }, ops);
function excelFixture() {
  const controller = new AbortController(),
    actions = [];
  const app = {
    id: excelId,
    pid: 17,
    file: "/Applications/Microsoft Excel.app",
  };
  const state = {
    count: 2,
    front: true,
    focus: "original",
    standard: true,
    originalPresent: true,
  };
  const ops = {
    signal: controller.signal,
    activate: async () => actions.push("focus"),
    running: async () => app,
    inspect: async () => state,
    press: async (key) => actions.push(key),
    inputHeld: () => false,
    delay: async () => {},
  };
  return { ops, controller, app, state, actions };
}
test("one Excel window closes, or the app quits, with exactly one shortcut", async () => {
  for (const kind of ["close", "quit"]) {
    const { ops, app, state, actions } = excelFixture();
    ops.inspect = async () =>
      actions.length
        ? kind === "close"
          ? { ...state, count: 1, originalPresent: false }
          : null
        : state;
    ops.running = async () => (actions.length && kind === "quit" ? null : app);
    assert.equal(
      await executeExcel(kind, ops),
      kind === "quit" ? "quit" : "closed",
    );
    assert.deepEqual(actions, [kind === "quit" ? "primary+q" : "primary+w"]);
  }
});
test("switch to an inactive Excel before closing the original window", async () => {
  const { ops, state, actions } = excelFixture();
  ops.inspect = async () =>
    actions.length === 0
      ? { ...state, front: false }
      : actions.length === 1
        ? state
        : { ...state, count: 1, originalPresent: false };
  assert.equal(await executeExcel("close", ops), "closed");
  assert.deepEqual(actions, ["focus", "primary+w"]);
});
test("no blind shortcuts on a missing, changed, blocked or unfocused Excel", async () => {
  for (const change of [
    { front: false },
    { dialog: true },
    { count: 1 },
    { focus: "other" },
    { standard: false },
    null,
  ]) {
    const { ops, state, actions } = excelFixture();
    let reads = 0;
    ops.inspect = async () =>
      reads++ ? change && { ...state, ...change } : state;
    await assert.rejects(executeExcel("close", ops), /No keys sent/);
    assert.deepEqual(actions, []);
  }
  const { ops, actions, app } = excelFixture();
  ops.running = async () => null;
  assert.equal(await executeExcel("quit", ops), "absent");
  let calls = 0;
  ops.running = async () => (calls++ ? { ...app, pid: 33 } : app);
  await assert.rejects(executeExcel("quit", ops), /app changed/);
  assert.deepEqual(actions, []);
});
test("a save dialog, delay or cancellation never replays or confirms a key", async () => {
  for (const kind of ["quit", "close"])
    for (const outcome of ["save", "timeout", "cancel"]) {
      const { ops, actions, controller, state } = excelFixture();
      ops.inspect = async () =>
        actions.length && outcome === "save"
          ? { ...state, dialog: true }
          : state;
      if (outcome === "cancel") ops.delay = async () => controller.abort();
      await assert.rejects(executeExcel(kind, ops), /dialog|abort/i);
      assert.equal(actions.length, 1);
    }
});
test("a failed reviewed action is terminal even if the model would resend", async () => {
  let requests = 0,
    handled = 0,
    error;
  const client = new DeepSeek(
    "test",
    {
      mode: "act",
      status() {},
      frame: async () => img,
      act: async () => {
        handled++;
        throw Object.assign(Error("Paused · The target changed."), {
          code: "REVIEW_STOP",
        });
      },
      error: (e) => {
        error = e;
      },
    },
    async () => {
      requests++;
      return propose([{ action: "press", text: "primary+w" }]);
    },
  );
  await client.ask("test");
  assert.equal(handled, 1);
  assert.equal(requests, 1);
  assert.match(error, /changed/);
});

test("only explicit named or current-window requests use native window control", () => {
  for (const phrase of [
    "by Excel 窗口关闭掉。",
    "请把 Excel 这个窗口给我关掉。",
    "把 Excel 窗口关闭掉",
    "请帮我关闭这个 Excel 窗口。",
  ])
    assert.deepEqual(
      windowRequest(phrase),
      { id: excelId, kind: "close" },
      phrase,
    );
  for (const phrase of [
    "请帮我把 Excel 这个 APP 退出去。",
    "帮我把这个 Excel 应用退出。",
    "把 Excel 这个应用程序给我关掉",
    "请退出 Excel， 谢谢。",
    "把 Excel 给我退出。",
    "关闭 Excel app。",
  ])
    assert.deepEqual(
      windowRequest(phrase),
      { id: excelId, kind: "quit" },
      phrase,
    );
  assert.deepEqual(windowRequest("退出当前应用程序。"), {
    id: null,
    kind: "quit",
  });
  assert.deepEqual(windowRequest("关闭这个窗口"), { id: null, kind: "close" });
  assert.deepEqual(windowRequest("关掉 Word 的窗口"), {
    id: "com.microsoft.Word",
    kind: "close",
  });
  assert.deepEqual(windowRequest("quit PowerPoint"), {
    id: "com.microsoft.Powerpoint",
    kind: "quit",
  });
  for (const phrase of [
    "退出 Excel 的话",
    "如果我让你退出 Excel",
    "请不要退出 Excel",
    "不能退出 Excel",
    "退出 Excel 会怎样",
    "退出 Excel？",
    "强制退出 Excel",
    "quit Excel without saving",
    "close the window and send",
    "打开 Excel 再删除",
    "把 Excel 关掉并付款",
    "退出终端",
    "退出系统设置",
    "关掉所有窗口",
    "退出 Excel 并退出 Word",
    "关闭 Excel 后发送",
    "不保存退出 Excel",
    "把这个应用删除",
    "关闭窗口并提交",
    "把我的 Word 文档删掉",
    "请关闭这个付款窗口",
    "请他退出 Excel",
    "退出这个应用并且确认",
    "quit Excel\nexit",
    "退出 VocDive",
  ])
    assert.equal(windowRequest(phrase), null, phrase);
});
test("a deictic window request never activates a background app", async () => {
  const { ops, state, actions } = excelFixture();
  state.front = false;
  await assert.rejects(
    executeWindow({ kind: "quit", id: excelId, foregroundOnly: true }, ops),
    /active app changed/,
  );
  assert.deepEqual(actions, []);
  await assert.rejects(
    executeWindow({ kind: "quit", id: "com.apple.Terminal" }, ops),
    /Invalid/,
  );
  assert.deepEqual(actions, []);
});

const { workbookRequest } = require("../app/mac-window-command");
test("Only direct creation or blank template commands map to a workbook", () => {
  for (const s of [
    "新建一个数据表。",
    "新建空白工作簿",
    "帮我建一张表格",
    "创建一个新的电子表格",
    "New blank workbook",
    "选择空白工作簿",
  ]) {
    assert.equal(workbookRequest(s)?.foregroundOnly, true, s);
  }
  for (const s of [
    "新建一个Excel表格",
    "在微软 Excel 里面新建一个空白工作簿。",
    "create a new workbook in Excel",
  ]) {
    assert.equal(workbookRequest(s)?.foregroundOnly, false, s);
  }
  for (const s of [
    "不要新建一个数据表",
    "新建一个数据表？",
    "新建数据表并发送",
    "创建一个表并删除旧文件",
    "在Numbers里新建一个表格",
    "如果新建一个数据表",
    "打开表格",
    "打开 Excel 文件",
    "新建一个数据表\n付款",
    "新建两个表",
    "新建表格然后关闭",
    "apply a template",
    "打开已有工作簿",
    "点击允许",
    "click pay",
  ]) {
    assert.equal(workbookRequest(s), null, s);
  }
});
test("Excel replaces its gallery with the new workbook without increasing the window count", async () => {
  const { state, ops, actions } = excelFixture();
  state.gallery = true;
  ops.inspect = async () =>
    actions.length
      ? {
          ...state,
          focus: "other",
          newWorkbook: true,
          gallery: false,
          originalPresent: false,
        }
      : state;
  assert.equal(
    await executeWindow(workbookRequest("新建一个数据表"), ops),
    "created",
  );
  assert.deepEqual(actions, ["primary+n"]);
});
test("Creating from a workbook requires an additional window and verified focus", async () => {
  const { state, ops, actions } = excelFixture();
  ops.inspect = async () =>
    actions.length
      ? { ...state, focus: "other", newWorkbook: true, count: 3 }
      : state;
  assert.equal(
    await executeWindow(workbookRequest("新建空白工作簿"), ops),
    "created",
  );
  assert.deepEqual(actions, ["primary+n"]);
});
test("New workbook stops on target changes, save sheets and workbook ambiguity", async () => {
  for (const patch of [
    { front: false },
    { dialog: true },
    { standard: false },
    { focus: null },
  ]) {
    const { state, ops, actions } = excelFixture();
    Object.assign(state, patch);
    await assert.rejects(executeWindow(workbookRequest("新建一个数据表"), ops));
    assert.deepEqual(actions, []);
  }
  for (const phrase of ["新建一个工作表", "点击空白工作簿"]) {
    const { ops, actions } = excelFixture();
    await assert.rejects(executeWindow(workbookRequest(phrase), ops));
    assert.deepEqual(actions, []);
  }
});
test("A delayed gallery or lost helper cannot cause a repeated Command-N", async () => {
  for (const next of [
    null,
    { dialog: true },
    { front: true, standard: true, focus: "other", gallery: true, count: 2 },
  ]) {
    const { state, ops, actions } = excelFixture();
    state.gallery = true;
    ops.inspect = async () => (actions.length ? next : state);
    await assert.rejects(executeWindow(workbookRequest("新建一个数据表"), ops));
    assert.deepEqual(actions, ["primary+n"]);
  }
});
test("Confirm a genuinely new Excel window even after the user moves on", async () => {
  const { state, ops, actions } = excelFixture();
  state.gallery = true;
  ops.inspect = async () =>
    actions.length
      ? {
          ...state,
          front: false,
          focus: "other",
          newWorkbook: true,
          gallery: false,
          originalPresent: false,
        }
      : state;
  assert.equal(
    await executeWindow(workbookRequest("新建一个数据表"), ops),
    "created",
  );
  assert.deepEqual(actions, ["primary+n"]);
});
test("Focusing a pre-existing workbook cannot confirm a new one", async () => {
  const { state, ops, actions } = excelFixture();
  state.gallery = true;
  ops.inspect = async () =>
    actions.length
      ? {
          ...state,
          focus: "other",
          newWorkbook: false,
          gallery: false,
          originalPresent: false,
        }
      : state;
  await assert.rejects(executeWindow(workbookRequest("新建一个数据表"), ops));
  assert.deepEqual(actions, ["primary+n"]);
});

test("spoken quit variants stay local, unrecognized requests do not authorize a quit", () => {
  const { uncertainExit } = require("../app/mac-window-command");
  for (const phrase of [
    "退出 Excel。",
    "把 Excel 给我退出来。",
    "你帮我把 Excel 退出去。",
    "推出一下 Excel 吧。",
    "把 Excel 这个 APP 退了。",
    "帮我退出 Excel 软件。",
    "退出来，Excel。",
    "退出，Excel。",
  ])
    assert.deepEqual(
      windowRequest(phrase, true),
      { kind: "quit", id: excelId },
      phrase,
    );
  assert.equal(windowRequest("推出一下 Excel 吧。"), null);
  for (const phrase of [
    "不要退出 Excel",
    "退出 Excel 吗？",
    "如果退出 Excel",
    "强制退出 Excel",
    "推出 Excel 新版",
    "退出Excel然后删除文件",
    "退出那个什么",
    "退出。",
    "推出。",
    "退出来 Excel 不保存",
    "quit Excel without saving",
  ]) {
    assert.equal(windowRequest(phrase, true), null, phrase);
    assert(uncertainExit(phrase), phrase);
  }
  assert(!uncertainExit("退出全屏"));
  assert(!uncertainExit("把 Excel 单元格改成蓝色"));
});

test("a two-part spoken exit is consumed once and stop discards a pending fragment", async () => {
  const { exitPrefix } = require("../app/mac-window-command");
  const routes = [],
    responses = [];
  const client = new DeepSeek(
    "mock",
    {
      mode: "act",
      exitPrefix,
      launchOnly: async (text, signal, spoken) => {
        assert(spoken);
        routes.push(windowRequest(text, spoken));
        return "local";
      },
      done: (t) => responses.push(t),
      frame: () => assert.fail("No frames"),
      error: (e) => assert.fail(e),
    },
    () => assert.fail("No network"),
  );
  client.spokenText("退出。");
  assert.equal(routes.length, 0);
  client.spokenText("Excel。");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(routes, [{ kind: "quit", id: excelId }]);
  assert.deepEqual(responses, ["local"]);
  client.spokenText("退出");
  client.interrupt();
  assert.equal(client.pendingExit, null);
  client.close();
});
test("prior ASR punctuation corrections cannot truncate quit or replay a prior command", () => {
  const { DoubaoAsr } = require("../app/doubao-asr");
  const heard = [];
  const asr = new DoubaoAsr({ key: "mock", onFinal: (s) => heard.push(s) });
  const emit = (...texts) =>
    asr.result({ utterances: texts.map((text) => ({ text, definite: true })) });
  emit("打开 Excel。");
  emit("打开Excel", "退出 Excel。");
  emit("打开 Excel。", "退出 Excel。");
  assert.deepEqual(heard, ["打开 Excel。", "退出 Excel。"]);
  asr.close();
});
