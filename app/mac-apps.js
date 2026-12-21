// Resolve a user's explicit switch command locally. Never add application
// names, paths or IDs to the model's tool schema or to its conversation.
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { promisify } = require("node:util");
const run = promisify(require("node:child_process").execFile);

const key = (s) =>
  s.normalize("NFKC").trim().toLowerCase().replace(/\s+/gu, "");
const aliases = new Map([
  ["微软邮箱", "microsoftoutlook"],
  ["微软outlook", "microsoftoutlook"],
  ["微软word", "microsoftword"],
  ["微软excel", "microsoftexcel"],
  ["微软powerpoint", "microsoftpowerpoint"],
  ["ppt", "microsoftpowerpoint"],
  ["vscode", "visualstudiocode"],
  ["codex", "chatgpt"],
  ["谷歌浏览器", "googlechrome"],
  ["微信", "wechat"],
  ["访达", "finder"],
  ["豆包", "doubao"],
  ["豆包浏览器", "doubaobrowser"],
]);
function runningApps(list) {
  const rows = [];
  for (const block of list.split(/(?=^\d+\) ")/m)) {
    const name = /^\d+\) "([^"\n]+)" ASN:/.exec(block)?.[1];
    const file = /^ +bundle path="([^"\n]+\.app)" *$/m.exec(block)?.[1];
    const id = /^ +bundleID="([\w.-]+)" *$/m.exec(block)?.[1];
    if (
      !name ||
      !file ||
      !id ||
      !path.isAbsolute(file) ||
      file.includes(".app/") ||
      !/^ +pid = \d+ .* type="Foreground"/m.test(block)
    )
      continue;
    const pid = Number(/^ +pid = (\d+) /m.exec(block)[1]);
    rows.push({ name, file, id, pid });
  }
  return rows;
}
function chooseApp(request, rows) {
  const input = key(request);
  if (!input || /[/:\\\p{Cc}\p{Cf}]/u.test(request) || request.length > 100)
    return null;
  const target = aliases.get(input) || input;
  const match = new Map();
  for (const row of rows) {
    const names = [key(row.name), key(path.basename(row.file, ".app"))];
    if (
      names.some(
        (n) => n === target || n === input || n === "microsoft" + target,
      )
    )
      match.set(row.file, row);
  }
  if (match.size > 1)
    throw Error("Multiple apps match. Use the full application name.");
  return match.values().next().value || null;
}
async function runningBundle(id, readBundle) {
  const { stdout } = await run("/usr/bin/lsappinfo", ["list"], {
    timeout: 1500,
    maxBuffer: 4 * 1024 * 1024,
  });
  const matches = runningApps(stdout).filter((row) => row.id === id);
  if (!matches.length) return null;
  if (matches.length !== 1 || readBundle(matches[0].file) !== id)
    throw Error("Cannot identify a single running application.");
  return { ...matches[0], running: true };
}
async function resolveApplication(request, readBundle) {
  let active = [];
  try {
    const { stdout } = await run("/usr/bin/lsappinfo", ["list"], {
      timeout: 1500,
      maxBuffer: 4 * 1024 * 1024,
    });
    active = runningApps(stdout);
  } catch {}
  const current = chooseApp(request, active);
  if (current && readBundle(current.file) === current.id)
    return { ...current, running: true };
  // Only normal top-level application folders. No recursion into user data,
  // app containers, helpers, downloaded files or untrusted command paths.
  const roots = [
    "/Applications",
    "/System/Applications",
    "/System/Applications/Utilities",
    "/Applications/Utilities",
    path.join(os.homedir(), "Applications"),
  ];
  const rows = [];
  for (const dir of roots) {
    const files = await fs
      .readdir(dir, { withFileTypes: true })
      .catch(() => []);
    for (const f of files) {
      if (!f.isDirectory() || !f.name.endsWith(".app")) continue;
      rows.push({ name: f.name.slice(0, -4), file: path.join(dir, f.name) });
    }
  }
  const found = chooseApp(request, rows);
  if (!found) return null;
  const id = readBundle(found.file);
  if (!id || id === "local.vocdive.plan.desktop") return null;
  return { ...found, id };
}
// No model flags are accepted here. A verified focus change never executes
// a URL, document, script, menu item or a second action.
function canSwitch(app) {
  if (
    !app?.id ||
    !app.file?.endsWith(".app") ||
    !path.isAbsolute(app.file) ||
    app.file.includes(".app/") ||
    app.id === "local.vocdive.plan.desktop"
  )
    return false;
  if (app.running) return true;
  // An app launch may do more than focus an existing window. Keep review
  // for sensitive tools, workflows and unfamiliar apps the model wants to start.
  return /^com\.(?:microsoft\.(?:Outlook|Word|Excel|Powerpoint|teams2?|VSCode|edgemac)|openai\.codex|apple\.(?:Notes|TextEdit|iCal|Preview|Safari|finder|mail)|google\.Chrome|tencent\.xinWeChat|whatsapp\.WhatsApp)$/iu.test(
    app.id,
  );
}
module.exports = {
  runningBundle,
  chooseApp,
  resolveApplication,
  runningApps,
  canSwitch,
};
