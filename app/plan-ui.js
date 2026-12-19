let prefs;
const labels = { chat: "Chat", see: "Screen", act: "Control" };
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
    if (ctx === playback) silence();
  };
  src.start();
  refresh();
  await ctx.resume();
}
function displayModel() {
  $("mode").textContent = labels[prefs.mode];
  $("mode").dataset.kind = prefs.mode;
  $("activeModel").textContent = {
    deepseek: "DeepSeek",
    doubao: "Doubao Seed",
    auto: "Ark Auto",
  }[prefs.modelId];
  $("identity").hidden = false;
  input.readOnly = !prefs.onboarded;
  input.placeholder = !prefs.onboarded
    ? "Set up API key…"
    : {
        chat: "Ask VocDive…",
        see: "Ask about this…",
        act: "Describe a task…",
      }[prefs.mode];
  refresh();
}
function updateRights(rights) {
  for (const [id, label] of Object.entries({
    input: "Accessibility",
    screen: "Screen Recording",
    mic: "Microphone",
  })) {
    const ok = rights[id] === "ready";
    $(id).textContent = (ok ? "✓ " : "") + label;
    $(id).disabled = ok;
  }
}
function restrictModel() {
  const act = $("settings").elements.mode.value === "act";
  const select = $("planModel");
  select.querySelector('[value="auto"]').disabled = act;
  if (act && select.value === "auto") select.value = "deepseek";
}
$("modes").onchange = () => {
  const mode = $("settings").elements.mode.value;
  $("planModel").value =
    mode === prefs.mode
      ? prefs.modelId
      : mode === "see"
        ? "doubao"
        : "deepseek";
  restrictModel();
};
let savingKey = false;
function keyNote(text, error = false) {
  $("keyNote").textContent = text;
  $("keyNote").classList.toggle("error", error);
}
function renderKey() {
  $("arkKey").value = "";
  $("arkKey").placeholder = prefs.onboarded
    ? "Paste a replacement key"
    : "Paste your API key";
  $("keyState").textContent = prefs.onboarded ? "Saved" : "Not configured";
  $("keyState").classList.toggle("saved", prefs.onboarded);
  $("storeKey").textContent = prefs.onboarded ? "Replace" : "Save key";
  $("storeKey").disabled = true;
  $("removeKey").hidden = !prefs.onboarded;
  $("generalSettings").hidden = !prefs.onboarded;
  keyNote(
    prefs.onboarded
      ? "Encrypted on this Mac. Leave blank to keep the saved key."
      : "VocDive encrypts your key and saves it on this Mac.",
  );
}
$("arkKey").oninput = () => {
  $("storeKey").disabled = savingKey || !$("arkKey").value.trim();
};
async function updateKey(action) {
  if (savingKey) return false;
  savingKey = true;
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
    $("settings").scrollTop = 0;
    resizeBar();
    return true;
  } catch {
    keyNote("Could not update the key. Try again.", true);
    return false;
  } finally {
    savingKey = false;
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
async function openSettings() {
  expandIfCollapsed();
  if (voice || busy || playback || speaking) sky.send("stop");
  prefs = await sky.invoke("settings");
  $("settings").elements.mode.value = prefs.mode;
  $("planModel").value = prefs.modelId;
  restrictModel();
  $("speak").checked = prefs.speaker;
  $("shortcutLabel").textContent = "Show panel · " + prefs.shortcut;
  $("settingsNote").textContent =
    "Grant permissions as needed. Reopen VocDive after changes.";
  updateRights(prefs.permissions);
  renderKey();
  $("settings").hidden = false;
  $("settings").scrollTop = 0;
  if (!prefs.onboarded) $("arkKey").focus();
  $("command").hidden = true;
  $("response").hidden = true;
  resizeBar();
}
$("gear").onclick = $("mode").onclick = () => openSettings().catch(fail);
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
  if (!prefs.onboarded) return;
  const mode = $("settings").elements.mode.value;
  const speaker = $("speak").checked;
  const modelId = $("planModel").value;
  if (
    mode !== prefs.mode ||
    speaker !== prefs.speaker ||
    modelId !== prefs.modelId
  )
    prefs = await sky.invoke("options", { mode, speaker, modelId });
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
  if (!$("settings").hidden)
    updateRights((await sky.invoke("settings")).permissions);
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
