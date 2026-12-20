// Ark computer control with Doubao streaming ASR. Keep transcripts in session memory.
const { tool, validate } = require("./commands");
const { readMessage } = require("./chat-stream");
const plan = require("./plan");
const { DoubaoAsr } = require("./doubao-asr");

const desktop = structuredClone(tool);
desktop.parameters.properties.steps.maxItems = 1;
const props = desktop.parameters.properties.steps.items.properties;
props.action.enum = props.action.enum.filter(
  (a) => !["quit", "record", "copy_region"].includes(a),
);
delete props.ref;
delete props.seconds;
desktop.description =
  "Propose one desktop action, then inspect the updated image.";
const jpeg = "data:image/jpeg;base64,";

const omitted =
  "[Earlier screenshot omitted to save tokens. Only the latest screenshot is current.]";
const HISTORY_MESSAGES = 4;

// Multi-round tool loops used to resend every earlier screenshot on every
// round (and carry every old screenshot in the request), doubling tokens and
// latency. Keep only the newest observation image; keep the textual action
// trail so the model still knows what it already tried.
function dropScreens(messages) {
  for (const message of messages) {
    if (message.role !== "user" || !Array.isArray(message.content)) continue;
    if (!message.content.some((part) => part?.type === "image_url")) continue;
    const text = message.content
      .filter((part) => part?.type === "text" && part.text)
      .map((part) => part.text)
      .join("\n");
    message.content = [
      { type: "text", text: (text ? text + "\n" : "") + omitted },
    ];
  }
}

