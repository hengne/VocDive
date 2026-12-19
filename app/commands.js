const { quickCommand } = require("./languages");
const { shortcut } = require("./shortcuts");
const folders = ["desktop", "downloads", "documents", "pictures", "videos"];
const programs = {
  calendar: ["Calendar", "outlookcal:"],
  mail: ["Mail", "mailto:"],
  calculator: ["Calculator", "calc.exe"],
  notes: ["Notes", "notepad.exe"],
  files: ["Finder", "explorer.exe"],
  browser: ["Safari", "https://www.google.com"],
  settings: ["System Settings", "ms-settings:"],
  music: ["Music", "spotify:"],
  camera: ["Photo Booth", "microsoft.windows.camera:"],
  spotify: ["Spotify", "spotify:"],
  chrome: ["Google Chrome", "chrome.exe"],
  slack: ["Slack", "slack:"],
  textedit: ["TextEdit", "notepad.exe"],
  notepad: ["TextEdit", "notepad.exe"],
};
// Installed apps found at launch become first-class "open" targets, so the
// model never has to aim at a desktop or Dock icon to start an app.
function registerPrograms(extra) {
  if (!extra || typeof extra !== "object") return;
  for (const [raw, target] of Object.entries(extra)) {
    const key = String(raw).trim().toLowerCase();
    if (!key || appNames.includes(key) || Object.hasOwn(programs, key))
      continue;
    const pair = Array.isArray(target) ? target : [target, target];
    if (!pair.every((s) => typeof s === "string" && s)) continue;
    programs[key] = pair;
    appNames.push(key);
  }
  // Keep the model's tool description in sync with every installed app and
  // alias so it knows the exact names the user can say.
  // Keep the model-facing list concise: bundle ids and invisible/very long
  // helper names still resolve at runtime, but only readable app names are
  // listed so the model can reliably pick "豆包", "Chrome" and similar.
  const readable = appNames.filter(
    (name) =>
      name.length <= 24 &&
      !/^[a-z0-9]+(?:\.[a-z0-9-]+)+$/i.test(name) &&
      !/[\u200b-\u200f\u202a-\u202e]/.test(name),
  );
  tool.parameters.properties.steps.items.properties.text.description =
    "Literal typing, label, shortcut or app name. Installed apps you can open: " +
    readable.slice(0, 240).join(", ") +
    ". Any other installed app name also works.";
}
const appNames = [...Object.keys(programs), ...folders];
// Every desktop driver accepts these chords.
const chordPattern =
  "(?:(?:primary|ctrl|alt|shift|meta)\\s*\\+\\s*){0,4}(?:[a-z0-9,./=[\\]-]|space|enter|tab|escape|backspace|delete|home|end|left|right|up|down|pageup|pagedown)";
const chordOnly = new RegExp("^" + chordPattern + "$", "i");

function spoken(input) {
  return input
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^(?:hey,? )?open ?skydive,? /, "")
    .replace(/^(?:can you |could you )/, "")
    .replace(/^please,? /, "")
    .replace(/,? please$/, "");
}
function local(input, language, platform = process.platform) {
  const literal = /^(type|label) ([\s\S]+)$/i.exec(input.trim());
  if (literal)
    return {
      action: literal[1].toLowerCase(),
      text: literal[2],
      ...(/^label$/i.test(literal[1]) ? { x: 500, y: 400 } : {}),
    };
  const text = spoken(input);
  const open = /^open (?:(?:my|the) )?([a-z]+)( folder)?$/.exec(text);
  if (
    open &&
    (folders.includes(open[1]) ||
      (!open[2] && Object.hasOwn(programs, open[1])))
  )
    return { action: "open", text: open[1] };
  const step = shortcut(text, platform);
  if (step) return step;
  // Keep punctuation keys (press primary+.) intact.
  const key = new RegExp("^press (" + chordPattern + ")$", "i");
  const chord = key.exec(input.trim()) || key.exec(text);
  if (chord) return { action: "press", text: chord[1] };
  if (text === "click") return { action: "click" };
  const record = /^record (\d+)(?: seconds?)?$/.exec(text);
  if (record) return { action: "record", seconds: +record[1] };
  return quickCommand(input, language);
}

