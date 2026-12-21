let playback = null,
  speaking = false;
const $ = (id) => document.getElementById(id);
const input = $("prompt");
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
  // Settings fills the window. Never feed the resized viewport back into placement.
  if (!$("settings").hidden)
    return sky.send("resize", $("generalSettings").hidden ? 540 : 780, true);
  const style = getComputedStyle(panel);
  const height =
    panel.offsetHeight +
    parseFloat(style.marginTop) +
    parseFloat(style.marginBottom);
  sky.send("resize", height, false);
}
new ResizeObserver(resizeBar).observe(panel);

// Capture on the whole handle so a fast drag can leave the panel. Native
// draggable regions swallow pointer events on some frameless macOS panels.
for (const handle of document.querySelectorAll("#command, #settings")) {
  let pointer = null;
  handle.addEventListener("pointerdown", (e) => {
    if (
      !e.isTrusted ||
      !e.isPrimary ||
      e.button !== 0 ||
      (e.target === $("settingsScroll") && e.offsetX >= e.target.clientWidth) ||
      e.target.closest(
        "#keyTarget,button,input,textarea,select,a,label,summary,[contenteditable]",
      )
    )
      return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    pointer = e.pointerId;
    const edge = e.target.dataset.edge;
    document.body.classList.toggle("dragging", !edge);
    sky.send(
      "barDrag",
      "start",
      Math.round(e.screenX),
      Math.round(e.screenY),
      edge,
    );
  });
  handle.addEventListener("pointermove", (e) => {
    if (pointer !== e.pointerId || !e.isTrusted) return;
    if (!(e.buttons & 1)) return end();
    sky.send("barDrag", "move", Math.round(e.screenX), Math.round(e.screenY));
  });
  function end(e) {
    if (pointer === null || (e && e.pointerId !== pointer)) return;
    pointer = null;
    document.body.classList.remove("dragging");
    if (e?.type === "pointerup")
      sky.send("barDrag", "move", Math.round(e.screenX), Math.round(e.screenY));
    sky.send("barDrag", "end");
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    handle.addEventListener(type, end);
  window.addEventListener("blur", () => end());
}

// Only state and error notices belong on the panel.
const notice = $("notice");
const feedback = $("feedback");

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
  $("feedbackText").textContent = tr(reason);
  $("retryCmd").textContent = tr("Retry once");
  $("takeover").textContent = tr("Take over");
  feedback.hidden = false;
  showResponse();
}
function showResponse() {
  $("response").hidden =
    !$("settings").hidden || (feedback.hidden && notice.hidden);
}
function clearConversation() {
  notice.hidden = true;
  notice.textContent = "";
  hideFeedback();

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
      : tr("Start voice and share screenshots with the selected model");
  $("go").setAttribute("aria-label", $("go").title);
  $("stop").hidden = !busy && !voice && !playback && !speaking;
  const state =
    playback || speaking
      ? "Speaking"
      : busy
        ? "Working"
        : voice
          ? "Listening"
          : "Ready";
  const limited =
    state === "Ready" &&
    prefs?.onboarded &&
    (prefs.permissions.screen !== "ready" ||
      prefs.permissions.input !== "ready");
  const partial = limited && prefs.permissions.input === "ready";
  const label = partial ? "Input ready" : limited ? "Set up" : state;
  $("state").textContent = label;
  $("state").title = partial
    ? "Mouse and keyboard available. Screen Recording unavailable."
    : label;
  $("gear").classList.toggle("required", !!limited);
  $("gear").title = limited ? "Set up Mac permissions" : "Settings";
  $("dot").dataset.state = limited && !partial ? "Setup" : state;
  $("dot").title = $("state").title;
  $("activeModel").hidden = state !== "Ready" || partial;
  $("identity").classList.toggle("listening", voice);
}
function status(text) {
  const display = String(text || "").trim();
  notice.hidden =
    !display ||
    ["Looking…", "Thinking…", "Listening…", "Done"].includes(display);
  notice.textContent = notice.hidden ? "" : display;
  showResponse();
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
const displays = new Map();
let captureEpoch = 0;
function releaseDisplays() {
  captureEpoch++;
  for (const { stream, video } of displays.values()) {
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
  }
  displays.clear();
  frameCanvas.width = 0;
}
function release() {
  releaseDisplays();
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
$("quit").onclick = $("quitSettings").onclick = () => sky.send("quit");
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
async function desktopFrame({ tiles, bounds }) {
  const epoch = captureEpoch;
  const verify = () => {
    if (epoch !== captureEpoch) throw Error("Cancelled");
  };
  for (const tile of tiles) {
    if (displays.has(tile.id)) continue;
    await sky.invoke("selectDisplay", tile.id);
    verify();
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 12 },
      audio: false,
    });
    if (epoch !== captureEpoch) {
      stream.getTracks().forEach((t) => t.stop());
      throw Error("Cancelled");
    }
    const video = document.createElement("video");
    video.muted = true;
    video.srcObject = stream;
    displays.set(tile.id, { stream, video });
    stream.getVideoTracks()[0].onended = () => {
      if (displays.get(tile.id)?.stream === stream) releaseDisplays();
    };
    await video.play();
    verify();
  }
  const c = frameCanvas;
  const scale = Math.min(
    1,
    (tiles.length > 1 ? 1920 : 1440) / Math.max(bounds.width, bounds.height),
  );
  c.width = Math.round(bounds.width * scale);
  c.height = Math.round(bounds.height * scale);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#111";
  ctx.fillRect(0, 0, c.width, c.height);
  for (const t of tiles) {
    const { video, stream } = displays.get(t.id);
    if (!stream.active || video.readyState < 2 || !video.videoWidth)
      throw Error("Display unavailable.");
    ctx.drawImage(
      video,
      ((t.x - bounds.x) * c.width) / bounds.width,
      ((t.y - bounds.y) * c.height) / bounds.height,
      (t.width * c.width) / bounds.width,
      (t.height * c.height) / bounds.height,
    );
  }
  return c.toDataURL("image/jpeg", 0.78);
}
async function media(kind, arg, desktop) {
  if (desktop && kind === "frame") return desktopFrame(desktop);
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
    case "open-settings":
      if ($("settings").hidden) openSettings(data).catch(fail);
      break;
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
        sky.send("speechEnded");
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
    case "releaseDisplays":
      releaseDisplays();
      break;
    case "release":
      release();
      break;
    case "cancel":
      if (recorder?.state === "recording") recorder.stop();
      break;
    case "media":
      try {
        sky.send(
          "result",
          data.id,
          await media(data.kind, data.arg, data.desktop),
        );
      } catch (e) {
        sky.send("result", data.id, null, e.message);
      }
  }
});
input.focus();
