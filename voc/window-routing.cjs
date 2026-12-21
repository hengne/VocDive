// Offline route test. No real keys, desktop capture or OS input.
// Usage: electron voc/window-routing.cjs [path/to/VocDive.app] [--baseline]
const {
  app,
  BrowserWindow,
  desktopCapturer,
  dialog,
  systemPreferences,
} = require("electron");
const path = require("node:path"),
  fs = require("node:fs"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const wait = require("node:timers/promises").setTimeout;
const bundle =
  process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : null;
const root = bundle
  ? path.resolve(bundle, "Contents/Resources/app.asar")
  : path.resolve(__dirname, "..");
const load = (name) => require(path.join(root, "app", name));
const baseline = process.argv.includes("--baseline");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "voc-route-"));
app.setPath("userData", tmp);
fs.writeFileSync(
  path.join(tmp, "preferences.json"),
  JSON.stringify({ speaker: false }),
);
app.on("quit", () =>
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 4 }),
);
const excel = {
  pid: 42,
  id: "com.microsoft.Excel",
  file: "/Applications/Microsoft Excel.app",
  running: true,
};
const driver = load("native"),
  mac = load("mac-apps"),
  reviews = baseline ? load("controls/review") : null,
  { ArkConfig } = load("ark-config"),
  { DeepSeek } = load("deepseek");
let calls, shot, keys, reads, asked, tool;
function deny() {
  throw Error("Unexpected live dependency");
}
Object.assign(driver, {
  move: deny,
  type: deny,
  click: deny,
  scroll: deny,
  press: (chord) => keys.push(chord),
  inputHeld: () => false,
});
ArkConfig.prototype.hasKey = () => true;
ArkConfig.prototype.read = async () => {
  reads++;
  return "mock";
};
systemPreferences.askForMediaAccess =
  desktopCapturer.getSources =
  dialog.showMessageBox =
    deny;
systemPreferences.getMediaAccessStatus = () => "granted";
systemPreferences.isTrustedAccessibilityClient = (prompt) => {
  assert.equal(prompt, false);
  return true;
};
mac.runningBundle = async () => (keys.includes("primary+q") ? null : excel);
load("controls/platform").platformAccess = () => ({
  close() {},
  async run(name) {
    if (name === "windowState")
      return {
        front: true,
        focus: keys.includes("primary+n") ? "other" : "original",
        newWorkbook: keys.includes("primary+n"),
        gallery: tool === "primary+n" && !keys.length,
        standard: true,
        count: keys.includes("primary+w") ? 0 : 1,
        originalPresent: !keys.length,
        dialog: false,
      };
    return null;
  },
});
const cp = require("node:child_process");
const real = cp.execFile;
cp.execFile = (...args) => real(...args);
cp.execFile[require("node:util").promisify.custom] = async (file, args) => {
  if (file !== "/usr/bin/lsappinfo") return deny();
  return {
    stdout: args[0] === "front" ? "fake-ASN" : 'bundleID="com.microsoft.Excel"',
  };
};
const img =
  "data:image/jpeg;base64," +
  fs
    .readFileSync(path.join(__dirname, "../assets/fixture.jpg"))
    .toString("base64");
const oldAsk = DeepSeek.prototype.ask;
DeepSeek.prototype.ask = function (input) {
  this.frame = async () => {
    shot++;
    return img;
  };
  return oldAsk.call(this, input);
};
global.fetch = async () => {
  calls++;
  if (calls > 1) throw Error("unexpected retry");
  return Response.json({
    choices: [
      {
        message: {
          role: "assistant",
          tool_calls: [
            {
              id: "cmd",
              type: "function",
              function: {
                name: "desktop",
                arguments: JSON.stringify({
                  steps: [{ action: "press", text: tool }],
                }),
              },
            },
          ],
        },
      },
    ],
  });
};
if (baseline)
  reviews.approve = async ({ step }) => {
    asked.push(step.text);
    return false;
  };
