// Live subscription, simulated desktop. No native input or capture APIs.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DeepSeek } = require("../app/deepseek");
const plan = require("../app/plan");
const key = require("./test-key.cjs")();
const frame =
  "data:image/jpeg;base64," +
  fs
    .readFileSync(path.join(__dirname, "../assets/fixture.jpg"))
    .toString("base64");
async function simulate(modelId) {
  let frames = 0,
    calls = 0,
    actions = 0,
    reply,
    problem;
  const client = new DeepSeek(
    key,
    {
      mode: "act",
      modelId,
      status() {},
      frame() {
        frames++;
        return frame;
      },
      done(t) {
        reply = t;
      },
      error(t) {
        problem = t;
      },
      act(steps) {
        if (
          ++actions !== 1 ||
          steps.length !== 1 ||
          steps[0].action !== "click" ||
          !(
            Math.abs(steps[0].x - 500) < 120 && Math.abs(steps[0].y - 580) < 100
          )
        )
          throw Error("Cancelled");
        return "模拟器已收到点击，画面保持不变，禁止再点击。";
      },
    },
    async (url, init) => {
      assert.equal(url, plan.CHAT);
      assert(++calls <= 2);
      const { messages, model } = JSON.parse(init.body);
      assert.equal(model, plan.models[modelId]);
      assert.equal((init.body.match(/base64,/g) || []).length, 1);
      if (calls === 2) {
        assert.equal(messages.at(-2).role, "tool");
        assert.equal(
          messages.at(-2).tool_call_id,
          messages.at(-3).tool_calls[0].id,
        );
      }
      return fetch(url, init);
    },
  );
  try {
    await client.ask(
      "这是模拟界面。请用 desktop 单击一次蓝色按钮。按钮不会变化。收到工具回执后只回答按钮上的编号，不要再点击。",
    );
    if (problem) throw Error(problem);
    assert.equal(actions, 1);
    assert.equal(calls, 2);
    assert.equal(frames, 2);
    assert.match(reply, /B-713/);
    console.log(
      JSON.stringify({
        model: client.model,
        calls,
        frames,
        simulatedClicks: actions,
        realClicks: 0,
        reply,
      }),
    );
  } finally {
    client.close();
  }
}
(async () => {
  for (const model of ["doubao", "deepseek"]) await simulate(model);
})().catch((e) => {
  console.error(e.message.replaceAll(key, "***").slice(0, 130));
  process.exitCode = 1;
});
