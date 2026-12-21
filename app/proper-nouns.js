// Local proper-noun directory + speech corrections shared by the desktop
// scanner, Doubao streaming ASR and the main process.
//
// 1. scanAppDirectory(): scans all local app bundles (all users' app folders
//    plus the system folders), collecting bundle display names, localized
//    Chinese names and bundle IDs. This becomes the on-disk proper-noun
//    directory and the list of open targets.
// 2. buildHotwords(): picks the highest-value short names that fit into
//    Doubao streaming ASR's 100-token corpus.context hotword budget, ordered
//    by importance (Muse first) so the truncated tail never drops key words.
// 3. fixProperNouns(): hard post-recognition replacements for confusions the
//    hotwords cannot fix reliably (Music -> Muse, for example).
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
let plist = null;
try {
  plist = require("plist");
} catch {}

const LOCALIZED = [
  "zh-Hans.lproj",
  "zh_CN.lproj",
  "zh-Hant.lproj",
  "zh_TW.lproj",
];

// The user never opens Apple Music by voice: anything that sounds like "Muse"
// (which the recognizer often writes as "Music") means the Muse app.
const corrections = [
  [/淘[宝寶寳]/gu, "豆包"],
  [/\btaobao\b/gi, "豆包"],
  [/(?:逗包|豆宝|豆苞)/gu, "豆包"],
  [/\b(?:music|musik|muzic|musiq|music's)\b/gi, "Muse"],
  [/\b(?:muses)\b/gi, "Muse"],
  [/\bmuse\b/gi, "Muse"],
  [/(?:缪斯|謬斯|谬斯|米尤斯|米优斯|缪司)/gu, "Muse"],
  [
    /\b(?:courtis|cortice|kortis|cortiz|courtes|courtez|qortis|cortiss?)\b/gi,
    "Cortis",
  ],
  [/\bdeep\s+seek\b/gi, "DeepSeek"],
  [/\byou\s+tube\b/gi, "YouTube"],
  [/\bwork\s+buddy\b/gi, "WorkBuddy"],
  [/(?:非书|飞叔|飞输|非叔)/gu, "飞书"],
  // Correct a recurring Mandarin misrecognition of the onboarding dialog.
  [
    /(?:樱桃|櫻桃|婴桃|缨桃|英桃|隐导|引道|迎岛)\s*(弹窗|弹框|窗口|窗)/gu,
    "引导$1",
  ],
];

function fixProperNouns(text) {
  let value = String(text ?? "");
  for (const [pattern, replacement] of corrections)
    value = value.replace(pattern, replacement);
  return value;
}

// Names that must never be sent as hotwords (they would bias the recognizer
// toward the wrong app; "Music" is always corrected to Muse instead).
const SKIP_HOTWORDS = new Set([
  "music",
  "apple music",
  "音乐",
  "itunes",
  "app",
  "open",
  "the",
  "and",
  "应用",
  "应用商店",
]);

const PRIORITY_HOTWORDS = [
  "Muse",
  "豆包",
  "飞书",
  "微信",
  "Chrome",
  "谷歌浏览器",
  "Safari",
  "YouTube",
  "DeepSeek",
  "WorkBuddy",
  "OpenSkydive",
  "OSD",
  "Cortis",
  "剪映",
  "抖音",
  "哔哩哔哩",
  "腾讯会议",
  "网易云音乐",
  "Notion",
  "Obsidian",
  "ChatGPT",
  "Claude",
  "Gemini",
  "Kimi",
  "WPS",
  "百度网盘",
];

// Common spoken names that are not present in Info.plist.
const EXTRA_ALIASES = {
  capcut: ["剪映"],
  bilibili: ["B站", "bilibili"],
  哔哩哔哩: ["B站", "bilibili"],
  腾讯会议: ["腾讯会议"],
  网易云音乐: ["网易云"],
  doubao: ["豆包", "Doubao"],
  豆包: ["豆包", "Doubao"],
  lark: ["飞书", "Lark"],
  wechat: ["微信", "WeChat"],
  "google chrome": ["谷歌浏览器", "Chrome浏览器"],
  "microsoft edge": ["微软浏览器", "微软Edge"],
  safari: ["苹果浏览器", "Safari浏览器"],
  "deepseek harness": ["DeepSeek"],
  "wps office": ["WPS"],
  tencentmeeting: ["腾讯会议"],
  baidunetdisk: ["百度网盘"],
};

function tokenCost(word) {
  let cost = 0;
  for (const ch of String(word)) {
    if (/[\u3400-\u9fff\uf900-\ufaff]/u.test(ch)) cost += 1.5;
    else if (/[A-Za-z0-9]/u.test(ch)) cost += 0.55;
    else cost += 0.4;
  }
  return Math.ceil(cost);
}

function hotwordCandidate(word) {
  const value = String(word ?? "").trim();
  if (!value || value.length < 2 || value.length > 16) return "";
  if (/^[a-z0-9]+(?:\.[a-z0-9-]+)+$/i.test(value)) return "";
  if (/[\u200b-\u200f\u202a-\u202e]/.test(value)) return "";
  if (SKIP_HOTWORDS.has(value.toLowerCase())) return "";
  return value;
}

function buildHotwords({
  names = [],
  priority = PRIORITY_HOTWORDS,
  maxTokens = 96,
} = {}) {
  const chosen = [];
  const seen = new Set();
  let used = 0;
  const consider = (raw) => {
    const word = hotwordCandidate(raw);
    if (!word) return;
    const key = word.toLowerCase();
    if (seen.has(key)) return;
    const cost = tokenCost(word);
    if (used + cost > maxTokens) return;
    seen.add(key);
    chosen.push(word);
    used += cost;
  };
  for (const word of priority) consider(word);
  for (const word of names) consider(word);
  return chosen;
}

function readPlist(file, forcePlutil = false) {
  try {
    const buf = fs.readFileSync(file);
    if (!forcePlutil && plist && buf.subarray(0, 6).toString() !== "bplist")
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

function defaultRoots(home = os.homedir()) {
  return [
    ["/Applications", 2],
    ["/System/Applications", 2],
    ["/System/Applications/Utilities", 1],
    [path.join(home, "Applications"), 1],
    [path.join(home, "Desktop"), 1],
    [path.join(home, "Downloads"), 0],
  ];
}

function scanAppDirectory({ roots = defaultRoots() } = {}) {
  const apps = [];
  const programs = {};
  const aliases = {};
  const seenBundle = new Set();
  const addProgram = (raw, full) => {
    const key = String(raw ?? "")
      .trim()
      .toLowerCase();
    if (!key) return;
    if (!programs[key]) programs[key] = [full, full];
    else if (aliases[key]) aliases[key] = [full, full];
  };
  const addAlias = (raw, full) => {
    const key = String(raw ?? "")
      .trim()
      .toLowerCase();
    if (!key || programs[key] || aliases[key]) return;
    aliases[key] = [full, full];
  };
  const scan = (dir, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      let isBundle = false;
      if (entry.name.endsWith(".app")) {
        try {
          // Safari.app is a symlink; localized aliases are not
          // bundles and are ignored.
          isBundle = fs.statSync(full).isDirectory();
        } catch {}
      }
      if (isBundle) {
        const base = entry.name.slice(0, -4).trim();
        if (!base) continue;
        const info = readPlist(path.join(full, "Contents/Info.plist"));
        const bundleId = String(info?.CFBundleIdentifier || "");
        const names = [];
        const addName = (raw) => {
          const value = String(raw ?? "").trim();
          if (!value) return;
          if (!names.some((n) => n.toLowerCase() === value.toLowerCase()))
            names.push(value);
        };
        addName(base);
        if (info) {
          addName(info.CFBundleDisplayName);
          addName(info.CFBundleName);
        }
        for (const loc of LOCALIZED) {
          const strings = path.join(
            full,
            "Contents/Resources",
            loc,
            "InfoPlist.strings",
          );
          if (!fs.existsSync(strings)) continue;
          const local = readPlist(strings, true);
          if (local) {
            addName(local.CFBundleDisplayName);
            addName(local.CFBundleName);
          }
        }
        const identity = bundleId || fs.realpathSync(full) || full;
        if (!seenBundle.has(identity)) {
          seenBundle.add(identity);
          apps.push({
            name: base,
            bundleId: bundleId || undefined,
            path: full,
            aliases: names,
          });
        }
        addProgram(base, full);
        for (const alias of [info?.CFBundleDisplayName, info?.CFBundleName])
          addAlias(alias, full);
        for (const alias of names) addAlias(alias, full);
        if (bundleId) addAlias(bundleId, full);
      } else if (
        depth > 0 &&
        entry.isDirectory() &&
        !entry.name.endsWith(".app")
      )
        scan(full, depth - 1);
    }
  };
  for (const [dir, depth] of roots) scan(dir, depth);
  // Apply localized spoken aliases to matching bundles.
  for (const app of apps) {
    const extra =
      EXTRA_ALIASES[app.name.toLowerCase()] ||
      (app.bundleId && EXTRA_ALIASES[String(app.bundleId).toLowerCase()]) ||
      [];
    for (const raw of extra) {
      const alias = String(raw).trim();
      if (!alias) continue;
      if (!app.aliases.some((n) => n.toLowerCase() === alias.toLowerCase()))
        app.aliases.push(alias);
      addAlias(alias, app.path);
    }
  }
  return { apps, programs, aliases };
}

// App names that are safe and useful as streaming hotwords: user apps always,
// system apps only through localized (e.g. Chinese) names, never generic
// English words such as Mail / Notes / Music that would cause false hits.
function catalogHotwordNames(apps = []) {
  const names = [];
  for (const app of apps) {
    const system = /^\/System\//.test(app.path || "");
    for (const alias of app.aliases || [app.name]) {
      const value = String(alias || "").trim();
      if (!value) continue;
      if (system && !/[\u3400-\u9fff]/u.test(value)) continue;
      names.push(value);
    }
    if (!system) names.push(app.name);
  }
  return names;
}

module.exports = {
  PRIORITY_HOTWORDS,
  corrections,
  fixProperNouns,
  tokenCost,
  buildHotwords,
  scanAppDirectory,
  catalogHotwordNames,
  defaultRoots,
};
