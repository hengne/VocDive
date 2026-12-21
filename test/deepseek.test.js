const test = require("node:test");
const assert = require("node:assert/strict");
const { DeepSeek } = require("../app/deepseek");

const jpeg = "data:image/jpeg;base64,AA==";
function sse(events) {
  return new Response(
    events.map((e) => "data: " + JSON.stringify(e) + "\n\n").join("") +
      "data: [DONE]\n\n",
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
}
function chunk(delta, finish = null) {
  return {
    id: "chat-1",
    choices: [{ index: 0, delta, finish_reason: finish }],
  };
}
function makeClient(request, calls, errors = []) {
  return new DeepSeek(
    "sk-test",
    {
      mode: "act",
      modelId: "deepseek",
      preferences: "Reply in Chinese.",
      arm() {},
      prepare() {},
      cancel() {},
      status() {},
      frame: async () => jpeg,
      observe: async () => "[1, button, 发送, 520, 960]",
      act: async (steps) => {
        calls.push(steps);
        return "Executed";
      },
      done: (text) => calls.push({ done: text }),
      reply: (text) => calls.push({ reply: text }),
      error: (message) => errors.push(message),
    },
    request,
  );
}

test("DeepSeek streams only visible content and hides reasoning tokens", async () => {
  const calls = [];
  const errors = [];
  const client = makeClient(
    async (url, options) => {
      assert.equal(
        url,
        "https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions",
      );
      const body = JSON.parse(options.body);
      assert.equal(body.model, "deepseek-v4.1-flash-1214");
      assert.equal(body.stream, true);
      assert.equal(body.messages[0].role, "system");
      const content = body.messages.at(-1).content;
      assert.ok(content.some((part) => part.type === "image_url"));
      return sse([
        chunk({ reasoning_content: "internal plan > click send" }),
        chunk({ content: "好的，" }),
        chunk({ content: "已打开豆包。" }, "stop"),
      ]);
    },
    calls,
    errors,
  );
  await client.ask("打开豆包");
  assert.deepEqual(errors, []);
  assert.ok(calls.some((c) => c.reply === "好的，"));
  assert.ok(calls.some((c) => c.reply === "好的，已打开豆包。"));
  assert.ok(!JSON.stringify(calls).includes("internal plan"));
  assert.ok(calls.some((c) => c.done === "好的，已打开豆包。"));
});

test("DeepSeek tool calls execute and send reasoning_content back with the result", async () => {
  const calls = [];
  const bodies = [];
  let round = 0;
  const client = makeClient(async (url, options) => {
    bodies.push(JSON.parse(options.body));
    round++;
    if (round <= 2)
      return sse([
        chunk({ reasoning_content: "need to click then type" }),
        {
          id: "chat-1",
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: "call-" + round,
                    type: "function",
                    function: {
                      name: "desktop",
                      arguments:
                        round === 1
                          ? '{"steps":[{"action":"click","x":500,"y":900}]}'
                          : '{"steps":[{"action":"type","text":"我爱你"}]}',
                    },
                  },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
        },
      ]);
    return sse([chunk({ content: "已发送“我爱你”。" }, "stop")]);
  }, calls);
  await client.ask("给 Muse 发我爱你");
  const batches = calls.filter(Array.isArray);
  assert.deepEqual(
    batches.map((b) => b.length),
    [1, 1],
  );
  const steps = batches.flat();
  assert.equal(bodies.length, 3);
  assert(
    bodies[2].messages.some(
      (m) => m.role === "tool" && m.tool_call_id === "call-2",
    ),
  );
  assert.equal(steps[0].action, "click");
  assert.equal(steps[1].text, "我爱你");
  const second = bodies[1].messages;
  const assistant = second.find((m) => m.role === "assistant");
  assert.equal(assistant.reasoning_content, "need to click then type");
  assert.ok(assistant.tool_calls?.[0]?.id === "call-1");
  assert.ok(
    second.some(
      (m) =>
        m.role === "tool" &&
        m.tool_call_id === "call-1" &&
        m.content === "Executed",
    ),
  );
  assert.ok(
    second
      .at(-1)
      .content.some(
        (p) =>
          p.type === "text" && /Updated screen after your actions/.test(p.text),
      ),
  );
  assert.ok(calls.some((c) => c.done === "已发送“我爱你”。"));
});

