# VocDive testing and limitations

## Version 0.2.0 profile checks

Run `npm test` and `npm run test:plan` before publishing changes. On the Apple silicon test host, 304 tests passed, zero failed and one Windows UI Automation compilation check was skipped. The narrower desktop suite passed all 118 tests. The default Ark DeepSeek and Doubao profiles each passed online speech synthesis, recognition and fixed-image reading. Alternate gateway URLs, isolated credentials, parameter handling and redirect restrictions were tested with simulated services. Compatibility with a specific third-party gateway requires a separate live test.

The package smoke test verifies reload and recovery from invalid profile JSON, key separation, encrypted key persistence after restarting Electron, model selection and exit controls. The preview image was mounted read-only and separately checked. No Apple notarization or installation on another Mac was tested.

### Optional upstream publication fixtures

A fresh VocDive clone excludes the OpenSkydive demo, benchmark screenshots, cost report and translated guides. The publication checks report the missing fixture groups as skipped. Runtime language and desktop tests still run. To reproduce the extended suite, start in a fresh disposable checkout with dependencies installed. The following commands restore the upstream fixtures at the original MIT-licensed revision without changing the branch.

```sh
git fetch --depth=1 https://github.com/Melinda-Mel/OpenSkydive.git 75bb28a1a26fd7f9b9b9713898d67026838665a9
git archive 75bb28a1a26fd7f9b9b9713898d67026838665a9 docs demo CONTRIBUTING.md SECURITY.md | tar -xf -
npm test
```

## Release checks

Run `npm run test:plan` for the offline checks. They cover model selection, stream parsing, input validation, action review, Mac controls and panel positioning. With the signing identity configured as described in the README, run `npm run dmg` to build for Apple silicon, check the local signature, open the packaged UI in a test profile with device access blocked, verify the disk image and generate a SHA-256 checksum.

The packaged UI test simulates a missing screen permission and checks the highlighted recovery controls. It uses an isolated profile and random test values. It checks first-run setup, encrypted storage, owner-only file permissions, invalid replacements, saving a new key, retrieval after a process restart, a mocked authentication header, removal and cancellation. The test also checks author metadata, English labels, computer control at startup, model selection, hidden transcripts, simulated speech output, muting, quitting from Settings, quitting while working from the collapsed panel and Command–Q. Run `node_modules/.bin/electron voc/panel.cjs /Applications/VocDive.app` to test the installed modules with synthetic images, simulated input and simulated sensitive confirmations. Run `swiftc voc/WindowOwner.swift -o voc/test-owner` then `node_modules/.bin/electron voc/target-click.cjs --test-window-click` on an idle, authorized Mac for one physical click inside a test-owned window. No real subscription request is made. Access to the microphone and display is blocked. macOS Keychain access is required. A saved key indicates local storage only. The tests do not check whether a user's key is valid with Ark.

## Floating panel on vertically arranged displays

On an idle Mac with a second display above the main one, run the following commands only from a test environment already authorized for mouse input. The test moves the system pointer and checks that the target belongs to its Electron process before pressing the mouse button. It uses temporary preferences, blocks cloud and device requests in VocDive and simulates unavailable permissions.

```sh
swiftc voc/DragGesture.swift -o voc/drag-gesture
node_modules/.bin/electron voc/drag-check.cjs
```

The test checks an inactive panel, the grip, icon, version, status line, Settings header, input focus and collapse/expand behavior. It drags the scrollbar to the last line in a short window, checks that the footer remains clickable, resizes from opposite corners and a side, moves between displays and reopens Settings to check the saved session size. Pass an app bundle path to drag-check.cjs to load its packaged resources. It does not verify desktop control permissions for an installed build.

## Switching and continuous speech

Run `node_modules/.bin/electron voc/live-switch.cjs` after packaging. This online test brings the default browser to the front twice and consumes plan quota. It uses synthetic speech and checks for unsolicited confirmations. Leave the desktop idle. See [behavior and coverage](SKYDIVE-BEHAVIOR.md).

