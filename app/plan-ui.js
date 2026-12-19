let prefs;
const labels = { chat: "对话", see: "看屏", act: "操作" };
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
    deepseek: "DeepSeek Flash",
    doubao: "豆包 Seed",
    auto: "方舟 Auto",
  }[prefs.modelId];
  $("identity").hidden = false;
  input.placeholder = {
    chat: "问问 VocDive…",
    see: "询问主屏上的内容…",
    act: "让 VocDive 操作…",
  }[prefs.mode];
  refresh();
}
function updateRights(rights) {
  for (const [id, label] of Object.entries({
    input: "辅助功能",
    screen: "录屏",
    mic: "麦克风",
  })) {
    const ok = rights[id] === "ready";
    $(id).textContent = (ok ? "✓ " : "开启") + label;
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
async function openSettings() {
  expandIfCollapsed();
  if (voice || busy || playback || speaking) sky.send("stop");
  prefs = await sky.invoke("settings");
  $("settings").elements.mode.value = prefs.mode;
  $("planModel").value = prefs.modelId;
  restrictModel();
  $("speak").checked = prefs.speaker;
  $("shortcutLabel").textContent = prefs.shortcut + " 唤起浮窗";
  $("settingsNote").textContent =
    "按需开启权限。更改系统授权后可能需要重新打开应用。";
  updateRights(prefs.permissions);
  $("settings").hidden = false;
  $("command").hidden = true;
  $("response").hidden = true;
  resizeBar();
}
$("gear").onclick = $("mode").onclick = () => openSettings().catch(fail);
$("back").onclick = () => {
  $("settings").hidden = true;
  $("command").hidden = false;
  showResponse();
  displayModel();
  resizeBar();
  input.focus();
};
$("settings").onsubmit = async (e) => {
  e.preventDefault();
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
      $("settingsNote").textContent = "请在系统设置的隐私与安全性中检查权限。";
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
    setUiLanguage("zh");
    displayModel();
  })
  .catch(fail);