test("DeepSeek reports a failed action back to the model instead of closing the session", async () => {
  const calls = [];
  const errors = [];
  let round = 0;
  const bodies = [];
  const client = new DeepSeek(
    "sk-test",
    {
      mode: "act",
      modelId: "deepseek",
      preferences: "",
      arm() {},
      prepare() {},
      cancel() {},
      status() {},
      frame: async () => jpeg,
      act: async () => {
        throw Error("button vanished");
      },
      done: (text) => calls.push({ done: text }),
      error: (message) => errors.push(message),
    },
    async (url, options) => {
      bodies.push(JSON.parse(options.body));
      round++;
      if (round === 1)
        return sse([
          {
            id: "chat-1",
            choices: [
              {
                index: 0,
                delta: {
                  tool_calls: [
                    {
                      index: 0,
                      id: "call-9",
                      type: "function",
                      function: {
                        name: "desktop",
                        arguments:
                          '{"steps":[{"action":"click","x":300,"y":900}]}',
                      },
                    },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
          },
        ]);
      return sse([chunk({ content: "刚才没成功。" }, "stop")]);
    },
  );
  await client.ask("向下滚动");
  assert.deepEqual(errors, []);
  const tool = bodies[1].messages.find((m) => m.role === "tool");
  assert.match(tool.content, /^Action failed: button vanished/);
  assert.ok(calls.some((c) => c.done === "刚才没成功。"));
});

test("closed DeepSeek client ignores late requests and errors", async () => {
  let requests = 0;
  const errors = [];
  const client = makeClient(
    async () => {
      requests++;
      return sse([chunk({ content: "late" }, "stop")]);
    },
    [],
    errors,
  );
  client.close();
  client.fail("late error");
  await client.ask("hello");
  assert.equal(requests, 0);
  assert.deepEqual(errors, []);
});

test("DeepSeek keeps only one screenshot in each request across tool rounds", async () => {
  const bodies = [];
  let round = 0;
  const tools = (id) => ({
    id: "chat-" + round,
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            {
              index: 0,
              id,
              type: "function",
              function: {
                name: "desktop",
                arguments: '{"steps":[{"action":"click","x":500,"y":500}]}',
              },
            },
          ],
        },
        finish_reason: "tool_calls",
      },
    ],
  });
  const client = makeClient(async (url, options) => {
    bodies.push(JSON.parse(options.body));
    round++;
    if (round <= 2) return sse([tools("call-" + round)]);
    return sse([chunk({ content: "完成。" }, "stop")]);
  }, []);
  await client.ask("打开浏览器");
  const images = (body) =>
    body.messages.flatMap((m) =>
      Array.isArray(m.content)
        ? m.content.filter((p) => p.type === "image_url")
        : [],
    ).length;
  assert.equal(bodies.length, 3);
  for (const body of bodies) assert.equal(images(body), 1);
  assert.ok(
    JSON.stringify(bodies[2].messages).includes("Earlier screenshot omitted"),
  );
  assert.ok(
    bodies[2].messages.at(-1).content.some((p) => p.type === "image_url"),
  );
});

test("DeepSeek history stays bounded across turns", async () => {
  const bodies = [];
  const client = makeClient(async (url, options) => {
    bodies.push(JSON.parse(options.body));
    return sse([chunk({ content: "好的" }, "stop")]);
  }, []);
  for (const text of ["一", "二", "三", "四"]) await client.ask(text);
  const last = bodies.at(-1).messages;
  assert.equal(last[0].role, "system");
  assert.equal(last.length, 1 + 4 + 1);
  assert.equal(last[1].content, "二");
  assert.equal(last.at(-1).role, "user");
  assert.ok(!JSON.stringify(last).includes("一"));
});

test("Control profiles keep private memory out of remote requests and clear history", async () => {
  const bodies = [];
  let remember = "- 用户常用 Muse 发消息";
  let round = 0;
  const client = new DeepSeek(
    "sk-test",
    {
      mode: "act",
      modelId: "deepseek",
      preferences: "",
      memory: () => remember,
      arm() {},
      prepare() {},
      cancel() {},
      status() {},
      frame: async () => jpeg,
      done() {},
      error() {},
    },
    async (url, options) => {
      bodies.push(JSON.parse(options.body));
      round++;
      return sse([chunk({ content: "好的" }, "stop")]);
    },
  );
  await client.ask("打开豆包");
  assert.doesNotMatch(JSON.stringify(bodies[0]), /用户常用 Muse 发消息/);
  remember += "\n- 用户偏好中文";
  client.clearHistory();
  await client.ask("打开飞书");
  assert.doesNotMatch(
    JSON.stringify(bodies[1]),
    /用户偏好中文|用户常用 Muse 发消息|打开豆包/,
  );
  assert.equal(bodies[1].messages.length, 2);
  assert.equal(bodies[1].messages[0].role, "system");
  assert.equal(bodies[1].messages.at(-1).role, "user");
  assert.equal(bodies[1].messages.at(-1).content.at(-1).type, "image_url");
});
