// Parse only original user requests. A tool call, screen label, or model
// assertion cannot pass through this route. A target is one exact app or
// the verified front app, never an arbitrary executable, document or URL.
const excelId = "com.microsoft.Excel";
const windowApps = new Map([
  ["excel", excelId],
  ["word", "com.microsoft.Word"],
  ["powerpoint", "com.microsoft.Powerpoint"],
  ["pages", "com.apple.iWork.Pages"],
  ["numbers", "com.apple.iWork.Numbers"],
  ["keynote", "com.apple.iWork.Keynote"],
  ["textedit", "com.apple.TextEdit"],
  ["文本编辑", "com.apple.TextEdit"],
  ["预览", "com.apple.Preview"],
  ["preview", "com.apple.Preview"],
]);
const supported = new Set(windowApps.values());
function normalize(input) {
  if (typeof input !== "string" || input.length > 150 || /[\r\n]/.test(input))
    return "";
  return (
    input
      .normalize("NFKC")
      .toLowerCase()
      .trim()
      .replace(/[.!。]+$/u, "")
      .replace(/,?\s*(?:谢谢你?|please)$/u, "")
      .replace(/^(?:please[, ]+|(?:麻烦你?|请你?|劳驾)[, ]*)/u, "")
      .replace(/^(?:帮我|给我|替我|帮忙)[, ]*/u, "")
      .replace(/\s+/gu, "")
      .replace(/(?:吧|就行了)$/u, "")
      .replace(/一下$/u, "")
      .replace(
        /(?:microsoft|微软)?(?:excel|艾克塞尔|艾克赛尔|埃克塞尔)/u,
        "excel",
      )
      .replace(/^(.*?)(?:microsoft|微软)(word|powerpoint)/u, "$1$2")
      .replace(/(excel|word|powerpoint)\.app$/u, "$1app")
      // The recognizer sometimes renders a Mandarin object marker as "by".
      .replace(/^by(?=excel(?:的)?(?:窗口|应用|app|程序|工作簿|表格))/u, "把")
  );
}

// On the Excel start page, a request for a new table means a new
// blank workbook. Never turn edit/format commands into a template click.
function workbookRequest(input) {
  const text = normalize(input);
  const zh =
    /^(?:在excel(?:中|里|里面|上)?[,]?|给我在excel里|excel[,]?)?(?:帮我|给我)?(?:新建|创建|建立|建|打开)(?:一下)?(?:一个|一份|一张|个|张|份|一個)?(?:新的?|空白的?)?(?:excel)?(?:空白的?)?(?:数据表格?|电子表格|表格|表|工作簿|工作薄|工作表|文档|文件)$/u;
  const en =
    /^(?:create|open|make)?(?:a)?(?:new|blank|newblank)(?:excel)?(?:workbook|spreadsheet)(?:inexcel)?$/u;
  const blankTemplate =
    /^(?:(?:点击|点开|双击|选择)(?:一下)?(?:excel的?)?空白工作簿|(?:click|select|doubleclick)(?:the)?(?:excel)?blankworkbook)$/u.test(
      text,
    );
  if (!zh.test(text) && !en.test(text) && !blankTemplate) return null;
  if (text.includes("打开") && !/新的?|空白/u.test(text)) return null;
  if (/文档|文件/u.test(text) && !text.includes("excel")) return null;
  return {
    kind: "newWorkbook",
    id: excelId,
    foregroundOnly: !text.includes("excel"),
    galleryOnly: blankTemplate || /工作表$/u.test(text),
  };
}

