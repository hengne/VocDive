const plan = require("../app/plan"),
  { DeepSeek } = require("../app/deepseek");
const fs = require("fs"),
  path = require("path"),
  assert = require("node:assert/strict");
const picture = fs
  .readFileSync(path.join(__dirname, "../assets/fixture.jpg"))
  .toString("base64");
(async () => {
  const results = [];
  for (const modelId of ["doubao", "auto"]) {
    let answer, problem;
    const client = new DeepSeek(require("./test-key.cjs")(), {
      modelId,
      mode: "see",
      status() {},
      frame: async () => "data:image/jpeg;base64," + picture,
      done: (t) => (answer = t),
      error: (t) => (problem = t),
    });
    assert.equal(client.model, plan.models[modelId]);
    await client.ask("只回答蓝色按钮上的编号。");
    client.close();
    if (problem) throw Error(problem);
    assert.match(answer, /B-713/);
    results.push({ model: client.model, answer });
    console.log(client.model, answer);
  }
  fs.writeFileSync(
    path.join(__dirname, "selected-vision.json"),
    JSON.stringify(results, null, 2) + "\n",
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
