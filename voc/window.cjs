// Explicit manual smoke test for macOS. Only a test-owned window is photographed.
// Loads the installed modules in a fresh Electron profile. No whole-screen capture.
// A click is allowed once per trial, only within this process's synthetic button.
const { app, BrowserWindow, systemPreferences, screen } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { randomInt } = require("node:crypto");
const assert = require("node:assert/strict");
const { setTimeout: sleep } = require("node:timers/promises");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "voc-window-"));
app.setPath("userData", tmp);
app.on("quit", () => fs.rmSync(tmp, { recursive: true, force: true }));
app.on("window-all-closed", () => {});
const root = path.join(
  os.homedir(),
  "Applications/VocDive.app/Contents/Resources/app.asar/app",
);
const load = (name) => require(path.join(root, name + ".js"));
const plan = load("plan"),
  { DeepSeek } = load("deepseek"),
  driver = load("native");
const { Guard } = load("controls/guard");
const { approve, patchMatches } = load("controls/review");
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
function target(step) {
  assert.equal(step.action, "click");
  assert(
    Math.abs(step.x - 500) < 130 && Math.abs(step.y - 550) < 115,
    "Outside test button",
  );
}
async function review(proposal) {
  target(proposal.step);
  const accepted = approve(proposal, (t) => t);
  for (let i = 0; i < 80; i++) {
    const win = BrowserWindow.getAllWindows().find(
      (w) =>
        w.webContents.getURL().endsWith("/controls/review.html") &&
        w.isVisible(),
    );
    if (!win) {
      await sleep(60);
      continue;
    }
    await sleep(240);
    const point = await win.webContents.executeJavaScript(
      '(()=>{const r=document.getElementById("allow").getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()',
    );
    for (const type of ["mouseDown", "mouseUp"])
      win.webContents.sendInputEvent({
        type,
        ...point,
        button: "left",
        clickCount: 1,
      });
    return accepted;
  }
  throw Error("Review not visible");
}
let key, voiceInput;
async function trial(modelId) {
  const code = randomInt(10000, 99999);
  const html = `<!doctype html><meta charset="utf-8"><style>body{background:#edf3fd;font:20px system-ui;text-align:center;color:#203451}button{position:absolute;left:30%;top:36%;width:40%;height:38%;border:0;border-radius:20px;background:#1260f6;color:white;font:600 38px system-ui}h3{margin-top:24px}small{position:absolute;bottom:20px;left:0;right:0}</style><h3>VocDive · 独立点击测试</h3><button>开始</button><small>测试完成后自动关闭</small><script>window.hits=0;document.querySelector("button").onclick=e=>{if(e.isTrusted){hits++;e.target.style.background="#087753";e.target.textContent="${code}"}}</script>`;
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
  let shots = 0,
    actions = 0,
    calls = 0,
    reply,
    problem;
  const read = async () => {
    assert(!win.isDestroyed() && win.isVisible());
    const frame = await win.webContents.capturePage();
    return (
      "data:image/jpeg;base64," +
      frame.resize({ width: 600 }).toJPEG(90).toString("base64")
    );
  };
  const guard = new Guard({
    reviewAll: true,
    access: { close() {} },
    bounds: () => null,
    read,
    approve: review,
    patchMatches,
  });
  let heard, replySeconds;
  const client = new DeepSeek(
    key,
    {
      mode: "act",
      modelId,
      asrKey: voiceInput ? key : undefined,
      heard: (s) => (heard = s),
      status() {},
      error: (s) => (problem = s),
      done: (s) => (reply = s),
      frame: async () => {
        shots++;
        return guard.takeFrame() || read();
      },
      observe: (url) => guard.observe(url),
      act: async (steps) => {
        try {
          assert.equal(steps.length, 1);
          assert.equal(++actions, 1);
          const step = steps[0];
          target(step);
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
          assert(!buttonDown(0, 0) && !buttonDown(0, 1));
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
            driver.click(p, "left", 1);
            await sleep(150);
          } finally {
            const cur = screen.getCursorScreenPoint();
            if (cur.x === p.x && cur.y === p.y && !buttonDown(0, 0))
              driver.move(last);
          }
          assert.equal(
            await win.webContents.executeJavaScript("window.hits"),
            1,
          );
          const feedback = await guard.after(step, false);
          assert.equal(guard.unverified, false);
          return feedback;
        } catch (e) {
          problem = e.message;
          throw Error("Cancelled");
        }
      },
    },
    async (url, opts) => {
      assert.equal(url, plan.CHAT);
      assert(++calls <= 2);
      const msg = JSON.parse(opts.body).messages;
      if (calls === 2) assert.equal(msg.at(-2).role, "tool");
      assert.equal(opts.body.includes('"text":"' + code + '"'), false);
      return fetch(url, opts);
    },
  );
  try {
    await win.loadURL(
      "data:text/html;charset=utf-8," + encodeURIComponent(html),
    );
    app.focus({ steal: true });
    win.show();
    win.focus();
    await sleep(500);
    const start = Date.now();
    if (voiceInput) {
      await client.voiceReady();
      for (let i = 0; i + 640 <= voiceInput.length && !problem; i += 640) {
        client.audio(voiceInput.subarray(i, i + 640));
        await sleep(20);
      }
      for (let i = 0; i < 400 && !reply && !problem; i++) await sleep(100);
      if (!reply && !problem) throw Error("Voice test timed out");
      if (!problem) {
        const pcm = await plan.speak(reply, key, new AbortController().signal);
        assert(pcm.length > 8000 && pcm.some((x) => x > 10));
        replySeconds = pcm.length / 32000;
      }
    } else
      await client.ask(
        "请用 desktop 单击蓝色的开始按钮一次。然后读取变绿后的按钮上的五位数，只回答这个数字，不要再点击。",
      );
    if (problem) throw Error(problem);
    const hits = await win.webContents.executeJavaScript("window.hits");
    assert.equal(hits, 1);
    assert.equal(calls, 2);
    assert.equal(shots, 2);
    assert.equal(reply?.trim(), String(code));
    console.log(
      JSON.stringify({
        model: client.model,
        calls,
        shots,
        hits,
        expected: code,
        observed: reply,
        heard,
        replySeconds,
        ms: Date.now() - start,
        pass: true,
      }),
    );
  } finally {
    client.close();
    guard.reset();
    if (!win.isDestroyed()) win.destroy();
  }
}
app
  .whenReady()
  .then(async () => {
    assert(
      process.argv.includes("--test-window-click"),
      "Pass --test-window-click explicitly",
    );
    assert(
      systemPreferences.isTrustedAccessibilityClient(false),
      "Test runner needs Accessibility",
    );
    key = require("./test-key.cjs")();
    if (process.argv.includes("--speech")) {
      const pcm = await plan.speak(
        "请点击蓝色开始按钮一次并只回答变绿后显示的五位数字。",
        key,
        new AbortController().signal,
      );
      voiceInput = Buffer.concat([pcm, Buffer.alloc(64000)]);
    }
    for (const id of ["doubao", "deepseek"]) {
      try {
        await trial(id);
      } catch (e) {
        console.error(id, e.message.replaceAll(key, "***").slice(0, 160));
        process.exitCode = 1;
      }
    }
  })
  .catch((e) => {
    console.error(e.message.slice(0, 160));
    process.exitCode = 1;
  })
  .finally(() => {
    app.exit(process.exitCode || 0);
  });
