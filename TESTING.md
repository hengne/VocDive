# VocDive testing and limitations

## Release checks

Run `npm run test:plan` for the 81 offline checks. They cover model selection, stream parsing, input validation, action review, Mac controls and panel positioning. Run `npm run dmg` to build for Apple silicon, check the local signature, open the packaged UI in a test profile with device access blocked, verify the disk image and generate a SHA-256 checksum.

The packaged UI test simulates a missing screen permission and checks the highlighted recovery controls. It uses an isolated profile and random test values. It checks first-run setup, encrypted storage, owner-only file permissions, invalid replacements, saving a new key, retrieval after a process restart, a mocked authentication header, removal and cancellation. The test also checks author metadata, English labels, computer control at startup, model selection, hidden transcripts, simulated speech output, muting, quitting from Settings, quitting while working from the collapsed panel and Command–Q. Run `node_modules/.bin/electron voc/panel.cjs` to check screenshot handling and review cancellation with a synthetic image. No real subscription request is made. Access to the microphone and display is blocked. macOS Keychain access is required. A saved key indicates local storage only. The tests do not check whether a user's key is valid with Ark.

## Switching and continuous speech

Run `node_modules/.bin/electron voc/live-switch.cjs` after packaging. This online test brings the default browser to the front twice and consumes plan quota. It uses synthetic speech and waits for a deliberate review card to expire. Leave the desktop idle. See [behavior and coverage](SKYDIVE-BEHAVIOR.md).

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

Before replacing a local installation, run `bash voc/check-update.sh /path/to/VocDive.app` against the proposed bundle. This read-only check verifies both bundles and checks the candidate against the current installation's designated requirement. A mismatch exits with code 3. Matching identities do not guarantee that macOS will retain every grant. The script does not install an app, alter the Keychain, reset privacy permissions or cover manual drag-and-drop updates. Use the same Apple signing identity across builds when available.

## Application switch tests in 0.1.6

Run `node_modules/.bin/electron voc/desktop-check.cjs --apps --screens --tools` with two displays and an idle desktop. Outlook, Excel, Edge and Finder should already be running. The test moves the actual system pointer and brings these apps to the front. The screen phase checks colored markers locally with an in-memory replacement for the inference endpoint. The final two tool proposals are simulated. App activation, Dock identification, clicks and foreground checks are real.

The release test performed six direct switches with zero action reviews, screen captures or credential reads. The two simulated tool proposals switched to Outlook by name and to Edge through a Dock coordinate without an action review. A separate copy extracted from the DMG used a temporary profile with an invalid placeholder credential and no screen, microphone or Accessibility grants. Typed switches activated Outlook, Excel, Edge, Finder and ChatGPT using the system launcher. The installed 0.1.5 app retained all three of its prior grants.
