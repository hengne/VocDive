// macOS integration check. Requires existing Accessibility access for the
// test runner and an open Excel window. No input, credentials or screenshots.
const {
  app,
  BrowserWindow,
  systemPreferences,
  utilityProcess,
} = require("electron");
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const delay = require("node:timers/promises").setTimeout;
async function test() {
  await app.whenReady();
  assert(
    systemPreferences.isTrustedAccessibilityClient(false),
    "Test runner needs existing Accessibility access",
  );
  const pid = Number(
    execFileSync("/usr/bin/pgrep", ["-x", "Microsoft Excel"], {
      encoding: "utf8",
    }).trim(),
  );
  assert(Number.isInteger(pid) && pid > 0);
  const root = process.argv[2]
    ? path.resolve(process.argv[2], "Contents/Resources/app.asar/app")
    : path.resolve(__dirname, "../app");
  const { platformAccess } = require(path.join(root, "controls/platform"));
  const forks = [];
  const fork = utilityProcess.fork;
  utilityProcess.fork = (...args) => {
    const child = fork.apply(utilityProcess, args);
    forks.push(child);
    return child;
  };
  const w = new BrowserWindow({
    show: false,
    x: 12,
    y: 70,
    width: 240,
    height: 88,
    frame: false,
    alwaysOnTop: true,
    focusable: false,
  });
  await w.loadURL("data:text/html,<p>VocDive input test</p>");
  w.showInactive();
  await delay(350);
  const { x, y } = w.getBounds();
  const access = platformAccess();
  const state = () => access.run("windowState", { windowPid: pid });
  try {
    for (let j = 0; j < 5; j++) {
      assert((await state())?.count >= 1);
      assert.equal(forks.length, j + 1);
      const child = forks[j],
        id = child.pid;
      assert(id > 0 && id !== process.pid);
      for (let i = 0; i < 20; i++) {
        const result = await access.run("dockAt", {
          dockPoint: { x: x + 25 + i, y: y + 20 },
        });
        assert.equal(result, null);
      }
      assert((await state())?.count >= 1);
      assert.equal(
        forks.length,
        j + 1,
        "The helper restarted during hit testing",
      );
      assert.equal(child.pid, id);
      access.close();
    }
    console.log(
      "PASS. 100 queries over a floating window in five separate helpers. No unexpected restart.",
    );
  } finally {
    access.close();
    utilityProcess.fork = fork;
    w.destroy();
  }
}
test()
  .then(() => app.quit())
  .catch((e) => {
    console.error(e);
    app.exit(1);
  });
