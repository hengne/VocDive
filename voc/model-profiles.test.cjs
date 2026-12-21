const { test } = require("node:test");
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { randomUUID } = require("node:crypto"),
  { EventEmitter } = require("node:events");
const { Profiles, parseProfiles } = require("../app/model-profiles");
const defaults = require("../app/model-profiles.example.json");
const { DeepSeek } = require("../app/deepseek");
const { DoubaoAsr, decode } = require("../app/doubao-asr");
const plan = require("../app/plan");
function registry(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voc-profiles-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const vault = new Map();
  return new Profiles(dir, {
    async isAsyncEncryptionAvailable() {
      return true;
    },
    async encryptStringAsync(key) {
      const id = randomUUID();
      vault.set(id, key);
      return Buffer.from(id);
    },
    async decryptStringAsync(bytes) {
      return { result: vault.get(bytes.toString()) };
    },
  });
}
function copy() {
  return {
    ...defaults.profiles[0],
    id: "other",
    keyRef: "independent",
    name: "Other",
    url: "https://api.example.org/v1/chat/completions",
    model: "example/screen",
    params: { temperature: 0.25, max_tokens: 400 },
  };
}
function data(...extra) {
  return JSON.stringify({
    ...defaults,
    profiles: [...defaults.profiles, ...extra],
  });
}
test("profile templates never contain credentials and preserve the existing Ark slot", async (t) => {
  const db = registry(t);
  const file = db.reveal();
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const key = randomUUID();
  await db.vault(db.get("deepseek")).save(key);
  db.reload();
  assert(db.describe().every((p) => p.saved));
  assert.equal(await db.vault(db.get("doubao-asr")).read(), key);
  assert(!fs.readFileSync(file, "utf8").includes(key));
  assert(!JSON.stringify(db.describe()).includes(key));
});
test("cloned profiles can share credentials explicitly or bind a different endpoint or key", async (t) => {
  const db = registry(t),
    p = copy(),
    key = randomUUID();
  fs.writeFileSync(
    db.reveal(),
    data(
      p,
      { ...p, id: "alias" },
      { ...p, id: "otherkey", keyRef: "distinct" },
      {
        ...p,
        id: "otherurl",
        url: "https://api.example.org/v2/chat/completions",
      },
    ),
  );
  db.reload();
  const store = (id) => db.vault(db.get(id));
  await store("other").save(key);
  assert.equal(await store("alias").read(), key);
  for (const id of ["otherkey", "otherurl", "deepseek"])
    assert(!store(id).hasKey());
  assert.equal(fs.statSync(store("other").file).mode & 0o777, 0o600);
  assert(!fs.readFileSync(store("other").file, "utf8").includes(key));
  store("alias").remove();
  assert(!store("other").hasKey());
});
test("bad edits leave the last valid profile set intact and block invalid cold starts", (t) => {
  const db = registry(t);
  fs.writeFileSync(db.reveal(), "{not json");
  assert.throws(() => db.reload(), /Invalid JSON/);
  assert.equal(db.get("deepseek").model, plan.MODEL);
  assert(new Profiles(db.dir, db.storage).error);
});
for (const [name, fields] of Object.entries({
  duplicate: { id: "doubao" },
  wrongOrigin: { keyRef: "ark" },
  plainHttp: { url: "http://api.example.org/" },
  query: { url: "https://example.org/v1?key=bad" },
  credentials: { url: "https://user:pass@example.org/v1" },
  rawKey: { apiKey: "forbidden" },
  toolOverride: { params: { tools: [] } },
  secretHeader: { params: { headers: {} } },
  badTemperature: { params: { temperature: -1 } },
  badAdapter: { adapter: "other" },
  invalidSlot: { keyRef: "../file" },
  conflict: { params: { max_tokens: 1, max_completion_tokens: 2 } },
})) {
  test("reject unsafe or invalid profile: " + name, () =>
    assert.throws(() => parseProfiles(data({ ...copy(), ...fields }))),
  );
}
test("custom control uses its own URL, model, settings, protected tool and bearer token", async () => {
  let answer;
  const key = randomUUID(),
    profile = copy();
  const c = new DeepSeek(
    key,
    {
      profile,
      modelId: profile.id,
      mode: "act",
      status() {},
      frame: () => "data:image/jpeg;base64,AA==",
      done: (text) => (answer = text),
      error: (e) => assert.fail(e),
    },
    async (url, o) => {
      assert.equal(url, profile.url);
      assert.equal(o.headers.Authorization, "Bearer " + key);
      assert.equal(o.redirect, "error");
      const b = JSON.parse(o.body);
      assert.equal(b.model, profile.model);
      assert.equal(b.temperature, 0.25);
      assert.equal(b.max_tokens, 400);
      assert.equal(b.thinking, undefined);
      assert.equal(b.tools[0].function.name, "desktop");
      assert(!o.body.includes(key));
      return Response.json({
        choices: [{ message: { role: "assistant", content: "ok" } }],
      });
    },
  );
  await c.ask("sample");
  assert.equal(answer, "ok");
});
test("independent ASR and TTS profiles choose distinct credentials, URLs and parameters", async () => {
  const asrKey = randomUUID(),
    ttsKey = randomUUID();
  const a = {
    ...defaults.profiles[2],
    id: "voice-in",
    keyRef: "in",
    url: "wss://in.example.org/api",
    resource: "asr-resource",
    model: "voice-in",
    params: { end_window_size: 840, hotwords: ["VocDive"] },
  };
  const b = {
    ...defaults.profiles[3],
    id: "voice-out",
    keyRef: "out",
    url: "https://out.example.org/tts",
    model: "tts-resource",
    params: { speaker: "example", speech_rate: -5 },
  };
  parseProfiles(data(a, b));
  let sent;
  class Socket extends EventEmitter {
    constructor(url, opts) {
      super();
      assert.equal(url, a.url);
      assert.equal(opts.headers["X-Api-Key"], asrKey);
      assert.equal(opts.headers["X-Api-Resource-Id"], a.resource);
      assert.equal(opts.followRedirects, false);
      this.readyState = 1;
      queueMicrotask(() => this.emit("open"));
    }
    send(chunk) {
      sent = decode(chunk).body;
    }
    close() {}
  }
  const r = new DoubaoAsr({ key: asrKey, profile: a, Socket });
  await r.connect();
  r.close();
  assert.equal(sent.request.model_name, a.model);
  assert.equal(sent.request.end_window_size, 840);
  assert.match(sent.request.corpus.context, /VocDive/);
  const pcm = await plan.speak(
    "Example",
    ttsKey,
    new AbortController().signal,
    async (url, o) => {
      assert.equal(url, b.url);
      assert.equal(o.headers["X-Api-Key"], ttsKey);
      assert.equal(o.headers["X-Api-Resource-Id"], b.model);
      assert.equal(o.redirect, "error");
      const p = JSON.parse(o.body).req_params;
      assert.equal(p.speaker, "example");
      assert.equal(p.audio_params.speech_rate, -5);
      return new Response('{"code":0,"data":"AAA="}\n{"code":20000000}\n');
    },
    b,
  );
  assert.equal(pcm.length, 2);
});
