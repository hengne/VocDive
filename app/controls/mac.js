// Utility process. AX identities are retained locally. No window titles, field
// contents, AXValue attributes or native pointers leave this adapter.
const { randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { cleanName } = require("./map");

const roles = new Map([
  ["AXButton", "button"],
  ["AXLink", "link"],
  ["AXCheckBox", "checkbox"],
  ["AXTab", "tab"],
  ["AXTabButton", "tab"],
  ["AXRadioButton", "radio"],
  ["AXMenuItem", "menuitem"],
  ["AXSwitch", "switch"],
  ["AXPopUpButton", "popupbutton"],
  ["AXMenuButton", "menubutton"],
  ["AXSlider", "slider"],
  ["AXDisclosureTriangle", "disclosure"],
]);
const containers = new Set([
  "AXGroup",
  "AXToolbar",
  "AXWebArea",
  "AXScrollArea",
  "AXSplitGroup",
  "AXTabGroup",
  "AXRadioGroup",
  "AXSheet",
  "AXDrawer",
  "AXPopover",
  "AXList",
  "AXTable",
  "AXOutline",
  "AXRow",
  "AXCell",
  "AXGrid",
  "AXMenu",
]);
const fields = ["id", "role", "name", "x", "y", "width", "height"];
const same = (a, b) => fields.every((key) => a[key] === b?.[key]);
// Every window of the active app is snapped in one pass, so panels and
// secondary windows are reachable without switching focus first.
const maxWindows = 16;
const maxQueue = 256;
const maxItems = 64;
const maxSurfaceItems = 48;

// Dock and Finder keep running for the whole session, so their PIDs are
// looked up once and reused for a few seconds at most.
const processIds = {};
function systemPid(name) {
  const at = Date.now();
  if (processIds[name] && at - processIds[name].at < 4000)
    return processIds[name].pid;
  let pid = 0;
  try {
    pid = Number(
      execFileSync("/usr/bin/pgrep", ["-x", name], {
        encoding: "utf8",
        timeout: 500,
      }).split("\n")[0],
    );
  } catch {}
  processIds[name] = { at, pid: Number.isInteger(pid) && pid > 0 ? pid : 0 };
  return processIds[name].pid;
}

// Some sessions (no active menu bar, non-GUI shells) make
// AXFocusedApplication return kAXErrorCannotComplete. lsappinfo names the
// frontmost application without Accessibility calls of its own.
function frontPid() {
  try {
    const asn = execFileSync("/usr/bin/lsappinfo", ["front"], {
      encoding: "utf8",
      timeout: 400,
    }).trim();
    if (!asn) return 0;
    const info = execFileSync(
      "/usr/bin/lsappinfo",
      ["info", "-only", "pid", asn],
      {
        encoding: "utf8",
        timeout: 400,
      },
    );
    const match = info.match(/pid\s*=\s*(\d+)/);
    return match ? Number(match[1]) : 0;
  } catch {
    return 0;
  }
}

function createAdapter(lib, lookupPid = systemPid, hostPid = process.pid) {
  const bind = (prototype) => lib.func(prototype);
  const trusted = bind("bool AXIsProcessTrusted(void)");
  const system = bind("void *AXUIElementCreateSystemWide(void)");
  let createApplication = null;
  try {
    createApplication = lib.func("void *AXUIElementCreateApplication(int pid)");
  } catch {}
  const getPid = bind("int AXUIElementGetPid(void *, _Out_ int *)");
  const timeout = bind("int AXUIElementSetMessagingTimeout(void *, float)");
  const attribute = bind(
    "int AXUIElementCopyAttributeValue(void *, void *, _Out_ void **)",
  );
  const multiple = bind(
    "int AXUIElementCopyMultipleAttributeValues(void *, void *, uint32_t, _Out_ void **)",
  );
  const children = bind(
    "int AXUIElementCopyAttributeValues(void *, void *, long, long, _Out_ void **)",
  );
  const hit = bind(
    "int AXUIElementCopyElementAtPosition(void *, float, float, _Out_ void **)",
  );
  const actions = bind("int AXUIElementCopyActionNames(void *, _Out_ void **)");
  const perform = bind("int AXUIElementPerformAction(void *, void *)");
  const unbox = bind("bool AXValueGetValue(void *, uint32_t, void *)");
  const retain = bind("void *CFRetain(void *)");
  const release = bind("void CFRelease(void *)");
  const equal = bind("bool CFEqual(void *, void *)");
  const type = bind("unsigned long CFGetTypeID(void *)");
  const bool = bind("bool CFBooleanGetValue(void *)");
  const length = bind("long CFStringGetLength(void *)");
  const makeString = bind(
    "void *CFStringCreateWithCString(void *, const char *, uint32_t)",
  );
  const getString = bind(
    "bool CFStringGetCString(void *, void *, long, uint32_t)",
  );
  const makeArray = bind("void *CFArrayCreate(void *, void **, long, void *)");
  const count = bind("long CFArrayGetCount(void *)");
  const at = bind("void *CFArrayGetValueAtIndex(void *, long)");
  const elementType = bind("unsigned long AXUIElementGetTypeID(void)")();
  const arrayType = bind("unsigned long CFArrayGetTypeID(void)")();
  const stringType = bind("unsigned long CFStringGetTypeID(void)")();
  const booleanType = bind("unsigned long CFBooleanGetTypeID(void)")();
  const urlType = bind("unsigned long CFURLGetTypeID(void)")?.();
  const urlPath = bind("void *CFURLCopyFileSystemPath(void *, int)");
  const valueType = bind("unsigned long AXValueGetTypeID(void)")();
  const utf8 = 0x08000100;

  function string(ref) {
    if (!ref || type(ref) !== stringType || length(ref) > 96) return "";
    const buf = Buffer.alloc(384);
    if (!getString(ref, buf, buf.length, utf8)) return "";
    const text = buf.toString("utf8", 0, buf.indexOf(0));
    return text.length === length(ref) ? text : "";
  }
  function flag(ref) {
    return ref != null && type(ref) === booleanType ? bool(ref) : null;
  }
  function pid(el) {
    const out = [0];
    return el && type(el) === elementType && !getPid(el, out) ? out[0] : 0;
  }
  function bounds(position, size) {
    // kAXValueTypeCGPoint and kAXValueTypeCGSize both store two CGFloats.
    const point = new Float64Array(2),
      extent = new Float64Array(2);
    if (
      !position ||
      !size ||
      type(position) !== valueType ||
      type(size) !== valueType ||
      !unbox(position, 1, point) ||
      !unbox(size, 2, extent)
    )
      return null;
    const [x, y] = point,
      [width, height] = extent;
    return [x, y, width, height].every(Number.isFinite) &&
      width > 0 &&
      height > 0
      ? { x, y, width, height }
      : null;
  }

  let saved, originalWindow, initialWindows;
  function dispose() {
    if (originalWindow) release(originalWindow);
    originalWindow = null;
    initialWindows?.forEach((w) => release(w));
    initialWindows = undefined;
    if (!saved) return;
    for (const w of saved.windows) {
      for (const { el } of w.items) release(el);
      release(w.el);
    }
    for (const surface of saved.surfaces || [])
      for (const { el } of surface.items) release(el);
    saved = undefined;
  }

  function run(target, press, signal) {
    const reading = target === null;
    const fail = reading ? null : false;
    const previousSnapshot = saved;
    const deadline = performance.now() + (reading ? 420 : 360);
    const owned = [],
      keys = new Map();
    function check() {
      if (signal?.aborted || performance.now() >= deadline)
        throw Error("AX cancelled");
    }
    function own(ref) {
      if (!ref) throw Error("Missing AX result");
      owned.push(ref);
      return ref;
    }
    function key(name) {
      if (!keys.has(name)) keys.set(name, own(makeString(null, name, utf8)));
      return keys.get(name);
    }
    function copy(fn, el, ...args) {
      check();
      const out = [null];
      if (fn(el, ...args, out)) return null;
      return own(out[0]);
    }
    function read(el, ...names) {
      const id = names.join();
      if (!keys.has(id)) {
        keys.set(id, own(makeArray(null, names.map(key), names.length, null)));
      }
      const values = copy(multiple, el, keys.get(id), 0);
      if (
        !values ||
        type(values) !== arrayType ||
        count(values) !== names.length
      )
        return [];
      return names.map((_, i) => at(values, i));
    }

    try {
      check();
      if (!trusted()) return fail;
      // A dedicated short-lived helper retains the original window during a
      // user-requested close. Never read document names or cell contents.
      if (target?.windowPid) {
        const owner = target.windowPid;
        if (owner === hostPid || owner === process.pid) return null;
        const app = own(createApplication(owner));
        if (pid(app) !== owner || timeout(app, 0.09)) return null;
        const windows = copy(attribute, app, key("AXWindows"));
        if (!windows || type(windows) !== arrayType) return null;
        const front = flag(copy(attribute, app, key("AXFrontmost")));
        const focused = copy(attribute, app, key("AXFocusedWindow"));
        const list = Array.from({ length: count(windows) }, (_, i) =>
          at(windows, i),
        );
        const win = list.find((w) => focused && equal(w, focused));
        if (target.checkGallery && !initialWindows)
          initialWindows = list.map((w) => retain(w));
        if (!originalWindow && win) originalWindow = retain(win);
        const role = win && string(copy(attribute, win, key("AXSubrole")));
        const sheets = win && copy(attribute, win, key("AXSheets"));
        const dialog =
          !!win &&
          (role === "AXDialog" ||
            role === "AXSystemDialog" ||
            flag(copy(attribute, win, key("AXModal"))) === true ||
            !!(sheets && type(sheets) === arrayType && count(sheets)));
        // Excel can replace the template gallery with a workbook without
        // increasing AXWindows.count. Inspect only the top-level tab roles.
        let gallery = false,
          grid = false;
        if (
          target.checkGallery &&
          win &&
          !dialog &&
          role === "AXStandardWindow"
        ) {
          const nodes = copy(children, win, key("AXChildren"), 0, 32);
          if (nodes && type(nodes) === arrayType) {
            for (let i = 0; i < count(nodes); i++) {
              const child = at(nodes, i);
              const childRole = string(copy(attribute, child, key("AXRole")));
              if (childRole === "AXSplitGroup") grid = true;
              if (childRole !== "AXTabGroup") continue;
              const tabs = copy(children, child, key("AXChildren"), 0, 8);
              if (!tabs || type(tabs) !== arrayType) continue;
              for (let j = 0; j < count(tabs); j++) {
                if (
                  /^(?:New|新建|新增)$/iu.test(
                    string(copy(attribute, at(tabs, j), key("AXTitle"))),
                  )
                )
                  gallery = true;
              }
            }
          }
        }
        return {
          gallery,
          // Compare every pre-existing window. A focus change alone cannot
          // turn another workbook into evidence of successful creation.
          newWorkbook: !!(
            initialWindows &&
            win &&
            grid &&
            !gallery &&
            !initialWindows.some((old) => equal(old, win))
          ),
          front: front === true,
          dialog,
          count: list.length,
          standard:
            role === "AXStandardWindow" &&
            flag(copy(attribute, win, key("AXMinimized"))) === false,
          focus: win
            ? equal(win, originalWindow)
              ? "original"
              : "other"
            : null,
          originalPresent:
            !!originalWindow && list.some((w) => equal(w, originalWindow)),
        };
      }
      const desktop = own(system());
      function activeApp() {
        // Setting a timeout on the system-wide object changes the entire
        // process. Limit individual application/element calls instead.
        function usable(app, owner) {
          if (
            owner <= 0 ||
            owner === process.pid ||
            owner === hostPid ||
            timeout(app, 0.04)
          )
            return null;
          const [front, hidden] = read(app, "AXFrontmost", "AXHidden");
          if (flag(front) !== true || flag(hidden) !== false) return null;
          return { app, owner };
        }
        const fromSystem = copy(
          attribute,
          desktop,
          key("AXFocusedApplication"),
        );
        const found = usable(fromSystem, pid(fromSystem));
        if (found) return found;
        if (!createApplication) return null;
        const owner = frontPid();
        if (owner <= 0 || owner === process.pid || owner === hostPid)
          return null;
        let app;
        try {
          app = own(createApplication(owner));
        } catch {
          return null;
        }
        return usable(app, owner);
      }
      function windowRect(win) {
        const [role, minimized, pos, size] = read(
          win,
          "AXRole",
          "AXMinimized",
          "AXPosition",
          "AXSize",
        );
        const rect = bounds(pos, size);
        if (!rect || string(role) !== "AXWindow" || flag(minimized))
          return null;
        return rect;
      }
      function windowsOf({ app, owner }, focusedFirst) {
        const list = [];
        const array = copy(attribute, app, key("AXWindows"));
        if (array && type(array) === arrayType) {
          for (let i = 0; i < Math.min(maxWindows, count(array)); i++) {
            const win = at(array, i);
            if (pid(win) !== owner || timeout(win, 0.04)) continue;
            const rect = windowRect(win);
            if (rect) list.push({ el: win, rect });
          }
        }
        if (!list.length) {
          // Apps or harnesses without AXWindows still expose AXFocusedWindow.
          const win = copy(attribute, app, key("AXFocusedWindow"));
          if (win && pid(win) === owner && !timeout(win, 0.04)) {
            const rect = windowRect(win);
            if (rect) list.push({ el: win, rect });
          }
        }
        if (focusedFirst && list.length > 1) {
          const focused = copy(attribute, app, key("AXFocusedWindow"));
          if (focused)
            list.sort(
              (a, b) =>
                Number(equal(b.el, focused)) - Number(equal(a.el, focused)),
            );
        }
        return list;
      }
      // The app must stay frontmost and every snapped window must keep the
      // same element identity, count and rectangle between check and action.
      function unchanged(live, expected) {
        if (!live) return false;
        const fresh = windowsOf(live, false);
        const [front, hidden] = read(live.app, "AXFrontmost", "AXHidden");
        if (flag(front) !== true || flag(hidden) !== false) return false;
        if (fresh.length !== expected.length) return false;
        return expected.every((w) => {
          const now = fresh.find((f) => equal(f.el, w.el));
          return (
            now &&
            ["x", "y", "width", "height"].every(
              (k) => now.rect[k] === w.rect[k],
            )
          );
        });
      }

      const queue = [],
        items = [];
      function enqueue(entry) {
        const room = maxQueue - queue.length;
        if (!room) return;
        const list =
          copy(children, entry.el, key("AXVisibleChildren"), 0, room) ||
          copy(children, entry.el, key("AXChildren"), 0, room);
        if (!list || type(list) !== arrayType) return;
        for (let i = 0; i < Math.min(room, count(list)); i++)
          queue.push({ ...entry, el: at(list, i) });
      }

      function inspect(entry, owner) {
        const { el, rect, winEl } = entry;
        if (pid(el) !== owner || timeout(el, 0.04)) return null;
        const [kind, sub, hidden, enabled] = read(
          el,
          "AXRole",
          "AXSubrole",
          "AXHidden",
          "AXEnabled",
        );
        const role = string(kind),
          subrole = string(sub);
        if (
          flag(hidden) ||
          flag(enabled) === false ||
          subrole === "AXSecureTextField"
        )
          return null;
        if (containers.has(role)) {
          enqueue(entry);
          return null;
        }
        if (!roles.has(role) || flag(enabled) !== true) return null;
        // Only request labels on known controls. Never visit a field's children.
        const [parent, pos, size, title, description] = read(
          el,
          "AXWindow",
          "AXPosition",
          "AXSize",
          "AXTitle",
          "AXDescription",
        );
        if (pid(parent) !== owner || !equal(winEl, parent)) return null;
        const box = bounds(pos, size);
        if (!box) return null;
        if (
          box.x < rect.x ||
          box.x + box.width > rect.x + rect.width ||
          box.y < rect.y ||
          box.y + box.height > rect.y + rect.height
        )
          return null;
        const name = cleanName(string(title) || string(description));
        if (!name) return null;
        // System-wide AX hit testing respects z order, including other apps
        // and the desktop. A control covered by another window is omitted.
        const top = copy(
          hit,
          desktop,
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        if (!top) return null;
        let onTop = equal(el, top);
        if (!onTop) {
          if (pid(top) !== owner || timeout(top, 0.04)) return null;
          const [topKind, topParent] = read(top, "AXRole", "AXParent");
          onTop =
            ["AXStaticText", "AXImage"].includes(string(topKind)) &&
            pid(topParent) === owner &&
            equal(el, topParent);
        }
        if (!onTop) return null;
        const canonical =
          subrole === "AXSwitch"
            ? "switch"
            : subrole === "AXTabButton"
              ? "tab"
              : roles.get(role);
        return { role: canonical, name, ...box };
      }

      // A direct switch can start on the desktop or from a panel with no
      // focused window. Read only the system Dock, never the browser tree.
      if (target?.dockPoint && !press) {
        const { x, y } = target.dockPoint;
        const top = copy(hit, desktop, x, y);
        if (!top || pid(top) !== lookupPid("Dock") || timeout(top, 0.03))
          return null;
        const readOne = (name) => copy(attribute, top, key(name));
        if (
          string(readOne("AXRole")) !== "AXDockItem" ||
          string(readOne("AXSubrole")) !== "AXApplicationDockItem" ||
          flag(readOne("AXEnabled")) === false ||
          flag(readOne("AXHidden"))
        )
          return null;
        const url = readOne("AXURL");
        if (!url || type(url) !== urlType) return null;
        const path = urlPath(url, 0);
        const file = path && string(own(path)).replace(/\/$/, "");
        const name = cleanName(string(readOne("AXTitle")));
        return file && name ? { file, name } : null;
      }
      if (target?.dockPath && !press) {
        const hits = surfaceEntries("dock", target.dockPath);
        return hits.length === 1 ? hits[0].box : null;
      }
      if (!reading) {
        const live = activeApp();
        if (!live || !saved || saved.used || live.owner !== saved.owner)
          return false;
        const sid = target?.window;
        if (sid === "__dock" || sid === "__desktop") {
          const kind = sid === "__dock" ? "dock" : "desktop";
          const group = saved.surfaces?.find((s) => s.id === sid);
          const item = group?.items.find(({ control }) =>
            same(control, target.control),
          );
          if (
            !item ||
            press ||
            pid(item.el) !== lookupPid(kind === "dock" ? "Dock" : "Finder")
          )
            return false;
          const now = surfaceEntries(kind).find((e) => equal(e.el, item.el));
          if (!now) return false;
          const current = {
            id: item.control.id,
            role: now.role,
            name: now.name,
            ...now.box,
          };
          if (!same(current, item.control)) return false;
          check();
          return true;
        }
        const entry = saved.windows.find((w) => w.id === target?.window);
        if (!entry) return false;
        const item = entry.items.find(({ control }) =>
          same(control, target.control),
        );
        if (!item || (press && item.control.role !== "button")) return false;
        const { el, control } = item;
        const action = key("AXPress");
        if (control.role === "button") {
          const list = copy(actions, el);
          if (!list || type(list) !== arrayType || count(list) > 64)
            return false;
          let supported = false;
          for (let i = 0; i < count(list); i++)
            if (equal(at(list, i), action)) supported = true;
          if (!supported) return false;
        }
        const liveControl = inspect(
          { el, rect: entry.rect, winEl: entry.el },
          live.owner,
        );
        if (
          !liveControl ||
          !same({ id: control.id, ...liveControl }, control) ||
          !unchanged(live, saved.windows)
        )
          return false;
        // Preserve identity across a fresh snapshot, but never replay an
        // activation, including when the application fails to acknowledge it.
        if (press) saved.used = true;
        check();
        return !press || perform(el, action) === 0;
      }

      // The Dock and Finder's desktop icons live outside the frontmost app's
      // windows, so they are read as their own surfaces with stable group ids.
      function onTop(el, owner, box) {
        const top = copy(
          hit,
          desktop,
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        if (!top) return false;
        if (equal(el, top)) return true;
        if (pid(top) !== owner || timeout(top, 0.02)) return false;
        let cur = top;
        for (let i = 0; i < 3; i++) {
          const [parent] = read(cur, "AXParent");
          if (!parent || pid(parent) !== owner) return false;
          if (equal(parent, el)) return true;
          cur = parent;
        }
        return false;
      }
      // AXUIElementCopyMultipleAttributeValues returns empty arrays for Dock
      // and desktop elements, so surface reads go attribute by attribute.
      function surfaceEntries(kind, wanted) {
        if (!createApplication) return [];
        const owner = lookupPid(kind === "dock" ? "Dock" : "Finder");
        if (!owner || owner === process.pid || owner === hostPid) return [];
        const app = own(createApplication(owner));
        if (timeout(app, 0.04)) return [];
        const top = copy(attribute, app, key("AXChildren"));
        if (!top || type(top) !== arrayType) return [];
        const one = (el, name) => copy(attribute, el, key(name));
        const out = [];
        const take = (el, role, ownerPid) => {
          if (out.length >= maxSurfaceItems) return;
          if (pid(el) !== ownerPid || timeout(el, 0.03)) return;
          if (wanted) {
            const url = one(el, "AXURL");
            if (!url || type(url) !== urlType) return;
            const file = urlPath(url, 0);
            if (!file || string(own(file)).replace(/\/$/, "") !== wanted)
              return;
          }
          const kindRole = one(el, "AXRole");
          const sub = one(el, "AXSubrole");
          const hidden = one(el, "AXHidden");
          const enabled = one(el, "AXEnabled");
          const pos = one(el, "AXPosition");
          const size = one(el, "AXSize");
          const title = one(el, "AXTitle");
          const desc = one(el, "AXDescription");
          if (
            string(kindRole) !== role ||
            flag(hidden) ||
            flag(enabled) === false
          )
            return;
          if (kind === "dock" && string(sub) !== "AXApplicationDockItem")
            return;
          const box = bounds(pos, size);
          const name = cleanName(string(title) || string(desc));
          if (!box || !name || !onTop(el, ownerPid, box)) return;
          if (
            wanted &&
            target.point &&
            !onTop(el, ownerPid, { ...target.point, width: 0, height: 0 })
          )
            return;
          out.push({
            el,
            owner: ownerPid,
            role: kind === "dock" ? "dockitem" : "desktopicon",
            name,
            box,
          });
        };
        for (let i = 0; i < Math.min(8, count(top)); i++) {
          const root = at(top, i);
          const rootRole = string(one(root, "AXRole"));
          if (rootRole !== "AXScrollArea" && rootRole !== "AXList") continue;
          if (kind === "dock") {
            if (rootRole !== "AXList") continue;
            const kids = copy(children, root, key("AXChildren"), 0, 128);
            if (!kids || type(kids) !== arrayType) continue;
            for (let j = 0; j < Math.min(96, count(kids)); j++)
              take(at(kids, j), "AXDockItem", owner);
            continue;
          }
          // Desktop icons: AXScrollArea > AXGroup > AXImage, up to 3 levels.
          let level = [root];
          for (let depth = 0; depth < 4 && level.length; depth++) {
            const next = [];
            for (const parent of level) {
              const kids = copy(children, parent, key("AXChildren"), 0, 128);
              if (!kids || type(kids) !== arrayType) continue;
              for (let j = 0; j < Math.min(96, count(kids)); j++) {
                const kid = at(kids, j);
                if (string(one(kid, "AXRole")) === "AXImage")
                  take(kid, "AXImage", owner);
                else next.push(kid);
              }
            }
            level = next;
          }
        }
        return out;
      }

      const active = activeApp();
      if (!active) return fail;
      const { owner } = active;
      const windows = windowsOf(active, true);
      if (!windows.length) return fail;
      for (const w of windows) {
        const prior = saved?.windows.find((p) => equal(p.el, w.el));
        w.id = prior?.id ?? randomUUID();
        w.items = [];
        w.entry = { winEl: w.el, rect: w.rect, bucket: w };
        enqueue({ ...w.entry, el: w.el });
      }
      for (const entry of queue) {
        if (items.length >= maxItems || performance.now() > deadline - 30)
          break;
        const data = inspect(entry, owner);
        if (!data) continue;
        if (items.some((item) => equal(item.el, entry.el))) continue;
        const prior = saved?.windows
          .flatMap((w) => w.items)
          .find((item) => equal(item.el, entry.el));
        const item = {
          el: entry.el,
          control: { id: prior?.control.id ?? randomUUID(), ...data },
        };
        entry.bucket.items.push(item);
        items.push(item);
      }
      if (!unchanged(active, windows)) return null;
      check();
      const surfaces = [];
      for (const [id, kind] of [
        ["__dock", "dock"],
        ["__desktop", "desktop"],
      ]) {
        if (performance.now() > deadline - 20) break;
        const entries = surfaceEntries(kind);
        if (!entries.length) continue;
        const priorItems =
          previousSnapshot?.surfaces?.find((s) => s.id === id)?.items ?? [];
        surfaces.push({
          id,
          kind,
          items: entries.map((entry) => {
            const prior = priorItems.find((p) => equal(p.el, entry.el));
            return {
              el: retain(entry.el),
              control: {
                id: prior?.control.id ?? randomUUID(),
                role: entry.role,
                name: entry.name,
                ...entry.box,
              },
            };
          }),
        });
      }
      const focused = copy(attribute, active.app, key("AXFocusedWindow"));
      const focusedId =
        (focused && windows.find((w) => equal(w.el, focused))?.id) ??
        windows[0].id;
      dispose();
      saved = {
        owner,
        used: false,
        windows: windows.map((w) => ({
          el: retain(w.el),
          id: w.id,
          rect: w.rect,
          items: w.items.map((item) => ({
            el: retain(item.el),
            control: item.control,
          })),
        })),
        surfaces,
      };
      const groups = windows.map((w) => ({
        id: w.id,
        controls: w.items.map(({ control }) => ({ ...control })),
      }));
      for (const surface of surfaces)
        groups.push({
          id: surface.id,
          controls: surface.items.map(({ control }) => ({ ...control })),
        });
      const flat = groups.flatMap((g) => g.controls);
      return { window: focusedId, controls: flat, windows: groups };
    } catch {
      return fail;
    } finally {
      if (reading && saved === previousSnapshot) dispose();
      while (owned.length) release(owned.pop());
    }
  }
  return {
    windowState: ({ windowPid, checkGallery, signal }) =>
      run({ windowPid, checkGallery }, false, signal),
    dockAt: ({ dockPoint, signal }) =>
      dockPoint && run({ dockPoint }, false, signal),
    dock: ({ dockPath, point, signal }) =>
      dockPath && run({ dockPath, point }, false, signal),
    snapshot: ({ signal } = {}) => run(null, false, signal),
    matches: (target) => run(target ?? {}, false, target?.signal),
    press: (target) => run(target ?? {}, true, target?.signal),
    dispose,
  };
}

module.exports = { createAdapter };
if (process.platform === "darwin") {
  const lib = require("koffi").load(
    "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
  );
  const adapter = createAdapter(
    lib,
    systemPid,
    process.parentPort ? Number(process.argv[2]) : process.pid,
  );
  process.once("exit", adapter.dispose);
  Object.assign(module.exports, adapter);
}
