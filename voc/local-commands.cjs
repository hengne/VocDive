// Exercise the source command handler in isolation. No desktop input,
// Keychain access, device prompts or network requests are allowed.
const {
  app,
  BrowserWindow,
  systemPreferences,
  desktopCapturer,
  dialog,
} = require("electron");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "voc-local-check-"));
app.setPath("userData", tmp);
app.on("quit", () =>
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 4 }),
);
const { ArkConfig } = require("../app/ark-config");
const driver = require("../app/native");
let unexpected = 0,
  presses = 0,
  lookups = 0;
const deny = () => {
  unexpected++;
  throw Error("Unexpected device, credential or cloud call");
};
ArkConfig.prototype.hasKey = () => true;
ArkConfig.prototype.read = deny;
global.fetch =
  desktopCapturer.getSources =
  systemPreferences.askForMediaAccess =
  dialog.showMessageBox =
    deny;
systemPreferences.getMediaAccessStatus = () => "not-determined";
systemPreferences.isTrustedAccessibilityClient = (prompt) => {
  assert.equal(prompt, false);
  return true;
};
for (const key of ["click", "move", "type", "scroll"]) driver[key] = deny;
driver.press = (chord) => {
  assert.equal(chord, "primary+l");
  presses++;
};
const cp = require("node:child_process");
const { promisify } = require("node:util");
const actual = cp.execFile;
cp.execFile = (...args) => actual(...args);
cp.execFile[promisify.custom] = async (exe, args) => {
  if (exe !== "/usr/bin/lsappinfo") return deny();
  lookups++;
  return {
    stdout:
      args[0] === "front" ? "test-asn" : 'bundleID="com.microsoft.edgemac"',
  };
};
require("../app/main");
async function check() {
  await app.whenReady();
  await wait(1100);
  const bar = BrowserWindow.getAllWindows().find((w) =>
    w.webContents.getURL().endsWith("/bar.html"),
  );
  const js = (code) => bar.webContents.executeJavaScript(code);
  assert.equal(await js('$("state").innerText'), "Input ready");
  assert.equal(await js("prefs.speaker"), true);
  await js(
    'window.done=0;sky.on("ui",(name,v)=>{if(name==="busy"&&!v)window.done++});void 0',
  );
  let completed = 0;
  for (const text of ["切换到 Edge 浏览器", "聚焦地址栏", "聚焦地址栏"]) {
    await js(
      '$("prompt").value=' +
        JSON.stringify(text) +
        ';$("command").requestSubmit()',
    );
    for (let i = 0; i < 50 && (await js("window.done")) === completed; i++)
      await wait(50);
    assert.equal(await js("window.done"), ++completed);
    assert.equal(await js('$("state").innerText'), "Input ready");
  }
  assert(lookups >= 10);
  assert.equal(presses, 2);
  assert.equal(unexpected, 0);
  await js('$("gear").click()');
  await wait(400);
  assert(await js('$("input").disabled && !$("screen").disabled'));
  assert.match(
    await js('$("settingsNote").innerText'),
    /Mouse and keyboard ready.*Screen Recording unavailable/,
  );
  console.log(
    "PASS. Local typed commands with speech enabled, no credential reads, cloud requests or device prompts. Input and screen states are separate.",
  );
}
check()
  .then(() => app.quit())
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
