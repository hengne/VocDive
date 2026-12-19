# VocDive 0.1.0 　使用与实测

## 打开与停止

从用户的「应用程序」文件夹打开 VocDive.app。用菜单栏图标或 ⌃⌥空格唤起浮窗，点齿轮选择模式并应用。快捷键被占用时从菜单栏唤起。按 Esc 中止当前操作或语音。退出后再开默认回到文字对话。

| 模式 | 切入时的默认模型 | 发送内容和权限 |
| --- | --- | --- |
| 对话 | DeepSeek V4.1 Flash 1214 | 文字或语音转写，不读屏 |
| 看屏 | 豆包 Seed Evolving | 提问时发送主屏截图，需录屏权限，不执行操作 |
| 操作 | DeepSeek V4.1 Flash 1214，可改选豆包 | 发送主屏截图，点击、输入等逐步确认，需要录屏与辅助功能权限 |

每步只请求一个选定的推理模型，保留最新截图，最多六轮模型请求。请先移开主屏上的敏感内容。确认操作前核对目标、位置与输入内容。用户可以取消。语音服务独立于模型选择。每次启动后第一次点麦克风会出现收音确认，默认取消。开始后会持续向豆包发送语音直至停止。朗读默认关闭。系统重新授权后可能需要重启。

## 复用与边界

- 以 [OpenSkydive 75bb28a](https://github.com/Melinda-Mel/OpenSkydive/tree/75bb28a1a26fd7f9b9b9713898d67026838665a9) 为基础，复用浮窗、截图、流式响应解析、动作校验、确认卡和原生驱动。保留 [MIT 许可](LICENSE)。本版是独立应用，未更改 OpenAI 客户端或研究副本。
- 以本版 Mac 包 app.asar 的 app/ 内 JS、HTML、CSS 为范围，38 个文件中 25 个完全一致。Git 对照上游新增或改写 705 行，当前 8280 行，按此口径约 91.5% 沿用。包含随包的平台代码，排除 npm 依赖、测试、素材、语言 JSON 和包外代码。此比例不代表功能完成度。
- 通过火山助手的 ark.key() 读取现有订阅凭据，直接在 Electron 主进程使用订阅接口。没有合并旧网页工作台、ArkBridge 中转工具、Doudive 或 iCode Dive 的实时会话。MiniMax 未列入当前模型菜单。
- [方舟配置说明](https://docs.volcengine.com/docs/ark/agent-plan-personal-other-tools?lang=zh)中的 ark-code-latest 在对话和看屏中可选。账户当前路由是 auto，服务回报的模型名也是 auto，实际底层模型未知。未改账户默认设置。
- 推理用 https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions 。豆包流式识别用 wss://openspeech.bytedance.com/api/v3/plan/sauc/bigmodel_async ，朗读用 https://openspeech.bytedance.com/api/v3/plan/tts/unidirectional 。只走套餐路径。联调消耗套餐额度，没有独立核账。

## 验证记录

- npm run test:plan 通过 58 项离线测试。macOS arm64 包本地临时签名通过严格校验。早期构建启动时曾显示连接语音，未确认是否发出音频。修订后取消空提交开麦、增加首次确认。通过系统启动已安装版本，浮窗显示「对话」「开始语音」。测试后已退出。
- voc/panel.cjs 验证空提交、对话不读屏、模拟画面问答和取消确认。真实屏幕和控制驱动在测试中被拦截。测试环境显示的权限不能代表安装版。
- voc/live.cjs 使用合成语音和按钮图片，豆包流式语音正确转写，豆包识图读出 B-713，朗读收到约 3 秒 PCM。未检验实际扬声器音质。
- voc/roundtrip.cjs 分别让豆包和 DeepSeek 发出一次点击提议，模拟器回传工具结果和画面，两者都答出 B-713。每个模型各两次请求，真实点击为零。
- node voc/auto.cjs image audio video joint 四项均通过，包括同一请求发送录音和三秒 MP4。视频由单张测试图重复生成，不能判断对运动、连续视频或实时双工的支持。应用目前依然按需截图，语音先转写。视频测试依赖 ffmpeg，语音测试使用本机的合成样本，音频未提交到代码仓库。
- 安装版的真人开麦、真实屏幕及实际鼠标键盘授权和执行仍待验证。尚未验证连续共享视频、随时打断、多说话人重叠识别和长任务可靠性。