// Resolve a short follow-up only after a successful local scroll. Never infer
// clicks, target coordinates, or a direction from a model's previous actions.
class LocalCommands {
  constructor(now = () => performance.now()) {
    this.now = now;
  }
  reset() {
    this.previous = null;
  }
  match(input, language) {
    const previous = this.previous;
    this.reset();
    if (
      previous &&
      this.now() - previous.at < 15000 &&
      /^(?:a little more|a bit more|scroll a little more)$/.test(spoken(input))
    )
      return { action: "scroll", dy: previous.direction * 200 };
    return local(input, language);
  }
  completed(step) {
    if (step.action === "scroll" && step.dy)
      this.previous = { at: this.now(), direction: Math.sign(step.dy) };
  }
}
const actions = [
  "open",
  "quit",
  "move",
  "click",
  "double_click",
  "right_click",
  "scroll",
  "press",
  "type",
  "label",
  "box",
  "line",
  "copy_region",
  "record",
  "wait",
];
const number = {
  type: "number",
  minimum: 0,
  maximum: 1000,
  description:
    "Normalized 0–1000 position on the primary display. For scroll, set x,y inside the content pane to scroll (not on the floating bar, title bar or toolbar).",
};
const maxSteps = 8;
const tool = {
  type: "function",
  name: "desktop",
  description: `Perform 1–${maxSteps} ordered actions per call, including waits. All positions and dimensions use 0 to 1000 on each axis. Inspect the new screen before the next batch.`,
  parameters: {
    type: "object",
    required: ["steps"],
    properties: {
      steps: {
        type: "array",
        minItems: 1,
        maxItems: maxSteps,
        items: {
          type: "object",
          required: ["action"],
          properties: {
            action: { type: "string", enum: actions },
            ref: {
              type: "integer",
              minimum: 1,
              description:
                "Number of a listed screen control to click instead of guessing its position",
            },
            x: number,
            y: number,
            w: number,
            h: number,
            text: {
              type: "string",
              description:
                "Literal typing, label, shortcut or app name: " +
                appNames.join(", ") +
                ", or any other installed app name",
            },
            dy: {
              type: "integer",
              description:
                "Scroll amount. Positive down. Always pass x,y inside the content pane to scroll.",
            },
            seconds: {
              type: "number",
              description: "Recording length, 1–15 seconds",
            },
          },
        },
      },
    },
  },
};
function validate(steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > maxSteps)
    throw Error(`Expected 1–${maxSteps} actions`);
  for (const s of steps) {
    if (!s || !actions.includes(s.action)) throw Error("Unsupported action");
    const { action: a, x, y, w, h } = s;
    if (s.ref != null) {
      if (!a.includes("click") || !Number.isInteger(s.ref) || s.ref < 1)
        throw Error("Invalid control number");
    }
    if (
      ["open", "quit", "type", "press", "label"].includes(a) &&
      (typeof s.text !== "string" || !s.text || s.text.length > 5000)
    )
      throw Error("Invalid text");
    if (a === "open" || a === "quit") {
      const name = s.text.trim();
      const known = appNames.includes(name.toLowerCase());
      // Installed apps can also be addressed by their localized display name
      // or English alias (for example Doubao for 豆包.app); macOS resolves
      // those at launch. Reject paths, flags and prototype keys here.
      const safeAlias =
        /^[\p{L}\p{N}][\p{L}\p{N} ._+&'’()-]{0,120}$/u.test(name) &&
        !Object.hasOwn(Object.prototype, name.toLowerCase());
      if (!known && !safeAlias) throw Error("Unsupported app");
    }
    if (a === "press" && !chordOnly.test(s.text.trim()))
      throw Error("Unsupported shortcut");
    if (a === "scroll" && (!Number.isInteger(s.dy) || Math.abs(s.dy) > 3000))
      throw Error("Invalid scroll amount");
    if (
      a === "record" &&
      (!Number.isInteger(s.seconds) || s.seconds < 1 || s.seconds > 15)
    )
      throw Error("Record 1–15 seconds");
    if (
      ["move", "label", "line", "box", "copy_region"].includes(a) ||
      x != null ||
      y != null
    ) {
      if (![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1000))
        throw Error("Invalid position");
    }
    if (
      ["box", "line", "copy_region"].includes(a) &&
      (![w, h].every((n) => Number.isFinite(n) && n > 0) ||
        x + w > 1000 ||
        y + h > 1000)
    )
      throw Error("Invalid region");
  }
  return steps;
}
// An exact request to launch a known app needs no screenshot. Never match a
// partial instruction, arbitrary executable, URL, path, or compound task.
function launchRequest(input) {
  const match =
    /^(?:(?:请)?(?:帮我)?(?:打开|启动)\s*|(?:please\s+)?(?:open|launch|start)\s+)([^。！？!?,，]+?)[。！!]?$/iu.exec(
      input.trim(),
    );
  if (!match) return null;
  const name = match[1].toLowerCase().trim();
  const aliases = new Map([
    ["计算器", "calculator"],
    ["日历", "calendar"],
    ["邮件", "mail"],
    ["备忘录", "notes"],
    ["访达", "files"],
    ["finder", "files"],
    ["文本编辑", "textedit"],
    ["浏览器", "browser"],
    ["safari", "browser"],
    ["音乐", "music"],
    ["google chrome", "chrome"],
  ]);
  const target = aliases.get(name) || name;
  return Object.hasOwn(programs, target)
    ? { action: "open", text: target }
    : null;
}
module.exports = {
  launchRequest,
  local,
  LocalCommands,
  programs,
  registerPrograms,
  folders,
  validate,
  tool,
  maxSteps,
};
