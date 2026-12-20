// Activates the default browser twice without loading a URL.
// Uses generated audio and a sample review that expires without executing.
// No microphone, desktop pixels or keystrokes. With --dock, expect two real
// pointer clicks on the Dock. Without it all mouse input is blocked.
const {
  app,
  BrowserWindow,
  desktopCapturer,
  systemPreferences,
  dialog,
} = require("electron");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vocdive-live-"));
app.setPath("userData", tmp);
const root = path.resolve(
  process.argv.slice(2).find((v) => v !== "--dock") ||
    "dist/mac-arm64/VocDive.app",
  "Contents/Resources/app.asar/app",
);
const load = (name) => require(path.join(root, name + ".js"));
const key = require("./test-key.cjs")();
const { ArkConfig } = load("ark-config");
ArkConfig.prototype.hasKey = () => true;
ArkConfig.prototype.read = async () => key;
const plan = load("plan");
let plays = 0,
  shots = 0,
  sessions = 0,
  reviewAudio = 0;
const deny = () => {
  throw Error("Unexpected device access");
};
desktopCapturer.getSources =
  systemPreferences.askForMediaAccess =
  dialog.showMessageBox =
    deny;
systemPreferences.getMediaAccessStatus = () => "granted";
const dock = process.argv.includes("--dock");
if (!dock) systemPreferences.isTrustedAccessibilityClient = () => true;
const driver = load("native");
let clicks = 0;
for (const k of ["press", "scroll", "type"]) driver[k] = deny;
if (dock) {
  const click = driver.click;
  driver.click = (point, button, count) => {
    assert.equal(button, "left");
    assert.equal(count, 1);
    assert.equal(clicks + 1, commands.length);
    clicks++;
    click(point, button, count);
  };
} else {
  driver.click = driver.move = deny;
  const { Access } = load("controls/platform");
  const run = Access.prototype.run;
  Access.prototype.run = function (method, target) {
    return method === "dock"
      ? Promise.resolve(null)
      : run.call(this, method, target);
  };
}
const { DeepSeek } = load("deepseek");
const { approve, reviewing, reviewCount } = load("controls/review");
const { launchRequest } = load("commands");
const { DoubaoAsr } = load("doubao-asr");
const connect = DoubaoAsr.prototype.connect;
DoubaoAsr.prototype.connect = function () {
  sessions++;
  return connect.call(this);
};
const forward = DeepSeek.prototype.audio;
DeepSeek.prototype.audio = function (bytes) {
  if (reviewing()) {
    assert(!Buffer.from(bytes).some((x) => x), "Audio leaked during review");
    reviewAudio++;
  }
  return forward.call(this, bytes);
};
const original = DeepSeek.prototype.ask;
const commands = [];
DeepSeek.prototype.ask = function (text) {
  const step = launchRequest(text);
  commands.push(text);
  assert.equal(step?.text, "browser", "Unexpected transcript " + text);
  this.act = deny;
  return original.call(this, text);
};
const send = global.fetch;
global.fetch = async (url, opts) => {
  assert.equal(url, plan.TTS);
  plays++;
  return send(url, opts);
};
const { execFileSync } = require("node:child_process");
function front() {
  const ls = (...args) =>
    execFileSync("/usr/bin/lsappinfo", args, { encoding: "utf8" }).trim();
  return ls("info", "-only", "bundleID", ls("front")).match(
    /bundleID="(.*?)"/,
  )?.[1];
}
const synthetic = fs
  .readFileSync(path.join(__dirname, "../assets/fixture.jpg"))
  .toString("base64");
