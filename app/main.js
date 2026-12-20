const {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,

  ipcMain,
  screen,
  desktopCapturer,
  session,
  safeStorage,
  systemPreferences,

  clipboard,
  ClipboardItem,
  nativeImage,
  shell,
  Menu,
  Tray,
} = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { execFile, execFileSync } = require("node:child_process");
const plist = require("plist");
const { promisify } = require("node:util");
const { setTimeout: delay } = require("node:timers/promises");
const {
  LocalCommands,
  folders,
  programs,
  validate,
  launchRequest,
  requestedApp,
  appTarget,
  browserShortcut,
} = require("./commands");
const { resolveApplication, canSwitch } = require("./mac-apps");
const { DeepSeek } = require("./deepseek");
const plan = require("./plan");
const { ArkConfig } = require("./ark-config");
let credentials,
  editingKey = false;
const { permissions, requestMicrophone } = require("./permissions");
const { compact, BarBounds } = require("./bar-bounds");
const { Visibility, watchActiveWindow } = require("./visibility");
const { Guard, needsReview } = require("./controls/guard");
const {
  layout: desktopLayout,
  pointFor,
  contains,
  dockSwitch,
} = require("./controls/desktop");
const { platformAccess } = require("./controls/platform");
const {
  approve,
  patchMatches,
  reviewing,
  reviewCount,
} = require("./controls/review");
const {
  pointerMode,
  movedDuringAction,
  watchMovement,
  alignWindowsPointer,
} = require("./input-guard");
const { translate } = require("./i18n");
const locale = "en";
const tr = (text, values) => translate(locale, text, values);
let visibility;
const mode = "act";
let modelId = "deepseek",
  speaker = true,
  synthesis;

function quiet() {
  synthesis?.abort();
  synthesis = null;
  speaking = false;
  if (!voice && !busy) globalShortcut.unregister("Escape");
  updateIndicator();
  ui("quiet");
}
async function readAnswer(message) {
  quiet();
  if (!message || message === "Action cancelled") return;
  if (!speaker) return;
  const token = (synthesis = new AbortController());
  speaking = true;
  updateIndicator();
  watchEscape();
  ui("speaking");
  try {
    const pcm = await plan.speak(message, live.key, token.signal);
    if (!token.signal.aborted) ui("pcm", pcm);
  } catch {
    if (!token.signal.aborted) {
      quiet();
      status("Speech failed. Check your plan quota or reply length.");
    }
  }
}
const shortcuts = new LocalCommands();
const linux = process.platform === "linux";
const driver = linux ? require("./linux").linux() : require("./native");
// Keep overlay bounds and input transparency under XWayland. Hyprland handles
// actual input and capture, including native Wayland clients.
if (driver.hypr) app.commandLine.appendSwitch("ozone-platform", "x11");
const mac = process.platform === "darwin";
let bar,
  overlay,
  tray,
  live,
  voice = false,
  busy = false,
  epoch = 0,
  previous,
  escapeTime = 0,
  escapeTimer,
  idleTimer,
  clearMarks,
  stopActiveWatch;
let config = {},
  configPath,
  shortcut;
let speaking = false;
function updateIndicator() {
  if (!tray || tray.isDestroyed()) return;
  const state = speaking
    ? "Speaking"
    : busy
      ? "Working"
      : voice
        ? "Listening"
        : "Ready";
  const title = "VocDive" + (state === "Ready" ? "" : " · " + state);
  tray.setToolTip(title);
  if (mac) tray.setTitle(title);
}
const ui = (name, data) => {
  if (name === "busy") updateIndicator();
  if (bar && !bar.isDestroyed()) bar.webContents.send("ui", name, data);
};
const status = (text) => ui("status", text);
const primary = () => screen.getPrimaryDisplay();

const view = () =>
  desktopLayout(
    mac && config.allDisplays ? screen.getAllDisplays() : [primary()],
  );
let selectedDisplay = null,
  geometry;
ipcMain.handle("selectDisplay", (event, id) => {
  if (
    !mac ||
    !busy ||
    !live ||
    event.sender !== bar?.webContents ||
    event.senderFrame !== bar.webContents.mainFrame ||
    !view().tiles.some((t) => t.id === id)
  )
    throw Error("Display unavailable.");
  selectedDisplay = id;
});
const guard = new Guard({
  resolveSwitch: mac ? verifiedSwitch : null,
  pointerOnly: mac,
  trusted: false,
  reviewAll: false,
  access: platformAccess(),
  bounds: () => {
    if (
      driver.hypr ||
      (mac && !systemPreferences.isTrustedAccessibilityClient(false))
    )
      return null;
    const display = primary();
    if (mac) return view().bounds;
    if (linux && display.scaleFactor !== 1) return null;
    return linux
      ? display.bounds
      : screen.dipToScreenRect(null, display.bounds);
  },
  showLabel: mark,
  read: () => media("frame"),
  approve: (proposal) => approve(proposal, tr),
  patchMatches,
});
const permissionState = () =>
  permissions(process.platform, systemPreferences, driver.hypr);
