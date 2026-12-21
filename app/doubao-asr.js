// Stream signed 16-bit PCM in 20 ms chunks. Batch ten chunks per packet.
// The server returns cumulative utterances and marks completed speech.
const WebSocket = require("ws");
const zlib = require("zlib");
const { randomUUID } = require("node:crypto");

const URL = require("./plan").ASR;
const RESOURCE = "volc.seedasr.sauc.duration";
const SAMPLE_RATE = 16000;
const BLOCK = SAMPLE_RATE / 50; // 20 ms
const BATCH = 10; // 200 ms per audio packet (optimal for the optimized duplex API)
const HOTWORDS = [
  "豆包",
  "飞书",
  "DeepSeek",
  "WorkBuddy",
  "Cortis",
  "YouTube",
  "浏览器",
  "微软浏览器",
  "谷歌浏览器",
  "Chrome",
  "Safari",
  "Edge",
  "Excel",
  "Microsoft Excel",
  "OpenSkydive",
  "OSD",
];

function fixText(text) {
  return text;
}
function encode(kind, payload, sequence, { last = false, json = false } = {}) {
  const gz = zlib.gzipSync(payload);
  const header = Buffer.alloc(sequence != null ? 12 : 8);
  header[0] = 0x11;
  header[1] = (kind << 4) | ((sequence != null ? 1 : 0) | (last ? 2 : 0));
  header[2] = (json ? 0x10 : 0) | 1; // gzip body
  if (sequence != null) {
    header.writeInt32BE(last ? -Math.abs(sequence) : sequence, 4);
    header.writeUInt32BE(gz.length, 8);
  } else {
    header.writeUInt32BE(gz.length, 4);
  }
  return Buffer.concat([header, gz]);
}

function decode(frame) {
  const headerBytes = (frame[0] & 0x0f) * 4;
  const kind = frame[1] >> 4;
  const flags = frame[1] & 0x0f;
  const compression = frame[2] & 0x0f;
  let pos = headerBytes;
  let sequence = null;
  let code = null;
  if (kind === 15) {
    code = frame.readUInt32BE(pos);
    pos += 4;
  } else if (flags & 1) {
    sequence = frame.readInt32BE(pos);
    pos += 4;
  }
  const size = frame.readUInt32BE(pos);
  pos += 4;
  let payload = frame.subarray(pos, pos + size);
  if (compression === 1) payload = zlib.gunzipSync(payload);
  else if (compression !== 0) throw Error("Unsupported ASR compression");
  return {
    kind,
    flags,
    sequence,
    code,
    body: JSON.parse(payload.toString("utf8")),
  };
}

