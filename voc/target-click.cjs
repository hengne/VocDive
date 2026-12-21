// Explicit manual smoke test for macOS. Only a test-owned window is photographed.
// Loads the installed modules in a fresh Electron profile. No whole-screen capture.
// A click is allowed once per trial, only within this process's synthetic button.
const { app, BrowserWindow, systemPreferences, screen } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const assert = require("node:assert/strict");
const { setTimeout: sleep } = require("node:timers/promises");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "voc-window-"));
app.setPath("userData", tmp);
app.on("quit", () => fs.rmSync(tmp, { recursive: true, force: true }));
app.on("window-all-closed", () => {});
const root = path.join(
  "/Applications/VocDive.app/Contents/Resources/app.asar/app",
);
const load = (name) => require(path.join(root, name + ".js"));
const driver = load("native");
const { Guard } = load("controls/guard");
const { patchMatches } = load("controls/frame-check");
const ffi = require("koffi");
const ax = ffi.load(
  "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
);
const buttonDown = ax.func("bool CGEventSourceButtonState(int,int)");
const run = require("node:util").promisify(
  require("node:child_process").execFile,
);
async function owns(p) {
  await run(
    path.join(__dirname, "test-owner"),
    [String(p.x), String(p.y), String(process.pid)],
    { timeout: 1400 },
  ).catch((e) => {
    throw Error("AX check " + e.code);
  });
  return true;
}
async function trial() {
  assert(process.argv.includes("--test-window-click"));
  assert(
    systemPreferences.isTrustedAccessibilityClient(false),
    "No runner Accessibility. Stop.",
  );
  const step = { action: "click", x: 330, y: 700 };
  const html = `<!doctype html><style>button{position:absolute;left:18%;top:51%;width:30%;height:38%;background:#158;color:white;border:0}body{font:22px system-ui;text-align:center}</style>VocDive · isolated pointer test<button>Test click</button><script>window.hits=0;document.querySelector("button").onclick=e=>{if(e.isTrusted){hits++;e.target.style.background="green";e.target.textContent="OK"}}</script>`;
  const win = new BrowserWindow({
    width: 600,
    height: 320,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    movable: false,
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const read = async () => {
    assert(!win.isDestroyed() && win.isVisible());
    const frame = await win.webContents.capturePage();
    return (
      "data:image/jpeg;base64," +
      frame.resize({ width: 600 }).toJPEG(90).toString("base64")
    );
  };
  const guard = new Guard({
    access: { close() {} },
    bounds: () => null,
    read,
    patchMatches,
    pointerOnly: true,
    confirmSensitive: () => assert.fail("Unexpected prompt"),
  });
  try {
    await win.loadURL(
      "data:text/html;charset=UTF-8," + encodeURIComponent(html),
    );
    win.show();
    app.focus({ steal: true });
    win.focus();
    await sleep(500);
    assert(win.isFocused());
    await guard.observe(await read(), false);
    const stillHere = () => assert(win.isVisible() && !win.isDestroyed());
    const before = await guard.before(step, stillHere);
    await guard.recheck(before, step);
    const b = win.getContentBounds();
    const x = Math.round((step.x * b.width) / 1000),
      y = Math.round((step.y * b.height) / 1000);
    assert.equal(
      await win.webContents.executeJavaScript(
        "document.elementFromPoint(" + x + "," + y + ").tagName",
      ),
      "BUTTON",
    );
    const p = { x: b.x + x, y: b.y + y };
    await owns(p);
    if (!win.isFocused()) {
      app.focus({ steal: true });
      win.focus();
      await sleep(150);
    }
    assert(
      win.isFocused() && win.isAlwaysOnTop() && (await owns(p)),
      "Focus or owner changed",
    );
    assert(!driver.inputHeld() && !buttonDown(0, 0) && !buttonDown(0, 1));
    const last = screen.getCursorScreenPoint();
    driver.move(p);
    try {
      await sleep(60);
      assert.deepEqual(screen.getCursorScreenPoint(), p);
      assert.deepEqual(win.getContentBounds(), b);
      assert(
        !buttonDown(0, 0) &&
          !buttonDown(0, 1) &&
          win.isFocused() &&
          (await owns(p)),
      );
      assert.deepEqual(screen.getCursorScreenPoint(), p);
      assert(win.isFocused() && win.isAlwaysOnTop());
      assert(!driver.inputHeld());
      driver.click(p, "left", 1);
      await sleep(150);
    } finally {
      const cur = screen.getCursorScreenPoint();
      if (cur.x === p.x && cur.y === p.y && !buttonDown(0, 0))
        driver.move(last);
    }
    assert.equal(await win.webContents.executeJavaScript("window.hits"), 1);
    const feedback = await guard.after(step, false);
    assert.equal(guard.unverified, false);
    console.log(
      "PASS installed modules / test window only. 33%,70% trusted click once.",
      feedback,
    );
  } finally {
    guard.reset();
    win.destroy();
  }
}
app
  .whenReady()
  .then(trial)
  .then(() => app.quit())
  .catch((e) => {
    console.error(e.message);
    app.exit(1);
  });