function settings() {
  return {
    mode,
    speaker,
    modelId,
    allDisplays: config.allDisplays === true,
    model: plan.models[modelId],
    shortcut,
    permissions: permissionState(),
    onboarded: credentials.hasKey(),
  };
}
let quitting = false;
function quitVocDive() {
  if (quitting) return;
  quitting = true;
  stop();
  app.quit();
}
function openPreferences() {
  show();
  ui("open-settings");
}
function controlsMenu() {
  return [
    { label: "Show VocDive", click: show },
    { label: "Settings…", click: openPreferences },
    { label: "Stop and mute microphone", click: () => stop() },
    {
      label: "Hide and stop",
      click: () => {
        stop();
        bar.hide();
      },
    },
  ];
}
function buildTrayMenu() {
  return Menu.buildFromTemplate([
    ...controlsMenu(),
    { type: "separator" },
    { label: "Quit VocDive", click: quitVocDive },
  ]);
}
function installMenus() {
  if (!mac) return;
  app.setActivationPolicy("regular");
  app.dock?.show();
  app.dock?.setMenu(Menu.buildFromTemplate(controlsMenu()));
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: "VocDive",
        submenu: [
          { label: "About VocDive", click: () => app.showAboutPanel() },
          { type: "separator" },
          ...controlsMenu(),
          { type: "separator" },
          {
            label: "Quit VocDive",
            accelerator: "Command+Q",
            click: quitVocDive,
          },
        ],
      },
      { role: "editMenu" },
    ]),
  );
}
ipcMain.on("quit", (event) => {
  if (
    bar &&
    !bar.isDestroyed() &&
    event.sender === bar.webContents &&
    event.senderFrame === bar.webContents.mainFrame
  )
    quitVocDive();
});
ipcMain.on("speechEnded", (event) => {
  if (event.sender !== bar?.webContents) return;
  speaking = false;
  if (!voice && !busy) globalShortcut.unregister("Escape");
  updateIndicator();
});
ipcMain.handle("settings", settings);
ipcMain.handle("arkKey", async (event, action, value) => {
  if (
    !bar ||
    bar.isDestroyed() ||
    event.sender !== bar.webContents ||
    event.senderFrame !== bar.webContents.mainFrame ||
    !showingSettings ||
    editingKey ||
    !["save", "remove"].includes(action)
  )
    return { error: "Open Settings and try again." };
  editingKey = true;
  try {
    if (action === "remove") {
      const decision = await dialog.showMessageBox(bar, {
        type: "question",
        buttons: ["Cancel", "Remove key"],
        defaultId: 0,
        cancelId: 0,
        message: "Remove the saved API key from this Mac?",
        detail:
          "This ends the current session. Your key stays active in your Ark account.",
      });
      if (decision.response !== 1) return { cancelled: true };
    }
    stop();
    if (action === "remove") credentials.remove();
    else await credentials.save(value);
    return { settings: settings() };
  } catch (error) {
    return { error: error.message };
  } finally {
    editingKey = false;
  }
});
ipcMain.handle("options", (event, opts) => {
  if (
    event.sender !== bar.webContents ||
    opts?.mode !== mode ||
    typeof opts.speaker !== "boolean"
  )
    throw Error("Invalid settings.");
  plan.selectModel(opts.mode, opts.modelId);
  stop();

  modelId = opts.modelId;
  speaker = opts.speaker;
  config.allDisplays = mac && opts.allDisplays === true;
  geometry = JSON.stringify(view());
  savePreferences();
  return settings();
});
let arkCheck;
ipcMain.handle("testArk", async (event, id) => {
  if (
    event.sender !== bar.webContents ||
    event.senderFrame !== bar.webContents.mainFrame ||
    !showingSettings ||
    editingKey ||
    busy ||
    voice ||
    arkCheck ||
    !["deepseek", "doubao"].includes(id)
  )
    return "Close the current task and try again.";
  const controller = (arkCheck = new AbortController());
  try {
    const key = await credentials.read();
    if (controller.signal.aborted) return "Test stopped.";
    return await require("./ark-check").checkArk(
      key,
      id,
      AbortSignal.any([controller.signal, AbortSignal.timeout(45000)]),
    );
  } catch {
    return "Cannot read the saved key. Check Keychain access.";
  } finally {
    if (arkCheck === controller) arkCheck = null;
  }
});
const openMicrophone = () =>
  shell.openExternal(
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone",
  );
