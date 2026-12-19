// Two independent temporal trials, same question and same frames in opposite order.
// No user-provided media. Requires ffmpeg and subscription access.
const { Resvg } = require("@resvg/resvg-js");
const { execFileSync } = require("node:child_process");
const { randomInt } = require("node:crypto");
const plan = require("../app/plan");
const key = require("./test-key.cjs")();
const ff = (args, input) =>
  execFileSync("ffmpeg", ["-v", "error", ...args, "pipe:1"], { input });
function render(blue, gray, swap) {
  const button = (x, code, bg) =>
    `<rect x="${x}" y="94" width="252" height="126" rx="22" fill="${bg}"/><text text-anchor="middle" x="${x + 126}" y="182" fill="white" font-family="Arial" font-weight="700" font-size="72">${code}</text>`;
  return new Resvg(
    `<svg width="640" height="320" xmlns="http://www.w3.org/2000/svg"><rect width="640" height="320" fill="#f4f6fa"/>${button(swap ? 350 : 38, blue, "#0858ec")}${button(swap ? 38 : 350, gray, "#686969")}</svg>`,
  )
    .render()
    .asPng();
}
async function run() {
  const ids = new Set();
  while (ids.size < 6) ids.add(randomInt(100, 1000));
  const codes = Array.from(ids);
  const frames = codes
    .slice(0, 3)
    .map((id, i) => render(id, codes[i + 3], i === 1));
  const pcm = await plan.speak(
    "请按照出现顺序，依次读出蓝色按钮上的三个编号，忽略灰色按钮。只回答三个编号。",
    key,
    new AbortController().signal,
  );
  const wav = ff(
    ["-f", "s16le", "-ar", "16000", "-ac", "1", "-i", "pipe:0", "-f", "wav"],
    pcm,
  );
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.writeUInt32LE(pcm.length, wav.indexOf("data") + 4);
  const audio = {
    type: "input_audio",
    input_audio: { format: "wav", data: wav.toString("base64") },
  };
  for (const order of [
    [0, 1, 2],
    [2, 1, 0],
  ]) {
    const input = Buffer.concat(order.map((i) => frames[i]));
    const movie = ff(
      [
        "-f",
        "image2pipe",
        "-framerate",
        "1/2",
        "-vcodec",
        "png",
        "-i",
        "pipe:0",
        "-vf",
        "tpad=stop_mode=clone:stop_duration=2,fps=5",
        "-t",
        "6",
        "-pix_fmt",
        "yuv420p",
        "-c:v",
        "libx264",
        "-movflags",
        "frag_keyframe+empty_moov",
        "-f",
        "mp4",
      ],
      input,
    );
    const seconds = Number(
      execFileSync(
        "ffprobe",
        [
          "-v",
          "error",
          "-show_entries",
          "stream=duration",
          "-of",
          "csv=p=0",
          "pipe:0",
        ],
        { input: movie },
      )
        .toString()
        .trim(),
    );
    if (seconds !== 6) throw Error("Unexpected duration " + seconds);
    const video = {
      type: "video_url",
      video_url: { url: "data:video/mp4;base64," + movie.toString("base64") },
    };
    const expected = order.map((i) => codes[i]);
    const start = Date.now();
    const res = await fetch(plan.CHAT, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(50000),
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: plan.models.auto,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "根据视频回答语音中的问题。" },
              video,
              audio,
            ],
          },
        ],
        max_tokens: 512,
      }),
    });
    const data = await res.json();
    const reply = data.choices?.[0]?.message?.content || "";
    const actual = (reply.match(/[0-9]{3}/g) || []).map(Number);
    const pass = res.ok && actual.join() === expected.join();
    console.log(
      JSON.stringify({
        model: data.model,
        status: res.status,
        seconds,
        expected,
        actual,
        ms: Date.now() - start,
        pass,
      }),
    );
    if (!pass) process.exitCode = 1;
  }
}
run().catch((e) => {
  console.error(e.message.replaceAll(key, "***").slice(0, 160));
  process.exitCode = 1;
});
