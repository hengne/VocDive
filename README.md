# VocDive

Control your Mac with voice or text. Choose separate profiles for control, voice input and voice output. A floating panel and menu bar indicator show when VocDive is running.

**VocDive by Hengne Li** · [lihengne@gmail.com](mailto:lihengne@gmail.com)

![VocDive voice demo showing Excel opening, creating a blank workbook and quitting](media/vocdive-voice-demo.gif)

*Simulated desktop · The captions illustrate spoken commands. VocDive keeps speech off the panel.*

## Version 0.2.0

[Download the Apple silicon preview](https://github.com/hengne/VocDive/releases/download/v0.2.0-preview.2/VocDive-0.2.0-macOS-arm64.dmg) · [Pre-release notes and checksum](https://github.com/hengne/VocDive/releases/tag/v0.2.0-preview.2)

Preview 2 (build 1201) requires macOS 13 or later. It is ad hoc signed and has no Apple notarization. macOS may block it. Replacing a differently signed build can invalidate privacy permissions and Keychain access.

Drag the Settings title, icon or empty space to move the window. Drag any edge or corner to resize it. The diagonal grip marks the bottom right corner. The middle section scrolls independently. The window keeps your chosen size until you quit.

[Model profile guide](MODEL-PROFILES.md) · [JSON template](app/model-profiles.example.json)

Open Settings and choose **Show JSON** to add or duplicate a model. Set its URL, model ID, parameters and key reference, then choose **Reload**. Save real keys in Settings only. Ark defaults remain available.

## Previous public download (0.1.6)

The older DMG below does not include 0.2.0 profiles.

[Download the Apple silicon DMG](https://github.com/hengne/VocDive/releases/download/v0.1.6/VocDive-0.1.6-macOS-arm64.dmg) · [Release notes and checksum](https://github.com/hengne/VocDive/releases/tag/v0.1.6)

Use an Apple silicon Mac running macOS 13 or later. The public download does not require a GitHub account. Open the disk image, drag VocDive to Applications, and eject the disk image. This build has an ad hoc signature and has not been notarized by Apple. macOS may block first launch.

## Connect your account

1. Open VocDive. Settings appears automatically the first time.
2. Paste your own **Ark Agent Plan API key** into the masked field and select **Save key**.
3. Select **Apply** and give a task. Saving the key is local. Ark first checks it when you use the service.

Use the gear button to open Settings later. **Replace** changes the key, and **Remove** deletes the local copy after confirmation. Removing it leaves the key active in your Ark account. The built-in profiles share one key by default. Custom endpoints use separate encrypted credentials.

VocDive uses [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) with macOS Keychain. The encrypted configuration is stored at `~/Library/Application Support/VocDive/ark-config.json` by default. Set up each Mac separately. The app includes no credentials. If you are upgrading from 0.1.0, enter your own key once. The desktop app no longer reads a shell variable or a companion helper. A local signature change may prompt macOS to ask for Keychain access again.

[Installation guide](packaging/Read%20Me.txt)

## Using VocDive

VocDive starts in computer control with the microphone off. Click the microphone to stream audio to Doubao until you stop it. You can also type a task. Screen tasks send instructions and screenshots of your main display to the selected control service. A direct request such as “Open Calculator” can launch a supported app without a screenshot. To use multiple displays, enable **Share all displays with Ark for screen tasks** in Settings. This includes every connected display in a combined screenshot. Move private material out of view before starting a task. Settings offers DeepSeek V4.1 Flash 1214 and Doubao Seed Evolving for control.

The panel shows status and action prompts. Spoken requests and answers stay off the panel, even when muted. Doubao reads brief results aloud by default. A short conversation history stays in memory during the session. The app does not save a transcript file.

Routine navigation, scrolling, pointer movement and verified app switches can run automatically. Say “Switch to Outlook” or “切换到 Excel” to focus the matching app. VocDive checks running apps and standard application directories locally. Exact typed switches with no active cloud session skip Keychain access, screenshots and spoken feedback. An active voice session still uses Doubao. Ordinary typing, keyboard shortcuts and coordinate clicks run automatically. An unknown target alone does not trigger a prompt. VocDive requests separate confirmation for detected sensitive actions such as sending, paying and deleting. Detection can miss a sensitive action. Supervise consequential tasks and use Esc to stop. Use the permissions buttons in Settings for Microphone, Screen Recording and Accessibility.

Say **Switch to the browser** or **切换到浏览器** to activate your Mac's default browser without a screenshot or approval card. You can also name Edge, Chrome, Safari or Firefox. VocDive checks the application path and clicks the visible Dock icon with the macOS pointer, including on another display. It uses the macOS launcher if the icon is unavailable. No browser extension is required. Commands such as **Next tab** and **Scroll down** use shortcuts in supported browsers. During sensitive action confirmation, VocDive sends silence to Doubao and ignores new spoken commands. Cancel is the default. See [behavior and verification](SKYDIVE-BEHAVIOR.md).

### Excel on macOS in version 0.2.0

Open Excel, then say **新建一个数据表** or **New blank workbook**. When Excel is active, VocDive sends Command-N once and checks for a new blank workbook. You can also name Excel explicitly. This creates a separate workbook. It does not insert a formatted table or edit an existing sheet. If Excel displays a save prompt, respond in Excel.

Use **Close the Excel window** or **关掉 Excel 窗口** to close only the focused workbook. Use **Quit Excel** or **退出 Excel 应用** to quit the application normally. VocDive identifies the running Excel process and checks focus before sending a single shortcut. These direct commands do not require an action review. Spoken variants such as **把 Excel 给我退出来** use the same local route. An unclear Excel exit request pauses before screen control. Respond to any Excel save dialog yourself. VocDive never dismisses it or force quits Excel. See the [permission audit and installed-build test results](PERMISSION-AUDIT.md).

## Check the connection and permissions

Choose **Test models** in Settings to check the saved key with the selected model. This uses your plan for a short synthetic voice clip, speech recognition and a sample image. The test never opens your microphone or shares your display.

**Set up** means the running copy cannot use all desktop permissions. Choose a highlighted button in Settings, enable the installed VocDive in System Settings, then quit and reopen it. Screen Recording allows screenshots. Accessibility allows mouse and keyboard input. Permission status may change after replacing an ad hoc signed build. If the switch is already on, check the running version, app location and signing identity before changing any permissions. If macOS has no entry for this installation, use the Add button in the upper Screen & System Audio Recording section and select the installed app. System Audio Recording Only does not grant screen access. See the [verified signed upgrade](PERMISSION-AUDIT.md).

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
```

In the development build, drag the six dots, icon, version or status row to move the panel. Drag the icon in compact mode or the heading in Settings. The version appears under the icon and in the menu bar. Settings also shows the app location for packaged builds.

### Local development updates on macOS

Use the same Apple Development identity for local builds. Run `npm run build:dev -- 1200` with a new numeric build number each time. When more than one Apple Development identity is available, select the existing signing certificate with `VOCDIVE_DEV_IDENTITY`. The script uses the certificate fingerprint only. It never exports the signing key. If the machine lacks a usable identity, it stops without using a temporary signature.

The build is staged separately. A signature mismatch with the installed copy exits with code 3 and leaves the current installation untouched. An initial migration from ad hoc signing can require a new user decision in System Settings. For routine upgrades, quit VocDive and run `bash voc/update-mac.sh /path/to/new/VocDive.app`. The updater verifies the application and four helpers before and after staging. It preserves the installation location and user data. It never resets privacy permissions. It keeps the previous bundle outside the launch path for rollback. A Finder replacement does not run these checks.

### Distribution

To run `npm run dmg`, set `VOCDIVE_SIGN_IDENTITY` to the 40-character uppercase fingerprint of an existing Developer ID Application signing identity. The script stops if signing is unavailable or the build is incompatible with an installed copy. The disk image and its SHA-256 checksum appear in `dist/`. The packaging script runs offline tests and a UI check. Online tests consume plan quota and are separate from packaging. See [testing and limitations](TESTING.md).

## Attribution

VocDive is an independent adaptation of [OpenSkydive](https://github.com/Melinda-Mel/OpenSkydive/tree/75bb28a1a26fd7f9b9b9713898d67026838665a9). The original authors' [MIT license](LICENSE) is included in the app. VocDive defaults to Volcengine Ark and does not modify the OpenAI client.