ipcMain.handle("permissions", async (_, action) => {
  if (action === "input" && mac) {
    systemPreferences.isTrustedAccessibilityClient(true);
    if (!systemPreferences.isTrustedAccessibilityClient(false))
      shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
      );
  }
  if (action === "screen" && mac) {
    // Request the native permission from VocDive itself. Do not read pixels.
    if (permissionState().screen !== "ready") {
      try {
        await desktopCapturer.getSources({
          types: ["screen"],
          thumbnailSize: { width: 0, height: 0 },
        });
      } catch {}
    }
    if (permissionState().screen !== "ready")
      shell.openExternal(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture",
      );
  }
  if (action === "mic" && mac)
    await requestMicrophone(systemPreferences, openMicrophone);
  if (action === "mic" && process.platform === "win32")
    shell.openExternal("ms-settings:privacy-microphone");
  if (action === "help" && linux)
    shell.openExternal(
      "https://github.com/saadkamal/opensky/blob/main/docs/linux.md",
    );
  return permissionState();
});
const layout = new BarBounds();
let showingSettings = false;
function position(height) {
  if (!bar || bar.isDestroyed()) return;
  if (collapsed) {
    placeCollapsed(height);
    return;
  }
  // First placement is centered; afterwards remember wherever the user
  // dragged the bar so resizes keep it there instead of snapping back.
  const current = positioned ? bar.getBounds() : null;
  positioned = true;
  bar.setBounds(
    layout.place(primary().workArea, current, height, showingSettings),
  );
}
function placeCollapsed(height) {
  const b = bar.getBounds();
  const area = screen.getDisplayMatching(b).workArea;
  const width = 218;
  const h = Math.max(44, Math.ceil(height));
  bar.setBounds({
    x: area.x + area.width - width - 10,
    y: Math.max(area.y + 8, Math.min(b.y, area.y + area.height - h - 8)),
    width,
    height: h,
  });
}
function setCollapsed(on) {
  if (!bar || bar.isDestroyed() || collapsed === on) return;
  const b = bar.getBounds();
  if (on) {
    expandedBounds = b;
    collapsed = true;
    placeCollapsed(56);
  } else {
    collapsed = false;
    const restore = expandedBounds;
    expandedBounds = null;
    if (restore) {
      bar.setBounds(restore);
      position(restore.height);
    } else position(b.height);
  }
  ui("collapsed", collapsed);
}
function setBarOpacity(value) {
  const next = Math.max(0.35, Math.min(1, Number(value) || 1));
  if (!bar || bar.isDestroyed()) return;
  barOpacityValue = next;
  try {
    bar.setOpacity(next);
  } catch {}
  savePreferences();
}
function savePreferences() {
  config = {
    modelId,
    speaker,
    allDisplays: config.allDisplays === true,
    barOpacity: barOpacityValue,
  };
  try {
    fs.writeFileSync(configPath, JSON.stringify(config), { mode: 0o600 });
  } catch {}
}
function show() {
  if (!bar || bar.isDestroyed()) return;
  if (visibility) visibility.parked = false;
  if (collapsed) setCollapsed(false);
  if (!bar.isFocused()) previous = driver.active?.();
  bar.show();
  bar.focus();
  ui("focus");
}
async function release() {
  if (!bar || bar.isDestroyed() || !bar.isFocused()) return;
  if (driver.hypr) {
    await driver.release();
    return;
  }
  if (linux) {
    bar.hide();
    bar.showInactive();
    return;
  }
  bar.blur();
  if (previous) driver.focus?.(previous);
}
function watchEscape() {
  if (!globalShortcut.isRegistered("Escape"))
    globalShortcut.register("Escape", () => {
      const now = Date.now();
      if (now - escapeTime < 1000) {
        stop();
        bar.hide();
      } else {
        stop();
        watchEscape();
        clearTimeout(escapeTimer);
        escapeTimer = setTimeout(() => {
          if (!busy && !voice) globalShortcut.unregister("Escape");
        }, 1050);
        status("Paused · Esc again to hide");
      }
      escapeTime = now;
    });
}
function cancel() {
  selectedDisplay = null;
  quiet();
  guard.reset();
  disarm();
  epoch++;
  ui("cancel");
  if (overlay && !overlay.isDestroyed()) {
    overlay.hide();
    overlay.webContents.send("clear");
  }
}
function stop(message = "") {
  arkCheck?.abort();
  shortcuts.reset();
  lastCommand = "";
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  cancel();
  live?.close();
  live = null;
  voice = busy = false;
  visibility?.restore();
  updateIndicator();
  globalShortcut.unregister("Escape");
  ui("reset");
  status(message);
}
function finish(message) {
  const unverified = guard.unverified;
  if (unverified) {
    message = tr("No visible change. Check the result before continuing.");
    notifyStuck("nochange");
  }
  guard.reset();
  visibility?.restore();
  disarm();
  busy = false;
  status(message === "Action cancelled" ? message : "");
  ui("busy", false);
  readAnswer(message);
  ui("releaseDisplays");
  if (!voice) {
    if (!speaking) globalShortcut.unregister("Escape");
    ui("release");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      live?.close();
      live = null;
    }, 90000);
  }
}
// Only monitor physical input while a model is deciding what to do.
const cursor = () =>
  driver.hypr ? driver.cursor() : screen.getCursorScreenPoint();
let monitor;
function disarm() {
  clearInterval(monitor);
  monitor = null;
}
function arm() {
  // Spoken requests are the final authority in this personal build: pointer
  // jitter, stray keys or the floating bar having focus must never pause or
  // cancel a voice command. Only a new spoken turn, Esc, or Stop interrupts.
  disarm();
}
let requestId = 0;
const requests = new Map();
ipcMain.on("result", (_, id, value, error) => requests.get(id)?.(value, error));
async function media(kind, arg) {
  if (driver.hypr && kind !== "record") {
    const output = await driver.monitor();
    let img = nativeImage.createFromBuffer(
      await driver.screenshot(output.name),
    );
    if (img.isEmpty()) throw Error("No screen image from grim.");
    const { width, height } = img.getSize();
    if (kind === "crop") {
      const x = Math.floor((width * arg.x) / 1000),
        y = Math.floor((height * arg.y) / 1000);
      return img
        .crop({
          x,
          y,
          width: Math.max(1, Math.floor((width * arg.w) / 1000)),
          height: Math.max(1, Math.floor((height * arg.h) / 1000)),
        })
        .toDataURL();
    }
    if (Math.max(width, height) > 1440)
      img = img.resize(width >= height ? { width: 1440 } : { height: 1440 });
    return "data:image/jpeg;base64," + img.toJPEG(78).toString("base64");
  }
  return new Promise((resolve, reject) => {
    const id = ++requestId;
    const timer = setTimeout(
      () => requests.get(id)?.(null, "Screen capture timed out."),
      25000,
    );
    requests.set(id, (value, error) => {
      clearTimeout(timer);
      requests.delete(id);
      if (error) reject(Error(error));
      else resolve(value);
    });
    ui("media", {
      id,
      kind,
      arg,
      desktop: mac && kind === "frame" ? view() : null,
    });
  });
}
function mark(s) {
  if (!overlay || overlay.isDestroyed()) return;
  if (!overlay.isVisible()) overlay.setBounds(view().bounds);
  overlay.showInactive();
  overlay.webContents.send("mark", s);
  clearTimeout(clearMarks);
  clearMarks = setTimeout(() => {
    if (!overlay.isDestroyed()) {
      overlay.hide();
      overlay.webContents.send("clear");
    }
  }, 7000);
}
let appAliases = {};
let lastCommand = "";

