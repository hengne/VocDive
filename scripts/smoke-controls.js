// Verify target stability without sending real input.
const { nativeImage } = require("electron");
const assert = require("node:assert/strict");
const { patchMatches } = require("../app/controls/frame-check");
module.exports = async function checkControls(bar) {
  const step = { action: "click", x: 500, y: 500 };
  const image = (value) =>
    nativeImage
      .createFromBitmap(Buffer.alloc(320 * 140 * 4, value), {
        width: 320,
        height: 140,
      })
      .toDataURL();
  const frame = image(255);
  assert.equal(patchMatches(frame, frame, step), true);
  assert.equal(patchMatches(frame, image(0), step), false);
  assert.equal(patchMatches("", "", step), false);
  console.log("Pointer target checks passed");
};
