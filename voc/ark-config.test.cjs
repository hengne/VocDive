const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { randomUUID } = require("node:crypto");
const { ArkConfig } = require("../app/ark-config");
function make(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "voc-config-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const vault = new Map();
  const storage = {
    async isAsyncEncryptionAvailable() {
      return true;
    },
    async encryptStringAsync(value) {
      const id = randomUUID();
      vault.set(id, value);
      return Buffer.from(id);
    },
    async decryptStringAsync(b) {
      return { result: vault.get(b.toString()) };
    },
  };
  const config = new ArkConfig(dir, storage);
  return { dir, storage, config };
}
test("no implicit key before setup or after removal", async (t) => {
  const { config } = make(t);
  assert(!config.hasKey());
  await assert.rejects(config.read(), /Settings/);
  await config.save(randomUUID());
  config.remove();
  config.remove();
  assert(!config.hasKey());
  await assert.rejects(config.read(), /Settings/);
});
test("owner-only file, reopen, replace, never return plaintext in settings", async (t) => {
  const { dir, config, storage } = make(t);
  const key = randomUUID();
  await config.save(" " + key + " ");
  assert.equal(fs.statSync(config.file).mode & 0o777, 0o600);
  const data = fs.readFileSync(config.file, "utf8");
  assert(!data.includes(key));
  assert.deepEqual(Object.keys(JSON.parse(data)), [
    "version",
    "encryptedApiKey",
  ]);
  const reopened = new ArkConfig(dir, storage);
  assert.equal(await reopened.read(), key);
  const next = randomUUID();
  await reopened.save(next);
  assert.equal(await config.read(), next);
  assert.deepEqual(fs.readdirSync(dir), ["ark-config.json"]);
});
test("reject blank, malformed, or excessive input without replacing the old key", async (t) => {
  const { config } = make(t),
    key = randomUUID();
  await config.save(key);
  for (const bad of ["", "  ", "a b", "a\nb", "x".repeat(1025), {}, null])
    await assert.rejects(config.save(bad), /Enter an API/);
  assert.equal(await config.read(), key);
});
test("locked storage or failed verification never writes a plaintext fallback", async (t) => {
  const { config, storage } = make(t),
    key = randomUUID();
  await config.save(key);
  const original = fs.readFileSync(config.file, "utf8");
  storage.isAsyncEncryptionAvailable = async () => false;
  await assert.rejects(config.read(), /Keychain/);
  await assert.rejects(config.save(randomUUID()), /Keychain/);
  storage.isAsyncEncryptionAvailable = async () => true;
  storage.decryptStringAsync = async () => ({ result: "different" });
  await assert.rejects(config.save(randomUUID()), /Keychain/);
  assert.equal(fs.readFileSync(config.file, "utf8"), original);
});
test("unreadable config errors never echo input and can be repaired", async (t) => {
  const { config } = make(t),
    secret = randomUUID();
  fs.writeFileSync(config.file, secret);
  await assert.rejects(
    config.read(),
    (e) => !e.message.includes(secret) && e.message.includes("Keychain"),
  );
  await config.save(secret);
  assert.equal(await config.read(), secret);
});