class DoubaoAsr {
  constructor({
    key,
    resource = RESOURCE,
    profile,
    hotwords,
    onInterim = () => {},
    onFinal = () => {},
    onError = () => {},
    Socket = WebSocket,
    recover = false,
  }) {
    this.key = key;
    this.resource = profile?.resource ?? resource;
    this.endpoint = profile?.url ?? URL;
    this.model = profile?.model ?? "bigmodel";
    const { hotwords: words, ...params } = profile?.params ?? {};
    this.params = params;
    hotwords = words ?? hotwords;
    this.hotwords =
      Array.isArray(hotwords) && hotwords.length ? hotwords : HOTWORDS;
    this.onInterim = onInterim;
    this.onFinal = onFinal;
    this.onError = onError;
    this.Socket = Socket;
    this.recover = recover;
    this.retryAt = -Infinity;
    this.closed = false;
    this.connected = false;
    this.opening = null;
    this.blocks = [];
    this.sequence = 1;
    this.finalCount = 0;
    this.interim = "";
  }
  connect() {
    if (this.closed) return Promise.reject(Error("ASR closed"));
    if (this.connected) return Promise.resolve();
    if (this.opening) return this.opening;
    this.opening = new Promise((resolve, reject) => {
      const ws = (this.ws = new this.Socket(this.endpoint, {
        handshakeTimeout: 8000,
        followRedirects: false,
        perMessageDeflate: false,
        headers: {
          "X-Api-Key": this.key,
          "X-Api-Sequence": "-1",
          "X-Api-Resource-Id": this.resource,
          "X-Api-Request-Id": randomUUID(),
          "X-Api-Connect-Id": randomUUID(),
        },
      }));
      const current = () => !this.closed && ws === this.ws;
      let settled = false;
      const fail = (message, transient = false) => {
        if (!current()) return;
        this.ws = null;
        this.connected = false;
        this.blocks = [];
        this.opening = null;
        clearInterval(this.watchdog);
        try {
          ws.close();
        } catch {}
        if (!settled) {
          settled = true;
          reject(Error(message));
          return;
        }
        // Reconnect the recognizer only. Never retry a desktop action or
        // replay packets from an earlier connection.
        if (
          this.recover &&
          (transient ||
            /timed out waiting for the next audio packet/i.test(message)) &&
          performance.now() - this.retryAt > 30000
        ) {
          this.retryAt = performance.now();
          this.connect().catch((e) => {
            if (!this.closed) this.onError(e.message);
          });
          return;
        }
        this.onError(message);
      };
      ws.on("open", () => {
        if (!current()) return;
        this.connected = true;
        settled = true;
        this.opening = null;
        this.sequence = 1;
        this.finalCount = 0;
        this.interim = "";
        const setup = {
          user: { uid: "openskydive-local" },
          audio: {
            format: "pcm",
            codec: "raw",
            rate: SAMPLE_RATE,
            bits: 16,
            channel: 1,
          },
          request: {
            model_name: this.model,
            enable_itn: true,
            enable_punc: true,
            show_utterances: true,
            result_type: "full",
            end_window_size: 500,
            ...this.params,
            corpus: {
              context: JSON.stringify({
                hotwords: this.hotwords.map((word) => ({ word })),
              }),
            },
          },
        };
        ws.send(
          encode(1, Buffer.from(JSON.stringify(setup)), this.sequence++, {
            json: true,
          }),
        );
        if (this.recover) {
          this.lastInput = this.lastSent = performance.now();
          this.watchdog = setInterval(() => {
            if (!current()) return;
            const now = performance.now();
            if (now - this.lastInput > 15000)
              return fail(
                "Microphone stopped delivering audio. Check the input device.",
              );
            if (now - this.lastSent >= 650 && ws.readyState === 1) {
              this.sendPacket(Buffer.alloc(BLOCK * 2 * BATCH));
            }
          }, 250);
          this.watchdog.unref?.();
        }
        resolve();
      });
      ws.on("unexpected-response", (_, res) => {
        res.resume();
        fail(
          res.statusCode === 401 || res.statusCode === 403
            ? "Doubao authentication failed. Check your Agent Plan key."
            : "Doubao connection failed. HTTP " + res.statusCode,
        );
      });
      ws.on("error", () => fail("Check your connection to Doubao.", true));
      ws.on("close", () => {
        if (!current()) return;
        this.connected = false;
        this.blocks = [];
        fail("Doubao disconnected.", true);
      });
      ws.on("message", (data) => {
        if (!current()) return;
        let message;
        try {
          message = decode(Buffer.from(data));
        } catch {
          return fail("Invalid Doubao speech response.");
        }
        if (message.kind === 15) {
          const detail =
            message.body?.error ||
            message.body?.message ||
            "code " + message.code;
          return fail("Doubao speech error: " + detail);
        }
        if (message.kind !== 9) return;
        const body = message.body;
        if (body?.code && body.code !== 20000000) {
          return fail(
            "Doubao speech error: " + (body.message || "code " + body.code),
          );
        }
        this.result(body.result);
      });
    });
    return this.opening;
  }
  result(result) {
    if (!result) return;
    const utterances = result.utterances;
    let interim = "";
    if (Array.isArray(utterances) && utterances.length) {
      // Doubao returns cumulative utterances. Earlier punctuation can change.
      // Counting characters can cut off the next verb or replay a suffix.
      const finals = utterances.filter((u) => u.definite);
      for (const u of utterances) if (!u.definite) interim += u.text || "";
      const fresh = fixText(
        finals
          .slice(this.finalCount)
          .map((u) => u.text || "")
          .join(""),
      ).trim();
      this.finalCount = finals.length;
      if (fresh) this.onFinal(fresh);
    } else {
      interim = result.text || "";
    }
    const pending = fixText(interim).trim();
    if (pending !== this.interim) {
      this.interim = pending;
      if (pending) this.onInterim(pending);
    }
  }
  push(bytes) {
    if (this.closed) return;
    const data = Buffer.from(bytes);
    if (data.length !== BLOCK * 2) return;
    this.lastInput = performance.now();
    if (!this.connected) {
      // Audio before the socket opens is buffered briefly so the first words
      // are not lost while the handshake completes.
      if (this.blocks.length < 25) this.blocks.push(data);
      if (!this.opening) this.connect().catch((e) => this.onError(e.message));
      return;
    }
    this.blocks.push(data);
    if (this.blocks.length < BATCH) return;
    const payload = Buffer.concat(this.blocks.splice(0, this.blocks.length));
    this.sendPacket(payload);
  }
  sendPacket(payload) {
    if (this.ws?.readyState === 1) {
      this.lastSent = performance.now();
      this.ws.send(encode(2, payload, this.sequence++));
    }
  }
  close() {
    clearInterval(this.watchdog);
    this.closed = true;
    this.connected = false;
    this.blocks = [];
    const ws = this.ws;
    this.ws = null;
    try {
      ws?.close();
    } catch {}
  }
}

module.exports = { DoubaoAsr, encode, decode, HOTWORDS };
