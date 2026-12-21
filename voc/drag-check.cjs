// Opt-in local test. Uses macOS mouse input on the isolated bar only.
const {
  app,
  BrowserWindow,
  desktopCapturer,
  systemPreferences,
  screen,
  dialog,
} = require("electron");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const exec = require("node:util").promisify(
  require("node:child_process").execFile,
);
const root = process.argv[2]
  ? path.resolve(process.argv[2], "Contents/Resources/app.asar/app")
  : path.resolve(__dirname, "../app");
const { ArkConfig } = require(path.join(root, "ark-config"));
const version = require("../package.json").version;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "voc-drag-"));
app.setPath("userData", temp);
app.on("quit", () =>
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 4 }),
);
let unexpected = 0;
function deny() {
  unexpected++;
  throw Error("Device, network or credential access");
}
ArkConfig.prototype.hasKey = () => true;
ArkConfig.prototype.read =
  global.fetch =
  systemPreferences.askForMediaAccess =
  desktopCapturer.getSources =
  dialog.showMessageBox =
    deny;
systemPreferences.getMediaAccessStatus = () => "not-determined";
systemPreferences.isTrustedAccessibilityClient = () => false;
require(path.join(root, "main"));
async function check() {
  await app.whenReady();
  await wait(1200);
  const bar = BrowserWindow.getAllWindows().find((w) =>
    w.webContents.getURL().endsWith("/bar.html"),
  );
  const js = (code) => bar.webContents.executeJavaScript(code);
  const primary = screen.getPrimaryDisplay().workArea;
  const upper = screen.getAllDisplays().find((d) => d.bounds.y < 0)?.workArea;
  assert(upper, "A display above the primary one is required");
  console.log("Displays", primary, upper);
  const x = Math.round(primary.x + primary.width / 2) - 190;
  bar.setPosition(x, primary.y + 200);
  bar.show();
  bar.focus();
  await wait(300);
  assert.equal(await js('$("buildVersion").innerText'), version);
  const capture = async (name) =>
    fs.writeFileSync(
      path.join(__dirname, "drag-" + name + ".png"),
      (await bar.webContents.capturePage()).toPNG(),
    );
  await capture("bar");
  assert(
    await js('$("activeModel").scrollWidth <= $("activeModel").clientWidth'),
  );
  async function gesture(selector, to, move = true, offset = null) {
    const before = bar.getBounds();
    const [cx, cy] =
      offset ||
      (await js(
        `(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();if(!r.width||!r.height) throw Error("Missing handle");return [Math.floor(r.x+r.width/2),Math.floor(r.y+r.height/2)]})()`,
      ));
    const dest = to || before;
    await exec(
      path.join(__dirname, "drag-gesture"),
      [process.pid, before.x + cx, before.y + cy, dest.x + cx, dest.y + cy].map(
        String,
      ),
      { timeout: 5000 },
    );
    await wait(350);
    const end = bar.getBounds();
    console.log(selector, before.x, before.y, "=>", end.x, end.y);
    assert(!(await js('document.body.classList.contains("dragging")')));
    if (to && move !== null) {
      const wanted = move ? dest : before;
      assert(
        Math.abs(end.x - wanted.x) <= 1 && Math.abs(end.y - wanted.y) <= 1,
        JSON.stringify({ end, wanted }),
      );
    }
  }
  const top = { x: x - 100, y: upper.y + 160 };
  const bottom = { x: x + 50, y: primary.y + 90 };
  bar.blur();
  await wait(350);
  assert(!bar.isFocused(), "Test requires an inactive window");
  await gesture("#grip", { x: x + 120, y: primary.y + 250 });
  await gesture("#badge img", top);
  await gesture("#activeModel", bottom);
  await gesture("#buildVersion", top);
  await gesture("#prompt", { x: x + 30, y: top.y + 50 }, false);
  assert(await js('document.activeElement.id==="prompt"'));
  await gesture("#gear");
  assert(await js('!$("settings").hidden'));
  assert((await js('$("buildLocation").innerText')).includes(version));
  await capture("settings");
  await gesture("header strong", bottom);
  const initial = bar.getBounds();
  const resize = async (edge, dx, dy) => {
    const b = bar.getBounds();
    await gesture(
      '[data-edge="' + edge + '"]',
      { x: b.x + dx, y: b.y + dy },
      null,
    );
    const r = bar.getBounds();
    console.log("Resized", r);
    assert.equal(
      r.width,
      b.width + (edge.includes("e") ? dx : edge.includes("w") ? -dx : 0),
    );
    assert.equal(
      r.height,
      b.height + (edge.includes("s") ? dy : edge.includes("n") ? -dy : 0),
    );
    assert(
      await js(`["back","quitSettings","testArk","save"].every(id=>{
      const r=$(id).getBoundingClientRect();
      return r.top>=0 && r.bottom<=innerHeight && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.id===id;
    }) && $("settingsScroll").scrollWidth <= $("settingsScroll").clientWidth`),
    );
  };
  await resize("se", 100, -340);
  const small = bar.getBounds();
  const point = await js(
    `(()=>{const el=$("settingsScroll"),r=el.getBoundingClientRect();return [Math.floor(r.right-7),Math.floor(r.top+15)]})()`,
  );
  await gesture("scrollbar", { x: small.x, y: small.y + 300 }, false, point);
  assert.deepEqual(bar.getBounds(), small);
  assert(
    await js(
      `(()=>{const el=$("settingsScroll");return el.scrollTop>0 && el.scrollTop+el.clientHeight>=el.scrollHeight-1 && $("settingsNote").getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom})()`,
    ),
    "Scrollbar did not reach the last line",
  );
  await capture("scrolled");
  await gesture("header img", top);
  await gesture(".rightsLabel", bottom);
  await resize("e", -40, 0);
  await resize("nw", 20, 30);
  const saved = bar.getBounds();
  await gesture("#back");
  await gesture("#gear");
  assert.deepEqual(bar.getBounds(), saved);
  await resize("nw", -20, -30);
  await resize("se", -60, 340);
  assert.deepEqual(bar.getBounds(), initial);
  await gesture("#back");
  assert(await js('$("settings").hidden'));
  assert.equal(bar.getBounds().x, bottom.x + 60);
  await gesture("#collapse");
  await capture("mini");
  assert.equal(bar.getBounds().width, 218);
  await gesture("#badge img", top);
  await js("resizeBar()");
  await wait(200);
  assert.equal(bar.getBounds().x, top.x);
  await gesture("#collapse");
  assert.equal(bar.getBounds().width, 360);
  assert.equal(bar.getBounds().y, top.y);
  await gesture("#badge img", bottom);
  const before = bar.getBounds();
  await js('window.dispatchEvent(new Event("resize"));resizeBar()');
  await wait(220);
  assert.deepEqual(bar.getBounds(), before);
  assert.equal(unexpected, 0);
  console.log(
    "PASS. System mouse, upper and lower displays, command, settings and collapsed bar.",
  );
}
check()
  .then(() => app.quit())
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