## Desktop integration checks in 0.1.5

Run these manually on an idle Mac. They move the actual pointer. Finder and Microsoft Edge must be visible in the Dock. Both use the packaged JavaScript modules in an isolated Electron test profile. The test runner and the installed app may have different macOS privacy grants.

- `node_modules/.bin/electron voc/desktop-check.cjs --screens` switches to Edge, Finder and Edge again. It checks the foreground identifier and click count after every command. The optional `--screens` phase uses two extended displays. It verifies local color markers in the main-only and combined screenshots with the network request replaced by an in-memory check. It never prints or saves the desktop. In the two-display test the images measured 1440 × 935 and 1920 × 1817 respectively.
- `node_modules/.bin/electron voc/live-switch.cjs --dock` uses the real subscription with generated audio and expects a Dock click for each browser switch. The default browser must be in the Dock. The same speech connection handled two switches and a deliberate 24-second review timeout. The test blocks screen capture and physical microphone access. Omitting `--dock` tests the system launcher fallback instead.

## Earlier development tests

The following measurements were collected before the English release build. They are individual observations on one Mac. They do not establish relative model speed or production reliability.

### Native clicks and visual feedback

An isolated Electron process loaded the installed app's inference, speech, review, validation and pointer modules. It captured only its own test window. A button revealed a random five-digit code after a native click. A Swift helper checked that the target belonged to the test process. The test harness approved one action inside its own button. An earlier run stopped before any click because it could not verify focus and ownership.

| Input | Model | Native clicks | Displayed and reported code | Elapsed |
| --- | --- | ---: | --- | ---: |
| Text | Doubao Seed Evolving | 1 | 42829 | 4.890 s |
| Text | DeepSeek V4.1 Flash 1214 | 1 | 10886 | 2.841 s |
| Synthetic voice | Doubao Seed Evolving | 1 | 40819 | 12.696 s |
| Synthetic voice | DeepSeek V4.1 Flash 1214 | 1 | 20201 | 9.927 s |

Each trial involved two inference requests. Synthetic voice trials streamed PCM to Doubao at normal speed. Timing included transcription, screen analysis, action review, result verification and speech synthesis. The input clip was prepared in advance. Each response contained about one second of non-silent PCM. Playback quality was not assessed.

### Media and conversation

- The panel test confirmed that empty submissions did not start voice input, Chat requested no screenshots, Screen identified the synthetic button B-713 and cancelling an action stopped the test.
- Doubao transcribed a generated recording, identified B-713 and returned about three seconds of speech. Separate simulated tool tests also returned B-713 after each model received a tool result.
- Ark Auto accepted images, audio, MP4 and a joint audio/video request. For a six-second video with three different button states, it reported the blue codes in order (640, 803, 978 in 4.260 s). Reversing the video states yielded the reverse order (978, 803, 640 in 11.702 s). These times measure completed file requests. The service reported the model as auto without identifying the underlying model.

## Running optional online tests

The live panel test loads the packaged resources from dist in an isolated profile. It uses generated speech as the microphone source, a canvas as the shared display and a muted audio output. It verifies both typed and spoken requests, the code read from the image, receipt of audio, playback completion and Stop. Use **Test Ark** in the installed app to exercise the actual Keychain-backed configuration. Both tests use plan quota. Neither establishes permission to capture the real display or control other apps.

These optional development scripts use VOLCENGINE_AGENT_API_KEY or the legacy development helper and consume quota. They are excluded from the app bundle. Video tests need ffmpeg and ffprobe. Native tests require the app under the current user's Applications folder, an idle desktop and Accessibility permission for the test runner. The mouse moves and clicks inside the test window. Run each command separately.

```sh
node_modules/.bin/electron voc/live-panel.cjs
node voc/dynamic.cjs
swiftc voc/WindowOwner.swift -o voc/test-owner
node_modules/.bin/electron voc/window.cjs --test-window-click
node_modules/.bin/electron voc/window.cjs --test-window-click --speech
```

## Scope