class DeepSeek {
  constructor(key, callbacks = {}, request = fetch) {
    Object.assign(this, callbacks);
    this.key = key;
    this.request = request;

    this.endpoint = plan.CHAT;

    this.rate = 16000;
    this.mode = callbacks.mode || "chat";
    this.model = plan.selectModel(this.mode, callbacks.modelId || "deepseek");
    this.label = this.model;
    this.history = [];
    this.turn = null;
    if (!key) throw Error("An Ark Agent Plan key is required.");
    if (callbacks.asrKey) {
      this.asr = new DoubaoAsr({
        key: callbacks.asrKey,
        recover: true,
        hotwords: callbacks.hotwords,
        onInterim: () => {},
        onFinal: (text) => {
          if (!this.acceptSpeech || this.acceptSpeech()) this.spokenText(text);
        },
        onError: (message) => this.fail(message),
      });
    }
  }
  async voiceReady() {
    if (!this.asr)
      throw Error("Doubao speech recognition key is missing for voice.");
    await this.asr.connect();
  }
  audio(bytes) {
    if (this.closed) return;
    const data = Buffer.from(bytes);
    if (data.length !== this.rate / 25) return;
    this.asr?.push(data);
  }
  spokenText(text) {
    const value = String(text ?? "").trim();
    if (!value || this.closed) return;
    this.heard?.(value);
    if (this.turn) this.interrupt();
    this.ask(value).catch((e) => this.fail(e.message));
  }
  systemPrompt() {
    return plan.prompt(this.mode);
  }
  clearHistory() {
    this.history = [];
  }
  async capture(turn) {
    if (this.mode === "chat") return {};
    this.status("Looking…");
    const url = await this.frame();
    if (turn.signal.aborted || this.turn !== turn) return null;
    if (!url || !String(url).startsWith(jpeg))
      throw Error("No screen frame available.");
    const hint = this.observe ? await this.observe(url) : "";
    if (turn.signal.aborted || this.turn !== turn) return null;
    return { url, hint };
  }
  async ask(text) {
    if (this.closed) return;
    this.turn?.abort();
    const turn = (this.turn = new AbortController());
    const current = () =>
      !this.closed && this.turn === turn && !turn.signal.aborted;
    try {
      this.arm?.();
      this.prepare?.();
      if (this.mode === "act" && this.launchOnly) {
        const outcome = await this.launchOnly(text, turn.signal);
        if (!current()) return;
        if (outcome) {
          this.turn = null;
          this.done(outcome);
          return;
        }
      }
      const shot = await this.capture(turn);
      if (!shot) return;
      const messages = [
        { role: "system", content: this.systemPrompt() },
        ...this.history,
        {
          role: "user",
          content:
            this.mode === "chat"
              ? text
              : [
                  {
                    type: "text",
                    text: [shot.hint, text].filter(Boolean).join("\n"),
                  },
                  { type: "image_url", image_url: { url: shot.url } },
                ],
        },
      ];
      const seen = new Set();
      for (let round = 0; round < 6; round++) {
        if (!current()) return;
        this.status("Thinking…");
        const signal = AbortSignal.any([
          turn.signal,
          AbortSignal.timeout(90000),
        ]);
        const res = await this.request(this.endpoint, {
          method: "POST",
          redirect: "error",
          signal,
          headers: {
            Authorization: "Bearer " + this.key,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: this.model,
            stream: true,
            messages,
            ...(this.mode === "act"
              ? {
                  tools: [
                    {
                      type: "function",
                      function: {
                        name: tool.name,
                        description: desktop.description,
                        parameters: desktop.parameters,
                      },
                    },
                  ],
                  tool_choice: "auto",
                }
              : {}),
            ...(this.model === plan.models.auto
              ? {}
              : { thinking: { type: "disabled" } }),
          }),
        });
        if (!res.ok)
          throw Error(
            {
              401: "Check your Ark Agent Plan key.",
              402: "Check your Ark subscription quota.",
              429: "Ark rate limit reached. Try again later.",
            }[res.status] || this.model + " request failed. HTTP " + res.status,
          );
        const message = await readMessage(
          res,
          signal,
          (partial) => {
            if (current()) this.reply?.(partial);
          },
          this.label,
        );
        if (!current()) return;
        if (!message) throw Error("The model did not respond.");
        if (!message.tool_calls?.length) {
          if (typeof message.content !== "string" || !message.content.trim())
            throw Error("The model returned no answer.");
          this.history = [
            ...this.history,
            { role: "user", content: text },
            { role: "assistant", content: message.content },
          ].slice(-HISTORY_MESSAGES);
          this.turn = null;
          this.done(message.content);
          return;
        }
        if (
          this.mode !== "act" ||
          message.tool_calls.length !== 1 ||
          !message.tool_calls[0]?.id ||
          message.tool_calls[0].function?.name !== tool.name
        )
          throw Error("Unsupported tool request.");
        const call = message.tool_calls[0];
        if (seen.has(call.id)) throw Error("Paused · Duplicate tool request.");
        seen.add(call.id);
        let parsed;
        try {
          parsed = JSON.parse(call.function.arguments);
        } catch {
          throw Error("The model returned invalid tool arguments.");
        }
        // Keep the assistant reasoning/tool message paired with its result.
        messages.push(message);
        let result;
        try {
          const steps = validate(parsed?.steps);
          if (
            steps.length !== 1 ||
            !props.action.enum.includes(steps[0].action) ||
            steps[0].ref != null ||
            (steps[0].action.includes("click") && steps[0].x == null)
          )
            throw Error("Cancelled · Only one action is allowed per step.");
          result = await this.act(steps);
        } catch (e) {
          if (!current()) return;
          if (e.code === "MAC_ACCESS") throw e;
          if (/You took control|Cancelled|Action cancelled/.test(e.message)) {
            this.turn = null;
            this.cancel?.();
            this.done("Action cancelled");
            return;
          }
          result =
            "Action failed: " +
            String(e?.message || "unknown error") +
            " Look at the new screen and decide what to do. Do not repeat it blindly.";
        }
        if (!current()) return;
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: result || "Executed",
        });
        const next = await this.capture(turn);
        if (!next) return;
        // Drop older screenshots before attaching the fresh one: every API
        // round then carries exactly one image instead of a growing gallery.
        dropScreens(messages);
        messages.push({
          role: "user",
          content: [
            {
              type: "text",
              text:
                "Updated screen after your actions." +
                (next.hint ? "\n" + next.hint : ""),
            },
            { type: "image_url", image_url: { url: next.url } },
          ],
        });
      }
      throw Error("Stopped after reaching the request limit for this turn.");
    } catch (e) {
      if (!current()) return;
      this.fail(e.message);
    }
  }
  interrupt() {
    this.turn?.abort();
    this.turn = null;
    this.cancel?.();
  }
  close() {
    this.closed = true;
    this.turn?.abort();
    this.turn = null;
    this.asr?.close();
    this.history = [];
  }
  fail(message) {
    if (this.closed) return;
    this.close();
    this.error(message);
  }
}

module.exports = { DeepSeek, dropScreens };
