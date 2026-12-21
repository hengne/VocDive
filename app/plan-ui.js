let prefs;

function silence() {
  const old = playback;
  playback = null;
  speaking = false;
  old?.close().catch(() => {});
  refresh();
}
async function playVoice(bytes) {
  silence();
  const ctx = (playback = new AudioContext({ sampleRate: 16000 }));
  const raw = new Int16Array(new Uint8Array(bytes).buffer);
  const buffer = ctx.createBuffer(1, raw.length, 16000);
  buffer.copyToChannel(
    Float32Array.from(raw, (v) => v / 32768),
    0,
  );
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.onended = () => {
    if (ctx === playback) {
      silence();
      sky.send("speechEnded");
    }
  };
  src.start();
  refresh();
  await ctx.resume();
}
function displayModel() {
  $("buildVersion").textContent = prefs.version;
  $("buildLocation").textContent =
    `v${prefs.version}${prefs.buildNumber ? " (" + prefs.buildNumber + ")" : ""} · ${prefs.bundlePath}`;
  $("badge").title = `VocDive ${prefs.version} · Drag to move`;
  const current = prefs.profiles.find((p) => p.id === prefs.modelId);
  $("activeModel").textContent =
    current.name === "DeepSeek V4.1 Flash 1214"
      ? "DeepSeek"
      : current.name === "Doubao Seed Evolving"
        ? "Doubao Seed"
        : current.name;
  $("activeModel").title = current.name;
  $("identity").hidden = false;
  input.readOnly = !prefs.onboarded;
  input.placeholder = prefs.onboarded ? "Describe a task…" : "Set up API key…";
  refresh();
}
function updateRights(rights, problem) {
  prefs.permissions = rights;
  const missing = [
    rights.input !== "ready" && "Accessibility",
    rights.screen !== "ready" && "Screen Recording",
  ].filter(Boolean);
  const ready =
    rights.input === "ready"
      ? "Mouse and keyboard ready. "
      : rights.screen === "ready"
        ? "Screen capture ready. "
        : "";
  $("settingsNote").textContent =
    problem ||
    (missing.length
      ? ready +
        missing.join(" and ") +
        " unavailable to this build. If already on, check the app version and signature."
      : "Screen and desktop control ready.");
  refresh();
  for (const [id, label] of Object.entries({
    input: "Accessibility",
    screen: "Screen Recording",
    mic: "Microphone",
  })) {
    const ok = rights[id] === "ready";
    $(id).textContent = (ok ? "✓ " : "") + label;
    $(id).disabled = ok;
    $(id).classList.toggle("required", !ok && id !== "mic");
  }
}
let savingKey = false;
function keyNote(text, error = false) {
  $("keyNote").textContent = text;
  $("keyNote").classList.toggle("error", error);
}
function renderProfiles() {
  for (const [select, adapter, selected] of [
    ["planModel", "chat-completions", prefs.modelId],
    ["asrModel", "doubao-asr", prefs.asrId],
    ["ttsModel", "doubao-tts", prefs.ttsId],
    ["keyModel", null, prefs.modelId],
  ]) {
    const el = $(select);
    const list = prefs.profiles.filter(
      (p) => !adapter || adapter === p.adapter,
    );
    el.replaceChildren(
      ...list.map((p) => {
        const label =
          select === "keyModel"
            ? p.id
            : list.some((other) => other !== p && other.name === p.name)
              ? p.id + " · " + p.name
              : p.name;
        const option = new Option(label, p.id);
        option.title = p.id + " · " + p.url;
        return option;
      }),
    );
    el.value = selected;
  }
  renderKey();
}
function profileFor(id) {
  return prefs.profiles.find((p) => p.id === $(id).value);
}
function renderKey() {
  const target = profileFor("keyModel");
  const saved = target.saved;
  $("arkKey").value = "";
  $("arkKey").placeholder = saved
    ? "Paste a replacement key"
    : "Paste your API key";
  $("keyState").textContent = saved ? "Saved" : "Not configured";
  $("keyState").classList.toggle("saved", saved);
  $("keyTarget").textContent = target.keyRef + " · " + target.url;
  $("storeKey").textContent = saved ? "Replace" : "Save key";
  $("storeKey").disabled = true;
  $("removeKey").hidden = !saved;
  $("generalSettings").hidden =
    !profileFor("planModel").saved || !!prefs.profileError;
  const shared = prefs.profiles.filter(
    (p) =>
      p.keyRef === target.keyRef &&
      (p.keyRef === "ark" ||
        (p.url === target.url && p.adapter === target.adapter)),
  ).length;
  keyNote(
    prefs.profileError ||
      (shared > 1
        ? "Shared by " + shared + " profiles. Changes affect all of them."
        : "Encrypted on this Mac for this endpoint."),
    !!prefs.profileError,
  );
  resizeBar();
}
for (const select of ["planModel", "asrModel", "ttsModel", "keyModel"]) {
  $(select).onchange = () => {
    $("keyModel").value = $(select).value;
    renderKey();
  };
}
for (const [id, action] of [
  ["showProfiles", "show"],
  ["reloadProfiles", "reload"],
]) {
  $(id).onclick = async () => {
    if (savingKey) return;
    try {
      const r = await sky.invoke("profiles", action);
      if (r.error) return keyNote(r.error, true);
      if (r.settings) {
        prefs = r.settings;
        renderProfiles();
        displayModel();
        keyNote("Profiles reloaded. Choose models and apply.");
      } else
        keyNote(
          "Edit model-profiles.json in Finder, then reload. Never paste keys in JSON.",
        );
    } catch {
      keyNote("Could not load profiles.", true);
    }
  };
}
$("arkKey").oninput = () => {
  $("storeKey").disabled = savingKey || !$("arkKey").value.trim();
};
async function updateKey(action) {
  if (savingKey) return false;
  savingKey = true;
  for (const id of ["planModel", "asrModel", "ttsModel", "keyModel"])
    $(id).disabled = true;
  $("back").disabled =
    $("save").disabled =
    $("storeKey").disabled =
    $("removeKey").disabled =
    $("arkKey").disabled =
      true;
  try {
    const pending = sky.invoke(
      "arkKey",
      action,
      action === "save" ? $("arkKey").value : undefined,
      $("keyModel").value,
    );
    $("arkKey").value = "";
    const result = await pending;
    if (result.cancelled) return false;
    if (result.error) {
      keyNote(result.error, true);
      return false;
    }
    prefs = result.settings;
    renderKey();
    displayModel();
    $("settingsScroll").scrollTop = 0;
    resizeBar();
    return true;
  } catch {
    keyNote("Could not update the key. Try again.", true);
    return false;
  } finally {
    savingKey = false;
    for (const id of ["planModel", "asrModel", "ttsModel", "keyModel"])
      $(id).disabled = false;
    $("back").disabled =
      $("save").disabled =
      $("removeKey").disabled =
      $("arkKey").disabled =
        false;
    $("storeKey").disabled = true;
  }
}
$("storeKey").onclick = () => updateKey("save");
$("removeKey").onclick = () => updateKey("remove");
$("arkKey").onkeydown = (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    if (!event.isComposing) $("storeKey").click();
  }
};
$("testArk").onclick = async () => {
  const button = $("testArk");
  button.disabled = true;
  keyNote("Testing speech and vision with a sample. No screen or microphone.");
  try {
    const result = await sky.invoke(
      "testArk",
      $("planModel").value,
      $("asrModel").value,
      $("ttsModel").value,
    );
    keyNote(result, !result.startsWith("Passed"));
  } catch {
    keyNote("Test failed. Reopen VocDive and try again.", true);
  } finally {
    button.disabled = false;
  }
};
async function openSettings(problem) {
  expandIfCollapsed();
  if (voice || busy || playback || speaking) sky.send("stop");
  prefs = await sky.invoke("settings");

  renderProfiles();

  $("speak").checked = prefs.speaker;
  $("allDisplays").checked = prefs.allDisplays;
  $("shortcutLabel").textContent = "Show panel · " + prefs.shortcut;
  updateRights(prefs.permissions, problem);
  renderKey();
  $("settings").hidden = false;
  $("settingsScroll").scrollTop = 0;
  if (!prefs.onboarded) $("arkKey").focus({ preventScroll: true });
  $("command").hidden = true;
  $("response").hidden = true;
  resizeBar();
}
$("gear").onclick = () => openSettings().catch(fail);
$("back").onclick = () => {
  $("arkKey").value = "";
  $("settings").hidden = true;
  $("command").hidden = false;
  showResponse();
  displayModel();
  resizeBar();
  input.focus();
};
$("settings").onsubmit = async (e) => {
  e.preventDefault();
  if (savingKey) return;
  if ($("arkKey").value && !(await updateKey("save"))) return;
  if (!profileFor("planModel").saved || prefs.profileError) return;
  const mode = "act";
  const speaker = $("speak").checked;
  const allDisplays = $("allDisplays").checked;
  const modelId = $("planModel").value,
    asrId = $("asrModel").value,
    ttsId = $("ttsModel").value;
  if (
    mode !== prefs.mode ||
    speaker !== prefs.speaker ||
    allDisplays !== prefs.allDisplays ||
    asrId !== prefs.asrId ||
    ttsId !== prefs.ttsId ||
    modelId !== prefs.modelId
  )
    prefs = await sky.invoke("options", {
      mode,
      speaker,
      modelId,
      asrId,
      ttsId,
      allDisplays,
    });
  $("back").click();
};
for (const id of ["input", "screen", "mic"])
  $(id).onclick = async () => {
    try {
      updateRights(await sky.invoke("permissions", id));
    } catch {
      $("settingsNote").textContent =
        "Check Privacy & Security in System Settings.";
    }
  };
window.addEventListener("focus", async () => {
  if (!prefs) return;
  const { permissions } = await sky.invoke("settings");
  if (JSON.stringify(permissions) !== JSON.stringify(prefs.permissions))
    updateRights(permissions);
});
sky
  .invoke("settings")
  .then((s) => {
    prefs = s;
    setUiLanguage("en");
    displayModel();
    if (!prefs.onboarded) return openSettings();
  })
  .catch(fail);
