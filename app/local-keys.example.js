// 复制本文件为 local-keys.js，填入你自己的密钥（仅自用打包时需要）。
// 普通使用更推荐在应用「设置 → Connection」里填写，密钥会加密保存在本机。
// local-keys.js 与 local-keys.example.js 之外的真实密钥文件已加入 .gitignore，不会提交。
// 也可以不创建此文件，改用环境变量 DEEPSEEK_API_KEY / GEMINI_API_KEY / DOUBAO_ASR_API_KEY。
module.exports = {
  // 可选：Google Gemini（Gemini Live 实时语音 + 看屏）
  gemini: "",
  // 豆包流式语音识别（火山引擎 API Key），中文和国产 App 名识别更准
  doubaoAsr: "",
  // DeepSeek（看屏幕并执行动作），默认 deepseek-flash，便宜
  deepseek: "",
};
