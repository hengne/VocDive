const { setTimeout: wait } = require("node:timers/promises");
const {
  controlMap,
  hints,
  hit,
  nearest,
  pointTarget,
  findLabel,
} = require("./map");

const uncertain =
  "No visible change. Inspect the next image. Do not repeat this input or assume it worked.";
const changed =
  "The screen changed. Check the result in the new image before continuing.";
const navigation =
  /^(?:back|forward|previous page|next page|zoom in|zoom out|scroll up|scroll down|show more|show less|new tab|next tab|previous tab|新建标签页|上一个标签页|下一个标签页|search|find|play|pause|返回|后退|前进|上一页|下一页|放大|缩小|向上滚动|向下滚动|显示更多|收起|搜索|查找|播放|暂停)$/i;
const routineApp =
  /^(?:finder|files|calculator|calendar|notes|textedit|notepad|browser|default browser|safari|chrome|google chrome|firefox|microsoft edge|edge|brave|brave browser|arc|微软浏览器|mail|music|preview|pages|keynote|numbers|deepseek|doubao|lark|slack|wechat|desktop|downloads|documents|pictures|videos|访达|计算器|日历|备忘录|文本编辑|浏览器|邮件|音乐|预览|微信|飞书|豆包)$/iu;
const safeKey =
  /^(?:tab|shift\+tab|escape|left|right|up|down|home|end|pageup|pagedown|primary\+[lfta=\-1-9]|ctrl\+(?:shift\+)?tab)$/i;

// A model cannot grant itself permission with a "confirmed" flag or a reply.
// Unknown targets get the same review as explicitly sensitive ones.
function centered(step, item) {
  return (
    !!item && Math.abs(step.x - item.x) <= 1 && Math.abs(step.y - item.y) <= 1
  );
}
function centerButton(step, item) {
  return (
    step.action === "click" && item?.role === "button" && centered(step, item)
  );
}
function needsReview(step, item) {
  if (step.action.includes("click")) {
    if (!item || !centered(step, item)) return true;
    if (item.role === "dockitem" || item.role === "desktopicon")
      return (
        !routineApp.test(item.name) ||
        !["click", "double_click"].includes(step.action)
      );
    return !(
      step.action === "click" &&
      item.role === "button" &&
      navigation.test(item.name)
    );
  }
  if (step.action === "press") return !safeKey.test(step.text);
  if (step.action === "open") return !routineApp.test((step.text || "").trim());
  return !["move", "scroll", "wait", "label", "box", "line"].includes(
    step.action,
  );
}
const mutates = (s) =>
  s.action.includes("click") ||
  ["type", "press", "scroll", "open"].includes(s.action);
function signature({ action, x, y, dy, text }, item) {
  if (action.includes("click"))
    return JSON.stringify([
      action,
      ...(item
        ? [item.target.window, item.target.control.id]
        : [Math.round(x / 5), Math.round(y / 5)]),
    ]);
  if (action === "scroll") return JSON.stringify([action, dy]);
  return JSON.stringify([action, text]);
}
const stale = () => {
  throw Error("Paused · The target changed. Ask again.");
};

