const test = require("node:test");
const assert = require("node:assert/strict");
const { Guard, needsReview } = require("../app/controls/guard");
const { controlMap, hints, hit, cleanName } = require("../app/controls/map");
const { Access } = require("../app/controls/platform");
const { saveConfig } = require("../app/providers");
const bounds = { x: 0, y: 0, width: 1200, height: 800 };
const click = { action: "click", x: 500, y: 500 };
const button = {
  id: "local-only-id",
  role: "button",
  name: "Search",
  x: 550,
  y: 380,
  width: 100,
  height: 40,
};
const view = (...controls) => ({ window: "private-window", controls });
const noop = async () => {};
function setup({
  snapshot = () => view(button),
  screen = [],
  allow = true,
  press = () => true,
  matches = () => true,
} = {}) {
  const events = [];
  const guard = new Guard({
    bounds: () => bounds,
    access: new Access(
      {
        snapshot,
        press: (arg) => {
          events.push("press");
          return press(arg);
        },
        matches: (arg) => {
          events.push("matches");
          return matches(arg);
        },
      },
      120,
    ),
    read: async () => screen.shift() ?? "before",
    patchMatches: (a, b) => a === b,
    approve: async (proposal) => {
      events.push("ask");
      return typeof allow === "function" ? allow(proposal) : allow;
    },
    showLabel: (s) => events.push(s),
    delay: noop,
  });
  return { guard, events };
}

