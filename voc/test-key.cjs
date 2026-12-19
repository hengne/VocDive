// Development tools only. Never packaged in the desktop application.
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { homedir } = require("node:os");
function credential() {
  if (process.env.VOLCENGINE_AGENT_API_KEY)
    return process.env.VOLCENGINE_AGENT_API_KEY;
  const root = path.join(homedir(), "install", "火山助手");
  try {
    const key = execFileSync(
      path.join(root, ".venv/bin/python"),
      [
        "-I",
        "-B",
        "-c",
        "import sys;sys.path.insert(0,sys.argv[1]);import ark;print(ark.key())",
        root,
      ],
      {
        timeout: 5000,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        env: { HOME: homedir(), PATH: "/usr/bin:/bin" },
      },
    ).trim();
    if (key && !/\s/.test(key)) return key;
  } catch {}
  throw Error("Set VOLCENGINE_AGENT_API_KEY to run live developer tests.");
}
module.exports = credential;