load("main");
async function run() {
  await app.whenReady();
  await wait(1550);
  const win = BrowserWindow.getAllWindows().find((w) =>
    w.webContents.getURL().endsWith("/bar.html"),
  );
  const js = (code) => win.webContents.executeJavaScript(code);
  const audio = await plan.speak(
    "切换到浏览器。",
    key,
    AbortSignal.timeout(30000),
    send,
  );
  const handler = await app.getApplicationInfoForProtocol("https:");
  const browserId = execFileSync(
    "/usr/bin/plutil",
    [
      "-extract",
      "CFBundleIdentifier",
      "raw",
      path.join(handler.path, "Contents/Info.plist"),
    ],
    { encoding: "utf8" },
  ).trim();
  console.log("Expected", browserId);
  await js(`window.shots=0;navigator.mediaDevices.getDisplayMedia=async()=>{window.shots++;throw Error("Unexpected screen access")};
 navigator.mediaDevices.getUserMedia=async()=>{
 const ac=window.synthetic=new AudioContext({sampleRate:16000});
 const dest=ac.createMediaStreamDestination();window.feed=()=>{const src=ac.createBufferSource();
 const data=new Int16Array(Uint8Array.from(atob("${audio.toString("base64")}"),c=>c.charCodeAt(0)).buffer);
 src.buffer=ac.createBuffer(1,data.length,16000);
 src.buffer.copyToChannel(Float32Array.from(data,x=>x/32768),0);
 src.connect(dest);src.start(ac.currentTime+0.5);};await ac.resume();window.feed();return dest.stream;
 };
 const output=AudioBufferSourceNode.prototype.connect;
 AudioBufferSourceNode.prototype.connect=function(target){
   if(target instanceof AudioDestinationNode){
    const mute=this.context.createGain();mute.gain.value=0;mute.connect(target);
    return output.call(this,mute);
   }return output.call(this,target);
 };
 window.ended=0;sky.on("ui",(event)=>{if(event==="pcm")window.ended++});void 0`);
  async function verify(count) {
    for (let i = 0; i < 430; i++) {
      const state = await js(
        '({busy,speaking,voice,playing:!!playback,ended:window.ended,notice:$("notice").innerText,settings:!$("settings").hidden})',
      );
      if (
        state.settings ||
        (state.notice && state.notice !== "Connecting to Doubao…")
      )
        throw Error("UI failed " + JSON.stringify(state));
      if (
        !state.busy &&
        !state.speaking &&
        !state.playing &&
        state.ended === count
      ) {
        assert.equal(plays, count);
        assert.equal(clicks, dock ? count : 0);
        assert.equal(await js("window.shots"), 0);
        assert.equal(front(), browserId);
        assert.equal(reviewCount(), count - 1);
        assert.equal(state.voice, true);
        console.log(
          "PASS",
          "utterance",
          count,
          commands[count - 1],
          "· browser frontmost, no screen, no approval for switching",
        );
        return;
      }
      await wait(100);
    }
    throw Error("Timeout: frames=" + shots + " replies=" + plays);
  }
  app.focus({ steal: true });
  win.show();
  win.focus();
  await wait(400);
  assert.notEqual(front(), browserId);
  const xy = await js(
    '(()=>{const b=$("go").getBoundingClientRect();return {x:Math.round(b.x+b.width/2),y:Math.round(b.y+b.height/2)}})()',
  );
  for (const type of ["mouseDown", "mouseUp"])
    win.webContents.sendInputEvent({
      type,
      ...xy,
      button: "left",
      clickCount: 1,
    });
  await verify(1);
  const monitor = new AbortController();
  const start = Date.now();
  const check = approve(
    {
      step: { action: "click", x: 500, y: 560 },
      frame: "data:image/jpeg;base64," + synthetic,
      signal: monitor.signal,
    },
    (t) => t,
  );
  await wait(800);
  assert(reviewing());
  await js("window.feed()");
  assert.equal(await check, false);
  assert(reviewAudio > 850);
  assert.equal(commands.length, 1);
  console.log(
    "PASS. Simulated confirmation expired in",
    Date.now() - start,
    "ms. Silent packets",
    reviewAudio,
  );
  const { app: electron } = require("electron");
  electron.focus({ steal: true });
  win.show();
  win.focus();
  await wait(600);
  assert.notEqual(front(), browserId);
  await js("window.feed()");
  await verify(2);
  assert.equal(commands.length, 2);
  assert.equal(sessions, 1);
  console.log(
    "PASS. Two commands, one speech session, zero extra reviews. Dock clicks",
    clicks,
  );

  await js('$("stop").click()');
  await wait(400);
  assert(await js("!voice&&!busy&&!stream&&!display"));
}
run()
  .then(() => app.quit())
  .catch((e) => {
    console.error(e.message.replaceAll(key, "***").slice(0, 300));
    app.exit(1);
  });
app.on("quit", () =>
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 4 }),
);