test("only named, in-bounds controls are eligible and native identities stay private", () => {
  const list = controlMap(
    view(
      button,
      { ...button, role: "input" },
      { ...button, x: -2 },
      { ...button, height: Infinity },
      { ...button, name: "hello@example.net" },
    ),
    bounds,
  );
  assert.equal(list.length, 1);
  assert.equal(hit(list, 500, 500).target.control, button);
  assert.equal(hit([...list, ...list], 500, 500), null);
  assert.match(hints(list), /\[1,"button","Search",500,500\]/);
  assert.doesNotMatch(hints(list), /private-window|local-only-id|example/);
  for (const s of [
    "user@test.org",
    "secret",
    "sk-private",
    "Bearer abc",
    "otp code",
    "a\nDelete",
    "123 456 789",
    "https://example.org",
    "\u202Etxt",
    "x".repeat(97),
  ])
    assert.equal(cleanName(s), "");
  assert.equal(cleanName("  검색  "), "검색");
});
test("sharing is explicit, and changing a custom destination revokes it", () => {
  const prefs = {
    provider: "custom",
    model: "vision",
    baseUrl: "https://one.example/v1",
    key: "",
    preferences: "",
  };
  const initial = saveConfig({}, prefs, {}, {});
  assert.equal(initial.shareControls, false);
  const consent = saveConfig(
    initial,
    { ...prefs, shareControls: true },
    {},
    {},
  );
  assert.equal(consent.shareControls, true);
  assert.equal(
    saveConfig(
      consent,
      { ...prefs, baseUrl: "https://two.example/v1", shareControls: true },
      {},
      {},
    ).shareControls,
    false,
  );
  assert.equal(
    saveConfig(
      consent,
      { ...prefs, provider: "chatgpt", model: "vision" },
      {},
      {},
    ).shareControls,
    false,
  );
});
test("local detection starts with no wait for the helper, labels are optional", async () => {
  let release;
  const { guard } = setup({
    snapshot: () => new Promise((resolve) => (release = resolve)),
  });
  assert.equal(await guard.observe("before"), "");
  // No snapshot is started when control labels are not shared.
  assert.equal(release, undefined);
  const hint = guard.observe("before", true);
  release(view(button));
  assert.match(await hint, /Search/);
  const stale = guard.observe("before", true);
  guard.reset();
  release(view(button));
  assert.equal(await stale, "");
});
test("trusted guard skips snapshots, approvals and pre-click frame reads", async () => {
  let snapshots = 0,
    reads = 0,
    asks = 0;
  const guard = new Guard({
    trusted: true,
    bounds: () => bounds,
    access: new Access(
      {
        snapshot: () => {
          snapshots++;
          return view(button);
        },
      },
      120,
    ),
    read: async () => {
      reads++;
      return reads === 1 ? "after" : "again";
    },
    patchMatches: () => {
      throw Error("patch should not be compared");
    },
    approve: async () => {
      asks++;
      return true;
    },
    showLabel() {},
    delay: noop,
  });
  await guard.observe("before", false);
  const before = await guard.before(click, noop);
  assert.deepEqual(before, {});
  assert.equal(snapshots, 0);
  assert.equal(reads, 0);
  await guard.recheck(before, click);
  assert.equal(reads, 0);
  assert.match(await guard.after(click, false), /screen changed/);
  assert.equal(reads, 1);
  assert.equal(asks, 0);
  // Clicking by control number still resolves its center lazily.
  await guard.observe("after", false);
  const resolved = await guard.before({ action: "click", ref: 1 }, noop);
  assert.equal(snapshots, 1);
  assert.equal(resolved.step.x, 500);
  assert.equal(resolved.step.y, 500);
});
test("exact local pointing rechecks identity and never presses a button", async () => {
  const { guard, events } = setup();
  assert.equal(await guard.point("Point to the search button."), true);
  assert.deepEqual(events, [
    "matches",
    { action: "label", x: 500, y: 500, text: "search button" },
  ]);
  for (const args of [
    { snapshot: () => view(button, button) },
    { matches: () => false },
    { snapshot: () => null },
  ]) {
    const { guard, events } = setup(args);
    assert.equal(await guard.point("Highlight search"), false);
    assert(!events.includes("press"));
  }
});
test("only centered, checked navigation buttons skip review", async () => {
  const { guard, events } = setup({ screen: ["before", "after"] });
  await guard.observe("before");
  assert.deepEqual(await guard.before(click, noop), { pressed: true });
  assert.deepEqual(events, ["press"]);
  assert.match(await guard.after(click, false), /screen changed/);
  assert.equal(guard.takeFrame(), "after");
  assert.equal(guard.takeFrame(), null);
  for (const step of [
    { ...click, x: 509 },
    { ...click, action: "double_click" },
  ]) {
    const { guard, events } = setup({ allow: false });
    await guard.observe("before");
    await assert.rejects(guard.before(step, noop), /cancelled/);
    assert.deepEqual(events, ["ask"]);
  }
});
test("an approval applies once to the original target and cannot come from model text", async () => {
  const { guard, events } = setup({
    snapshot: () => view({ ...button, name: "Send" }),
    allow: false,
  });
  await guard.observe("before");
  await assert.rejects(
    guard.before({ ...click, confirmed: true, text: "approved" }, noop),
    /cancelled/,
  );
  assert.deepEqual(events, ["ask"]);
  for (const name of ["Send", "Buy now", "Delete", "Confirm", "Post", "전송"])
    assert(needsReview(click, { ...button, name, x: 500, y: 500 }));
  for (const step of [
    { action: "press", text: "enter" },
    { action: "press", text: "primary+shift+enter" },
    { action: "type", text: "text" },
    { action: "copy_region" },
    { action: "record" },
    click,
  ])
    assert(needsReview(step));
  assert(!needsReview({ action: "scroll", dy: 100 }));
});
test("if an approved target changes, or a native press fails, never retry with the pointer", async () => {
  for (const options of [
    { screen: ["changed"] },
    { press: () => false },
    {
      press: () => {
        throw Error("unavailable");
      },
    },
  ]) {
    const { guard, events } = setup({
      ...options,
      snapshot: () => view({ ...button, name: "Delete" }),
    });
    await guard.observe("before");
    await assert.rejects(guard.before(click, noop), /Paused/);
    assert.deepEqual(events, options.screen ? ["ask"] : ["ask", "press"]);
  }
});
test("a fresh patch is checked at the raw click even if the app lacks controls", async () => {
  const { guard, events } = setup({
    snapshot: () => null,
    screen: ["before", "moved"],
  });
  await guard.observe("before");
  const result = await guard.before(click, noop);
  await assert.rejects(guard.recheck(result, click), /changed/);
  assert.deepEqual(events, ["ask"]);
});
test("no progress stops a dependent batch and blocks even a slightly shifted repeat of a native press", async () => {
  const { guard, events } = setup();
  await guard.observe("before");
  await guard.before(click, noop);
  assert.match(
    await guard.after(click, true),
    /Remaining actions were skipped/,
  );
  assert(guard.unverified);
  await assert.rejects(
    guard.before({ action: "press", text: "enter" }, noop),
    /Waiting/,
  );
  await guard.observe("before");
  await assert.rejects(
    guard.before({ ...click, x: 501 }, noop),
    /no visible effect/,
  );
  assert.deepEqual(events, ["press"]);
  guard.reset();
  assert.equal(guard.unverified, false);
});
test("a late screen update is sampled once without sending more input", async () => {
  const { guard, events } = setup({
    screen: ["before", "before", "after", "after", "next"],
  });
  await guard.observe("before");
  await guard.before(click, noop);
  assert.match(await guard.after(click, false), /screen changed/);
  await guard.before(click, noop);
  assert.match(await guard.after(click, false), /screen changed/);
  assert.deepEqual(events, ["press", "press"]);
});
test("cancellation discards pending approval and verification", async () => {
  const { guard, events } = setup({
    snapshot: () => view({ ...button, name: "Pay" }),
    allow: () => {
      guard.reset();
      return true;
    },
  });
  await guard.observe("before");
  await assert.rejects(guard.before(click, noop), { name: "AbortError" });
  assert.deepEqual(events, ["ask"]);
  await guard.observe("before");
  guard.read = () => {
    guard.reset();
    return "after";
  };
  await assert.rejects(guard.after(click, false), { name: "AbortError" });
  assert.equal(guard.takeFrame(), null);
});
test("timeouts cancel a slow native request and discard its late result", async () => {
  const access = new Access(
    {
      snapshot: ({ signal }) =>
        new Promise((resolve) =>
          signal.addEventListener("abort", () => resolve(view(button))),
        ),
    },
    10,
  );
  assert.equal(await access.run("snapshot"), null);
});
test("a listed control number resolves to that control's center and cannot be forged", async () => {
  const { guard, events } = setup({ screen: ["before", "after"] });
  await guard.observe("before", true);
  const result = await guard.before(
    { action: "click", ref: 1, x: 1, y: 1 },
    noop,
  );
  // Pressed natively only because ref 1 resolved to the button's real center.
  assert.equal(result.pressed, true);
  assert.deepEqual(events, ["press"]);

  for (const ref of [9, 0, 1.5, "1"]) {
    const { guard } = setup();
    await guard.observe("before");
    await assert.rejects(
      guard.before({ action: "click", ref, x: 500, y: 500 }, noop),
      /control number|not on the screen/,
    );
  }
});
test("dock and desktop icons skip review; other buttons still require it", async () => {
  const dock = { ...button, role: "dockitem", name: "Finder" };
  const { guard, events } = setup({
    snapshot: () => view(dock),
    screen: ["before"],
  });
  await guard.observe("before");
  const result = await guard.before(
    { action: "click", ref: 1, x: 500, y: 500 },
    noop,
  );
  assert.equal(result.target.control.role, "dockitem");
  assert.equal(result.pressed, undefined);
  assert.equal(result.step.x, 500);
  assert.equal(result.step.y, 500);
  assert.deepEqual(events, []);

  const desk = { ...button, role: "desktopicon", name: "DeepSeek" };
  assert(
    !needsReview(
      { ...click, action: "double_click" },
      { ...desk, x: 500, y: 500 },
    ),
  );
});

test("trusted click snaps a near miss onto the nearest small control", async () => {
  let reads = 0;
  const guard = new Guard({
    trusted: true,
    bounds: () => bounds,
    access: new Access({ snapshot: () => view(button) }, 120),
    read: async () => (reads++ === 0 ? "before" : "after"),
    patchMatches: () => true,
    approve: async () => true,
    showLabel() {},
    delay: noop,
  });
  await guard.observe("before", true);
  // x=552 is just outside the button's right edge (541.7) but within the snap margin.
  const result = await guard.before({ action: "click", x: 552, y: 500 }, noop);
  assert.deepEqual(result.step, { action: "click", x: 500, y: 500 });
});