let stuckCount = 0;
let stuckShown = false;
let collapsed = false;
let expandedBounds = null;
let positioned = false;
let barOpacityValue = 1;
function notifyStuck(reason) {
  stuckShown = true;
  ui("stuck", { reason });
}
function clearStuck() {
  stuckCount = 0;
  if (!stuckShown) return;
  stuckShown = false;
  ui("stuck", null);
}
function correctSpeech(text) {
  return String(text ?? "");
}
function appKey(name) {
  return correctSpeech(name)
    .trim()
    .replace(/^(?:请|帮我|帮忙)?\s*(?:打开|開啟|启动|啟動)\s*/u, "")
    .replace(/^(?:please\s+)?(?:open|launch|start)\s+/i, "")
    .replace(/^["'“”‘’]|["'“”‘’]$/g, "")
    .replace(/\s*(?:应用|應用|app)$/iu, "")
    .replace(/\.app$/i, "")
    .trim()
    .toLowerCase();
}
async function frontAppId() {
  try {
    const asn = (
      await promisify(execFile)("/usr/bin/lsappinfo", ["front"])
    ).stdout.trim();
    if (!asn) return "";
    const info = (
      await promisify(execFile)("/usr/bin/lsappinfo", [
        "info",
        "-only",
        "bundleID",
        asn,
      ])
    ).stdout;
    const match =
      info.match(/bundleID="([^"]*)"/) || info.match(/bundleID=([^\s]+)/);
    return match ? match[1] : "";
  } catch {
    return "";
  }
}
function bundleIdOf(appPath) {
  if (!appPath || !appPath.endsWith(".app")) return "";
  return (
    readPlist(path.join(appPath, "Contents/Info.plist"))?.CFBundleIdentifier ||
    ""
  );
}
function bundleIdForName(name) {
  const direct = path.join(
    "/Applications",
    name.endsWith(".app") ? name : name + ".app",
  );
  const known = bundleIdOf(direct);
  if (known) return known;
  try {
    const escaped = name.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const out = execFileSync(
      "/usr/bin/mdfind",
      [
        `kMDItemContentType == 'com.apple.application-bundle' && kMDItemDisplayName == "${escaped}"cd`,
      ],
      { encoding: "utf8", timeout: 800 },
    );
    const match = out
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.endsWith(".app") && fs.existsSync(line));
    return match ? bundleIdOf(match) : "";
  } catch {
    return "";
  }
}
// Waiting until the launched app is actually frontmost (and has painted its
// first window) keeps the next screenshot/model turn from seeing the old app.
async function settleLaunch(launch) {
  const expected = launch?.bundleId || "";
  if (!expected) {
    await delay(500);
    return;
  }
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    if ((await frontAppId()) === expected) {
      await delay(140);
      return (await frontAppId()) === expected;
    }
    await delay(70);
  }
  return false;
}
function installedPath(target) {
  if (path.isAbsolute(target)) return target;
  for (const base of [
    "/Applications",
    "/System/Applications",
    "/System/Library/CoreServices",
  ]) {
    const file = path.join(base, target + ".app");
    if (fs.existsSync(file)) return file;
  }
  return "";
}
async function verifiedSwitch(step) {
  if (step.action === "open") {
    if (!needsReview(step)) return null;
    const app = await resolveApplication(step.text, bundleIdOf);
    return canSwitch(app) ? app : null;
  }
  if (
    step.action !== "click" ||
    !systemPreferences.isTrustedAccessibilityClient(false)
  )
    return null;
  const point = pointFor(view(), step);
  const access = platformAccess();
  try {
    const item = await access.run("dockAt", { dockPoint: point });
    if (!item) return null;
    const app = await resolveApplication(item.name, bundleIdOf);
    if (!canSwitch(app) || item.file !== app.file) return null;
    return { ...app, dockOnly: true };
  } finally {
    access.close();
  }
}
async function switchMac(target, signal, expected) {
  const dockPath = installedPath(target);
  const bundleId = bundleIdOf(dockPath) || bundleIdForName(target);
  if (
    expected &&
    (!bundleId || expected.id !== bundleId || expected.file !== dockPath)
  )
    throw Error("Paused · Application changed.");
  const check = () => signal?.throwIfAborted();
  check();
  if (bundleId && (await frontAppId()) === bundleId) return { bundleId };
  check();
  if (
    dockPath &&
    bundleId &&
    systemPreferences.isTrustedAccessibilityClient(false)
  ) {
    const clicked = await dockSwitch({
      dockPath,
      driver,
      cursor: driver.cursor,
      access: platformAccess(),
      displays: () => screen.getAllDisplays(),
      check,
    });
    if (clicked) return { bundleId };
  }
  if (expected?.dockOnly) throw Error("Paused · The Dock item changed.");
  // The app may not be pinned or the Dock may be hidden. Never replay a click.
  check();
  await promisify(execFile)("/usr/bin/open", ["-a", dockPath || target]);
  return { bundleId };
}
async function openProgram(name, signal) {
  const key = appTarget(appKey(name));
  if (mac && key === "browser") {
    const handler = await app.getApplicationInfoForProtocol("https:");
    const bundleId = bundleIdOf(handler.path);
    if (!bundleId || bundleId === "local.vocdive.plan.desktop")
      throw Error("Check the default browser in System Settings.");
    signal?.throwIfAborted();
    return switchMac(handler.path, signal);
  }
  if (folders.includes(key)) {
    const error = await shell.openPath(app.getPath(key));
    if (error) throw Error("Could not open the " + key + " folder.");
    return {};
  }
  if (linux) return driver.launch(key) || {};
  const pair = Object.hasOwn(programs, key)
    ? programs[key]
    : Object.hasOwn(appAliases, key)
      ? appAliases[key]
      : null;
  if (pair) {
    const target = pair[mac ? 0 : 1];
    if (mac) return switchMac(target, signal);
    else if (target.endsWith(".exe"))
      await new Promise((resolve, reject) => {
        const child = require("node:child_process").spawn(target, [], {
          detached: true,
          stdio: "ignore",
        });
        child.once("error", reject);
        child.once("spawn", () => {
          child.unref();
          resolve();
        });
      });
    else await shell.openExternal(target);
    return {};
  }
  if (mac) {
    // LaunchServices resolves localized names, English aliases and bundle IDs.
    const target = correctSpeech(name).trim();
    if (!key || target.startsWith("-")) throw Error("Unsupported app");
    try {
      await promisify(execFile)("/usr/bin/open", ["-a", target]);
      return { bundleId: bundleIdOf(target) };
    } catch {
      // Some apps are installed under an English bundle name but show a
      // localized name (Lark.app is “飞书” in Chinese). Ask Spotlight for the
      // app whose display name matches, then open its bundle path directly.
      try {
        const escaped = target.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
        const query =
          `kMDItemContentType == 'com.apple.application-bundle' && ` +
          `(kMDItemDisplayName == "${escaped}"cd || ` +
          `kMDItemAlternateNames == "${escaped}"cd)`;
        const { stdout } = await promisify(execFile)("/usr/bin/mdfind", [
          query,
        ]);
        const match = stdout
          .split("\n")
          .map((line) => line.trim())
          .find((line) => line.endsWith(".app") && fs.existsSync(line));
        if (match) {
          await promisify(execFile)("/usr/bin/open", ["-a", match]);
          return { bundleId: bundleIdOf(match) };
        }
      } catch {}
      throw Error("Couldn’t find the app “" + target + "”.");
    }
  }
  throw Error("Unsupported app");
}
let executing;
async function act(steps, localOnly = false) {
  validate(steps);
  if (executing === epoch || reviewing())
    throw Error("Paused · Another action is pending.");
  const token = (executing = epoch);
  try {
    return await execute(steps, localOnly);
  } catch (e) {
    if (
      token === epoch &&
      !/Cancelled|took control|pending|Waiting for a new screen/i.test(
        e.message,
      )
    ) {
      const reason =
        /Couldn.t find|not on the screen|no visible effect|changed|Unsupported|Invalid/i.test(
          e.message,
        )
          ? "missing"
          : "blocked";
      notifyStuck(reason, steps.at(-1));
    }
    throw e;
  } finally {
    if (executing === token) executing = undefined;
  }
}
async function execute(steps, localOnly) {
  disarm();
  if (!localOnly) shortcuts.reset();
  const token = epoch;
  const desktop = view();
  const bounds = driver.hypr ? await driver.monitor() : desktop.bounds;
  const mode = pointerMode(config.pointerMode);
  let last = await cursor(),
    result = "";
  const check = async (reviewed = false) => {
    const current = await cursor();
    if (reviewed) last = current;
    if (token !== epoch) throw Error("Cancelled");
    if (mac && JSON.stringify(desktop) !== JSON.stringify(view()))
      throw Error("Paused · Display layout changed.");
    return current;
  };
  for (const [index, step] of steps.entries()) {
    let s = step;
    const a = s.action;
    if (token !== epoch) throw Error("Cancelled");
    const pointerInput = a.includes("click") || a === "scroll";
    let observed;
    if (!["label", "line", "box", "open", "quit", "record"].includes(a))
      observed = await check();

    // Approval may move the pointer. Preserve the original destination for
    // model clicks that omitted a position. Explicit built-in commands keep
    // their existing behavior, including the local scroll shortcut.
    if (!localOnly && a.includes("click") && s.x == null) {
      const x = ((last.x - bounds.x) * 1000) / bounds.width,
        y = ((last.y - bounds.y) * 1000) / bounds.height;
      if (!(x >= 0 && y >= 0 && x < 1000 && y < 1000))
        throw Error("Pointer outside the shared desktop.");
      s = { ...s, x, y };
    }
    const before = localOnly ? {} : await guard.before(s, check);
    if (token !== epoch) throw Error("Cancelled");
    // A control number resolves to that control's center on the observed frame.
    if (before.step) s = before.step;
    const verify = async () => {
      if (localOnly) return;
      if (token !== epoch) throw Error("Cancelled");
      const feedback = await guard.after(s, index < steps.length - 1);
      if (feedback) {
        result = [result, feedback].filter(Boolean).join(" ");
        if (guard.unverified) {
          stuckCount++;
          if (stuckCount >= 2) notifyStuck("nochange", s);
        } else {
          stuckCount = 0;
          if (stuckShown) clearStuck();
        }
      }
    };
    if (before.switchTarget) {
      const target = before.switchTarget;
      const launch = await switchMac(target.file, guard.signal, target);
      if (!(await settleLaunch(launch)))
        throw Error("The app did not come to the front.");
      await verify();
      if (guard.unverified) break;
      continue;
    }
    if (before.pressed) {
      await delay(30);
      await verify();
      if (guard.unverified) break;
      continue;
    }
    if (["label", "box", "line"].includes(a)) {
      mark(s);
      continue;
    }
    if (a === "copy_region") {
      const data = await media("crop", s);
      await check();
      const prefix = "data:image/png;base64,";
      if (!data.startsWith(prefix)) throw Error("Expected a PNG screenshot");
      const image = new Blob(
        [Buffer.from(data.slice(prefix.length), "base64")],
        {
          type: "image/png",
        },
      );
      await clipboard.write([new ClipboardItem({ "image/png": image })]);
      result = localOnly ? tr("Screenshot copied") : "Screenshot copied";
      continue;
    }
    if (a === "record") {
      const data = await media("record", s.seconds);
      if (token !== epoch) return;
      const file = path.join(
        app.getPath("videos"),
        "VocDive-" + Date.now() + ".webm",
      );
      await fs.promises.writeFile(file, Buffer.from(data));
      result = "Saved " + (localOnly ? file : path.basename(file));
      continue;
    }
    if (a === "open") {
      const launch = await openProgram(s.text, guard.signal);
      if (!localOnly && mac) {
        if ((await settleLaunch(launch)) === false)
          throw Error("The app did not come to the front.");
      } else if (!localOnly) await delay(220);
      await verify();
      if (guard.unverified) break;
      continue;
    }
    if (a === "wait") {
      await delay(400);
      continue;
    }
    if (mac && !systemPreferences.isTrustedAccessibilityClient(false))
      throw Error("Allow Accessibility in Settings to control apps.");
    if (s.x != null && (a === "move" || pointerInput)) {
      const p = mac
        ? pointFor(desktop, s)
        : {
            x:
              bounds.x +
              Math.min(
                bounds.width - 1,
                Math.round((s.x * bounds.width) / 1000),
              ),
            y:
              bounds.y +
              Math.min(
                bounds.height - 1,
                Math.round((s.y * bounds.height) / 1000),
              ),
          };
      const start = last;
      const frames = config.slow ? 16 : 1;
      for (let i = 1; i <= frames; i++) {
        await check();
        last = {
          x: Math.round(start.x + ((p.x - start.x) * i) / frames),
          y: Math.round(start.y + ((p.y - start.y) * i) / frames),
        };
        await driver.move(
          mac || driver.hypr ? last : screen.dipToScreenPoint(last),
        );
        if (frames > 1) await delay(12);
      }
      if (a.includes("click")) await delay(15);
      if (
        a.includes("click") ||
        (a === "scroll" && process.platform === "win32")
      )
        observed = await check();
    }
    // A model scroll without coordinates must not run under the floating bar
    // or over the menu bar: the wheel event would be swallowed or hit a
    // toolbar. Move to an unobstructed point in the active window instead.
    if (a === "scroll" && s.x == null && s.y == null) {
      const b = bar.getBounds();
      const underBar =
        last.x >= b.x &&
        last.x < b.x + b.width &&
        last.y >= b.y &&
        last.y < b.y + b.height;
      const area = mac ? desktop.tiles.find((t) => contains(t, last)) : bounds;
      if (!area || underBar || last.y < area.y + 30 || bar.isFocused()) {
        const targetArea = area || primary().bounds;
        last = {
          x: targetArea.x + Math.round(targetArea.width * 0.3),
          y: targetArea.y + Math.round(targetArea.height * 0.55),
        };
        await driver.move(
          mac || driver.hypr ? last : screen.dipToScreenPoint(last),
        );
        await delay(30);
      }
    }
    if (pointerInput) {
      if (visibility.park(last)) {
        await delay(35);
        observed = await check();
      }
      if (process.platform === "win32")
        alignWindowsPointer(last, observed, screen, driver.move, mode);
    }
    if (a.includes("click")) {
      if (!localOnly) {
        await guard.recheck(before, s);
        const current = await check();
        if (process.platform === "win32")
          alignWindowsPointer(last, current, screen, driver.move, mode);
      }
      if (
        mac &&
        (driver.inputHeld() ||
          Math.hypot(driver.cursor().x - last.x, driver.cursor().y - last.y) >
            3)
      )
        throw Error("Paused · Pointer or modifier keys changed.");
      await driver.click(
        last,
        a === "right_click" ? "right" : "left",
        a === "double_click" ? 2 : 1,
      );
    }
    if (a === "scroll") {
      await check();
      await driver.scroll(s.dy);
    }
    if (a === "press") {
      // Never let a synthetic shortcut close VocDive itself when the
      // floating bar happens to hold focus.
      if (bar.isFocused() && /^(?:primary\+)?(?:q|w)$/i.test(s.text.trim()))
        throw Error("VocDive is focused. Use quit with the app name instead.");
      // Otherwise our global stop shortcut intercepts Escape before it
      // reaches the active app (e.g. leaving a text box in Excalidraw).
      const sendEscape =
        s.text.trim().toLowerCase() === "escape" &&
        globalShortcut.isRegistered("Escape");
      if (sendEscape) globalShortcut.unregister("Escape");
      try {
        await driver.press(s.text);
      } finally {
        if (sendEscape && token === epoch && (busy || voice)) watchEscape();
      }
    }
    if (a === "type") {
      for (const chunk of linux ? [s.text] : s.text.match(/.{1,60}/gsu)) {
        await check();
        await driver.type(chunk);
        await delay(12);
      }
    }
    if (!localOnly) await delay(config.slow ? 250 : 30);
    await verify();
    if (guard.unverified) break;
  }
  return result;
}

