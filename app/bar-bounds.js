const compact = { width: 360, height: 62 };

// Keep the bar's top center as its anchor. A panel that grows near a
// display edge may have to shift, but closing it should undo that shift.
// Dragging either size establishes a new anchor on the current display.
class BarBounds {
  place(area, current, height, settings = false) {
    const width = Math.min(area.width, settings ? 480 : compact.width);
    height = Math.min(
      area.height,
      670,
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
module.exports = { compact, BarBounds, dragPosition };
