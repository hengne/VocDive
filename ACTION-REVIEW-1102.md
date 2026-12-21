# VocDive 0.1.10 build 1102 · Original approval code

These historical excerpts were extracted directly from the installed application archive. They describe the old behavior.

## app/controls/guard.js · lines 34–53

```js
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
```

## app/controls/guard.js · lines 250–267

```js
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
```

## app/main.js · lines 224–229

```js
  approve: async (proposal) => {
    countControl("reviews");
    const allowed = await approve(proposal, tr);
    if (allowed) countControl("allowed");
    return allowed;
  },
```

## app/controls/review.js · lines 63–71

```js
function approve({ step, item, frame, signal }, tr) {
  if (signal.aborted || pending) return Promise.resolve(false);
  const click = step.action.includes("click");
  const details = click
    ? (item ? item.name + " · " : "") +
      Math.round(step.x / 10) +
      "%, " +
      Math.round(step.y / 10) +
      "%"
```

## app/controls/review.js · lines 178–194

```js
    panel
      .loadFile(path.join(__dirname, "review.html"))
      .then(() => {
        if (pending !== panel) return;
        panel.webContents.send("proposal", {
          action,
          details,
          picture,
          marker,
          shortcut: "",
          title: tr("VocDive · Review this action"),
          cancel: tr("Cancel"),
          allow: tr("Allow once"),
          note: tr("Check the active app before continuing. Esc cancels."),
        });
      })
      .catch(cancel);
```