// Local switches and browser shortcuts do not need an Ark client. The
// command handler uses the guard signal until a cloud turn exists.
async function directControl(text, signal) {
  if (!mac) return null;
  signal.throwIfAborted();
  const step = launchRequest(text);
  let match = null;
  if (!step || needsReview(step)) {
    const name = requestedApp(text);
    if (name) {
      match = await resolveApplication(name, bundleIdOf);
      signal.throwIfAborted();
    }
  }
  if (!step && !match) {
    const current = await frontAppId();
    signal.throwIfAborted();
    const chord = browserShortcut(text, current);
    if (!chord) return null;
    if (!systemPreferences.isTrustedAccessibilityClient(false))
      throw Error("Enable Accessibility to control other apps.");
    if (current !== (await frontAppId()) || signal.aborted)
      throw Error("Paused · The active app changed.");
    await driver.press(chord);
    return /[\u3400-\u9fff]/u.test(text) ? "好了。" : "Done.";
  }
  if (step && needsReview(step) && !match?.running) return null;
  if (match && !canSwitch(match) && !match.file.startsWith("/Applications/"))
    return null;
  if (match?.id === "local.vocdive.plan.desktop") return null;
  busy = true;
  ui("busy", true);
  watchEscape();
  status("");
  const launch = match
    ? await switchMac(match.file, signal, match)
    : await openProgram(step.text, signal);
  if (launch.bundleId && !(await settleLaunch(launch)))
    throw Error("The app did not come to the front. Check its window.");
  return /[\u3400-\u9fff]/u.test(text) ? "已打开。" : "Opened.";
}

