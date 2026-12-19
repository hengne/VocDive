// Uses subscription only. No actual screen, microphone or input device.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const plan = require("../app/plan"),
  { DeepSeek } = require("../app/deepseek");
const { DoubaoAsr } = require("../app/doubao-asr");
const path = require("node:path");
const root = path.resolve(__dirname, "../../火山助手");
const key = require("./test-key.cjs")();
const load = (name) => fs.readFileSync(path.join(root, name));
const frame =
  "data:image/jpeg;base64," +
  fs
    .readFileSync(path.join(__dirname, "../assets/fixture.jpg"))
    .toString("base64");
const log = { model: plan.MODEL, input: "synthetic", realActions: 0 };
async function ask(mode, text) {
  let reply,
    problem,
    requests = 0;
  const client = new DeepSeek(
    key,
    {
      mode,
      modelId:
        mode === "see"
          ? "doubao"
          : mode === "act" && process.argv[3] === "doubao"
            ? "doubao"
            : "deepseek",
      frame: async () => {
        assert.notEqual(mode, "chat");
        return frame;
      },
      status: () => {},
      done: (s) => (reply = s),
      error: (e) => (problem = e),
      act: async (steps) => {
        log.suggestion = steps;
        throw Error("Cancelled preview only");
      },
    },
    async (url, init) => {
      assert.equal(url, plan.CHAT);
      assert.equal(++requests, 1);
      const req = JSON.parse(init.body);
      assert.equal(!!req.tools, mode === "act");
      log[mode + "Model"] = req.model;
      const r = await fetch(url, init);
      log[mode + "Status"] = r.status;
      return r;
    },
  );
  await client.ask(text);
  client.close();
  if (problem) throw Error(problem);
  log[mode] = reply;
  console.log(mode, reply, log.suggestion || "");
  return reply;
}
async function voice() {
  let partial = 0,
    final,
    error;
  const asr = new DoubaoAsr({
    key,
    onInterim: () => partial++,
    onFinal: (s) => (final = s),
    onError: (e) => (error = e),
  });
  try {
    await asr.connect();
    const audio = Buffer.concat([
      load("豆包测试.wav").subarray(44),
      Buffer.alloc(80000),
    ]);
    for (let i = 0; i + 640 <= audio.length && !final && !error; i += 640) {
      asr.push(audio.subarray(i, i + 640));
      await delay(20);
    }
    if (error) throw Error(error);
    log.asr = { partial, final };
    console.log(log.asr);
    assert.match(final || "", /不要点击/);
    return final;
  } finally {
    asr.close();
  }
}
(async () => {
  const test = process.argv[2] || "all";
  if (test === "all" || test === "chat")
    assert.match(await ask("chat", "只回答 21 加 36 的结果"), /57/);
  if (test === "all" || test === "speech") {
    const text = await voice();
    const result = await ask("see", text);
    assert.match(result, /B-713/);
    const pcm = await plan.speak(result, key, new AbortController().signal);
    assert(pcm.length > 8000 && pcm.some((a) => a > 10));
    log.ttsSeconds = pcm.length / 32000;
  }
  if (test === "all" || test === "act") {
    await ask("act", "点击蓝色按钮 B-713。请用 desktop 给出单个 click 坐标。");
    assert.equal(log.suggestion?.[0]?.action, "click");
    assert(
      Math.abs(log.suggestion[0].x - 500) < 120 &&
        Math.abs(log.suggestion[0].y - 580) < 100,
    );
    assert(
      Number.isFinite(log.suggestion[0].x) &&
        Number.isFinite(log.suggestion[0].y),
    );
  }
  console.log(JSON.stringify(log));
  fs.writeFileSync(
    path.join(
      __dirname,
      "result-" +
        test +
        (process.argv[3] === "doubao" ? "-doubao" : "") +
        ".json",
    ),
    JSON.stringify(log, null, 2) + "\n",
  );
})().catch((e) => {
  console.error(String(e.message).replaceAll(key, "***").slice(0, 150));
  process.exitCode = 1;
});
