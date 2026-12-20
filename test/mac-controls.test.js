const test = require("node:test");
const assert = require("node:assert/strict");
const { createAdapter } = require("../app/controls/mac");

// Synthetic Core Foundation and AX objects only. Never query the desktop.
function fixture(t) {
  const point = (x, y) => ({ kind: 1, pair: [x, y] });
  const size = (w, h) => ({ kind: 2, pair: [w, h] });
  const pid = process.pid + 1;
  const win = {
    pid,
    AXRole: "AXWindow",
    AXTitle: "private window",
    AXPosition: point(-800, 0),
    AXSize: size(800, 600),
    AXChildren: [],
  };
  const app = { pid, AXFrontmost: true, AXHidden: false, AXFocusedWindow: win };
  const desktop = { AXFocusedApplication: app };
  const state = {
    trusted: true,
    app,
    win,
    extraWindows: [],
    performed: [],
    reads: [],
    hits: [],
  };
  function add(overrides = {}) {
    const el = {
      pid,
      AXRole: "AXButton",
      AXTitle: "Save",
      AXWindow: win,
      AXEnabled: true,
      AXPosition: point(-750 + 100 * win.AXChildren.length, 75.5),
      AXSize: size(80, 30),
      actions: ["AXPress"],
      ...overrides,
    };
    win.AXChildren.push(el);
    return el;
  }
  const button = add();
  const dockItem = {
    pid: pid + 10,
    AXRole: "AXDockItem",
    AXSubrole: "AXApplicationDockItem",
    AXURL: { url: "/Applications/Microsoft Edge.app" },
    AXTitle: "Microsoft Edge",
    AXPosition: point(30, -60),
    AXSize: size(48, 48),
  };
  const dock = {
    pid: pid + 10,
    AXChildren: [{ AXRole: "AXList", AXChildren: [dockItem] }],
  };
  const refs = new Map();
  function retain(ref) {
    refs.set(ref, (refs.get(ref) || 0) + 1);
    return ref;
  }
  function put(out, value) {
    if (value == null) return -25205;
    out[0] = retain(value);
    return 0;
  }
  const api = {
    CFGetTypeID: (ref) =>
      ref.url
        ? "url"
        : Array.isArray(ref)
          ? "array"
          : ref.kind
            ? "value"
            : typeof ref,
    CFURLGetTypeID: () => "url",
    CFURLCopyFileSystemPath: (url) => retain(url.url),
    AXUIElementCreateApplication: (owner) =>
      owner === dock.pid ? retain(dock) : null,
    AXUIElementGetTypeID: () => "object",
    CFArrayGetTypeID: () => "array",
    CFBooleanGetTypeID: () => "boolean",
    CFStringGetTypeID: () => "string",
    AXValueGetTypeID: () => "value",
    CFBooleanGetValue: (flag) => flag.valueOf(),
    CFStringCreateWithCString: (_, name) => retain(name),
    CFStringGetLength: (text) => text.length,
    CFStringGetCString: (text, buf) => buf.write(text) > 0,
    CFArrayCreate: (_, keys) => retain(keys),
    CFArrayGetCount: (list) => list.length,
    CFArrayGetValueAtIndex: (list, i) => list[i],
    CFEqual: (a, b) => a === b,
    CFRetain: retain,
    CFRelease(ref) {
      const n = refs.get(ref);
      if (n === 1) refs.delete(ref);
      else refs.set(ref, n - 1);
    },
    AXValueGetValue(ref, kind, out) {
      if (ref.kind !== kind) return false;
      out.set(ref.pair);
      return true;
    },
    AXIsProcessTrusted: () => state.trusted,
    AXUIElementCreateSystemWide: () => retain(desktop),
    AXUIElementSetMessagingTimeout: (el, seconds) =>
      +(el === desktop || seconds > 0.04),
    AXUIElementGetPid(el, out) {
      out[0] = el.pid;
      return 0;
    },
    AXUIElementCopyAttributeValue(el, key, out) {
      state.onFocus?.();
      return put(out, el[key]);
    },
    AXUIElementCopyMultipleAttributeValues(el, keys, _, out) {
      state.reads.push({ el, keys });
      return put(
        out,
        keys.map((key) => el[key]),
      );
    },
    AXUIElementCopyAttributeValues(el, key, start, limit, out) {
      return put(out, el[key]?.slice(start, start + limit));
    },
    AXUIElementCopyElementAtPosition(_, x, y, out) {
      state.hits.push([x, y]);
      return put(
        out,
        state.overlay ||
          (state.withDock && x === 54 && y === -36 && dockItem) ||
          [win, ...state.extraWindows]
            .flatMap((w) => w.AXChildren)
            .find((el) => {
              const [left, top] = el.AXPosition.pair,
                [width, height] = el.AXSize.pair;
              return left + width / 2 === x && top + height / 2 === y;
            }),
      );
    },
    AXUIElementCopyActionNames: (el, out) => put(out, el.actions),
    AXUIElementPerformAction(el, name) {
      state.performed.push([el, name]);
      return state.result || 0;
    },
  };
  const adapter = createAdapter(
    {
      func: (proto) => api[proto.match(/(\w+)\(/)[1]],
    },
    (name) => (state.withDock && name === "Dock" ? dock.pid : 0),
  );
  t.after(() => {
    adapter.dispose();
    assert.equal(refs.size, 0, "all copied and retained references released");
  });
  return Object.assign(state, adapter, { button, add });
}

function target(ax) {
  const { window, controls } = ax.snapshot();
  return { window, control: controls[0] };
}

test("macOS returns stable opaque IDs and absolute logical coordinates", (t) => {
  const ax = fixture(t);
  const first = target(ax);
  assert.deepEqual(target(ax), first);
  assert.deepEqual(first.control, {
    id: first.control.id,
    role: "button",
    name: "Save",
    x: -750,
    y: 75.5,
    width: 80,
    height: 30,
  });
  assert.doesNotMatch(JSON.stringify(first), /private window/);
  assert.deepEqual(ax.hits[0], [-710, 90.5]);
  assert.equal(ax.matches(first), true);
  assert.deepEqual(ax.performed, []);
  assert.equal(ax.press(first), true);
  assert.deepEqual(ax.performed, [[ax.button, "AXPress"]]);
  assert.equal(ax.press(first), false);
  assert.deepEqual(target(ax), first);
  ax.dispose();
  assert.equal(ax.press(first), false);
});

test("macOS omits sensitive labels, fields, hidden and off-window controls", (t) => {
  const ax = fixture(t);
  const field = ax.add({
    AXRole: "AXTextField",
    AXValue: "private",
    AXChildren: [ax.button],
  });
  ax.add({ AXHidden: true });
  ax.add({ AXEnabled: false });
  ax.add({ AXTitle: "sk-private" });
  ax.add({ AXTitle: "Bearer abc" });
  ax.add({ AXWindow: { ...ax.win } });
  ax.add({ AXTitle: "Off screen", AXPosition: { kind: 1, pair: [1000, 0] } });
  assert.deepEqual(
    ax.snapshot().controls.map((c) => c.name),
    ["Save"],
  );
  for (const { el, keys } of ax.reads) {
    assert.ok(!keys.includes("AXValue"));
    if (el === field || el === ax.win) assert.ok(!keys.includes("AXTitle"));
  }
});

test("macOS rejects stale data, other windows, overlays and unsupported actions", (t) => {
  const ax = fixture(t);
  const request = target(ax);
  for (const key of Object.keys(request.control)) {
    const control = { ...request.control, [key]: "changed" };
    assert.equal(ax.press({ ...request, control }), false);
  }
  for (const [obj, key, value] of [
    [ax, "trusted", false],
    [ax.app, "pid", process.pid],
    [ax.app, "AXFrontmost", false],
    [ax.app, "AXHidden", true],
    [ax.app, "AXFocusedWindow", { ...ax.win }],
    [ax.win, "AXMinimized", true],
    [ax.button, "AXTitle", "Send"],
    [ax.button, "AXHidden", true],
    [ax.button, "AXEnabled", false],
    [ax.button, "AXRole", "AXLink"],
    [ax.button, "actions", []],
    [ax.button.AXPosition.pair, 0, -749],
    [ax.button.AXSize.pair, 1, 31],
    [ax, "overlay", { ...ax.button }],
  ]) {
    const old = obj[key];
    obj[key] = value;
    assert.equal(ax.matches(request), false, key);
    assert.equal(ax.press(request), false, key);
    obj[key] = old;
  }
  assert.deepEqual(ax.performed, []);
});

test("macOS distinguishes replacement controls and invalidates failed observations", (t) => {
  const ax = fixture(t);
  const first = target(ax);
  ax.win.AXChildren[0] = { ...ax.button };
  const next = target(ax);
  assert.equal(next.window, first.window);
  assert.notEqual(next.control.id, first.control.id);
  assert.equal(ax.press(first), false);
  assert.equal(ax.matches(next), true);
  ax.trusted = false;
  assert.equal(ax.snapshot(), null);
  ax.trusted = true;
  assert.equal(ax.press(next), false);
  assert.deepEqual(ax.performed, []);
});

test("macOS accepts a caption only as a direct child of its control", (t) => {
  const ax = fixture(t);
  const request = target(ax);
  ax.overlay = { pid: ax.app.pid, AXRole: "AXStaticText", AXParent: ax.button };
  assert.equal(ax.matches(request), true);
  ax.overlay.AXRole = "AXLink";
  assert.equal(ax.matches(request), false);
  ax.overlay.AXRole = "AXImage";
  ax.overlay.AXParent = { ...ax.button };
  assert.equal(ax.matches(request), false);
  assert.deepEqual(ax.performed, []);
});

test("macOS stops after cancellation or lost focus at the last check, never retries a timeout", (t) => {
  const ax = fixture(t);
  const request = target(ax);
  const signal = { aborted: false };
  let n = 0;
  ax.onFocus = () => {
    if (++n === 2) signal.aborted = true;
  };
  assert.equal(ax.press({ ...request, signal }), false);
  n = 0;
  ax.onFocus = () => {
    if (++n === 2) ax.app.AXFrontmost = false;
  };
  assert.equal(ax.press(request), false);
  assert.deepEqual(ax.performed, []);
  ax.app.AXFrontmost = true;
  ax.result = -25204;
  assert.equal(ax.press(request), false);
  assert.equal(ax.press(request), false);
  assert.equal(ax.performed.length, 1);
});

test("macOS limits traversal and never presses non-buttons", (t) => {
  const ax = fixture(t);
  ax.button.AXRole = "AXLink";
  for (let i = 0; i < 400; i++) ax.add({ AXRole: "AXStaticText" });
  const request = target(ax);
  assert.equal(request.control.role, "link");
  assert.equal(
    ax.reads.filter(({ keys }) => keys.includes("AXSubrole")).length,
    256,
  );
  assert.equal(ax.matches(request), true);
  assert.equal(ax.press(request), false);
  assert.deepEqual(ax.performed, []);
});

test("macOS snaps every visible window and labels extra control roles", (t) => {
  const ax = fixture(t);
  const second = {
    pid: ax.app.pid,
    AXRole: "AXWindow",
    AXTitle: "second window",
    AXPosition: { kind: 1, pair: [-800, 700] },
    AXSize: { kind: 2, pair: [800, 600] },
    AXChildren: [],
  };
  ax.extraWindows.push(second);
  ax.app.AXWindows = [second, ax.win];
  const popup = {
    pid: ax.app.pid,
    AXRole: "AXPopUpButton",
    AXTitle: "Theme",
    AXWindow: ax.win,
    AXEnabled: true,
    AXPosition: { kind: 1, pair: [-650, 150] },
    AXSize: { kind: 2, pair: [90, 28] },
    actions: [],
  };
  ax.win.AXChildren.push(popup);
  const play = {
    pid: ax.app.pid,
    AXRole: "AXButton",
    AXTitle: "Play",
    AXWindow: second,
    AXEnabled: true,
    AXPosition: { kind: 1, pair: [-700, 800] },
    AXSize: { kind: 2, pair: [80, 30] },
    actions: ["AXPress"],
  };
  second.AXChildren.push(play);
  const snap = ax.snapshot();
  // The focused window is listed first, secondary windows follow.
  assert.deepEqual(
    snap.windows.map((g) => g.controls.map((c) => c.name)),
    [["Save", "Theme"], ["Play"]],
  );
  assert.deepEqual(
    snap.windows[0].controls.map((c) => c.role),
    ["button", "popupbutton"],
  );
  const request = {
    window: snap.windows[1].id,
    control: snap.windows[1].controls[0],
  };
  assert.equal(ax.matches(request), true);
  assert.equal(ax.press(request), true);
  assert.deepEqual(ax.performed, [[play, "AXPress"]]);
  second.AXMinimized = true;
  assert.equal(ax.matches(request), false);
});

test("Dock belongs to its own process and requires a live icon hit", (t) => {
  const ax = fixture(t);
  ax.withDock = true;
  const dockPath = "/Applications/Microsoft Edge.app";
  const snapshot = ax.snapshot();
  const window = snapshot.windows.find((w) => w.id === "__dock");
  const target = { window: window.id, control: window.controls[0] };
  assert(!JSON.stringify(snapshot).includes("/Applications/"));
  assert.equal(ax.matches(target), true);
  assert.deepEqual(ax.dockAt({ dockPoint: { x: 54, y: -36 } }), {
    name: "Microsoft Edge",
    file: dockPath,
  });
  assert.equal(ax.dockAt({ dockPoint: { x: 72, y: 10 } }), null);
  assert.equal(ax.press(target), false);
  assert.deepEqual(ax.dock({ dockPath, point: { x: 54, y: -36 } }), {
    x: 30,
    y: -60,
    width: 48,
    height: 48,
  });
  assert.equal(ax.dock({ dockPath, point: { x: 72, y: 10 } }), null);
  assert.equal(ax.dock({ dockPath: "/Fake/Microsoft Edge.app" }), null);
  ax.overlay = ax.button;
  assert.equal(ax.matches(target), false);
  assert.equal(ax.dock({ dockPath }), null);
  assert.deepEqual(ax.performed, []);
});
