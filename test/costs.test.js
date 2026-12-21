const test = require("node:test");
// The VocDive source distribution excludes upstream publication assets.
const { existsSync } = require("node:fs");
const { resolve } = require("node:path");
if (!["docs/costs.md"].every((f) => existsSync(resolve(__dirname, "..", f)))) {
  test.skip("Upstream costs publication checks require the optional fixtures in TESTING.md", () => {});
} else {
  const assert = require("node:assert/strict");
  const fs = require("node:fs");
  const {
    hourly,
    geminiHourly,
    scenarios,
    table,
  } = require("../scripts/costs");
  test("published spending examples match the calculator", () => {
    const doc = fs.readFileSync(require.resolve("../docs/costs.md"), "utf8");
    assert(doc.includes(table()));
    const regular = hourly(scenarios[1]);
    assert.equal(regular.realtime.toFixed(2), "1.33");
    assert.equal(regular.gateway.toFixed(2), "0.92");
    assert.equal(regular.router.toFixed(2), "0.55");
    assert.equal(geminiHourly(scenarios[1]).toFixed(2), "0.63");
    assert.equal(geminiHourly(scenarios[1], 120).toFixed(2), "3.08");
    assert.equal(hourly(scenarios[1], 0).realtime.toFixed(2), "2.55");
  });
}
