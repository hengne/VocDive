// Main process only. Each macOS user has a separate encrypted configuration.
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const missing = "Open Settings and enter the selected profile API key.";
const locked =
  "Could not access the key. Check macOS Keychain access or replace the key in Settings.";
const valid = (value) =>
  typeof value === "string" && /^[!-~]{1,1024}$/.test(value);

class ArkConfig {
  constructor(directory, storage, slot) {
    if (slot !== undefined && !/^[a-f0-9]{64}$/.test(slot))
      throw Error("Invalid credential slot.");
    this.file = path.join(
      directory,
      slot ? "profile-key-" + slot + ".json" : "ark-config.json",
    );
    this.storage = storage;
  }
  hasKey() {
    return fs.existsSync(this.file);
  }
  async read() {
    if (!this.hasKey()) throw Error(missing);
    try {
      const record = JSON.parse(fs.readFileSync(this.file, "utf8"));
      if (
        record.version !== 1 ||
        typeof record.encryptedApiKey !== "string" ||
        !(await this.storage.isAsyncEncryptionAvailable())
      )
        throw Error();
      const { result } = await this.storage.decryptStringAsync(
        Buffer.from(record.encryptedApiKey, "base64"),
      );
      if (!valid(result)) throw Error();
      return result;
    } catch {
      throw Error(locked);
    }
  }
  async save(input) {
    const key = typeof input === "string" ? input.trim() : "";
    if (!valid(key))
      throw Error("Enter an API key without spaces or line breaks.");
    const temp = this.file + "." + randomUUID() + ".tmp";
    try {
      if (!(await this.storage.isAsyncEncryptionAvailable())) throw Error();
      const encrypted = await this.storage.encryptStringAsync(key);
      if (
        !Buffer.isBuffer(encrypted) ||
        !encrypted.length ||
        (await this.storage.decryptStringAsync(encrypted)).result !== key
      )
        throw Error();
      const record = {
        version: 1,
        encryptedApiKey: encrypted.toString("base64"),
      };
      fs.writeFileSync(temp, JSON.stringify(record) + "\n", {
        flag: "wx",
        mode: 0o600,
      });
      fs.renameSync(temp, this.file);
    } catch {
      try {
        fs.unlinkSync(temp);
      } catch {}
      throw Error(
        "Could not save the key. Check Keychain access and disk permissions.",
      );
    }
  }
  remove() {
    try {
      fs.rmSync(this.file, { force: true });
    } catch {
      throw Error("Could not remove the key. Check disk permissions.");
    }
  }
}
module.exports = { ArkConfig };
