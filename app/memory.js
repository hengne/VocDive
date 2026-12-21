// Short personal memory that survives closing the conversation with ×.
// Deliberately tiny: at most 10 one-line facts, injected into the model's
// prompt as a few bullets, never a long document. Facts come from explicit
// explicit memory requests and from a cheap background extraction after each reply.
const fs = require("node:fs");
const path = require("node:path");

const MAX_ITEMS = 10;
const MAX_LENGTH = 48;

function cleanFact(text) {
  const value = String(text ?? "")
    .replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, "")
    .replace(/\s+/g, " ")
    .replace(/[。.!！?？;；]+$/u, "")
    .trim();
  if (!value || value.length < 2 || value.length > MAX_LENGTH) return "";
  if (
    /(?:sk-[A-Za-z0-9]|api[ _-]?key|password|passcode|密码|验证码|token|secret)/i.test(
      value,
    )
  )
    return "";
  return value;
}

const normalize = (text) =>
  String(text ?? "")
    .toLowerCase()
    .replace(/[\s，,。.!！?？、:：;；"'“”‘’]/g, "");

class MemoryStore {
  constructor(file) {
    this.file = file;
    this.items = [];
    this.load();
  }
  load() {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, "utf8"));
      const list = Array.isArray(data) ? data : data?.items;
      if (!Array.isArray(list)) return;
      this.items = list
        .map((entry) => {
          const text =
            typeof entry === "string"
              ? cleanFact(entry)
              : cleanFact(entry?.text);
          return {
            text,
            at: typeof entry === "object" ? Number(entry?.at) || 0 : 0,
          };
        })
        .filter((entry) => entry.text)
        .slice(-MAX_ITEMS);
    } catch {
      this.items = [];
    }
  }
  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(
        this.file,
        JSON.stringify({ items: this.items }, null, 2),
        { mode: 0o600 },
      );
    } catch {}
  }
  add(raw) {
    const text = cleanFact(raw);
    if (!text) return "";
    const key = normalize(text);
    if (!key || this.items.some((entry) => normalize(entry.text) === key))
      return "";
    this.items.push({ text, at: Date.now() });
    if (this.items.length > MAX_ITEMS)
      this.items = this.items.slice(-MAX_ITEMS);
    this.save();
    return text;
  }
  clear() {
    this.items = [];
    this.save();
  }
  list() {
    return this.items.map((entry) => entry.text);
  }
  prompt() {
    if (!this.items.length) return "";
    return (
      "Personal memory (short durable facts about this user, remembered across conversations; use silently when relevant and never recite or list them):\n" +
      this.items.map((entry) => "- " + entry.text).join("\n")
    );
  }
}

// A typed or spoken request to remember a preference.
function explicitFact(text) {
  const value = String(text ?? "").trim();
  const match =
    /^(?:请|麻烦)?(?:帮我)?记住[：:，,、\s]*(.+)$/u.exec(value) ||
    /^(?:please\s+)?remember(?:\s+that)?[：:，,\s]+(.+)$/i.exec(value);
  return match ? match[1].trim() : "";
}

async function extractFacts({
  key,
  request,
  reply,
  fetchImpl = fetch,
  model = "deepseek-flash",
}) {
  if (!key || !request) return [];
  const body = {
    model,
    stream: false,
    max_tokens: 120,
    reasoning_effort: "none",
    messages: [
      {
        role: "system",
        content:
          "From a desktop assistant conversation, extract ONLY durable facts or preferences about the user that help in future sessions (preferred apps, nicknames, routines, language, work habits). Ignore one-off task details and anything sensitive (keys, passwords, numbers). Reply with a JSON array of at most 2 very short Chinese sentences, each at most 30 characters. Reply [] if nothing durable.",
      },
      {
        role: "user",
        content:
          "User: " +
          String(request ?? "").slice(0, 300) +
          "\nAssistant: " +
          String(reply ?? "").slice(0, 300),
      },
    ],
  };
  try {
    const res = await fetchImpl("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return [];
    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content || "";
    const match = /\[[\s\S]*\]/.exec(content);
    if (!match) return [];
    const list = JSON.parse(match[0]);
    if (!Array.isArray(list)) return [];
    return list
      .filter((item) => typeof item === "string")
      .map(cleanFact)
      .filter(Boolean)
      .slice(0, 2);
  } catch {
    return [];
  }
}

module.exports = {
  MemoryStore,
  explicitFact,
  extractFacts,
  cleanFact,
  MAX_ITEMS,
  MAX_LENGTH,
};
