// A system-wide hit test can target one of our own NSWindows. Never let
// AppKit re-enter Electron from a Node worker thread. Run AX in a separate
// process and keep all desktop input in the parent.
function macAdapter() {
  let worker;
  function close() {
    const old = worker;
    worker = null;
    old?.kill();
  }
  function invoke(method, { signal, check, ...target }) {
    if (
      signal.aborted ||
      (!worker &&
        !["snapshot", "dock", "dockAt", "windowState"].includes(method))
    )
      return null;
    if (!worker) {
      const { utilityProcess } = require("electron");
      const created = utilityProcess.fork(
        require.resolve("./worker"),
        [String(process.pid)],
        {
          env: {},
          stdio: "ignore",
          serviceName: "VocDive Accessibility",
        },
      );
      worker = created;
      const reset = () => {
        if (worker === created) worker = null;
      };
      created.on("error", reset).once("exit", reset);
    }
    const current = worker;
    return new Promise((resolve) => {
      const finish = (value) => {
        current.off("message", finish).off("error", abort).off("exit", abort);
        signal.removeEventListener("abort", abort);
        resolve(value);
      };
      const abort = () => {
        finish(null);
        if (worker === current) close();
      };
      signal.addEventListener("abort", abort, { once: true });
      current.once("message", finish).once("error", abort).once("exit", abort);
      try {
        current.postMessage({ method, target });
      } catch {
        abort();
      }
    });
  }
  return {
    close,
    windowState: (options) => invoke("windowState", options),
    dockAt: (options) => invoke("dockAt", options),
    dock: (options) => invoke("dock", options),
    snapshot: (options) => invoke("snapshot", options),
    matches: (options) => invoke("matches", options),
    press: (options) => invoke("press", options),
  };
}

// Exactly one operation can access the active snapshot. A timeout invalidates
// subsequent targeting. Never replay input if the outcome is uncertain.
class Access {
  constructor(adapter, limit) {
    this.adapter = adapter;
    this.limit = limit;
  }
  close() {
    this.pending?.abort();
    this.adapter?.close?.();
  }
  async run(method, target = {}) {
    if (!this.adapter || (this.pending && method !== "snapshot")) return null;
    this.pending?.abort();
    const controller = (this.pending = new AbortController());
    const { signal } = controller;
    const timer = setTimeout(
      () => controller.abort(),
      this.limit ?? (method === "snapshot" ? 480 : 520),
    );
    try {
      const result = await this.adapter[method]({ ...target, signal });
      return signal.aborted ? null : result;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      if (this.pending === controller) this.pending = null;
    }
  }
}

function platformAccess() {
  switch (process.platform) {
    case "darwin":
      return new Access(macAdapter(), 900);
    case "win32":
      return new Access(require("./windows"), 2000);
    case "linux":
      return new Access(require("./linux"), 900);
    default:
      return new Access(null);
  }
}
module.exports = { Access, platformAccess };