// Normalize only the window-command route. Never rewrite general dictation.
// A voice homophone is eligible only with an explicit Excel target and
// the complete anchored grammar below. Typed input is kept literal.
function windowText(input, spoken = false) {
  let text = normalize(input)
    .replace(/^(?:嗯|呃|那个,|好,|好的,)[,]*/u, "")
    .replace(/^(?:请|麻烦)?你(?:来)?(?:帮我|给我|替我)?[,]*/u, "")
    .replace(/^(?:现在|再|先)(?=把|将|退出|退掉|关闭)/u, "")
    .replace(/^(?:把|by)(?=excel(?:给我|帮我|给)?退)/u, "把")
    .replace(/^(?:从)(excel(?:应用|软件|app)?)(?=退出)/u, "$1")
    .replace(
      /^(?:把|将)?(excel(?:这个)?(?:应用程序|应用|程序|软件|app)?)[,]+(?=(?:给我|帮我|给)?(?:退|关))/u,
      "$1",
    )
    .replace(/(?:吧|啦|啊|呀|就行了)$/u, "")
    .replace(/一下$/u, "");
  if (spoken && text.includes("excel"))
    text = text.replace(/^推出(?=,|一下|这个|excel)/u, "退出");
  return text;
}
function windowRequest(input, spoken = false) {
  const text = windowText(input, spoken);
  if (!text) return null;
  // Both word orders use the same verb and noun rules. Do not discard
  // arbitrary words, negations, conditions or compound instructions.
  const verb =
    "(退出来|退出去|退出掉|退出|退掉|退了|关闭掉|关闭|关掉|关上|关了|关|close|quit|exit)";
  const lead = new RegExp("^" + verb + "[,]?(?:一下)?[,]?(.+)$", "u").exec(
    text,
  );
  const tail =
    !lead &&
    new RegExp("^(?:把|将)?(.+?)(?:给我|帮我|给)?" + verb + "$", "u").exec(
      text,
    );
  if (!lead && !tail) return null;
  const action = lead ? lead[1] : tail[2];
  const object = lead ? lead[2] : tail[1];
  const name = object.replace(
    /^(?:当前的?|这个|那个|现在的|thecurrent|current|the|this)/u,
    "",
  );
  const suffix =
    /(?:的)?(?:当前的?|这个|那个)?(窗口|工作簿|表格|window|workbook|应用程序|应用|程序|软件|客户端|application|app)$/u.exec(
      name,
    );
  const base = suffix ? name.slice(0, suffix.index) : name;
  const id = windowApps.get(base);
  if (!id && (base || !suffix)) return null;
  if (!id && /^(?:那个|现在的)/u.test(object)) return null;
  const isWindow =
    suffix && /^(?:窗口|工作簿|表格|window|workbook)$/u.test(suffix[1]);
  const quit = /^(?:退|quit|exit)/u.test(action);
  // A window qualifier always wins. Bare "close Excel" affects one workbook.
  const kind = isWindow ? "close" : quit || suffix ? "quit" : "close";
  return { kind, id: id || null };
}
// Ambiguous exit language must never fall through to a sequence of
// model-directed clicks. This branch only stops, never authorizes input.
function uncertainExit(input) {
  const text = String(input)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/gu, "");
  if (/^退出(?:全屏|全屏模式|编辑模式|演示模式)[。.!]*$/u.test(text))
    return false;
  return (
    exitPrefix(input) ||
    /(?:退出|退掉|退了|^quit|^exit)/u.test(text) ||
    (/(?:excel|[艾埃]克[塞赛]尔)/u.test(text) &&
      /(?:推[出掉]|退|关掉|关闭|exit|quit|close)/u.test(text))
  );
}
function exitPrefix(input) {
  return /^(?:退出来|退出去|退出|退掉|推出|quit|exit)(?:一下)?[,。.!]*$/u.test(
    normalize(input),
  );
}
function supportsWindowCommands(id) {
  return supported.has(id);
}
function excelRequest(input) {
  const request = windowRequest(input);
  if (request?.id === excelId) return request.kind;
  const text = normalize(input);
  if (
    /^(?:(?:把)?(?:当前)?(?:窗口|应用)?(?:切换到|切换至|切到|切回到|切换回|切回|转到|切换一下到|切换|打开|调出|回到|进入|唤起)(?:一下)?(?:我的|这个|那个)?1?excel(?:的)?(?:窗口|表格|界面|应用程序|应用|程序|软件|app|工作簿)?|(?:把|将)excel(?:的)?(?:窗口|表格|界面)?(?:调出来|打开|切出来|切换出来|切到前台|切换到前台|置顶)|(?:switchto|focus|open|activate)(?:the)?excel(?:window|app)?)$/.test(
      text,
    )
  )
    return "focus";
  return null;
}

