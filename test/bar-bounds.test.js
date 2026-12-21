const test = require("node:test");
const assert = require("node:assert/strict");
const { compact, BarBounds, dragPosition } = require("../app/bar-bounds");

const area = { x: -1440, y: 30, width: 1440, height: 850 };

test("the command bar is compact, settings expand around the same center", () => {
  const bar = new BarBounds();
  const initial = bar.place(area, null, 0);
  assert.deepEqual(initial, { x: -900, y: 42, width: 360, height: 62 });
  const settings = bar.place(area, initial, 622, true);
  assert.deepEqual(settings, { x: -960, y: 42, width: 480, height: 622 });
  assert.deepEqual(bar.place(area, settings, 61.5), initial);
});

test("a reply or settings near a display edge never loses the dragged position", () => {
  const bar = new BarBounds();
  const dragged = { x: -360, y: 818, ...compact };
  const answer = bar.place(area, dragged, 211);
  assert.equal(answer.y, 669);
  const settings = bar.place(area, answer, 622, true);
  assert.deepEqual(settings, { x: -480, y: 258, width: 480, height: 622 });
  assert.deepEqual(bar.place(area, settings, compact.height), dragged);
});

test("dragging Settings to another screen updates the anchor", () => {
  const bar = new BarBounds();
  const settings = bar.place(area, null, 590, true);
  const other = { x: 0, y: -900, width: 1600, height: 900 };
  const moved = { ...settings, x: 300, y: -777 };
  assert.deepEqual(bar.place(other, moved, 62), {
    x: 360,
    y: -777,
    ...compact,
  });
});

test("clamp to usable space on a small display", () => {
  const small = { x: 0, y: 22, width: 350, height: 514 };
  assert.deepEqual(new BarBounds().place(small, null, 800, true), small);
});

test("dragging from lower to upper display retains the pointer offset", () => {
  const above = { x: -534, y: -1410, width: 2560, height: 1357 };
  const offset = { x: 45, y: 24 };
  assert.deepEqual(dragPosition(above, compact, { x: 270, y: -900 }, offset), {
    x: 225,
    y: -924,
  });
  assert.deepEqual(
    dragPosition(above, compact, { x: -534, y: -1440 }, offset),
    { x: -534, y: -1410 },
  );
  assert.deepEqual(dragPosition(above, compact, { x: 2025, y: -1 }, offset), {
    x: 1666,
    y: -115,
  });
  assert.deepEqual(dragPosition(area, compact, { x: -200, y: 830 }, offset), {
    x: -360,
    y: 806,
  });
});

test("a dragged settings panel stays reachable on a smaller display", () => {
  const small = { x: 10, y: 24, width: 420, height: 450 };
  assert.deepEqual(
    dragPosition(
      small,
      { width: 480, height: 620 },
      { x: 300, y: 400 },
      { x: 32, y: 28 },
    ),
    { x: 10, y: 24 },
  );
});

const { resizeSettings } = require("../app/bar-bounds");

test("Settings resizes from all edges and corners, including negative display coordinates", () => {
  const start = { x: -900, y: 130, width: 480, height: 620 };
  for (const edge of ["n", "ne", "e", "se", "s", "sw", "w", "nw"]) {
    const next = resizeSettings(area, start, edge, 20, 40);
    assert.equal(next.x, start.x + (edge.includes("w") ? 20 : 0));
    assert.equal(next.y, start.y + (edge.includes("n") ? 40 : 0));
    assert.equal(next.x + next.width, -420 + (edge.includes("e") ? 20 : 0));
    assert.equal(next.y + next.height, 750 + (edge.includes("s") ? 40 : 0));
  }
  assert.deepEqual(resizeSettings(area, start, "nw", 900, 900), {
    x: -860,
    y: 390,
    width: 440,
    height: 360,
  });
  assert.deepEqual(resizeSettings(area, start, "se", 900, 900), {
    x: -900,
    y: 130,
    width: 900,
    height: 750,
  });
});

test("Settings keeps a manual size across redraws and reopening without resizing the command bar", () => {
  const bar = new BarBounds();
  const original = bar.place(area, null, 760, true);
  assert.equal(original.height, 760);
  const resized = resizeSettings(area, original, "se", 110, -220);
  bar.remember(resized);
  assert.deepEqual(bar.place(area, resized, 760, true), resized);
  const small = bar.place(area, resized, 62);
  assert.equal(small.width, 360);
  assert.deepEqual(bar.place(area, small, 760, true), resized);
});
