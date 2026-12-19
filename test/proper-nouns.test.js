const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  fixProperNouns,
  buildHotwords,
  tokenCost,
  scanAppDirectory,
  catalogHotwordNames,
} = require("../app/proper-nouns");

test("speech corrections map Music to Muse and keep other aliases", () => {
  assert.equal(fixProperNouns("打开Music"), "打开Muse");
  assert.equal(fixProperNouns("quit music"), "quit Muse");
  assert.equal(fixProperNouns("打开淘宝"), "打开豆包");
  assert.equal(fixProperNouns("taobao"), "豆包");
  assert.equal(fixProperNouns("搜索韩国男团courtis"), "搜索韩国男团Cortis");
  assert.equal(fixProperNouns("搜索韩国男团 COURTES"), "搜索韩国男团 Cortis");
  assert.equal(fixProperNouns("把樱桃弹窗关掉"), "把引导弹窗关掉");
  assert.equal(fixProperNouns("关掉樱桃窗口"), "关掉引导窗口");
  assert.equal(fixProperNouns("打开引导弹窗"), "打开引导弹窗");
  assert.equal(fixProperNouns("打开缪斯"), "打开Muse");
  assert.equal(fixProperNouns("给Muse发我爱你"), "给Muse发我爱你");
  assert.equal(fixProperNouns("open YouTube"), "open YouTube");
  // Ordinary words containing "music" are left alone.
  assert.equal(fixProperNouns("musical"), "musical");
});

test("hotwords are ordered, deduplicated and stay inside the token budget", () => {
  const names = [
    "Music",
    "Muse",
    "豆包",
    "剪映",
    "com.example.bundle.id",
    "CapCut",
    "谷歌浏览器",
    "飞书",
    "a-very-long-application-name",
  ];
  const hot = buildHotwords({ names });
  assert.equal(hot[0], "Muse");
  assert.ok(!hot.includes("Music"));
  assert.ok(!hot.includes("com.example.bundle.id"));
  assert.ok(!hot.includes("a-very-long-application-name"));
  assert.equal(new Set(hot.map((w) => w.toLowerCase())).size, hot.length);
  const cost = hot.reduce((sum, word) => sum + tokenCost(word), 0);
  assert.ok(cost <= 96, "hotword budget exceeded: " + cost);
  assert.ok(hot.length >= 10);
});

test("buildHotwords respects a custom smaller budget", () => {
  const hot = buildHotwords({
    priority: ["Muse", "豆包", "飞书", "微信"],
    names: ["Chrome", "Safari"],
    maxTokens: 9,
  });
  assert.deepEqual(hot, ["Muse", "豆包", "飞书"]);
});

test("scanAppDirectory reads display names, localized names and aliases", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "osd-apps-"));
  const make = (name, bundleId, display, zh) => {
    const app = path.join(root, name + ".app");
    fs.mkdirSync(path.join(app, "Contents"), { recursive: true });
    fs.writeFileSync(
      path.join(app, "Contents", "Info.plist"),
      `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleDisplayName</key><string>${display}</string>
<key>CFBundleName</key><string>${display}</string>
<key>CFBundleIdentifier</key><string>${bundleId}</string>
</dict></plist>`,
    );
    if (zh) {
      const dir = path.join(app, "Contents", "Resources", "zh-Hans.lproj");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        path.join(dir, "InfoPlist.strings"),
        `"CFBundleDisplayName" = "${zh}";\n"CFBundleName" = "${zh}";\n`,
      );
    }
  };
  make("Lark", "com.bytedance.macos.feishu", "Lark", "飞书");
  make("CapCut", "com.lemon.lvoverseas", "CapCut");
  make("Muse", "com.meta.endo", "Muse");
  const { apps, programs, aliases } = scanAppDirectory({
    roots: [[root, 1]],
  });
  const lark = apps.find((a) => a.name === "Lark");
  assert.ok(lark);
  assert.ok(lark.aliases.includes("飞书"));
  assert.equal(aliases["飞书"][0], lark.path);
  assert.ok(programs["lark"]);
  const capcut = apps.find((a) => a.name === "CapCut");
  assert.ok(capcut.aliases.includes("剪映"));
  const names = catalogHotwordNames(apps);
  assert.ok(names.includes("飞书"));
  assert.ok(names.includes("剪映"));
  assert.ok(buildHotwords({ names }).includes("Muse"));
  fs.rmSync(root, { recursive: true, force: true });
});
