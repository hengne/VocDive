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
const base = process.argv[2]
  ? path.resolve(process.argv[2], "Contents/Resources/app.asar/app")
  : path.resolve(__dirname, "../app");
const load = (name) => require(path.join(base, name));
fs.writeFileSync(
  path.join(tmp, "preferences.json"),
  JSON.stringify({ speaker: false }),
);
let failures = [];
const driver = load("native"),
  { DeepSeek } = load("deepseek");
const shot =
  "data:image/jpeg;base64," +
  fs
    .readFileSync(path.join(__dirname, "../assets/fixture.jpg"))
    .toString("base64");
function deny() {
  failures.push("Unexpected external access or dialog");
  throw Error(failures.at(-1));
}
require("electron").dialog.showMessageBox = deny;
desktopCapturer.getSources =
  systemPreferences.askForMediaAccess =
  global.fetch =
    deny;
systemPreferences.isTrustedAccessibilityClient = (ask) => {
  assert.equal(ask, false);
  return true;
};
systemPreferences.getMediaAccessStatus = () => "granted";
let cursor = { x: 20, y: 30 };
const events = [];
Object.assign(driver, {
  inputHeld: () => false,
  cursor: () => cursor,
  move: (p) => {
    cursor = p;
  },
  click: (p, button, count) => events.push([button, count]),
  scroll: deny,
  type: (v) => events.push(["text", v]),
  press: (v) => events.push(["key", v]),
});
load("controls/platform").platformAccess = () => ({
  close() {},
  async run() {
    return null;
  },
});
const ask = DeepSeek.prototype.ask;
let calls = 0,
  step;
DeepSeek.prototype.ask = function (text) {
  this.request = async () => {
    const message =
      ++calls === 1
        ? {
            role: "assistant",
            tool_calls: [
              {
                id: "simulated",
                type: "function",
                function: {
                  name: "desktop",
                  arguments: JSON.stringify({ steps: [step] }),
                },
              },
            ],
          }
        : { role: "assistant", content: "Done" };
    return Response.json({ choices: [{ message }] });
  };
  return ask.call(this, text);
};
app.on("browser-window-created", (_, win) =>
  win.webContents.on("did-start-navigation", (_, url) => {
    if (String(url).includes("review.html"))
      failures.push("Legacy approval window was opened");
  }),
);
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
  await sleep(800);
  await js(`navigator.mediaDevices.getDisplayMedia=async()=>{
   window.fixtureReads=(window.fixtureReads||0)+1;
   const img=await createImageBitmap(new Blob([Uint8Array.from(atob("${shot.split(",")[1]}"),c=>c.charCodeAt(0))],{type:'image/jpeg'}));
   const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
   c.getContext('2d').drawImage(img,0,0);window.testCanvas=c;return c.captureStream(8)};
   window.fixtureReads=0;`);

  await js(
    'window.turnCount=0;sky.on("ui",(n,v)=>{if(n==="busy"&&!v)window.turnCount++});void 0',
  );
  for (const [command, expected] of [
    [{ action: "click", x: 330, y: 700 }, ["left", 1]],
    [{ action: "double_click", x: 330, y: 700 }, ["left", 2]],
    [{ action: "right_click", x: 330, y: 700 }, ["right", 1]],
    [{ action: "press", text: "primary+n" }, ["key", "primary+n"]],
    [{ action: "type", text: "Sample" }, ["text", "Sample"]],
  ]) {
    step = command;
    calls = 0;
    const count = await js("window.turnCount");
    await js(
      '$("prompt").value="Run the spreadsheet test";$("command").requestSubmit()',
    );
    await wait(async () => {
      assert.equal(windowBy("review"), undefined);
      return (await js("window.turnCount")) > count;
    });
    assert.deepEqual(failures, []);
    assert.deepEqual(events.splice(0), [expected], JSON.stringify(command));
    assert.equal(calls, 2);
    console.log("PASS", command.action, "exactly once");
  }
  const counts = JSON.parse(
    fs.readFileSync(path.join(tmp, "control-counts.json"), "utf8"),
  );
  assert.equal(counts.modelActions, 5);
  assert.equal(counts.reviews ?? 0, 0);
  console.log(
    "PASS routine actions. No dialogs, hardware input or real screenshots.",
  );
  let prompts = 0;
  require("electron").dialog.showMessageBox = async (options) => {
    prompts++;
    assert.equal(options.message, "Confirm sensitive action");
    assert.deepEqual(options.buttons, ["Cancel", "Proceed"]);
    assert.equal(options.defaultId, 0);
    return { response: prompts === 5 ? 1 : 0 };
  };
  for (const [instruction, flag] of [
    ["Send the message", false],
    ["支付账单", false],
    ["删除这个文件", false],
    ["Run the spreadsheet test", true],
    ["Send the message", false],
    ["Send the message", false],
  ]) {
    step = { action: "click", x: 330, y: 700, sensitive: flag };
    calls = 0;
    const count = await js("window.turnCount"),
      before = prompts;
    await js(
      '$("prompt").value=' +
        JSON.stringify(instruction) +
        ';$("command").requestSubmit()',
    );
    await wait(async () => (await js("window.turnCount")) > count);
    assert.equal(prompts, before + 1);
    const accepted = prompts === 5;
    assert.deepEqual(events.splice(0), accepted ? [["left", 1]] : []);
    assert.equal(calls, accepted ? 2 : 1);
    assert.deepEqual(failures, []);
  }
  assert.equal(prompts, 6);
  console.log(
    "PASS 6 sensitive prompts, 5 cancelled with no input, 1 simulated click after confirmation, no retry or reuse.",
  );
}
// Use an isolated profile with a synthetic key.
const { ArkConfig } = load("ark-config");
ArkConfig.prototype.hasKey = () => true;
ArkConfig.prototype.read = async () => "offline";
global.fetch = deny;
load("main");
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