class Guard {
  constructor({
    access,
    bounds,
    read,
    approve,
    patchMatches,
    showLabel,
    delay = wait,
    resolveSwitch,
    pointerOnly = false,
    reviewAll = false,
    trusted = false,
  }) {
    Object.assign(this, {
      access,
      bounds,
      read,
      approve,
      patchMatches,
      showLabel,
      delay,
      resolveSwitch,
      pointerOnly,
      reviewAll,
      trusted,
    });
    this.reset();
  }
  reset() {
    this.controller?.abort();
    this.controller = new AbortController();
    this.access.close();
    this.observation = this.retry = this.cached = this.attempt = null;
    this.unverified = false;
    this.unverifiedFrame = null;
  }
  get signal() {
    return this.controller.signal;
  }
  map() {
    const bounds = this.bounds();
    if (!bounds) return Promise.resolve([]);
    return this.access.run("snapshot").then((s) => controlMap(s, bounds));
  }
  async point(text) {
    const label = pointTarget(text);
    if (!label) return false;
    const { signal } = this;
    const item = findLabel(await this.map(), label);
    if (
      !item ||
      signal.aborted ||
      !(await this.access.run("matches", item.target)) ||
      signal.aborted
    )
      return false;
    this.showLabel({ action: "label", text: label, x: item.x, y: item.y });
    return true;
  }
  // Start a read only for a command, never for idle live video. Without
  // permission to share labels, model inference starts without waiting for it.
  async observe(frame, share = false) {
    if (!frame) {
      this.observation = null;
      this.access.close();
      return "";
    }
    // Reading the accessibility tree can take hundreds of milliseconds or time
    // out on large web apps, so only start it when control hints are actually
    // shared. Coordinate clicks resolve a snapshot lazily only if needed.
    const current = (this.observation = {
      frame,
      map: share ? this.map() : null,
    });
    if (!share) return "";
    const controls = await current.map;
    return this.observation === current ? hints(controls) : "";
  }
  takeFrame() {
    const cached = this.cached;
    this.cached = null;
    return cached && performance.now() - cached.at < 180 ? cached.frame : null;
  }
  async before(step, check) {
    const { signal, observation } = this;
    this.cached = null;
    signal.throwIfAborted();
    const click = step.action.includes("click");
    // Only the local resolver can return an app. Do not accept a model
    // claim about the UI element or convert an arbitrary click into a launch.
    if (
      this.resolveSwitch &&
      !this.reviewAll &&
      observation?.frame &&
      (step.action === "open" ||
        (step.action === "click" &&
          step.ref == null &&
          step.x != null &&
          step.y != null))
    ) {
      const app = await this.resolveSwitch(step);
      signal.throwIfAborted();
      if (app) {
        await check();
        if (click) {
          const now = await this.read();
          signal.throwIfAborted();
          if (!this.patchMatches(observation.frame, now, step)) stale();
        }
        await check();
        signal.throwIfAborted();
        this.attempt = JSON.stringify(["switch", app.id]);
        if (
          this.attempt === this.retry ||
          (this.unverified && observation.frame === this.unverifiedFrame)
        )
          throw Error("Paused · That action had no visible effect.");
        return { switchTarget: app };
      }
    }
    let item = null,
      resolved = step;
    if (click && step.ref != null && observation) {
      if (!Number.isInteger(step.ref) || step.ref < 1)
        throw Error("Invalid control number");
      const list = await (observation.map ??= this.map());
      signal.throwIfAborted();
      item = list.find((c) => c.ref === step.ref) ?? null;
      if (!item)
        throw Error("Paused · That control number is not on the screen.");
      resolved = { ...step, x: item.x, y: item.y };
    } else if (
      click &&
      step.x != null &&
      step.y != null &&
      observation &&
      (!this.trusted || observation.map)
    ) {
      const list = await (observation.map ??= this.map());
      signal.throwIfAborted();
      item = hit(list, step.x, step.y);
      // Only a unique hit inside a known navigation target can be centered.
      // Never snap an unknown point to a nearby button.
      if (item && !this.trusted) {
        const centeredStep = { ...step, x: item.x, y: item.y };
        if (
          !needsReview(centeredStep, item) &&
          hit(list, item.x, item.y) === item
        )
          resolved = centeredStep;
      }
      if (this.trusted) {
        // Snap a slightly-off click onto a nearby small control (or the exact
        // center of the control it landed on) so tiny icon buttons hit.
        const near = item || nearest(list, step.x, step.y, 14);
        if (near) {
          item = near;
          resolved = { ...step, x: item.x, y: item.y };
        }
      }
    }
    step = resolved;
    if (mutates(step)) {
      this.attempt = signature(step, item);
      if (this.attempt === this.retry)
        throw Error("Paused · That action had no visible effect.");
      if (this.unverified && observation?.frame === this.unverifiedFrame)
        throw Error("Paused · Waiting for a new screen.");
    }
    // In trusted mode the user's spoken/written command is the final say.
    // Approval cards, pre-click snapshots and stability patches only add
    // latency and abort commands whenever the screen moves; act directly on
    // the coordinates from the latest frame instead.
    if (this.trusted) {
      await check();
      return item ? { step } : {};
    }
    const review =
      needsReview(step, item) ||
      (this.reviewAll &&
        !["wait", "label", "box", "line"].includes(step.action));
    if (!click && !review) return {};
    await check();
    const frame = observation?.frame ?? (await this.read());
    if (!observation) this.observation = { frame, map: null };
    signal.throwIfAborted();
    if (!frame) stale();
    if (review) {
      if (!(await this.approve({ step, item, frame, signal })))
        throw Error("Action cancelled");
      signal.throwIfAborted();
      await this.delay(85);
      signal.throwIfAborted();
      await check(true);
    }
    // A target must still look as it did in the proposal after confirmation.
    // This also protects unlabelled controls and apps with no accessibility API.
    {
      const now = await this.read();
      signal.throwIfAborted();
      if (!this.patchMatches(frame, now, step)) stale();
    }
    await check();
    if (!item) return { frame };
    if (!this.pointerOnly && centerButton(step, item)) {
      // Native activation can await a slow app. Preserve takeover while it runs.
      let paused;
      const poll = setInterval(
        () =>
          Promise.resolve()
            .then(() => check())
            .catch((error) => {
              if (!signal.aborted && !paused) {
                paused = error;
                this.access.close();
              }
            }),
        35,
      );
      let ok;
      try {
        ok = await this.access.run("press", { ...item.target, check });
      } finally {
        clearInterval(poll);
      }
      if (paused) throw paused;
      signal.throwIfAborted();
      // A timed-out activation may have succeeded. Never send a second click.
      if (!ok)
        throw Error(
          "Paused · Couldn’t confirm this button. No second click was sent.",
        );
      return { pressed: true };
    }
    return { frame, target: item.target, step };
  }
  async recheck({ target, frame }, step) {
    if (this.trusted) return;
    const { signal } = this;
    if (target && !(await this.access.run("matches", target))) stale();
    signal.throwIfAborted();
    const now = await this.read();
    signal.throwIfAborted();
    if (!this.patchMatches(frame, now, step)) stale();
  }
  async after(step, more) {
    if (!mutates(step)) return "";
    const { signal, observation } = this;
    if (!observation) return "";
    const next = async () => {
      signal.throwIfAborted();
      const frame = await this.read();
      signal.throwIfAborted();
      if (!frame) throw Error("No current screen. Paused.");
      return frame;
    };
    let frame = await next();
    // Wait briefly for slow but real transitions (app quit animation, page
    // load, a new window) instead of reporting "no visible change" at once.
    // Unchanged actions only pay a few short samples and never loop forever.
    const tries = this.trusted ? 2 : 4;
    const gap = this.trusted ? 95 : 130;
    for (let i = 0; i < tries && frame === observation.frame; i++) {
      await this.delay(gap);
      frame = await next();
    }
    this.unverified = frame === observation.frame;
    this.unverifiedFrame = this.unverified ? frame : null;
    this.retry = this.unverified ? this.attempt : null;
    // Never cache an unchanged pre-action frame: the model should get a fresh
    // look at the result (for example, an app that is still animating shut).
    this.cached = this.unverified ? null : { frame, at: performance.now() };
    // Another complete call can arrive in this same model response.
    // Keep its baseline, but never reuse the previous control identities.
    this.observation = { frame, map: null };
    return this.unverified
      ? uncertain + (more ? " Remaining actions were skipped." : "")
      : changed;
  }
}
module.exports = { Guard, needsReview, mutates };
