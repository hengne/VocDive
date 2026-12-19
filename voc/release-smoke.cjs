// Offline UI checks against the packaged resources, with all device access blocked.
const {
  app,
  BrowserWindow,
  desktopCapturer,
  systemPreferences,
  dialog,
} = require("electron");
const fs = require("node:fs"),
  path = require("node:path");
const assert = require("node:assert/strict");
const { setTimeout: sleep } = require("node:timers/promises");
const root = path.resolve(
  process.argv[2] || "dist/mac-arm64/VocDive.app",
  "Contents/Resources/app.asar",
);
const [tmp, phase, second] = process.argv.slice(3);
assert(
  tmp &&
    path.basename(tmp).startsWith("vocdive-dmg-test-") &&
    ["save", "restart"].includes(phase) &&
    second,
  "Run node voc/check-package.cjs instead",
);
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
const { ArkConfig } = require(path.join(root, "app/ark-config.js"));
const { randomUUID } = require("node:crypto");
const vault = new ArkConfig(tmp, require("electron").safeStorage);
const originalDialog = dialog.showMessageBox;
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
  const waitFor = async (condition) => {
    for (let i = 0; i < 160; i++) {
      if (await js(condition)) return;
      await sleep(100);
    }
    throw Error(
      "UI timeout: " +
        condition +
        " / " +
        (await js('$("keyNote").textContent')),
    );
  };
  const saveKey = async (key) => {
    await js(
      '$("arkKey").value=' +
        JSON.stringify(key) +
        ';$("arkKey").dispatchEvent(new Event("input"));$("storeKey").click()',
    );
    await waitFor("!savingKey");
    assert.equal(await js('$("arkKey").value'), "");
  };
  if (phase === "save") {
    await waitFor('!$("settings").hidden');
    await snapshot("release-setup");
    assert.equal(await js('$("arkKey").type'), "password");
    assert(!vault.hasKey());
    const first = randomUUID();
    await saveKey(first);
    assert(vault.hasKey(), await js('$("keyNote").textContent'));
    assert.equal(await vault.read(), first);
    assert.equal(fs.statSync(vault.file).mode & 0o777, 0o600);
    assert(!fs.readFileSync(vault.file, "utf8").includes(first));
    assert(!JSON.stringify(await js('sky.invoke("settings")')).includes(first));
    await saveKey("invalid value");
    assert.equal(await vault.read(), first);
    await saveKey(second);
    assert.equal(await vault.read(), second);
    console.log(
      "PASS. Saved and replaced the test key. Restarting in the same isolated profile.",
    );
    return;
  }
  assert.equal(await js("prefs.onboarded"), true);
  assert.equal(await vault.read(), second);
  console.log("PASS. Decrypted the saved test key after process restart.");

  await waitFor('$("settings").hidden');
  await snapshot("release-bar");
  let authenticated = false;
  global.fetch = async (url, opts) => {
    assert.equal(url, require(path.join(root, "app/plan.js")).CHAT);
    authenticated = opts.headers.Authorization === "Bearer " + second;
    return Response.json({
      choices: [
        { message: { role: "assistant", content: "Offline test passed" } },
      ],
    });
  };
  await js('$("prompt").value="Offline request";$("command").requestSubmit()');
  await waitFor('!busy && $("feed").innerText.includes("Offline test passed")');
  assert(authenticated);
  global.fetch = deny;
  await js('$("command").requestSubmit(); $("gear").click()');
  await snapshot("release-settings");
  assert.equal(await js('$("settings").hidden'), false);
  assert.equal(
    await js('$("settings").scrollWidth > $("settings").clientWidth'),
    false,
  );
  assert.equal(await js("voice || busy"), false);
  assert(
    await js('$("settings").scrollHeight <= $("settings").clientHeight+1'),
    "Settings overflow",
  );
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
  dialog.showMessageBox = async (_, options) => {
    assert.equal(options.buttons[1], "Remove key");
    return { response: 0 };
  };
  await js('$("removeKey").click()');
  await waitFor("!savingKey");
  assert.equal(await vault.read(), second);
  dialog.showMessageBox = async () => ({ response: 1 });
  await js('$("removeKey").click()');
  await waitFor("!savingKey && !prefs.onboarded");
  assert(!vault.hasKey());
  assert.equal(await js('$("arkKey").value'), "");
  dialog.showMessageBox = originalDialog;
  assert.deepEqual(failures, []);
  console.log(
    "PASS. English UI, packaged author, encrypted key lifecycle, mode switching, no capture.",
  );
}
check()
  .then(() => app.quit())
  .catch((e) => {
    console.error(e.message);
    app.exit(1);
  });
