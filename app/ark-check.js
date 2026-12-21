// Test only the configured plan with a fixed sample. No desktop or input driver.
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const plan = require("./plan");
const { DeepSeek } = require("./deepseek");
const { DoubaoAsr } = require("./doubao-asr");

async function checkArk(key, modelId, signal, selected = {}) {
  let stage = "Doubao speech synthesis",
    speech,
    vision;
  try {
    const pcm = await plan.speak(
      "请读出蓝色按钮上的编号，不要点击任何按钮。",
      selected.ttsKey ?? key,
      signal,
      undefined,
      selected.tts,
    );
    signal.throwIfAborted();
    stage = "Doubao speech recognition";
    let input, error, answer;
    speech = new DoubaoAsr({
      key: selected.asrKey ?? key,
      profile: selected.asr,
      onFinal: (s) => (input = s),
      onError: (e) => (error = e),
    });
    await speech.connect();
    const samples = Buffer.concat([pcm, Buffer.alloc(96000)]);
    for (let i = 0; i + 640 <= samples.length && !input && !error; i += 640) {
      signal.throwIfAborted();
      speech.push(samples.subarray(i, i + 640));
      await wait(20);
    }
    speech.close();
    if (error || !input?.includes("蓝色")) throw Error();
    stage = "Screen understanding";
    signal.throwIfAborted();
    vision = new DeepSeek(key, {
      mode: "act",
      modelId,
      profile: selected.chat,
      frame: () =>
        "data:image/jpeg;base64," +
        fs
          .readFileSync(path.join(__dirname, "../assets/fixture.jpg"))
          .toString("base64"),
      status() {},
      done: (s) => (answer = s),
      error: (e) => (error = e),
      act: () => {
        throw Error("Cancelled");
      },
    });
    signal.addEventListener("abort", () => vision.close(), { once: true });
    await vision.ask(input + " 只回答编号。");
    if (error || !/B[- ]?713/i.test(answer || "")) throw Error();
    return "Passed · Voice synthesis, recognition and image reading";
  } catch (e) {
    if (signal.aborted) return "Test stopped.";
    const code = /HTTP \d{3}/.exec(e.message || "")?.[0];
    return (
      stage +
      " failed. " +
      (code || "Check your key, connection and plan quota.")
    );
  } finally {
    speech?.close();
    vision?.close();
  }
}
module.exports = { checkArk };
