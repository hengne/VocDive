// Compare two packaged speech routers with synthetic observations only.
// No screen capture, network, saved credentials or hardware input.
const { app } = require("electron"),
  path = require("node:path"),
  assert = require("node:assert/strict");
async function replay(bundle, expected) {
  const load = (name) =>
    require(path.resolve(bundle, "Contents/Resources/app.asar/app", name));
  const { DeepSeek } = load("deepseek");
  const { windowRequest, uncertainExit, exitPrefix, excelId } =
    load("mac-window-command");
  const phrase = "把 Excel 给我退出来。";
  let calls = 0,
    actions = 0,
    frames = 0,
    local = 0,
    finish;
  const outcome = new Promise((r) => (finish = r));
  const client = new DeepSeek(
    "fixture",
    {
      mode: "act",
      exitPrefix,
      launchOnly: async (text, signal, spoken) => {
        const route = windowRequest(text, spoken);
        if (!route) return uncertainExit?.(text) ? { paused: "unclear" } : null;
        assert.deepEqual(route, { kind: "quit", id: excelId });
        local++;
        return "local quit";
      },
      status() {},
      frame() {
        frames++;
        return "data:image/jpeg;base64,ZmFrZQ==";
      },
      act() {
        actions++;
        return "simulated wait";
      },
      error: finish,
      done: finish,
    },
    async () =>
      Response.json({
        choices: [
          {
            message: {
              role: "assistant",
              tool_calls: [
                {
                  id: "call-" + ++calls,
                  type: "function",
                  function: {
                    name: "desktop",
                    arguments: JSON.stringify({ steps: [{ action: "wait" }] }),
                  },
                },
              ],
            },
          },
        ],
      }),
  );
  client.spokenText(phrase);
  const result = await outcome;
  client.close();
  console.log({ expected, result, local, calls, actions, frames });
  if (expected === "old") {
    assert.match(result, /reaching the request limit/);
    assert.deepEqual([calls, actions, local], [6, 6, 0]);
  } else {
    assert.equal(result, "local quit");
    assert.deepEqual([calls, actions, frames, local], [0, 0, 0, 1]);
  }
}
app
  .whenReady()
  .then(async () => {
    if (process.argv[3]) await replay(process.argv[3], "old");
    await replay(process.argv[2] || "/Applications/VocDive.app", "current");
    app.quit();
  })
  .catch((e) => {
    console.error(e.message);
    app.exit(1);
  });
