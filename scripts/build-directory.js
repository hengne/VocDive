// Regenerate app/app-directory.json: every locally installed macOS app and
// its spoken aliases. The packaged app refreshes its own copy at launch in
// ~/Library/Application Support/OpenSkydive/app-directory.json.
const fs = require("node:fs");
const path = require("node:path");
const { scanAppDirectory } = require("../app/proper-nouns");

if (process.platform !== "darwin") {
  console.error("This script only scans macOS applications.");
  process.exit(1);
}
const { apps } = scanAppDirectory();
const out = path.join(__dirname, "..", "app", "app-directory.json");
fs.writeFileSync(
  out,
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      count: apps.length,
      apps: apps.map(({ name, bundleId, path: bundlePath, aliases }) => ({
        name,
        ...(bundleId ? { bundleId } : {}),
        path: bundlePath,
        aliases,
      })),
    },
    null,
    2,
  ) + "\n",
);
console.log("Wrote " + apps.length + " apps to " + out);
