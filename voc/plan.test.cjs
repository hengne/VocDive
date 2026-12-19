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
