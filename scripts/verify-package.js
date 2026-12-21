// Cross-packaging needs the destination's optional Koffi dependency too.
const { existsSync } = require("node:fs");
const { join } = require("node:path");
module.exports = async ({
  appOutDir,
  electronPlatformName,
  arch,
  packager,
}) => {
  const cpu = require("builder-util").Arch[arch];
  const root =
    electronPlatformName === "darwin"
      ? join(
          appOutDir,
          packager.appInfo.productFilename + ".app",
          "Contents",
          "Resources",
        )
      : join(appOutDir, "resources");
  const entries = require("@electron/asar")
    .listPackage(join(root, "app.asar"))
    .map((s) => s.replaceAll("\\", "/"));
  if (entries.some((name) => /^\/app\/controls\/review[.-]/u.test(name)))
    throw Error("Removed action panel found in packaged files");
  if (
    entries.some((n) =>
      /\/(?:profile-key-[^/]+|ark-config|model-profiles|preferences)\.json(?:\.|$)/i.test(
        n,
      ),
    )
  )
    throw Error("Private model configuration found in package");
  if (!entries.includes("/app/model-profiles.example.json"))
    throw Error("The profile template is missing");
  const extra = entries.find(
    (s) => !/^\/(app|assets|node_modules|package\.json)(\/|$)/.test(s),
  );
  if (extra || !entries.includes("/app/main.js"))
    throw Error(
      "Unexpected package contents: " + (extra || "missing app/main.js"),
    );
  const buildTool = entries.find((s) =>
    /\/node_modules\/(?:@electron\/asar|electron-builder|electron-winstaller|glob)\/package\.json$/.test(
      s,
    ),
  );
  if (buildTool)
    throw Error("Unexpected build dependency in app: " + buildTool);
  for (const file of [
    "/app/bar-bounds.js",
    "/app/gateway-url.js",
    "/app/chat-stream.js",
    "/app/controls/worker.js",
    "/app/controls/frame-check.js",
    "/app/controls/mac.js",
    "/app/controls/linux.js",
    "/app/controls/windows.js",
    "/app/label-worker.js",
    "/node_modules/tesseract-wasm/dist/tesseract-core.wasm",
    "/node_modules/tesseract-wasm/dist/tesseract-core-fallback.wasm",
    "/node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
  ]) {
    if (!entries.includes(file))
      throw Error("Missing application file: " + file);
  }
  if (electronPlatformName === "linux") return;
  const name = "koffi-" + electronPlatformName + "-" + cpu;
  if (
    !existsSync(
      join(
        root,
        "app.asar.unpacked",
        "node_modules",
        "@koromix",
        name,
        electronPlatformName + "_" + cpu,
        "koffi.node",
      ),
    )
  )
    throw Error(
      "Missing " +
        name +
        ". Install dependencies on the target platform before packaging.",
    );
};
