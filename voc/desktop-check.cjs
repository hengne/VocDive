// Manual macOS integration test. Clicks the Finder and Microsoft Edge Dock
// icons. Optional --screens reads the desktop in memory with fetch stubbed.
// --apps also focuses Outlook and Excel. --tools simulates model actions.
// Never saves, transmits or prints the desktop. No real key or microphone.
const {
  app,
  BrowserWindow,
  screen,
  systemPreferences,
  nativeImage,
  desktopCapturer,
} = require("electron");
const assert = require("node:assert/strict"),
  path = require("node:path"),
  os = require("node:os"),
  fs = require("node:fs");
const { setTimeout: wait } = require("node:timers/promises");
const { execFileSync } = require("node:child_process");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "voc-desktop-"));
app.setPath("userData", tmp);
app.on("quit", () =>
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 4 }),
);
fs.writeFileSync(
  path.join(tmp, "preferences.json"),
  JSON.stringify({ speaker: false }),
);
const base = path.resolve(
  "dist/mac-arm64/VocDive.app/Contents/Resources/app.asar/app",
);
const load = (name) => require(path.join(base, name + ".js"));
const { ArkConfig } = load("ark-config");
ArkConfig.prototype.hasKey = () => true;
let keyReads = 0;
ArkConfig.prototype.read = async () => {
  keyReads++;
  return "offline";
};
const { layout } = load("controls/desktop");
const reviewCount = () =>
  JSON.parse(fs.readFileSync(path.join(tmp, "control-counts.json"), "utf8"))
    .reviews ?? 0;
const driver = load("native");
const deny = () => {
  throw Error("Unexpected action");
};
const click = driver.click;
let clicks = 0,
  shots = 0,
  permitClick = false;
