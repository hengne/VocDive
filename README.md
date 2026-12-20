# VocDive

Control your Mac with voice or text through Volcengine Ark Agent Plan. A floating panel and menu bar indicator show when VocDive is running.

**VocDive by Hengne Li** · [lihengne@gmail.com](mailto:lihengne@gmail.com)

## Download

[Download the Apple silicon DMG](https://github.com/hengne/VocDive/releases/download/v0.1.6/VocDive-0.1.6-macOS-arm64.dmg) · [Release notes and checksum](https://github.com/hengne/VocDive/releases/tag/v0.1.6)

Use an Apple silicon Mac running macOS 13 or later. Sign in to a GitHub account with repository access. Open the disk image, drag VocDive to Applications, and eject the disk image. This build has an ad hoc signature and has not been notarized by Apple. macOS may block first launch.

## Connect your account

1. Open VocDive. Settings appears automatically the first time.
2. Paste your own **Ark Agent Plan API key** into the masked field and select **Save key**.
3. Select **Apply** and give a task. Saving the key is local. Ark first checks it when you use the service.

Use the gear button to open Settings later. **Replace** changes the key, and **Remove** deletes the local copy after confirmation. Removing it leaves the key active in your Ark account. Model calls and optional voice features use the same saved key.

VocDive uses [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) with macOS Keychain. The encrypted configuration is stored at `~/Library/Application Support/VocDive/ark-config.json` by default. Set up each Mac separately. The app includes no credentials. If you are upgrading from 0.1.0, enter your own key once. The desktop app no longer reads a shell variable or a companion helper. A local signature change may prompt macOS to ask for Keychain access again.

[Installation guide](packaging/Read%20Me.txt)

## Using VocDive

VocDive starts in computer control with the microphone off. Click the microphone to stream audio to Doubao until you stop it. You can also type a task. Screen tasks send instructions and screenshots of your main display to Ark. A direct request such as “Open Calculator” can launch a supported app without a screenshot. To use multiple displays, enable **Share all displays with Ark for screen tasks** in Settings. This includes every connected display in a combined screenshot. Move private material out of view before starting a task. Settings offers DeepSeek V4.1 Flash 1214 and Doubao Seed Evolving for control.

The panel shows status and action prompts. Spoken requests and answers stay off the panel, even when muted. Doubao reads brief results aloud by default. A short conversation history stays in memory during the session. The app does not save a transcript file. An approval card may show proposed text before typing.

Routine navigation, scrolling, pointer movement and verified app switches can run automatically. Say “Switch to Outlook” or “切换到 Excel” to focus the matching app. VocDive checks running apps and standard application directories locally. Exact typed switches with no active cloud session skip Keychain access, screenshots and spoken feedback. An active voice session still uses Doubao. Sending, paying, deleting, typing and unfamiliar targets require review. Check the action and target before approving. Use the permissions buttons in Settings for Microphone, Screen Recording and Accessibility.

Say **Switch to the browser** or **切换到浏览器** to activate your Mac's default browser without a screenshot or approval card. You can also name Edge, Chrome, Safari or Firefox. VocDive checks the application path and clicks the visible Dock icon with the macOS pointer, including on another display. It uses the macOS launcher if the icon is unavailable. No browser extension is required. Commands such as **Next tab** and **Scroll down** use shortcuts in supported browsers. During action review, VocDive sends silence to Doubao and ignores new spoken commands. Review expires after 24 seconds and cancels the action. See [behavior and verification](SKYDIVE-BEHAVIOR.md).

## Check the connection and permissions

Choose **Test Ark** in Settings to check the saved key with the selected model. This uses your plan for a short synthetic voice clip, speech recognition and a sample image. The test never opens your microphone or shares your display.

**Set up** on the panel means that macOS has not granted all desktop permissions. Choose a highlighted button in Settings, enable the installed VocDive in System Settings, then quit and reopen it. Screen Recording allows screenshots. Accessibility allows mouse and keyboard input. Permission status may change after replacing an ad hoc signed build. If an old entry is already checked, remove that entry and add the current VocDive app again.

## Stop or quit

- **Stop** or **Esc** during a task ends voice input and cancels the task. The app stays open.
- Click **Quit** on the panel, on the collapsed strip or in Settings to exit completely. **Command–Q** works when VocDive has focus.
- The **VocDive** menu bar item has **Show VocDive**, **Stop and mute microphone**, **Hide and stop** and **Quit VocDive**. You can also use the Dock icon or **Control–Option–Space** to bring the panel back.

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
