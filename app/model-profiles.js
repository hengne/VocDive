// This file contains no credentials. The main process resolves each key
// separately, after validating the entire user-owned profile file.
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { ArkConfig } = require("./ark-config");
const defaults = require("./model-profiles.example.json");
const plan = require("./plan");
const targets = new Map([
  ["chat-completions", plan.CHAT],
  ["doubao-asr", plan.ASR],
  ["doubao-tts", plan.TTS],
]);
const slug = (x) => typeof x === "string" && /^[a-z][a-z0-9_-]{0,62}$/.test(x);
const label = (x) =>
  typeof x === "string" &&
  x.trim() === x &&
  x.length > 0 &&
  x.length <= 128 &&
  !/[\x00-\x1f\x7f]/u.test(x);
const token = (x) => label(x) && /^[a-zA-Z0-9_.:/@-]+$/.test(x);
const integer = (min, max) => (x) =>
  Number.isInteger(x) && x >= min && x <= max;
const range = (min, max) => (x) => Number.isFinite(x) && x >= min && x <= max;
const bool = (x) => typeof x === "boolean";
const record = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const fields = {
  "chat-completions": {
    temperature: range(0, 2),
    top_p: range(0, 1),
    max_tokens: integer(1, 1000000),
    max_completion_tokens: integer(1, 1000000),
    frequency_penalty: range(-2, 2),
    presence_penalty: range(-2, 2),
    seed: integer(0, 2147483647),
    reasoning_effort: (x) =>
      ["none", "minimal", "low", "medium", "high", "xhigh"].includes(x),
    thinking: (x) =>
      record(x) &&
      Object.keys(x).length === 1 &&
      ["enabled", "disabled", "auto"].includes(x.type),
  },
  "doubao-asr": {
    enable_itn: bool,
    enable_punc: bool,
    end_window_size: integer(100, 5000),
    hotwords: (x) => Array.isArray(x) && x.length <= 100 && x.every(label),
  },
  "doubao-tts": {
    speaker: token,
    speech_rate: integer(-50, 100),
    loudness_rate: integer(-50, 100),
  },
};
function parseProfiles(raw) {
  let file;
  try {
    file = JSON.parse(raw);
  } catch {
    throw Error("Invalid JSON in model-profiles.json.");
  }
  if (
    !record(file) ||
    file.version !== 1 ||
    !Array.isArray(file.profiles) ||
    file.profiles.length > 128 ||
    Object.keys(file).length !== 2
  )
    throw Error("Use version 1 and a profiles array with up to 128 entries.");
  const profiles = new Map();
  for (const [index, p] of file.profiles.entries()) {
    const bad = (msg) => {
      throw Error("Profile " + (index + 1) + ". " + msg);
    };
    if (
      !record(p) ||
      !slug(p.id) ||
      profiles.has(p.id) ||
      !label(p.name) ||
      !slug(p.keyRef) ||
      !token(p.model) ||
      !targets.has(p.adapter)
    )
      bad("Check the unique ID, name, keyRef, model and adapter.");
    const asr = p.adapter === "doubao-asr";
    const allowed = [
      "id",
      "name",
      "keyRef",
      "model",
      "url",
      "adapter",
      "params",
      ...(asr ? ["resource"] : []),
    ];
    if (Object.keys(p).some((k) => !allowed.includes(k)))
      bad("Unexpected field. Enter API keys in Settings only.");
    if (asr && !token(p.resource)) bad("A speech resource is required.");
    let url;
    try {
      url = new URL(p.url);
    } catch {
      bad("Invalid endpoint URL.");
    }
    if (
      typeof p.url !== "string" ||
      url.href !== p.url ||
      url.protocol !== (asr ? "wss:" : "https:") ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      /[?#]/.test(p.url)
    )
      bad(
        "Use a full HTTPS or WSS URL without credentials, query or fragment.",
      );
    if (p.keyRef === "ark" && p.url !== targets.get(p.adapter))
      bad("Reserve the ark key for built-in URLs. Choose another keyRef.");
    const spec = fields[p.adapter];
    if (
      !record(p.params) ||
      Object.entries(p.params).some(
        ([k, v]) => !Object.hasOwn(spec, k) || !spec[k](v),
      )
    )
      bad("Unsupported parameter or value.");
    if (p.params.max_tokens && p.params.max_completion_tokens)
      bad("Use one token limit.");
    if (p.adapter === "doubao-tts" && !p.params.speaker)
      bad("Select a speaker.");
    profiles.set(p.id, p);
  }
  for (const adapter of targets.keys())
    if (![...profiles.values()].some((p) => p.adapter === adapter))
      throw Error("Keep at least one " + adapter + " profile.");
  return profiles;
}
class Profiles {
  constructor(dir, storage) {
    this.file = path.join(dir, "model-profiles.json");
    this.dir = dir;
    this.storage = storage;
    this.items = parseProfiles(JSON.stringify(defaults));
    this.error = "";
    if (fs.existsSync(this.file))
      try {
        this.reload();
      } catch (e) {
        this.error = e.message;
      }
  }
  reveal() {
    if (!fs.existsSync(this.file))
      fs.writeFileSync(this.file, JSON.stringify(defaults, null, 2) + "\n", {
        mode: 0o600,
        flag: "wx",
      });
    return this.file;
  }
  reload() {
    let raw;
    try {
      const info = fs.lstatSync(this.file);
      if (!info.isFile() || info.size > 256 * 1024) throw Error();
      raw = fs.readFileSync(this.file, "utf8");
    } catch {
      throw Error(
        "Cannot read model-profiles.json. Use a regular file up to 256 KiB.",
      );
    }
    this.items = parseProfiles(raw);
    this.error = "";
  }
  get(id, adapter) {
    const p = this.items.get(id);
    if (!p || (adapter && p.adapter !== adapter))
      throw Error("Choose a valid model profile.");
    return p;
  }
  select(id, adapter) {
    return this.items.get(id)?.adapter === adapter
      ? id
      : [...this.items.values()].find((p) => p.adapter === adapter).id;
  }
  vault(p) {
    const canonical = this.get(p.id);
    if (canonical !== p) throw Error("Profile changed. Please retry.");
    // Never forward an existing credential to an edited destination.
    const slot =
      p.keyRef === "ark"
        ? undefined
        : createHash("sha256")
            .update(JSON.stringify([p.keyRef, p.adapter, p.url]))
            .digest("hex");
    return new ArkConfig(this.dir, this.storage, slot);
  }
  describe() {
    return [...this.items.values()].map((p) => ({
      id: p.id,
      name: p.name,
      adapter: p.adapter,
      model: p.model,
      url: p.url,
      keyRef: p.keyRef,
      saved: this.vault(p).hasKey(),
    }));
  }
}
module.exports = { Profiles, parseProfiles };
