// Isolated Electron UI test. Only synthetic screenshots, no hardware or actual actions.
const {
  app,
  BrowserWindow,
  desktopCapturer,
  systemPreferences,
} = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const { setTimeout: sleep } = require("node:timers/promises");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vocdive-panel-"));
app.setPath("userData", tmp);
app.on("quit", () => {
  try {
    fs.rmSync(tmp, {
      recursive: true,
      force: true,
      maxRetries: 4,
      retryDelay: 100,
    });
  } catch {
    console.warn("Could not remove the temporary test profile.");
  }
});
let failures = [],
  reads = 0,
  actions = 0;
const driver = require("../app/native");
const { DeepSeek } = require("../app/deepseek");
const { Guard } = require("../app/controls/guard");
const shot =
  "data:image/jpeg;base64," +
  fs.readFileSync(path.join(__dirname, "fixture.jpg")).toString("base64");
const deny = () => {
  failures.push("blocked device");
  throw Error("no devices in tests");
};
require("electron").dialog.showMessageBox = deny;
desktopCapturer.getSources = deny;
systemPreferences.askForMediaAccess = deny;
for (const key of ["type", "press", "click", "move", "scroll"])
  driver[key] = deny;
Guard.prototype.map = async () => [];
const realCapture = DeepSeek.prototype.capture;
DeepSeek.prototype.capture = async function (turn) {
  if (this.mode !== "chat") reads++;
  return realCapture.call(this, turn);
};
const original = DeepSeek.prototype.ask;
DeepSeek.prototype.ask = function (input) {
  if (input.includes("模拟点击")) {
    this.request = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                content: "",
                tool_calls: [
                  {
                    id: "test",
                    type: "function",
                    function: {
                      name: "desktop",
                      arguments: JSON.stringify({
                        steps: [{ action: "click", x: 500, y: 580 }],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { headers: { "Content-Type": "application/json" } },
      );
  }
  return original.call(this, input);
};
app.on("web-contents-created", (_, wc) => {
  wc.on("console-message", (detail) => {
    if (detail.level === "error") {
      failures.push(detail.message);
      console.log(detail.message.slice(0, 150));
    }
  });
  wc.on("preload-error", (_, p, e) => failures.push(e.message));
});
const wait = async (fn) => {
  for (let i = 0; i < 180; i++) {
    const v = await fn();
    if (v) return v;
    await sleep(150);
  }
  throw Error("timeout");
};
const windowBy = (tag) =>
  BrowserWindow.getAllWindows().find((w) =>
    w.webContents.getURL().endsWith("/" + tag + ".html"),
  );
async function test() {
  await app.whenReady();
  const w = await wait(() => windowBy("bar"));
  const js = (s) => w.webContents.executeJavaScript(s);
  const save = async (title) => {
    await sleep(420);
    fs.writeFileSync(
      path.join(__dirname, title + ".png"),
      (await w.webContents.capturePage()).toPNG(),
    );
  };
  await sleep(800);
  await js(`navigator.mediaDevices.getDisplayMedia=async()=>{
   window.fixtureReads=(window.fixtureReads||0)+1;
   const img=await createImageBitmap(new Blob([Uint8Array.from(atob("${shot.split(",")[1]}"),c=>c.charCodeAt(0))],{type:'image/jpeg'}));
   const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
   c.getContext('2d').drawImage(img,0,0);window.testCanvas=c;return c.captureStream(8)};
   window.fixtureReads=0;`);

  console.log("bar", await js("document.body.innerText.slice(0,140)"));
  await save("bar");
  assert.equal(await js("prefs.mode"), "chat");
  await js('$("command").requestSubmit();$("go").click()');
  await sleep(300);
  assert.equal(await js("busy || voice"), false);
  assert.deepEqual(failures, []);
  const options = async (m) => {
    await js('$("mode").click()');
    await wait(() => js('!$("settings").hidden'));
    if (m === "see") await save("settings");
    await js(
      '$("settings").elements.mode.value="' +
        m +
        '";$("modes").dispatchEvent(new Event("change"));$("save").click()',
    );
    await wait(() => js('$("settings").hidden && prefs.mode==="' + m + '"'));
    assert.equal(
      await js("prefs.modelId"),
      m === "see" ? "doubao" : "deepseek",
    );
    await sleep(280);
  };
  const ask = async (text) => {
    await js(
      '$("prompt").value=' +
        JSON.stringify(text) +
        ';$("command").requestSubmit()',
    );
  };
  const reply = async (str) => {
    await wait(() =>
      js('!busy && $("feed").innerText.includes(' + JSON.stringify(str) + ")"),
    );
    console.log("result", await js('$("feed").innerText.slice(0,150)'));
  };
  await ask("请只回答 18 加 25 的结果");
  await reply("43");
  assert.equal(reads, 0);
  assert.equal(await js("window.fixtureReads"), 0);
  await options("see");
  await ask("请读出蓝色按钮编号，不要点击。");
  await reply("B-713");
  assert.equal(reads, 1);
  assert.equal(await js("window.fixtureReads"), 1);
  await save("answer");
  await options("act");
  await ask("模拟点击");
  const review = await wait(() => windowBy("review"));
  await sleep(700);
  fs.writeFileSync(
    path.join(__dirname, "review.png"),
    (await review.webContents.capturePage()).toPNG(),
  );
  const pt = await review.webContents.executeJavaScript(
    '(()=>{const r=document.getElementById("cancel").getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()',
  );
  for (const type of ["mouseDown", "mouseUp"])
    review.webContents.sendInputEvent({
      type,
      ...pt,
      button: "left",
      clickCount: 1,
    });

  await reply("Action cancelled");
  assert(review.isDestroyed());
  assert.equal(reads, 2);
  assert.deepEqual(failures, []);
  console.log(
    "PASS. Chat read no screen, fixture vision, preview cancelled. No real device input.",
  );
}
// This optional live developer test uses the developer credential only in its isolated process.
const { ArkConfig } = require("../app/ark-config");
ArkConfig.prototype.hasKey = () => true;
ArkConfig.prototype.read = async () => require("./test-key.cjs")();
require("../app/main");
test()
  .then(() => app.quit())
  .catch(async (e) => {
    const w = windowBy("bar");
    console.log(
      e.message,
      failures,
      await w?.webContents.executeJavaScript(
        "document.body.innerText.slice(0,350)",
      ),
    );
    app.exit(1);
  });
