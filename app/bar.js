let playback = null,
  speaking = false;
const $ = (id) => document.getElementById(id);
const input = $("prompt");
const defaultPrompt = input.placeholder;
const promptHints = {
  "zh-Hans": "VocDive",
  zh: "VocDive",
  "zh-Hant": "VocDive",
};
let wording;
function applyLanguage(settings) {
  const entry = settings.languages.find((l) => l.id === settings.language);
  wording = entry?.status;
  input.lang = $("feed").lang = entry?.id || "";
  input.placeholder = promptHints[entry?.id]
    ? promptHints[entry.id]
    : entry?.examples && entry.id !== "en"
      ? "“" + entry.examples[0] + "”"
      : tr(defaultPrompt);
  refresh();
}
let voice = false,
  busy = false,
  stream,
  context,
  recorder,
  display,
  opening,
  version = 0;
const video = document.createElement("video");
video.muted = true;
const panel = document.querySelector("main");
function resizeBar() {
  const style = getComputedStyle(panel);
  const height =
    panel.offsetHeight +
    parseFloat(style.marginTop) +
    parseFloat(style.marginBottom);
  sky.send("resize", height, !$("settings").hidden);
}
new ResizeObserver(resizeBar).observe(panel);

// The floating page keeps a short conversation log: what was heard, what
// actions ran, and the assistant's reply. It stays visible between commands.
const feed = $("feed");
const notice = $("notice");
const feedback = $("feedback");
let liveUser = null;
let turn = null;
const STUCK_TEXT = {
  nochange:
    "No effect — the click may have missed, the target may be hidden, or the floating bar covered it.",
  missing: "Target not found — the control may have moved or disappeared.",
  blocked: "The action was interrupted or could not be completed.",
};
function hideFeedback() {
  feedback.hidden = true;
  $("feedbackText").textContent = "";
}
function showFeedback(data) {
  if (!data) {
    hideFeedback();
    return;
  }
  const reason = STUCK_TEXT[data.reason] || STUCK_TEXT.nochange;
  $("feedbackText").textContent =
    tr(reason) + (data.step ? " (" + data.step + ")" : "");
  $("retryCmd").textContent = tr("Retry once");
  $("takeover").textContent = tr("Take over");
  feedback.hidden = false;
  showResponse();
  scrollFeed();
}
function showResponse() {
  $("response").hidden =
    !$("settings").hidden || (!feed.childElementCount && notice.hidden);
}
function scrollFeed() {
  feed.scrollTop = feed.scrollHeight;
}
function mountTurn(current) {
  if (!current.el.parentNode) feed.append(current.el);
}
// Only the latest four chat bubbles stay in view; older turns slide away.
const MAX_ENTRIES = 4;
function trimFeed() {
  while (feed.querySelectorAll(".entry").length > MAX_ENTRIES) {
    const first = feed.firstElementChild;
    if (!first) break;
    first.remove();
  }
}
function newTurn() {
  hideFeedback();
  const el = document.createElement("div");
  el.className = "turn";
  turn = { el, actions: null, replyEl: null, replyText: "", done: false };
  return turn;
}
function ensureTurn() {
  return !turn || turn.done ? newTurn() : turn;
}
function addEntry(cls, whoText, bodyText = "") {
  const current = ensureTurn();
  const row = document.createElement("div");
  row.className = "entry " + cls;
  const who = document.createElement("span");
  who.className = "who";
  who.textContent = whoText;
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  const body = document.createElement("span");
  body.className = "text";
  body.dir = "auto";
  body.textContent = bodyText;
  bubble.append(body);
  const avatar = document.createElement("span");
  avatar.className = "avatar";
  avatar.title = whoText;
  const content = document.createElement("div");
  content.className = "content";
  content.append(who, bubble);
  if (cls === "user") {
    avatar.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.5 20c0-4 3.4-6 7.5-6s7.5 2 7.5 6"/></svg>';
    row.append(content, avatar);
  } else {
    const img = document.createElement("img");
    img.src = "../assets/osd.png";
    img.alt = "";
    img.width = 22;
    img.height = 22;
    avatar.append(img);
    row.append(avatar, content);
  }
  current.el.append(row);
  mountTurn(current);
  trimFeed();
  scrollFeed();
  showResponse();
  return body;
}
function heard(text) {
  const value = String(text ?? "");
  if (!liveUser) {
    hideFeedback();
    newTurn();
    liveUser = addEntry("user", tr("You"));
  }
  liveUser.textContent = value;
  scrollFeed();
}
function action(label) {
  if (!label) return;
  liveUser = null;
  const current = ensureTurn();
  if (!current.actions) {
    current.actions = document.createElement("div");
    current.actions.className = "actions";
    current.el.append(current.actions);
    mountTurn(current);
  }
  const chip = document.createElement("span");
  chip.className = "action";
  chip.textContent = label;
  current.actions.append(chip);
  trimFeed();
  scrollFeed();
  showResponse();
}
// Some models leak an internal thought checklist as Markdown blockquotes
// ("> The user wants…"). Keep those lines out of the visible transcript.
function cleanReply(text) {
  const raw = String(text ?? "");
  if (!raw) return "";
  return raw
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .split(/\r?\n/)
    .filter((line) => !/^\s*[>＞›]/.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
function reply(text) {
  const value = cleanReply(text);
  if (!value && !turn?.replyEl) return;
  liveUser = null;
  const current = ensureTurn();
  if (!current.replyEl) {
    current.replyEl = addEntry("assistant", "VocDive");
  }
  current.replyText = value;
  current.replyEl.textContent = value;
  current.replyEl.parentElement.classList.add("live");
  scrollFeed();
  showResponse();
}
function isOperational(text) {
  const value = String(text || "").trim();
  if (!value) return true;
  return (
    value === "Done" ||
    value === "Listening…" ||
    value === tr("Done") ||
    value === tr("Listening…") ||
    value === tr("Thinking…") ||
    value === tr("Looking…") ||
    value === tr("Connecting to Gemini Live…") ||
    value === tr("Reconnecting…")
  );
}
function replyDone(text) {
  const value = cleanReply(text);
  const current = turn;
  if (!current?.replyEl) return;
  if (value && !isOperational(value)) {
    current.replyEl.textContent = value;
    current.replyText = value;
  }
  current.replyEl.parentElement.classList.remove("live");
  current.done = true;
  if (!value || value === current.replyText.trim() || isOperational(value)) {
    notice.hidden = true;
    notice.textContent = "";
  }
}
function clearConversation() {
  feed.textContent = "";
  notice.hidden = true;
  notice.textContent = "";
  hideFeedback();
  liveUser = null;
  turn = null;
  showResponse();
}
function refresh() {
  const text = !!input.value.trim();
  $("go").classList.toggle("text", text);
  $("go").classList.toggle("voice", voice);
  $("go").title = text
    ? tr("Run command")
    : voice
      ? tr("End voice")
      : tr("Start voice");
  $("go").setAttribute("aria-label", $("go").title);
  $("stop").hidden = !busy && !voice && !playback && !speaking;
  $("state").textContent = voice
    ? prefs?.liveModels?.[prefs.provider] || prefs?.provider === "minicpm"
      ? tr("Sharing mic + screen")
      : wording?.listening || tr("Listening")
    : busy
      ? wording?.working || tr("Working")
      : "";
  $("identity").classList.toggle("listening", voice);
}
function status(text) {
  const display = cleanReply(text);
  const listening = text === "Listening…" || text === tr("Listening…");
  const current = turn;
  const sameReply =
    current?.replyEl &&
    display &&
    display ===
      String(current.replyText || current.replyEl.textContent || "").trim();
  const quiet =
    !display ||
    listening ||
    sameReply ||
    display === "Done" ||
    display === tr("Done");
  notice.hidden = quiet;
  notice.textContent = quiet ? "" : tr(display);
  if (!quiet) {
    showResponse();
    scrollFeed();
  } else showResponse();
}
function fail(e) {
  status(
    e.message.replace(/^Error invoking remote method '[^']+': Error: /, ""),
  );
}
input.onclick = () => {
  if (prefs && !prefs.onboarded) openSettings().catch(fail);
};
input.oninput = () => {
  refresh();
};
$("dismiss").onclick = () => {
  clearConversation();
  // Closing the transcript starts a fresh conversation; personal memory
  // stays, so the assistant still remembers durable preferences.
  sky.send("newConversation");
};
$("retryCmd").onclick = () => {
  hideFeedback();
  sky.send("retry");
};
$("takeover").onclick = () => {
  hideFeedback();
  sky.send("takeover");
};
function setCollapsedUi(on) {
  document.body.classList.toggle("collapsed", !!on);
  const button = $("collapse");
  if (!button) return;
  button.title = tr(on ? "Expand" : "Collapse to edge");
  button.setAttribute("aria-label", button.title);
}
function expandIfCollapsed() {
  if (!document.body.classList.contains("collapsed")) return;
  setCollapsedUi(false);
  sky.send("collapse", false);
}
$("collapse").onclick = () => {
  const next = !document.body.classList.contains("collapsed");
  setCollapsedUi(next);
  sky.send("collapse", next);
};
const OPACITIES = [1, 0.86, 0.72];
let opacityIndex = 0;
$("opacity").onclick = () => {
  opacityIndex = (opacityIndex + 1) % OPACITIES.length;
  const value = OPACITIES[opacityIndex];
  sky.send("barOpacity", value);
  const label = tr("Opacity") + " " + Math.round(value * 100) + "%";
  $("opacity").title = label;
  $("opacity").setAttribute("aria-label", label);
};
function release() {
  version++;
  if (recorder?.state === "recording") recorder.stop();
  display?.getTracks().forEach((t) => t.stop());
  display = null;
  video.srcObject = null;
  frameCanvas.width = 0;
  opening = null;
}
function reset() {
  release();
  context?.close();
  context = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  voice = busy = false;
  clearConversation();
  refresh();
}
async function startVoice(automatic) {
  const v = version;
  const session = await sky.invoke("voice", automatic);
  if (v !== version || !session) return;
  voice = true;
  refresh();
  expandIfCollapsed();
  const mic = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  if (v !== version) {
    mic.getTracks().forEach((t) => t.stop());
    return;
  }
  stream = mic;
  context = new AudioContext({ sampleRate: session.rate || 24000 });
  await context.audioWorklet.addModule("audio.js");
  if (v !== version) return;
  const processor = new AudioWorkletNode(context, "pcm");
  processor.port.onmessage = (e) => {
    if (voice && v === version)
      sky.send("audio", playback ? new ArrayBuffer(640) : e.data);
  };
  const attach = (source) => {
    stream = source;
    source.getAudioTracks()[0].onended = () => {
      if (stream !== source || v !== version || !voice) return;
      sky.send("stop");
    };
    context.createMediaStreamSource(source).connect(processor);
  };
  attach(mic);
  processor.connect(context.destination);
  await context.resume();
  if (v === version && session.capture) await capture();
}
$("command").onsubmit = async (e) => {
  e.preventDefault();
  if (!$("settings").hidden) return;
  if (!prefs?.onboarded) return openSettings();
  if (input.value.trim()) {
    sky.send("command", input.value);
    input.value = "";
    refresh();
  }
};
$("go").onclick = async (e) => {
  if (!e.isTrusted || !$("settings").hidden) return;
  if (!prefs?.onboarded) return openSettings();
  if (input.value.trim()) return $("command").requestSubmit();
  if (voice) return sky.send("stop");
  if (e.detail > 0 && !busy) await beginVoice();
};
async function beginVoice(automatic = false) {
  const requested = version;
  try {
    if (!prefs?.onboarded) {
      await openSettings();
      return;
    }
    await startVoice(automatic);
  } catch (e) {
    // Stop can close the AudioContext while addModule is still loading.
    // A cancelled start must never shut down the next recording.
    if (requested !== version) return;
    sky.send("stop");
    setTimeout(() => fail(e), 100);
  }
}
$("stop").onclick = () => sky.send("stop");
document.onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === "Escape") {
    if (!$("settings").hidden) $("back").click();
    else if (voice || busy || playback || speaking) sky.send("stop");
    else sky.send("hide");
  }
};
function capture() {
  if (opening) return opening;
  const v = version;
  opening = (async () => {
    const s = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 24 },
      audio: false,
    });
    if (v !== version) {
      s.getTracks().forEach((t) => t.stop());
      throw Error("Cancelled");
    }
    display = s;
    s.getVideoTracks()[0].onended = () => {
      // Screen capture can end (display sleep, permission change). Keep the
      // voice session alive; the next frame request re-acquires the screen.
      if (s === display) {
        display = null;
        opening = null;
      }
    };
    video.srcObject = s;
    await video.play();
  })();
  return opening;
}
const frameCanvas = document.createElement("canvas");
async function media(kind, arg) {
  await capture();
  if (kind === "record") {
    const parts = [];
    const blob = await new Promise((resolve, reject) => {
      recorder = new MediaRecorder(display, { mimeType: "video/webm" });
      const current = recorder;
      current.ondataavailable = (e) => parts.push(e.data);
      current.onerror = () => reject(Error("Recording failed"));
      current.onstop = () => resolve(new Blob(parts));
      current.start();
      setTimeout(() => {
        if (current.state === "recording") current.stop();
      }, arg * 1000);
    });
    return blob.arrayBuffer();
  }
  const { videoWidth: w, videoHeight: h } = video;
  const c = kind === "crop" ? document.createElement("canvas") : frameCanvas;
  const r = kind === "crop" ? arg : { x: 0, y: 0, w: 1000, h: 1000 };
  const scale = kind === "crop" ? 1 : Math.min(1, 1440 / Math.max(w, h));
  const width = Math.max(1, Math.round(((w * r.w) / 1000) * scale));
  const height = Math.max(1, Math.round(((h * r.h) / 1000) * scale));
  if (c.width !== width) c.width = width;
  if (c.height !== height) c.height = height;
  c.getContext("2d").drawImage(
    video,
    (w * r.x) / 1000,
    (h * r.y) / 1000,
    (w * r.w) / 1000,
    (h * r.h) / 1000,
    0,
    0,
    c.width,
    c.height,
  );
  return kind === "crop" ? c.toDataURL() : c.toDataURL("image/jpeg", 0.78);
}
sky.on("ui", async (name, data) => {
  switch (name) {
    case "quiet":
      silence();
      break;
    case "speaking":
      speaking = true;
      refresh();
      break;
    case "pcm":
      playVoice(data).catch(() => {
        silence();
        status("Could not play audio.");
      });
      break;
    case "setup":
      input.value = data;
      refresh();
      if ($("settings").hidden) $("gear").click();
      break;
    case "reconnect":
      if ($("settings").hidden) openSettings(null, true);
      break;
    case "model":
      displayModel(prefs.provider, data);
      break;
    case "focus":
      if ($("settings").hidden) input.focus();
      break;
    case "status":
      status(data);
      break;
    case "heard":
      heard(data);
      break;
    case "action":
      action(data);
      break;
    case "reply":
      reply(data);
      break;
    case "replyDone":
      replyDone(data);
      break;
    case "stuck":
      showFeedback(data);
      break;
    case "collapsed":
      setCollapsedUi(!!data);
      break;
    case "busy":
      busy = data;
      refresh();
      break;
    case "reset":
      reset();
      break;
    case "release":
      release();
      break;
    case "cancel":
      if (recorder?.state === "recording") recorder.stop();
      break;
    case "media":
      try {
        sky.send("result", data.id, await media(data.kind, data.arg));
      } catch (e) {
        sky.send("result", data.id, null, e.message);
      }
  }
});
input.focus();