driver.click = (p, b, n) => {
  assert(permitClick);
  assert.equal(b, "left");
  assert.equal(n, 1);
  permitClick = false;
  clicks++;
  click(p, b, n);
};
driver.type = driver.scroll = driver.press = deny;
const get = desktopCapturer.getSources.bind(desktopCapturer);
let captureAllowed = false;
desktopCapturer.getSources = (opts) => {
  assert(captureAllowed);
  return get(opts);
};
let request = deny;
global.fetch = (...args) => request(...args);
function front() {
  const ls = (...args) =>
    execFileSync("/usr/bin/lsappinfo", args, { encoding: "utf8" }).trim();
  return ls("info", "-only", "bundleID", ls("front")).match(
    /bundleID="(.*?)"/,
  )?.[1];
}
load("main");
async function run() {
  await app.whenReady();
  await wait(1150);
  assert(
    systemPreferences.isTrustedAccessibilityClient(false),
    "Runner has no Accessibility permission",
  );
  const bar = BrowserWindow.getAllWindows().find((w) =>
    w.webContents.getURL().endsWith("/bar.html"),
  );
  const js = (code) => bar.webContents.executeJavaScript(code);
  const command = async (text) => {
    await js(
      '$("prompt").value=' +
        JSON.stringify(text) +
        ';$("command").requestSubmit()',
    );
    await wait(350);
    for (let i = 0; i < 130; i++) {
      const state = await js(
        '({busy,notice:$("notice").innerText,live:displays.size})',
      );
      if (state.notice) throw Error(state.notice.slice(0, 100));
      if (!state.busy && !state.live) {
        assert.equal(reviewCount(), 0);
        return;
      }
      await wait(100);
    }
    throw Error("Command timed out");
  };
  app.focus({ steal: true });
  bar.show();
  bar.focus();
  await wait(600);
  for (const [cmd, id] of [
    ["切换到 Edge 浏览器", "com.microsoft.edgemac"],
    ["切换到访达", "com.apple.finder"],
    ["切换到 Edge 浏览器", "com.microsoft.edgemac"],
  ]) {
    assert.notEqual(front(), id);
    const count = clicks;
    permitClick = true;
    await command(cmd);
    assert.equal(front(), id);
    assert.equal(clicks, count + 1, "Expected a real Dock click");
    console.log(
      "PASS",
      id,
      "clicks",
      clicks,
      "reviews",
      reviewCount(),
      "screenshots",
      shots,
    );
  }
  if (process.argv.includes("--apps")) {
    for (const [cmd, id] of [
      ["帮我切到 Outlook 窗口。", "com.microsoft.Outlook"],
      ["请切换到 Excel。", "com.microsoft.Excel"],
      ["切换到 Edge 浏览器", "com.microsoft.edgemac"],
    ]) {
      const count = clicks;
      permitClick = true;
      await command(cmd);
      permitClick = false;
      assert.equal(front(), id);
      assert.equal(keyReads, 0);
      console.log(
        "PASS",
        id,
        "Dock clicks",
        clicks - count,
        "reviews",
        reviewCount(),
        "Keychain reads",
        keyReads,
        "screenshots",
        shots,
      );
    }
  }
  if (!process.argv.includes("--screens")) return;
  assert.equal(systemPreferences.getMediaAccessStatus("screen"), "granted");
  const targets = screen.getAllDisplays();
  assert.equal(targets.length, 2, "Test needs two extended displays");
  const primary = screen.getPrimaryDisplay();
  const markers = targets.map((d, i) => {
    const x = d.bounds.x + 220,
      y = d.bounds.y + 190;
    const w = new BrowserWindow({
      x,
      y,
      width: 128,
      height: 128,
      frame: false,
      focusable: false,
      backgroundColor: i ? "#0000ff" : "#ff0000",
      alwaysOnTop: true,
      show: false,
    });
    w.showInactive();
    return w;
  });
  await wait(600);
  let all = false,
    proposal;
  request = async (url, opts) => {
    assert.equal(url, load("plan").CHAT);
    const data = JSON.parse(opts.body)
      .messages.at(-1)
      .content.find((x) => x.type === "image_url").image_url.url;
    const image = nativeImage.createFromDataURL(data);
    const { width, height } = image.getSize();
    const bytes = image.toBitmap();
    const { bounds } = layout(all ? targets : [primary]);
    assert(Math.abs(width / height - bounds.width / bounds.height) < 0.004);
    for (const [i, d] of targets.entries()) {
      if (!all && d.id !== primary.id) continue;
      const b = markers[i].getBounds();
      const x = Math.round(((b.x + 64 - bounds.x) * width) / bounds.width);
      const y = Math.round(((b.y + 64 - bounds.y) * height) / bounds.height);
      const j = (y * width + x) * 4;
      assert(
        bytes[j + (i ? 0 : 2)] > 180 &&
          bytes[j + 1] < 60 &&
          bytes[j + (i ? 2 : 0)] < 60,
        "Unexpected marker",
      );
    }
    shots++;
    console.log(
      "PASS",
      all ? "both displays" : "primary only",
      width,
      height,
      "verified local color markers",
    );
    if (proposal) {
      const step = proposal;
      proposal = null;
      return Response.json({
        choices: [
          {
            message: {
              role: "assistant",
              tool_calls: [
                {
                  id: "switch",
                  type: "function",
                  function: {
                    name: "desktop",
                    arguments: JSON.stringify({ steps: [step] }),
                  },
                },
              ],
            },
          },
        ],
      });
    }
    return Response.json({
      choices: [{ message: { role: "assistant", content: "Done" } }],
    });
  };
  captureAllowed = true;
  await command("Check test markers");
  assert.equal(shots, 1);
  await js('$("gear").click()');
  await wait(300);
  assert.equal(await js('$("allDisplays").checked'), false);
  await js('$("allDisplays").click();$("save").click()');
  await wait(450);
  assert(await js("prefs.allDisplays"));
  all = true;
  await command("Check test markers");
  assert.equal(shots, 2);
  assert.equal(await js("displays.size"), 0);
  if (process.argv.includes("--tools")) {
    const access = load("controls/platform").platformAccess();
    const commandStep = async (step, expected) => {
      permitClick = true;
      proposal = step;
      await command("Check the requested switch");
      permitClick = false;
      assert(!proposal);
      assert.equal(front(), expected);
      assert.equal(reviewCount(), 0);
      console.log(
        "PASS simulated proposal",
        step.action,
        expected,
        "zero reviews",
      );
    };
    try {
      await commandStep(
        { action: "open", text: "Outlook" },
        "com.microsoft.Outlook",
      );
      const box = await access.run("dock", {
        dockPath: "/Applications/Microsoft Edge.app",
      });
      assert(box);
      const { bounds: b } = layout(targets);
      const x = Math.round(((box.x + box.width / 2 - b.x) * 1000) / b.width);
      const y = Math.round(((box.y + box.height / 2 - b.y) * 1000) / b.height);
      await commandStep({ action: "click", x, y }, "com.microsoft.edgemac");
    } finally {
      access.close();
    }
  }
  console.log("PASS closed all display tracks, no network calls");
}
run()
  .then(() => app.quit())
  .catch((e) => {
    console.error(e.message.slice(0, 150), e.stack.split("\n")[1]);
    app.exit(1);
  });
