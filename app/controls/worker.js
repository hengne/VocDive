// Utility process only. A UI hit is always a cross-process query, even
// when the top window belongs to the VocDive bar.
const port = process.parentPort;
const parent = Number(process.argv[2]);
if (!port || !Number.isInteger(parent) || parent <= 0)
  throw Error("Missing AX host");
const adapter = require("./mac");
const methods = new Set([
  "snapshot",
  "windowState",
  "dockAt",
  "dock",
  "matches",
]);
port.on("message", ({ data: { method, target } }) => {
  try {
    const result = methods.has(method) ? adapter[method](target) : null;
    port.postMessage(result ?? null);
  } catch {
    port.postMessage(null);
  }
});
