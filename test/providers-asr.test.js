const test = require("node:test");
const assert = require("node:assert/strict");
const { asrKey, asrStatus } = require("../app/providers");

test("Doubao speech key resolves environment, saved key, then local fallback", () => {
  const storage = {
    decryptString: (buffer) => Buffer.from(buffer).toString("utf8"),
  };
  const config = {
    doubaoAsrSecret: Buffer.from("saved-asr-key", "utf8").toString("base64"),
  };
  assert.equal(
    asrKey(config, storage, { DOUBAO_ASR_API_KEY: "env-asr-key" }),
    "env-asr-key",
  );
  assert.equal(asrKey(config, storage, {}), "saved-asr-key");
  const hasLocal = Boolean(asrKey({}, storage, {}));
  assert.deepEqual(asrStatus(config, { DOUBAO_ASR_API_KEY: "env" }), {
    env: true,
    saved: true,
    local: hasLocal,
  });
  assert.deepEqual(asrStatus({}, {}), {
    env: false,
    saved: false,
    local: hasLocal,
  });
});
