# VocDive

A floating macOS assistant for Volcengine Ark Agent Plan. Ask a question, share a screenshot of your main display, or review proposed desktop actions one at a time.

**VocDive by Hengne Li** · [lihengne@gmail.com](mailto:lihengne@gmail.com)

## Download

[Download the Apple silicon DMG](https://github.com/hengne/VocDive/releases/download/v0.1.1/VocDive-0.1.1-macOS-arm64.dmg) · [Release notes and checksum](https://github.com/hengne/VocDive/releases/tag/v0.1.1)

Use an Apple silicon Mac running macOS 13 or later. Sign in to a GitHub account with repository access. Open the disk image, drag VocDive to Applications, and eject the disk image. This build has an ad hoc signature and has not been notarized by Apple. macOS may block first launch.

## Connect your account

1. Open VocDive. Settings appears automatically the first time.
2. Paste your own **Ark Agent Plan API key** into the masked field and select **Save key**.
3. Select **Apply** and ask a question. Saving the key is local. Ark first checks it when you use the service.

Use the gear button to open Settings later. **Replace** changes the key, and **Remove** deletes the local copy after confirmation. Removing it leaves the key active in your Ark account. Model calls and optional voice features use the same saved key.

VocDive uses [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) with macOS Keychain. The encrypted configuration is stored at `~/Library/Application Support/VocDive/ark-config.json` by default. Set up each Mac separately. The app includes no credentials. If you are upgrading from 0.1.0, enter your own key once. The desktop app no longer reads a shell variable or a companion helper. A local signature change may prompt macOS to ask for Keychain access again.

[Installation guide](packaging/Read%20Me.txt)

## Using VocDive

Press **Control–Option–Space** or choose **Show VocDive** in the menu bar. Use Settings to switch modes. Press **Esc** to stop voice input or cancel a task.

| Mode | What VocDive sends to Ark | Default model |
| --- | --- | --- |
| Chat | Your text or voice transcript | DeepSeek V4.1 Flash 1214 |
| Screen | Your question and a screenshot of the main display | Doubao Seed Evolving |
| Control | Your instruction, screenshots and action results | DeepSeek V4.1 Flash 1214 |

Chat and Screen also offer Ark Auto. Control supports Doubao and DeepSeek. Review the target and proposed action before approving a click or keyboard input. Move sensitive material off the main display before using Screen or Control.

Doubao handles voice transcription and optional spoken replies. Clicking the microphone starts voice input after confirmation on first use each session. Microphone audio streams to Doubao until you stop it. The app starts in Chat with the microphone off.

## Development

Use an Apple silicon Mac with Node.js 24 and Xcode Command Line Tools.

```sh
npm ci --ignore-scripts
node node_modules/electron/install.js
npm run test:plan
npm run dmg
```

The disk image and its SHA-256 checksum appear in `dist/`. The packaging script runs offline tests and a UI check. Online tests consume plan quota and are separate from packaging. See [testing and limitations](TESTING.md).

## Attribution

VocDive is an independent adaptation of [OpenSkydive](https://github.com/Melinda-Mel/OpenSkydive/tree/75bb28a1a26fd7f9b9b9713898d67026838665a9). The original authors' [MIT license](LICENSE) is included in the app. VocDive connects directly to Volcengine Ark and does not modify the OpenAI client.
