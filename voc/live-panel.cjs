// Optional live integration test. No microphone, desktop pixels, or native input.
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
  process.argv[2] || "dist/mac-arm64/VocDive.app",
  "Contents/Resources/app.asar/app",
);
const load = (name) => require(path.join(root, name + ".js"));
const key = require("./test-key.cjs")();
const { ArkConfig } = load("ark-config");
ArkConfig.prototype.hasKey = () => true;
ArkConfig.prototype.read = async () => key;
const plan = load("plan");
let plays = 0,
  shots = 0;
const deny = () => {
  throw Error("Unexpected device access");
};
desktopCapturer.getSources =
  systemPreferences.askForMediaAccess =
  dialog.showMessageBox =
    deny;
systemPreferences.getMediaAccessStatus = () => "granted";
systemPreferences.isTrustedAccessibilityClient = () => true;
const driver = load("native");
for (const k of ["click", "press", "scroll", "move", "type"]) driver[k] = deny;
const { DeepSeek } = load("deepseek");
const original = DeepSeek.prototype.ask;
DeepSeek.prototype.ask = function (text) {
  this.launchOnly = null;
  this.act = deny;
  return original.call(this, text);
};
const send = global.fetch;
global.fetch = async (url, opts) => {
  const payload = JSON.parse(opts.body);
  if (url === plan.CHAT) {
    assert.equal(payload.messages.at(-1).content[1].type, "image_url");
    shots++;
  } else {
    assert.equal(url, plan.TTS);
    assert.match(payload.req_params.text, /B[- ]?713/i);
    plays++;
  }
  return send(url, opts);
};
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
    "请读出蓝色按钮上的编号，不要点击。",
    key,
    AbortSignal.timeout(30000),
    send,
  );
  await js(`navigator.mediaDevices.getDisplayMedia=async()=>{
 const image=await createImageBitmap(new Blob([Uint8Array.from(atob("${synthetic}"),c=>c.charCodeAt(0))],{type:'image/jpeg'}));
 const canvas=document.createElement("canvas");canvas.width=image.width;canvas.height=image.height;
 canvas.getContext("2d").drawImage(image,0,0);window.fixture=canvas;return canvas.captureStream(8)};
 navigator.mediaDevices.getUserMedia=async()=>{
 const ac=window.synthetic=new AudioContext({sampleRate:16000});
 const src=ac.createBufferSource(), dest=ac.createMediaStreamDestination();
 const data=new Int16Array(Uint8Array.from(atob("${audio.toString("base64")}"),c=>c.charCodeAt(0)).buffer);
 src.buffer=ac.createBuffer(1,data.length,16000);
 src.buffer.copyToChannel(Float32Array.from(data,x=>x/32768),0);
 src.connect(dest);await ac.resume();src.start(ac.currentTime+0.6);return dest.stream;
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
        assert.equal(shots, count);
        assert.equal(state.voice, count === 2);
        console.log(
          "PASS",
          count === 1 ? "typed" : "synthetic voice",
          "· correct image code, received PCM and finished muted playback",
        );
        return;
      }
      await wait(100);
    }
    throw Error("Timeout: frames=" + shots + " replies=" + plays);
  }
  await js(
    '$("prompt").value="请读出蓝色按钮上的编号，不要点击。";$("command").requestSubmit()',
  );
  await verify(1);
  win.show();
  win.focus();
  await wait(400);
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
  await verify(2);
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