load("main");
const cases = [
  ["新建一个数据表。", "n"],
  ["新建一个工作表。", "n"],
  ["帮我新建一个表格。", "n"],
  ["请在 Excel 里新建一个数据表。", "n"],
  ["新建一个 Excel 表格。", "n"],
  ["新建空白工作簿。", "n"],
  ["点击空白工作簿。", "n"],
  ["Create a new Excel workbook.", "n"],
  ["退出 Excel。", "q"],
  ["把 Excel 给我退出来。", "q"],
  ["你帮我把 Excel 退出去。", "q"],
  ["把 Excel 这个 APP 退了。", "q"],
  ["退出来，Excel。", "q"],
  ["帮我退出 Excel 软件。", "q"],
  ["退出 Excel 应用。", "q"],
  ["关掉 Excel 窗口。", "w"],
  ["请你退出微软 Excel 应用程序。", "q"],
  ["请帮我把 Excel 这个 APP 退出去。", "q"],
  ["帮我把这个 Excel 应用退出。", "q"],
  ["把 Excel 这个应用程序给我关掉", "q"],
  ["请把 Excel 这个窗口给我关掉。", "w"],
  ["帮我退出一下这个 Excel App 吧。", "q"],
  ["把 Excel 给我退出。", "q"],
  ["把 Excel 窗口关闭掉", "w"],
  ["退出这个应用", "q"],
  ["关掉这个窗口", "w"],
  ["请帮我退出当前应用程序", "q"],
  ["关闭当前窗口。", "w"],
  ["请退出 Excel， 谢谢。", "q"],
  ["关闭 Excel 的这个窗口。", "w"],
  ["Quit the Excel app.", "q"],
  ["Close the current Excel window", "w"],
];
async function test() {
  await app.whenReady();
  await wait(1200);
  const bar = BrowserWindow.getAllWindows().find((w) =>
    w.webContents.getURL().endsWith("/bar.html"),
  );
  const js = (script) => bar.webContents.executeJavaScript(script);
  console.log("Version", require(path.join(root, "package.json")).version);
  await js(
    'window.turnCount=0;sky.on("ui",(n,v)=>{if(n==="busy"&&!v)window.turnCount++});void 0',
  );
  let failures = 0;
  for (const [phrase, expected] of cases) {
    calls = shot = reads = 0;
    asked = [];
    keys = [];
    tool = "primary+" + expected;
    const before = await js("window.turnCount");
    await js(
      '$("prompt").value=' +
        JSON.stringify(phrase) +
        ';$("command").requestSubmit()',
    );
    for (let k = 0; k < 70 && (await js("window.turnCount")) === before; k++)
      await wait(30);
    const result = { phrase, reads, shot, calls, asked, keys };
    console.log(JSON.stringify(result));
    if (asked.length || keys.length !== 1 || keys[0] !== tool || shot || calls)
      failures++;
  }
  console.log("cases", cases.length, "misses", failures);
  if (!baseline) {
    assert.equal(failures, 0);
    const counts = JSON.parse(
      fs.readFileSync(path.join(tmp, "control-counts.json"), "utf8"),
    );
    assert.equal(counts.verified, cases.length);
    assert.equal(counts.keysSent, cases.length);
    assert.equal(counts.modelActions, 0);
    assert.equal(counts.reviews ?? 0, 0);
    const negatives = [
      "请不要退出Excel",
      "退出 Excel 的话",
      "退出 Excel 吗？",
      "退出Excel不保存",
      "退出那个什么",
      "推出 Excel",
    ];
    for (const phrase of negatives) {
      calls = shot = reads = 0;
      keys = [];
      const before = await js("window.turnCount");
      await js(
        '$("prompt").value=' +
          JSON.stringify(phrase) +
          ';$("command").requestSubmit()',
      );
      for (let k = 0; k < 70 && (await js("window.turnCount")) === before; k++)
        await wait(30);
      assert((await js("window.turnCount")) > before);
      assert.equal(calls + shot + reads + keys.length, 0, phrase);
    }
    const final = JSON.parse(
      fs.readFileSync(path.join(tmp, "control-counts.json"), "utf8"),
    );
    assert.equal(final.unclearExit, negatives.length);
    console.log(
      "PASS",
      negatives.length,
      "ambiguous or unsafe exits stopped before screenshots, inference and input",
    );
  }
}
test()
  .then(() => app.quit())
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