async function connect(token) {
  clearTimeout(idleTimer);
  if (live) return live;
  const key = await credentials.read();
  if (token !== epoch || editingKey) return null;
  if (live) return live;
  const client = new DeepSeek(key, {
    mode,
    modelId,
    asrKey: key,
    acceptSpeech: () => !reviewing() && client === live && voice,
    cancel,
    arm: () => {
      quiet();
      arm();
    },
    heard: (text) => {
      lastCommand = text;
      clearStuck();
    },
    launchOnly: (text, signal) =>
      client === live ? directControl(text, signal) : null,
    observe: (frame) => guard.observe(frame, false),
    act: (steps) => {
      if (mode !== "act" || client !== live) throw Error("Cancelled");
      if (
        mac &&
        steps.some((s) => /click|^(press|type|scroll|move)$/.test(s.action)) &&
        !systemPreferences.isTrustedAccessibilityClient(false)
      ) {
        throw Object.assign(
          Error("Enable Accessibility to control other apps."),
          { code: "MAC_ACCESS" },
        );
      }
      return act(steps, false);
    },
    done: finish,
    error: (message) => {
      if (live !== client) return;
      stop(message);
      if (
        mac &&
        /^(Enable Accessibility|Enable Screen Recording|Screen capture failed)/.test(
          message,
        )
      ) {
        show();
        ui("open-settings", message);
      }
    },
    status: () => {
      busy = true;
      ui("busy", true);
      watchEscape();
      status("");
    },
    frame: async () => {
      if (client !== live || reviewing()) return "";
      const token = epoch;
      if (mac && systemPreferences.getMediaAccessStatus("screen") !== "granted")
        throw Error("Enable Screen Recording to see your display.");
      let frame;
      try {
        frame = guard.takeFrame() || (await media("frame"));
      } catch (e) {
        if (!mac) throw e;
        throw Error(
          "Screen capture failed. Check Screen Recording and reopen VocDive.",
        );
      }
      return token === epoch && !reviewing() ? frame : "";
    },
  });
  live = client;
  return client;
}
ipcMain.on("resize", (event, height, settings) => {
  if (
    !bar ||
    bar.isDestroyed() ||
    event.sender !== bar.webContents ||
    !Number.isFinite(height) ||
    typeof settings !== "boolean"
  )
    return;
  showingSettings = settings;
  if (!settings) arkCheck?.abort();
  if (collapsed) {
    placeCollapsed(height);
    return;
  }
  const bounds = bar.getBounds();
  const area = screen.getDisplayMatching(bounds).workArea;
  const next = layout.place(area, bounds, height, settings);
  if (Object.keys(next).some((key) => next[key] !== bounds[key]))
    bar.setBounds(next);
});
ipcMain.on("stop", () => stop());
ipcMain.on("interrupt", () => live?.interrupt?.());
ipcMain.on("collapse", (_, on) => setCollapsed(!!on));
ipcMain.on("barOpacity", (_, value) => setBarOpacity(value));
ipcMain.on("newConversation", () => {
  quiet();
  live?.clearHistory?.();
  clearStuck();
});
ipcMain.on("takeover", () => {
  live?.interrupt?.();
  guard.reset();
  clearStuck();
  busy = false;
  ui("busy", false);
  status(tr("Paused. You can take over manually."));
});
ipcMain.on("retry", async () => {
  if (busy || reviewing()) return;
  clearStuck();
  if (!lastCommand) return;
  const client = live;
  if (!client) return;
  try {
    client.interrupt?.();
    guard.reset();
    busy = true;
    ui("busy", true);
    watchEscape();
    status(tr("Looking…"));

    await client.ask(lastCommand);
  } catch (e) {
    if (client.fail) client.fail(e.message);
    else stop(e.message);
  }
});
ipcMain.on("hide", () => {
  stop();
  if (!bar.isDestroyed()) bar.hide();
});
const reviewSilence = Buffer.alloc(640);
ipcMain.on("audio", (event, bytes) => {
  if (voice && event.sender === bar?.webContents)
    live?.audio(reviewing() ? reviewSilence : bytes);
});
let confirmingMic = false;
ipcMain.handle("voice", async (event, automatic = false) => {
  if (
    event.sender !== bar.webContents ||
    event.senderFrame !== bar.webContents.mainFrame ||
    busy ||
    voice ||
    automatic ||
    editingKey ||
    showingSettings ||
    !credentials.hasKey() ||
    confirmingMic
  )
    return;
  const requested = epoch;
  confirmingMic = true;
  try {
    if (mac) await requestMicrophone(systemPreferences, openMicrophone);
  } finally {
    confirmingMic = false;
  }
  if (requested !== epoch || busy || voice) return;
  quiet();
  const client = await connect(requested);
  if (!client || requested !== epoch) return;
  watchEscape();
  busy = true;
  ui("busy", true);
  status("Connecting to Doubao…");
  try {
    await client.voiceReady();
  } catch (e) {
    if (requested === epoch) stop(e.message);
    throw e;
  }
  if (requested !== epoch) return;
  await release();
  if (requested !== epoch) return;
  voice = true;
  busy = false;
  ui("busy", false);
  updateIndicator();
  watchEscape();
  status(tr("Listening…"));
  return { capture: false, rate: client.rate || 24000 };
});
ipcMain.on("command", async (event, input) => {
  if (
    event.sender !== bar.webContents ||
    typeof input !== "string" ||
    !input.trim() ||
    input.length > 8000 ||
    editingKey ||
    showingSettings ||
    !credentials.hasKey() ||
    reviewing()
  )
    return;
  lastCommand = input;
  clearStuck();
  if (live) live.interrupt();
  else cancel();
  const token = epoch;
  busy = true;
  ui("busy", true);
  watchEscape();

  try {
    await release();
    if (token !== epoch) return;
    if (!live && mac) {
      const result = await directControl(input, guard.signal);
      if (token !== epoch) return;
      // No Keychain read or cloud speech just to acknowledge a local text
      // command. An existing voice session still handles its own feedback.
      if (result) return finish("");
    }
    const client = await connect(token);
    if (client && token === epoch) await client.ask(input);
  } catch (e) {
    if (token === epoch) stop(e.message);
  }
});
function windowFor(file, options) {
  const win = new BrowserWindow({
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
    ...options,
  });
  win.setAlwaysOnTop(true, "floating");
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.loadFile(path.join(__dirname, file + ".html"));
  return win;
}
function cleanup() {
  arkCheck?.abort();
  guard.reset();
  epoch++;
  disarm();
  stopActiveWatch?.();
  stopActiveWatch = null;
  clearTimeout(idleTimer);
  clearTimeout(escapeTimer);
  clearTimeout(clearMarks);
  live?.close();
  live = null;
  synthesis?.abort();
}
// Add every installed macOS app to the "open" command at launch, together
// with its bundle display name, English/localized aliases and bundle ID, so
// names like “豆包”, “Doubao”, “飞书” or “Lark” all resolve to the right app.
function readPlist(file, forcePlutil = false) {
  try {
    const buf = fs.readFileSync(file);
    if (!forcePlutil && buf.subarray(0, 6).toString() !== "bplist")
      return plist.parse(buf.toString("utf8"));
    return JSON.parse(
      execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", file], {
        stdio: ["ignore", "pipe", "ignore"],
      }),
    );
  } catch {
    return null;
  }
}
if (!app.requestSingleInstanceLock() || process.argv.includes("--stop"))
  app.quit();