async function executeWindow(
  { kind, id: targetId, foregroundOnly = false, galleryOnly = false },
  { running, activate, inspect, press, inputHeld, signal, delay },
) {
  const creating = kind === "newWorkbook" && targetId === excelId;
  if (
    !supported.has(targetId) ||
    (!creating && kind !== "close" && kind !== "quit")
  )
    throw Error("Invalid window command.");
  signal.throwIfAborted();
  const app = await running();
  signal.throwIfAborted();
  if (!app) return "absent";
  if (app.id !== targetId || !Number.isInteger(app.pid) || app.pid <= 0)
    throw Error("Cannot verify the requested app.");
  const state = async () => {
    signal.throwIfAborted();
    const result = await inspect(app.pid);
    signal.throwIfAborted();
    return result;
  };
  const unchanged = async () => {
    const current = await running();
    signal.throwIfAborted();
    return (
      current?.pid === app.pid &&
      current.id === app.id &&
      current.file === app.file
    );
  };
  if (inputHeld())
    throw Error("Release mouse buttons and modifier keys first.");
  const initial = await state();
  if (!initial) throw Error("Cannot check application windows. No keys sent.");
  if (initial.dialog) throw Error("Respond to the dialog in the app first.");
  if (kind === "close" && !initial.count) return "noWindow";
  if (!initial.front && foregroundOnly)
    throw Error("The active app changed. No keys sent.");
  if (!initial.front) await activate(app);
  if (!(await unchanged())) throw Error("The app changed. No keys sent.");
  const before = await state();
  if (
    !before?.front ||
    before.dialog ||
    inputHeld() ||
    (kind === "close" &&
      (!before.focus ||
        !before.standard ||
        before.count !== initial.count ||
        (initial.focus && before.focus !== initial.focus)))
  )
    throw Error("Window focus changed or a dialog is open. No keys sent.");
  if (
    creating &&
    (before.count !== initial.count ||
      (before.count && (!before.standard || before.focus !== "original")))
  )
    throw Error("Excel changed windows. No keys sent.");
  if (creating && galleryOnly && before.count && !before.gallery)
    throw Error(
      "A workbook is open. Ask for a new workbook to create a separate file.",
    );
  // Keep the application's normal save handling. Never click a dialog,
  // force-terminate a process or repeat a shortcut on a second document.
  signal.throwIfAborted();
  await press(
    creating ? "primary+n" : kind === "quit" ? "primary+q" : "primary+w",
  );
  for (let i = 0; i < 24; i++) {
    await delay(125);
    const now = await state();
    if (now?.dialog)
      throw Error("The app needs your decision. Check its save dialog.");
    if (
      creating &&
      now?.newWorkbook &&
      now.standard &&
      !now.gallery &&
      (now.count > before.count || (before.gallery && !now.originalPresent)) &&
      (await unchanged())
    )
      return "created";
    if (
      kind === "close" &&
      now &&
      now.count < before.count &&
      !now.originalPresent
    )
      return "closed";
    if (!now || kind === "quit") {
      const current = await running();
      signal.throwIfAborted();
      if (!current && creating) break;
      if (!current) return kind === "quit" ? "quit" : "closed";
      if (current.pid !== app.pid) break;
    }
  }
  throw Error(
    "The app did not confirm the change. Check for a dialog. No retry was sent.",
  );
}
module.exports = {
  uncertainExit,
  exitPrefix,
  excelRequest,
  windowRequest,
  workbookRequest,
  executeWindow,
  supportsWindowCommands,
  excelId,
};
