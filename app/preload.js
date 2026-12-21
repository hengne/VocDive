const { contextBridge, ipcRenderer: ipc } = require("electron");
contextBridge.exposeInMainWorld("sky", {
  on: (name, fn) => {
    if (["ui", "mark", "clear"].includes(name))
      ipc.on(name, (_, ...args) => fn(...args));
  },
  send: (name, ...args) => {
    if (
      [
        "resize",
        "barDrag",
        "quit",
        "speechEnded",
        "stop",
        "hide",
        "interrupt",
        "retry",
        "takeover",
        "collapse",
        "barOpacity",
        "newConversation",
        "result",
        "audio",
        "command",
        "warm",
      ].includes(name)
    )
      ipc.send(name, ...args);
  },
  invoke: (name, ...args) => {
    if (
      [
        "selectDisplay",
        "testArk",
        "voice",
        "settings",
        "options",
        "permissions",
        "arkKey",
        "profiles",
      ].includes(name)
    )
      return ipc.invoke(name, ...args);
  },
});
