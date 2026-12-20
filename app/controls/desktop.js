const { setTimeout: wait } = require("node:timers/promises");

// All coordinates are logical desktop points. The main screen has origin
// (0, 0). Screens above it and to its left can have negative coordinates.
function layout(displays) {
  const tiles = displays.map(({ id, bounds }) => ({
    id: String(id),
    ...bounds,
  }));
  const x = Math.min(...tiles.map((t) => t.x));
  const y = Math.min(...tiles.map((t) => t.y));
  const width = Math.max(...tiles.map((t) => t.x + t.width)) - x;
  const height = Math.max(...tiles.map((t) => t.y + t.height)) - y;
  return { tiles, bounds: { x, y, width, height } };
}
function contains(box, point) {
  return (
    point.x >= box.x &&
    point.y >= box.y &&
    point.x < box.x + box.width &&
    point.y < box.y + box.height
  );
}
function pointFor(view, step) {
  const { x, y, width, height } = view.bounds;
  const p = {
    x: x + Math.min(width - 1, Math.round((step.x * width) / 1000)),
    y: y + Math.min(height - 1, Math.round((step.y * height) / 1000)),
  };
  if (!view.tiles.some((t) => contains(t, p)))
    throw Error("Paused · Target outside the displays.");
  return p;
}

// Use the public system pointer. The Dock can magnify as the cursor enters
// it. Re-read the application URL, hit test and bounds before mouse down.
// Return false ONLY before moving, when a system launch is still safe.
async function dockSwitch({
  dockPath,
  access,
  driver,
  cursor,
  displays,
  check,
  delay = wait,
}) {
  const locate = (point) => access.run("dock", { dockPath, point });
  const ensure = () => {
    check();
    if (driver.inputHeld())
      throw Error("Paused · Release the mouse and modifier keys.");
  };
  const center = (box) => ({
    x: Math.round(box.x + box.width / 2),
    y: Math.round(box.y + box.height / 2),
  });
  let last = cursor();
  const stable = () => {
    ensure();
    const pos = cursor();
    if (Math.hypot(pos.x - last.x, pos.y - last.y) > 3)
      throw Error("Paused · You moved the pointer.");
  };
  try {
    let box = await locate();
    stable();
    if (!box || !displays().some((d) => contains(d.bounds, center(box))))
      return false;
    for (let attempt = 0; attempt < 6; attempt++) {
      const next = center(box);
      // With magnification, the icon shifts against the direction of travel.
      // A damped correction converges instead of bouncing between neighbors.
      if (attempt && box.width > 44 && box.height > 44) {
        next.x = Math.round((next.x + last.x) / 2);
        next.y = Math.round((next.y + last.y) / 2);
      }
      if (!displays().some((d) => contains(d.bounds, next))) break;
      stable();
      driver.move(next);
      last = next;
      await delay(145);
      stable();
      box = await locate();
      stable();
      if (!box) break;
      if (Math.hypot(center(box).x - last.x, center(box).y - last.y) > 4)
        continue;
      const final = await locate(last);
      stable();
      if (
        !final ||
        Math.hypot(center(final).x - last.x, center(final).y - last.y) > 4 ||
        !contains(final, last) ||
        !contains(final, cursor())
      )
        break;
      driver.click(last, "left", 1);
      return true;
    }
    throw Error("Paused · The Dock icon moved or disappeared.");
  } finally {
    access.close();
  }
}
module.exports = { layout, pointFor, contains, dockSwitch };
