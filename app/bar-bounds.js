const compact = { width: 360, height: 62 };

// Keep the bar's top center as its anchor. A panel that grows near a
// display edge may have to shift, but closing it should undo that shift.
// Dragging either size establishes a new anchor on the current display.
class BarBounds {
  remember(bounds) {
    this.size = { width: bounds.width, height: bounds.height };
    this.center = bounds.x + bounds.width / 2;
    this.top = bounds.y;
    this.last = bounds;
  }
  place(area, current, height, settings = false) {
    const width = Math.min(
      area.width,
      settings ? (this.size?.width ?? 480) : compact.width,
    );
    if (settings && this.size) height = this.size.height;
    height = Math.min(
      area.height,
      settings ? area.height : 670,
      Math.max(compact.height, Math.ceil(height)),
    );
    if (!current) {
      this.center = area.x + area.width / 2;
      this.top = area.y + 12;
    } else if (current.x !== this.last?.x || current.y !== this.last?.y) {
      this.center = current.x + current.width / 2;
      this.top = current.y;
    }
    const x = Math.max(
      area.x,
      Math.min(
        Math.round(this.center - width / 2),
        area.x + area.width - width,
      ),
    );
    const y = Math.max(
      area.y,
      Math.min(this.top, area.y + area.height - height),
    );
    this.last = { x, y, width, height };
    return this.last;
  }
}
// Use global display coordinates, including screens above or left of the
// primary one. Preserve the grab offset even after reaching a screen edge.
function dragPosition(area, size, point, offset) {
  const clamp = (n, min, range) =>
    Math.max(min, Math.min(Math.round(n), min + range));
  return {
    x: clamp(point.x - offset.x, area.x, area.width - size.width),
    y: clamp(point.y - offset.y, area.y, area.height - size.height),
  };
}
// Resize relative to the initial mouse down so the opposite edges stay put.
function resizeSettings(area, start, edge, dx, dy) {
  const clamp = (n, min, max) => Math.min(max, Math.max(min, Math.round(n)));
  let { x, y, width, height } = start;
  const right = x + width,
    bottom = y + height;
  if (edge.includes("w")) {
    x = clamp(x + dx, area.x, Math.max(area.x, right - 440));
    width = right - x;
  }
  if (edge.includes("e"))
    width = clamp(width + dx, 440, area.x + area.width - x);
  if (edge.includes("n")) {
    y = clamp(y + dy, area.y, Math.max(area.y, bottom - 360));
    height = bottom - y;
  }
  if (edge.includes("s"))
    height = clamp(height + dy, 360, area.y + area.height - y);
  return { x, y, width, height };
}
module.exports = { compact, BarBounds, dragPosition, resizeSettings };
