# VocDive

macOS Apple Silicon 浮窗助手，使用火山方舟 Agent Plan。基于 [OpenSkydive](https://github.com/Melinda-Mel/OpenSkydive/tree/75bb28a1a26fd7f9b9b9713898d67026838665a9) 的 [MIT 许可](LICENSE) 源码快照开发，保留上游版权声明。独立运行，与 OpenAI 客户端及其账户分开。

## 本地开发

使用 macOS、Node.js 24、Xcode 命令行工具。设置环境变量 `VOLCENGINE_AGENT_API_KEY`，或复用本机 `~/install/火山助手` 的专用密钥读取函数。只用 Agent Plan 专用密钥，请勿写进源码或提交到 Git。

```sh
npm ci --ignore-scripts
node node_modules/electron/install.js
npm run test:plan
bash voc/build.sh
open dist/mac-arm64/VocDive.app
```

本地构建使用临时签名。系统权限按需授予。默认文字对话，点齿轮切换看屏或操作模式。看屏和操作会将主屏截图发送给方舟。点击麦克风并确认后启动豆包语音，按 Esc 停止。电脑操作需要逐步确认，执行前请核对目标。

`voc/` 内的在线测试会消耗套餐额度。离线回归请使用 `npm run test:plan`。未启用上游发布工作流。

[使用、合并进度和验证范围](VocDive使用与实测.md)