The app uses on-demand screenshots and sends only the latest image in each inference request. A turn is limited to six model requests. Inference uses the Ark Agent Plan chat endpoint, with separate Doubao subscription endpoints for transcription and speech. No local inference or fallback to a pay-as-you-go endpoint is configured.

No test used a physical microphone, sent personal desktop images to Ark, typed into another app or verified a fresh user’s privacy grants. Continuous video streaming, overlapping speakers, interruption during speech and long-running tasks were not evaluated. A previous development build unexpectedly displayed a speech connection message at startup. It was not determined whether audio was sent. The current build requires an explicit microphone click. macOS manages microphone permission.

## Local commands and update checks after 0.1.5

Run `node_modules/.bin/electron voc/local-commands.cjs` to check the current source with simulated foreground state. The test blocks credentials, screen access, real input and network requests. An exact typed app switch or browser shortcut with no active cloud client must complete without unlocking the saved key. Local text commands in that state skip cloud speech. Voice and general screen tasks still require the saved key. The released 0.1.5 DMG predates this change.

Before replacing a local installation, run `bash voc/check-update.sh /path/to/VocDive.app` against the proposed bundle. This read-only check verifies both bundles and checks each bundle against the other bundle's designated requirement. It looks for the app in both Applications folders and stops if it finds two separate installations. A mismatch exits with code 3. Matching identities do not guarantee that macOS will retain every grant. The script does not install an app, alter the Keychain, reset privacy permissions or cover manual drag-and-drop updates. Use the same Apple signing identity across builds when available.

## Application switch tests in 0.1.6

Run `node_modules/.bin/electron voc/desktop-check.cjs --apps --screens --tools` with two displays and an idle desktop. Outlook, Excel, Edge and Finder should already be running. The test moves the actual system pointer and brings these apps to the front. The screen phase checks colored markers locally with an in-memory replacement for the inference endpoint. The final two tool proposals are simulated. App activation, Dock identification, clicks and foreground checks are real.

The release test performed six direct switches with zero action reviews, screen captures or credential reads. The two simulated tool proposals switched to Outlook by name and to Edge through a Dock coordinate without an action review. A separate copy extracted from the DMG used a temporary profile with an invalid placeholder credential and no screen, microphone or Accessibility grants. Typed switches activated Outlook, Excel, Edge, Finder and ChatGPT using the system launcher. The installed 0.1.5 app retained all three of its prior grants.

## Local 0.1.10 window commands

Run `node_modules/.bin/electron voc/window-routing.cjs /Applications/VocDive.app` to test 32 commands and six unrecognized or unsafe exit phrases against the packaged code with a simulated desktop. Run `node_modules/.bin/electron voc/exit-replay.cjs /Applications/VocDive.app` for an offline regression of the spoken exit path. This checks routing without sending real input. See the [permission audit](PERMISSION-AUDIT.md) for the separate installed-process tests and their limits.


Run `node_modules/.bin/electron voc/ax-overlap.cjs /Applications/VocDive.app` with Excel open and the test runner already authorized for Accessibility. A small test window appears briefly. The script issues 100 hit tests over its own window, verifies the helper PID is separate and checks for unexpected restarts. No clicks are sent. This is a packaged-module integration test. Test the installed application separately after relaunch.

## Upgrade continuity on macOS

1. Test with an isolated development certificate and two different build numbers. Run the read-only check between the two builds. Verify different signed executables, identical designated requirements and mutually compatible identities for all four helpers.
2. Confirm the installed build number in Info.plist. Open the installed copy and compare the three checks in Settings with macOS permission decisions for its PID. Preserve user settings and credentials. Do not grant access on the user's behalf.
3. Apply the second build through the guarded updater. Any privacy reset invalidates this experiment. Verify the new build, a new PID, all three status checks and unchanged encrypted configuration. Repeat after a cold launch.
4. Run the local Excel template test from the installed panel. Use a newly created blank workbook and stop on any document dialog. Check the application's counters for one local creation and no review. A successful restart of one build alone is insufficient evidence of upgrade continuity.
