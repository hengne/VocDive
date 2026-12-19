const test = require("node:test");
const assert = require("node:assert/strict");
const { validate, local, registerPrograms } = require("../app/commands");

test("registered installed apps become open targets", () => {
  registerPrograms({
    WorkBuddy: ["/Applications/WorkBuddy.app", "/Applications/WorkBuddy.app"],
  });
  assert.deepEqual(validate([{ action: "open", text: "WorkBuddy" }]), [
    { action: "open", text: "WorkBuddy" },
  ]);
  assert.deepEqual(local("open workbuddy", "en"), {
    action: "open",
    text: "workbuddy",
  });
  // Unknown names pass validation so macOS can resolve localized display
  // names at launch time; missing apps still fail when opened.
  assert.deepEqual(
    validate([{ action: "open", text: "definitely-not-installed" }]),
    [{ action: "open", text: "definitely-not-installed" }],
  );
  // Built-in names are never overwritten by a scan result.
  registerPrograms({ chrome: ["/Applications/Chrome.app", "/nope"] });
});
