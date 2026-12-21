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
    ["save", "quit", "shortcut", "restart"].includes(phase) &&
    second,
  "Run node voc/check-package.cjs instead",
);
app.setPath("userData", tmp);
const failures = [];
let canSee = true;
systemPreferences.getMediaAccessStatus = (kind) =>
  kind === "screen" && !canSee ? "denied" : "granted";
systemPreferences.isTrustedAccessibilityClient = () => canSee;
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
  assert.equal(await js("prefs.mode"), "act");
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
  async function testQuit(action) {
    assert.deepEqual(failures, []);
    app.once("before-quit", () =>
      console.log("PASS. Quit requested via " + phase),
    );
    action();
    await sleep(2400);
    throw Error("Application did not quit");
  }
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
    const { Profiles } = require(path.join(root, "app/model-profiles.js"));
    const db = new Profiles(tmp, require("electron").safeStorage);
    const template = JSON.parse(fs.readFileSync(db.reveal(), "utf8"));
    const extra = {
      ...template.profiles[0],
      id: "external",
      name: "Sample",
      keyRef: "separate",
      url: "https://example.org/chat/completions",
      model: "test-model",
      params: { temperature: 0.1 },
    };
    const otherKey = randomUUID();
    template.profiles.push(extra);
    fs.writeFileSync(db.file, JSON.stringify(template));
    await js('$("reloadProfiles").click()');
    await waitFor("prefs.profiles.length===5");
    await js(
      '$("keyModel").value="external";$("keyModel").dispatchEvent(new Event("change"))',
    );
    assert.match(await js('$("keyTarget").textContent'), /example.org/);
    await saveKey(otherKey);
    db.reload();
    const custom = db.vault(db.get("external"));
    assert.equal(await custom.read(), otherKey);
    assert.equal(await vault.read(), first);
    assert(
      !JSON.stringify(await js('sky.invoke("settings")')).includes(otherKey),
    );
    assert(!fs.readFileSync(db.file, "utf8").includes(otherKey));
    fs.writeFileSync(db.file, "{}");
    await js('$("reloadProfiles").click()');
    await waitFor('$("keyNote").classList.contains("error")');
    assert.equal(await js("prefs.profiles.length"), 5);
    template.profiles.pop();
    fs.writeFileSync(db.file, JSON.stringify(template));
    await js('$("reloadProfiles").click()');
    await waitFor("prefs.profiles.length===4");
    console.log(
      "PASS. Custom profile reload, independent key, invalid edit and recovery.",
    );
    await saveKey("invalid value");
    assert.equal(await vault.read(), first);
    await saveKey(second);
    assert.equal(await vault.read(), second);
    console.log(
      "PASS. Saved and replaced the test key. Restarting in the same isolated profile.",
    );
    return testQuit(() => js('$("quitSettings").click()'));
  }
  assert.equal(await js("prefs.onboarded"), true);
  assert.equal(await vault.read(), second);
  console.log("PASS. Decrypted the saved test key after process restart.");

  await waitFor('$("settings").hidden');
  await snapshot("release-bar");
  assert.equal(await js('!!$("feed") || !!$("modes") || voice || busy'), false);
  assert(await js('$("quit").offsetWidth > 0'));
  if (phase === "shortcut")
    return testQuit(() =>
      win.webContents.sendInputEvent({
        type: "keyDown",
        keyCode: "q",
        modifiers: ["meta"],
      }),
    );
  await js('$("collapse").click()');
  await snapshot("release-mini");
  assert(
    await js(
      'document.body.classList.contains("collapsed") && $("quit").getBoundingClientRect().right<=innerWidth && $("quit").offsetWidth>0 && $("dot").offsetWidth>0',
    ),
  );

  if (phase === "restart") {
    canSee = false;
    await js('$("collapse").click()');
    await sleep(300);
    await js('$("prompt").value="Blocked task";$("command").requestSubmit()');
    await waitFor('!$("settings").hidden && !busy');
    await snapshot("release-permissions");
    assert(
      await js(
        '$("screen").classList.contains("required") && $("input").classList.contains("required") && $("settingsNote").innerText.includes("Screen Recording")',
      ),
    );
    assert(
      await js('$("testArk").offsetWidth>0 && $("quitSettings").offsetWidth>0'),
    );
    assert.deepEqual(failures, []);
    canSee = true;
    await js('$("back").click()');
    await sleep(350);
    await js('$("collapse").click()');
    await sleep(250);
  }
  const { DeepSeek } = require(path.join(root, "app/deepseek.js"));
  const plan = require(path.join(root, "app/plan.js"));
  const capture = DeepSeek.prototype.capture;
  let client,
    requests = 0,
    replies = 0;
  DeepSeek.prototype.capture = async function (turn) {
    client = this;
    this.frame = async () =>
      "data:image/jpeg;base64," +
      fs
        .readFileSync(path.join(__dirname, "../assets/fixture.jpg"))
        .toString("base64");
    return capture.call(this, turn);
  };
  if (phase === "quit") {
    global.fetch = async (_, opts) =>
      new Promise((_, reject) =>
        opts.signal.addEventListener("abort", () => reject(Error("Cancelled"))),
      );
    await js(
      '$("prompt").value="Test quit during work";$("command").requestSubmit()',
    );
    await waitFor('busy && !$("stop").hidden');
    await snapshot("release-working");
    assert(
      await js(
        '$("quit").getBoundingClientRect().right<=innerWidth && $("stop").offsetWidth>0 && $("quit").offsetWidth>0',
      ),
    );
    return testQuit(() => js('$("quit").click()'));
  }
  await js('$("collapse").click()');
  global.fetch = async (url, opts) => {
    assert.equal(url, plan.CHAT);
    assert.equal(opts.headers.Authorization, "Bearer " + second);
    const body = JSON.parse(opts.body);
    assert(
      body.tools.length &&
        body.messages.at(-1).content.some((p) => p.type === "image_url"),
    );
    requests++;
    if (requests === 3) await sleep(350);
    return Response.json({
      choices: [{ message: { role: "assistant", content: "Offline answer" } }],
    });
  };
  plan.speak = async (text, key) => {
    assert.equal(key, second);
    assert.equal(text, "Offline answer");
    replies++;
    return Buffer.alloc(3200);
  };
  await js(
    'window.said=0;playVoice=async()=>{window.said++;silence();sky.send("speechEnded")};void 0',
  );
  await js('$("prompt").value="Offline request";$("command").requestSubmit()');
  await waitFor("!busy && window.said===1");
  client.spokenText("Private voice input");
  await waitFor("!busy && window.said===2");
  assert.equal(requests, 2);
  assert.equal(replies, 2);
  assert.doesNotMatch(
    await js("document.body.innerText"),
    /Private voice|Offline/,
  );
  await js('$("gear").click()');
  await waitFor('!$("settings").hidden');
  await snapshot("release-settings");
  assert(await js('$("speak").checked && $("quitSettings").offsetWidth>0'));
  assert(
    await js(
      '$("settings").scrollWidth <= $("settings").clientWidth && $("settings").scrollHeight <= $("settings").clientHeight+1',
    ),
  );
  assert.equal(await js("voice || busy"), false);
  await js(
    '$("planModel").value="doubao";$("speak").checked=false;$("save").click()',
  );
  await waitFor(
    '$("settings").hidden && prefs.modelId==="doubao" && prefs.mode==="act"',
  );
  await sleep(250);
  await js('$("prompt").value="Offline muted";$("command").requestSubmit()');
  await waitFor("busy");
  await waitFor("!busy");
  assert.equal(requests, 3);
  assert.equal(replies, 2);
  assert.doesNotMatch(
    await js("document.body.innerText"),
    /Private voice|Offline/,
  );
  global.fetch = deny;
  await js('$("gear").click()');
  await waitFor('!$("settings").hidden');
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
    "PASS. English UI, packaged author, encrypted key lifecycle, desktop control, hidden speech, model selection, no capture.",
  );
}
check()
  .then(() => app.quit())
  .catch((e) => {
    console.error(e.stack);
    app.exit(1);
  });
