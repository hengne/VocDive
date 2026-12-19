const fs = require("node:fs");
const { Resvg } = require("@resvg/resvg-js");
for (const [source, target, width] of [
  ["docs/banner.svg", "docs/banner.png", 1800],
  ["docs/social.svg", "docs/social.png", 1280],
]) {
  const svg = new Resvg(fs.readFileSync(source), {
    fitTo: { mode: "width", value: width },
    font: { defaultFontFamily: "Arial" },
  });
  fs.writeFileSync(target, svg.render().asPng());
}
