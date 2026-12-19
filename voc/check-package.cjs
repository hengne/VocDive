// Own the temporary profile outside Electron so no caches are deleted until
// Chromium has finished writing them. The test never receives a real API key.
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const profile = mkdtempSync(path.join(tmpdir(), "vocdive-dmg-test-"));
const testId = randomUUID();
const binary = path.resolve(process.argv[2] || "dist/mac-arm64/VocDive.app");
try {
  for (const phase of ["save", "quit", "shortcut", "restart"]) {
    execFileSync(
      require("electron"),
      [
        path.join(__dirname, "release-smoke.cjs"),
        binary,
        profile,
        phase,
        testId,
      ],
      { stdio: "inherit", timeout: 60000, killSignal: "SIGKILL" },
    );
  }
} finally {
  rmSync(profile, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 150,
  });
}
