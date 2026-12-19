// Explicit opt-in test for Agent Plan Auto. Only generated media, no hardware.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const plan = require("../app/plan");
const fixture = path.join(__dirname, "../assets/fixture.jpg");
const key = require("./test-key.cjs")();
const cases = {
  image: () => ({
    type: "image_url",
    image_url: {
      url:
        "data:image/jpeg;base64," + fs.readFileSync(fixture).toString("base64"),
    },
  }),
  audio: () => ({
    type: "input_audio",
    input_audio: {
      data: fs
        .readFileSync(path.resolve(__dirname, "../../火山助手/豆包测试.wav"))
        .toString("base64"),
      format: "wav",
    },
  }),
  video: () => ({
    type: "video_url",
    video_url: {
      url:
        "data:video/mp4;base64," +
        execFileSync("ffmpeg", [
          "-v",
          "error",
          "-loop",
          "1",
          "-i",
          fixture,
          "-t",
          "3",
          "-r",
          "5",
          "-c:v",
          "libx264",
          "-pix_fmt",
          "yuv420p",
          "-movflags",
          "frag_keyframe+empty_moov",
          "-f",
          "mp4",
          "pipe:1",
        ]).toString("base64"),
    },
  }),
};
(async () => {
  for (const kind of process.argv.slice(2)) {
    if (kind !== "joint" && !Object.hasOwn(cases, kind))
      throw Error("Choose image, audio, video or joint");
    const text =
      kind === "joint"
        ? "根据视频回答语音中的问题。仅给出答案。"
        : kind === "audio"
          ? "只逐字转写这段语音，不回答其中的问题。"
          : "只回答画面中蓝色按钮的编号。";
    const response = await fetch(plan.CHAT, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(35000),
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "ark-code-latest",
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text },
              ...(kind === "joint"
                ? [cases.video(), cases.audio()]
                : [cases[kind]()]),
            ],
          },
        ],
        max_tokens: 512,
      }),
    });
    const data = await response.json();
    const answer = String(
      data.choices?.[0]?.message?.content ?? data.error?.message ?? "",
    )
      .replaceAll(key, "***")
      .split(/Request [iI][dD]/)[0]
      .slice(0, 160);
    const passed =
      response.ok &&
      (kind === "audio"
        ? /蓝色.*编号.*不要点击/.test(answer)
        : /B-713/.test(answer));
    console.log(
      JSON.stringify({
        kind,
        status: response.status,
        model: data.model,
        passed,
        answer,
      }),
    );
    if (!passed) process.exitCode = 1;
  }
})().catch((e) => {
  console.error(e.message.replaceAll(key, "***").slice(0, 100));
  process.exitCode = 1;
});