else
  app.whenReady().then(() => {
    app.setAboutPanelOptions({
      applicationName: "VocDive",
      applicationVersion: app.getVersion(),
      credits:
        "Hengne Li <lihengne@gmail.com>\nBased on OpenSkydive (MIT License).",
    });
    credentials = new ArkConfig(app.getPath("userData"), safeStorage);
    configPath = path.join(app.getPath("userData"), "preferences.json");
    try {
      const saved = JSON.parse(fs.readFileSync(configPath, "utf8"));
      config.allDisplays = mac && saved.allDisplays === true;
      if (typeof saved.speaker === "boolean") speaker = saved.speaker;
      if (["deepseek", "doubao"].includes(saved.modelId))
        modelId = saved.modelId;
      if (Number.isFinite(saved.barOpacity))
        config.barOpacity = saved.barOpacity;
    } catch {
      // First run or unreadable preferences. The encrypted key is separate.
    }
    session.defaultSession.setPermissionRequestHandler(
      (wc, permission, callback, details) => {
        callback(
          wc === bar?.webContents &&
            (permission === "display-capture"
              ? busy
              : permission === "media" &&
                (details.mediaTypes?.includes("video") ? busy : voice)),
        );
      },
    );
    session.defaultSession.setDisplayMediaRequestHandler(
      async (req, callback) => {
        if (!live || !busy || req.frame !== bar.webContents.mainFrame)
          return callback({});
        try {
          const requested = selectedDisplay ?? String(primary().id);
          selectedDisplay = null;
          const token = epoch;
          const sources = await desktopCapturer.getSources({
            types: ["screen"],
            thumbnailSize: { width: 0, height: 0 },
          });
          if (
            token !== epoch ||
            !busy ||
            !view().tiles.some((t) => t.id === requested)
          )
            return callback({});
          const video =
            sources.find((s) => s.display_id === requested) ||
            (sources.length === 1 &&
            view().tiles.length === 1 &&
            !sources[0].display_id
              ? sources[0]
              : null);
          callback(video ? { video } : {});
        } catch {
          callback({});
        }
      },
    );
    overlay = windowFor("overlay", { focusable: false, ...primary().bounds });
    overlay.setIgnoreMouseEvents(true);
    bar = windowFor("bar", {
      ...compact,
      ...(mac ? { type: "panel" } : {}),
    });
    visibility = new Visibility(bar);
    barOpacityValue =
      typeof config.barOpacity === "number"
        ? Math.max(0.35, Math.min(1, config.barOpacity))
        : 1;
    if (barOpacityValue < 1) bar.setOpacity(barOpacityValue);
    position(compact.height);
    if (process.platform === "win32")
      stopActiveWatch = watchActiveWindow(bar, () => {
        previous = driver.active();
      });
    const toggle = () => {
      if (bar.isFocused()) {
        stop();
        bar.hide();
      } else show();
    };
    shortcut = globalShortcut.register("Control+Option+Space", toggle)
      ? "⌃⌥Space"
      : "Menu bar";
    tray = new Tray(
      nativeImage
        .createFromPath(path.join(__dirname, "../assets/tray.png"))
        .resize({ width: 18, height: 18 }),
    );
    installMenus();
    updateIndicator();
    tray.setContextMenu(buildTrayMenu());
    if (!mac) tray.on("click", show);
    bar.webContents.on("render-process-gone", () => app.quit());
    app.on("activate", show);
    app.on("second-instance", (_, argv) => {
      if (argv.includes("--stop")) {
        stop();
        if (!bar.isDestroyed()) bar.hide();
      } else show();
    });
    geometry = JSON.stringify(view());
    function displayChanged() {
      const next = JSON.stringify(view());
      if (geometry === next) return;
      geometry = next;
      if (busy || voice)
        stop("Display layout changed. Please repeat the task.");
    }
    screen.on("display-added", displayChanged);
    screen.on("display-removed", displayChanged);
    screen.on("display-metrics-changed", () => {
      displayChanged();
      if (bar.isDestroyed()) return;
      // Opening or resizing another app can emit a harmless display-metric
      // update. Keep the voice session and microphone alive; only re-anchor
      // our own overlay and bar to the current display geometry.
      if (overlay && !overlay.isDestroyed()) {
        overlay.setBounds(view().bounds);
      }
      position(bar.getBounds().height);
    });
    bar.webContents.on("before-input-event", (event, key) => {
      if (
        key.type === "keyDown" &&
        key.meta &&
        key.key.toLowerCase() === "q" &&
        !key.shift &&
        !key.alt &&
        !key.control
      ) {
        event.preventDefault();
        quitVocDive();
      }
    });
    bar.once("ready-to-show", show);
    bar.on("closed", () => {
      cleanup();
      app.quit();
    });
  });
app.on("will-quit", () => {
  cleanup();
  globalShortcut.unregisterAll();
  if (tray && !tray.isDestroyed()) tray.destroy();
});
