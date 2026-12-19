const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  MemoryStore,
  explicitFact,
  extractFacts,
  cleanFact,
  MAX_ITEMS,
} = require("../app/memory");

function store() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "osd-memory-"));
  return new MemoryStore(path.join(dir, "memory.json"));
}

test("memory keeps short facts, dedupes, persists and caps length", () => {
  const m = store();
  assert.equal(
    m.add("用户常把消息应用 Muse 称作 Muse。"),
    "用户常把消息应用 Muse 称作 Muse",
  );
  m.add("用户常把消息应用 Muse 称作 Muse");
  assert.equal(m.list().length, 1);
  m.add("sk-1234567890 secret");
  m.add("短");
  assert.equal(m.list().length, 1);
  for (let i = 0; i < MAX_ITEMS + 5; i++) m.add("偏好编号" + i + "的固定习惯");
  assert.equal(m.list().length, MAX_ITEMS);
  assert.equal(m.list().at(-1), "偏好编号14的固定习惯");
  assert(!m.list().includes("用户常把消息应用 Muse 称作 Muse"));
  const reloaded = new MemoryStore(m.file);
  assert.deepEqual(reloaded.list(), m.list());
  assert.match(m.prompt(), /Personal memory/);
  assert.match(m.prompt(), /偏好编号14/);
  m.clear();
  assert.equal(m.prompt(), "");
  assert.equal(new MemoryStore(m.file).list().length, 0);
});

test("memory prompt is empty when nothing was learned", () => {
  assert.equal(store().prompt(), "");
  assert.equal(cleanFact("   "), "");
});

test("explicit remember phrases are recognised in Chinese and English", () => {
  assert.equal(explicitFact("记住：我喜欢用豆包发消息"), "我喜欢用豆包发消息");
  assert.equal(explicitFact("请记住 我不喜欢弹窗"), "我不喜欢弹窗");
  assert.equal(explicitFact("remember that I prefer Muse"), "I prefer Muse");
  assert.equal(explicitFact("打开豆包"), "");
});

test("background extraction keeps at most two short safe facts", async () => {
  let sent;
  const facts = await extractFacts({
    key: "sk-test",
    request: "打开豆包给 Muse 发消息",
    reply: "已发送。",
    fetchImpl: async (url, options) => {
      sent = JSON.parse(options.body);
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '["用户常用豆包发消息","用户把 Muse 当作消息应用","sk-secret 不要记","第三条应被丢弃"]',
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
  });
  assert.equal(sent.model, "deepseek-flash");
  assert.equal(sent.stream, false);
  assert.deepEqual(facts, ["用户常用豆包发消息", "用户把 Muse 当作消息应用"]);
});
