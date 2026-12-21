// Only an affirmative risk signal can trigger a confirmation. Missing AX
// metadata, coordinates, button centering and app identity are not signals.
const sensitive =
  /(?:发送|發送|寄出|发出邮件|提交|付款|支付|转账|轉帳|汇款|购买|購買|下单|删除|刪除|清空废纸篓|移到废纸篓|永久抹掉|发布|發佈|共享|전송|삭제|결제|\b(?:send|submit|pay|transfer|purchase|buy|checkout|delete|erase|trash|discard|publish|share|post|remove permanently|place order)\b)/iu;
function reasonFor(step, item, instruction = "", overlap = []) {
  const key =
    step.action === "press" ? step.text?.toLowerCase().replace(/\s+/g, "") : "";
  const click = step.action === "click" || step.action === "double_click";
  if (
    /^(?:(?:primary|meta|ctrl|alt|shift)\+)+(?:enter|backspace|delete)$/.test(
      key,
    ) ||
    key === "delete"
  )
    return "Potential send or deletion shortcut";
  if (
    step.sensitive === true &&
    (click || key || step.action === "type" || step.action === "right_click")
  )
    return "Sensitive action identified on screen";
  if (!click && !["enter", "space"].includes(key)) return null;
  for (const candidate of [item, ...overlap]) {
    if (candidate && sensitive.test(candidate.name))
      return "Sensitive control · " + candidate.name;
  }
  if (sensitive.test(instruction))
    return "Possible send, payment, deletion or sharing action";
  return null;
}
module.exports = { reasonFor };
