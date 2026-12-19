// Offline UI checks against the packaged resources, with all device access blocked.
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
const { setTimeout: sleep } = require("node:timers/promises");
const root = path.resolve(
  process.argv[2] || "dist/mac-arm64/VocDive.app",
  "Contents/Resources/app.asar",
);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vocdive-dmg-test-"));
app.setPath("userData", tmp);
const failures = [];
function deny() {
  failures.push("Device or network access");
  throw Error(failures[0]);
}
desktopCapturer.getSources =
  systemPreferences.askForMediaAccess =
  dialog.showMessageBox =
  global.fetch =
    deny;
const pkg = require(path.join(root, "package.json"));
assert.deepEqual(pkg.author, {
  name: "Hengne Li",
  email: "lihengne@gmail.com",
});
require(path.join(root, "app/plan.js")).credential = deny;
require(path.join(root, "app/main.js"));
async function check() {
  await app.whenReady();
  let win;
  for (let i = 0; i < 100 && !win; i++) {
    await sleep(100);
    win = BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith("/bar.html"),
    );
  }
  assert(win);
  await sleep(700);
  const js = (source) => win.webContents.executeJavaScript(source);
  const snapshot = async (name) => {
    await sleep(450);
    const text = await js("document.body.innerText");
    assert.doesNotMatch(text, /\p{Script=Han}/u);
    console.log(name, text.slice(0, 70));
    fs.writeFileSync(
      path.join(__dirname, name + ".png"),
      (await win.webContents.capturePage()).toPNG(),
    );
  };
  assert.equal(await js("prefs.mode"), "chat");
  assert.equal(await js("document.documentElement.lang"), "en");
  await snapshot("release-bar");
  await js('$("command").requestSubmit(); $("gear").click()');
  await snapshot("release-settings");
  assert.equal(await js('$("settings").hidden'), false);
  assert.equal(
    await js('$("settings").scrollWidth > $("settings").clientWidth'),
    false,
  );
  assert.equal(await js("voice || busy"), false);
  for (const [id, label] of [
    ["see", "Screen"],
    ["act", "Control"],
    ["chat", "Chat"],
  ]) {
    await js(
      'document.querySelector("input[value=' +
        id +
        ']").click();$("save").click()',
    );
    await sleep(300);
    assert.equal(await js('$("mode").textContent'), label);
    await snapshot("release-" + id);
    assert.equal(
      await js('$("mode").scrollWidth <= $("mode").clientWidth'),
      true,
    );
    await js('$("gear").click()');
    await sleep(250);
  }
  assert.deepEqual(failures, []);
  console.log(
    "PASS. English UI, packaged author, default Chat mode, mode switching, no capture.",
  );
}
check()
  .then(() => app.quit())
  .catch((e) => {
    console.error(e.message);
    app.exit(1);
  });
app.on("quit", () => fs.rmSync(tmp, { recursive: true, force: true }));
