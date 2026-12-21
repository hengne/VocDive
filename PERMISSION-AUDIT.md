# VocDive permission and action review audit

## 0.1.1 build 1104 · Spoken Excel exit regression

Build 1103 registered six additional model actions, zero local quits and zero action reviews in the affected session. Counters do not store speech. The exact utterance and historical screen targets are unknown. The message came from the six-round application loop. An Ark HTTP 429 has a different message.

An isolated [replay](voc/exit-replay.cjs) supplied the same transcribed phrase to both packaged clients with a simulated model that continually proposed waiting. Build 1103 reached the reported error after six requests. Build 1104 selected local quit once before any model request or screenshot. The six-round bound remains in effect for unrelated model tasks.

- [Window commands](app/mac-window-command.js#L70) handle common Mandarin variants. The spoken homophone correction requires a complete command with an explicit Excel target. Ambiguous exit requests pause. A short pause between the exit verb and the app name can be joined for up to 1.6 seconds. ASR now counts final utterances to avoid truncating the next command after punctuation revisions.
- Eight synthetic speech samples were transcribed by Doubao. Five missed the old local parser. An isolated continuous voice session using build 1104 modules and the same speech samples reached local quit eight times. All eight shortcuts were simulated. There were no desktop inference requests, screenshots or action reviews.
- 101 offline checks passed. The packaged routing harness passed 32 ordinary commands and blocked six ambiguous or unsafe phrases. On the installed build the negative command produced no key press or model action.
- All three macOS privacy grants remained effective on initial launch and after three additional cold starts. The encrypted Ark configuration checksum was unchanged. The old app and duplicate build were moved to Trash.

### Installed application exit test

The installed 0.1.1 build 1104 (PID 16288) received the typed command “把 Excel 给我退出来。” in the floating command field. Excel (PID 48513) had only the Home and New gallery, with no document or dialog. VocDive brought Excel to the foreground and sent Command-Q once. Both the process list and the macOS running-application query confirmed zero remaining Excel instances. VocDive stayed open and returned to Ready. The local quit, shortcut and verification counters each increased by one. The model action and review counters stayed at zero. No save dialog appeared. This test used typed input. The separate Doubao voice replays used synthetic speech and simulated shortcuts.

## 0.1.1 build 1103 · Installed on 20 December 2026

The local version label is 0.1.1 as requested. It sorts below 0.1.10 under semantic versioning. Identify the current installation by **build 1103** in Settings. Older 0.1.1 distribution images do not contain these changes.

| Version and build | Process | Accessibility | Screen Recording | Microphone |
| --- | --- | --- | --- | --- |
| 0.1.10 (1102) before replacement | 88155 | Ready | Ready | Ready |
| 0.1.1 (1103) after replacement | 98745 | Allowed | Allowed | Allowed |
| 0.1.1 (1103) after three separate cold launches | 98827, 98956, 99065 | Allowed each time | Allowed each time | Allowed each time |

The app and all four helpers passed the signing comparison. The signed builds differ. The updater replaced the app at the same path without permission resets, prompts or edits to privacy settings. Settings and macOS privacy logs agreed on all four launches. The encrypted Ark configuration checksum was unchanged. This verifies authorization continuity for this upgrade. The test did not open the microphone or transmit a live screen to Ark.

### Routine operations and sensitive actions

- [Original code extracted from build 1102](ACTION-REVIEW-1102.md). The old guard prompted on missing metadata or an off-center click before sending input. An isolated replay of a click, double click and right click at 33%, 70%, typing and Command-N produced one prompt for each action. No transcript or screenshot establishes what was under the original pointer.
- Build 1103 removes the old review window, preload, styles, approval logic and labels. Inspection of 42 packaged first-party files found no legacy action panel or approval string. The two remaining message boxes handle [sensitive actions](app/main.js#L225) and [removing the stored API key](app/main.js#L356). System permission prompts and document save dialogs belong to macOS and the document app.
- [Risk detection](app/controls/sensitive.js) checks labels, relevant instruction text, certain key combinations and positive model flags. It can miss an unlabeled sensitive action or misclassify wording. [Target checks](app/controls/guard.js#L199) remain active. Cancel, Esc or a changed target stops execution.
- 98 offline checks and 26 simulated Excel routing cases passed. In an isolated profile using installed code, all five routine inputs ran once each without a dialog. Six simulated sensitive proposals produced six prompts. Five were cancelled without input or retry. One produced a single simulated click. No message, payment or deletion was executed.
- A separate Electron runner loaded the installed modules and used real mouse input on its own test button at 33%, 70%. One trusted click was received. This runner used its own macOS permissions.
- The installed VocDive process 99065 switched to Excel using the Dock, created a blank workbook from the template gallery, closed only that test workbook, and switched to Microsoft Edge. Two shortcuts were sent and verified, with zero action reviews and no crash. This exercised direct commands without model calls. The old installation and the duplicate staging bundle were moved to Trash. The desktop link opens /Applications/VocDive.app.

## Historical records through build 1102

The policy descriptions and line numbers below refer to earlier versions.

## 0.1.10 signed upgrade test on 20 December 2026

**Result** — macOS retained all three permissions across an actual replacement of the installed application. The public version and application source were the same in both builds. Their build numbers and signed executables differed.

| Installed binary | Running process | Accessibility | Screen Recording | Microphone |
| --- | --- | --- | --- | --- |
| Apple Development build 1101 | 83481 | Allowed | Allowed | Allowed |
| Apple Development build 1102 immediately after replacement | 84159 | Allowed | Allowed | Allowed |
| Build 1102 after three additional cold launches | 84785, 84892, 85009 | Allowed each time | Allowed each time | Allowed each time |

The first migration from an ad hoc signature required user confirmation. The microphone was already working at the final recheck and was preserved. Only the invalid Accessibility and Screen Recording entries were reset during migration. The recording list did not show the application after source enumeration. The user authorized the exact application path through the Add button in the upper Screen & System Audio Recording section. Both Settings and the macOS privacy service then reported access.

**The upgrade from 1101 to 1102 did not reset any grant or require another approval.** The main app and all four helpers passed the [mutual identity check](voc/check-update.sh). The [local updater](voc/update-mac.sh) kept the installation at `/Applications/VocDive.app`. The main executable code hashes started with `3013bbd830cb` and `ce593d787296`. All 44 application source files matched. The encrypted configuration was unchanged. Prior bundles and the duplicate staged app were moved to Trash.

On the installed 1102 build, the command box opened Excel, created a blank workbook from the template gallery and closed that test workbook. The app reported two shortcuts, two verified outcomes, zero model actions and zero reviews. No new crash was observed. The permission checks did not stream live screen or microphone content or test Keychain decryption.

For subsequent development upgrades use [the Apple Development build script](voc/build-dev.sh) and the guarded updater. Preserve the same application identifier and compatible signing requirements. Never reset privacy permissions as a routine update step. Switching accounts, signing classes or designated requirements may require a new user decision. An App Store or Developer ID distribution migration was not tested.

## 0.1.10 Excel creation and crash investigation

Two 0.1.9 crash reports at 15:00:20 and 15:01:32 on 20 December 2026 have the same fault. A Node worker entered Electron window accessibility methods through the system-wide AX hit test. Both processes terminated with SIGTRAP. The latest 0.1.9 counters show two model actions, one review and zero approvals. The counters do not identify the exact clicked control. The separate Click card is generated by the model-action guard before a proposed click.

- [The AX adapter](app/controls/platform.js) starts an isolated Electron utility process. The [helper](app/controls/worker.js) accepts only read methods. The parent owns keyboard and pointer input. Query failure or timeout returns no verified target. A helper exit invalidates its retained references.
- [The workbook parser](app/mac-window-command.js) accepts explicit new-workbook commands in English and Chinese. “新建一个数据表” with Excel in front creates a separate workbook. The native path never asks a model to choose a template. It checks the target before sending Command-N once. The helper compares the new window with all initial windows and checks for workbook controls. The gallery can be replaced without the window count increasing.
- The model guard remains in effect for unknown clicks, sensitive actions and unrecognized requests. The exact earlier click target cannot be reconstructed. The new command does not create a formatted data table or insert a tab into an existing workbook.
- Offline checks passed 98 tests. All 26 packaged routing scenarios used local operations. The final isolated voice test used synthetic Mandarin speech with real Doubao transcription, the packaged application logic and real Excel. It verified one new workbook, one shortcut and zero reviews. The test profile used no microphone or desktop image. Earlier trials encountered a focus change and an inconclusive result. Those trials sent no duplicate shortcuts.

## 0.1.9 historical audit

Line links in this section refer to the source layout at the time of the 0.1.9 audit.

Local Apple silicon build, 20 December 2026. The installed app was checked at `/Applications/VocDive.app`. All 44 JavaScript, HTML, CSS and JSON files under `app/` in the packaged archive matched the audited source. The same comparison was performed on 0.1.8 before editing.

## Why Excel could trigger a review before a key was sent

A typed or transcribed instruction first reaches the local command parser. Version 0.1.8 recognized some Excel phrases but missed variations in verb order, fillers and app or window names. A missed phrase could reach the screenshot and model path. If the model proposed Command-Q or Command-W, the guard would ask for a review **before sending the key**. Re-enabling a macOS permission cannot change this decision.

The historical utterance was not recorded. An isolated replay of 18 phrases against the 0.1.8 package reproduced 10 requests for review when the simulated model proposed the matching shortcut. Each of those ten stopped before input. This measures the selected cases, not a population failure rate.

Version 0.1.9 uses one parser for typed and transcribed instructions. See [local grammar and execution](app/mac-window-command.js), [directControl](app/main.js#L1230), [typed entry](app/main.js#L1537) and [speech entry](app/deepseek.js#L113). A recognized request runs before a screenshot or a model action. Voice input still uses Doubao. A local typed command with no live session needs no Ark key read.

- A named window or workbook takes precedence. “Close Excel” closes one workbook. “Quit Excel” and “Close the Excel app” quit normally.
- The supported targets are Excel, Word, PowerPoint, Pages, Numbers, Keynote, TextEdit and Preview. A current-window instruction must resolve to a supported foreground app. A named target must already be running for close or quit.
- The executor checks app identity, process, focus, dialogs and held input. It sends at most one shortcut. It checks for disappearance of the original window or exit of the process. It never force quits, selects a save option or repeats the shortcut after an uncertain result.
- Unrecognized wording can still reach model review. Commands containing negation, conditions or additional sensitive requests must not be reduced to a direct close. A model cannot invoke the direct parser by marking its own action confirmed.

## All first-party prompts in the Mac desktop app

| UI or decision | Owner and trigger | Effect and code |
| --- | --- | --- |
| Review this action · Cancel / Allow once | VocDive, one proposed action requiring review | [Guard.before](app/controls/guard.js#L251) calls the [single approval wrapper](app/main.js#L222) and [review panel](app/controls/review.js#L63). The approval is consumed once. It grants no macOS rights. |
| Remove the saved API key from this Mac? | VocDive, Settings → Remove | [Native dialog](app/main.js#L337) defaults to Cancel. Removing the local copy ends the session. |
| Device Control and Data Access / Accessibility | macOS, explicit Accessibility button | [Settings handler](app/main.js#L407) requests access for this application. Routine checks use the non-prompting API. The Excel route uses desktop input and window inspection without Apple Events to Excel. |
| Screen & System Audio Recording | macOS, screen permission button or screen capture | [Settings](app/main.js#L416), [screen media](app/bar.js#L309) and [display selection](app/main.js#L1639). The local Excel commands need no screen capture. |
| Microphone | macOS, microphone button or starting voice | [Request logic](app/permissions.js#L67) checks status first. A denial directs the user to Settings. [Audio capture](app/bar.js#L233) requires microphone access. |
| Keychain access | macOS, protected credential encryption or decryption | [ArkConfig](app/ark-config.js#L18) uses Electron safeStorage. Saving or replacing a key, testing Ark or starting a new cloud client may access Keychain. A saved file alone does not verify decryption. |
| Save, discard or other document dialog | Excel or another controlled app | VocDive stops and leaves the decision to the user. Closing a modified workbook can legitimately trigger a save dialog. |

## Exact action-review policy

[Guard rules](app/controls/guard.js#L15) and [runtime options](app/main.js#L201) use `trusted: false` and `reviewAll: false`. The runtime does not approve every action or request review for every action.

| Proposed action | How the guard decides |
| --- | --- |
| Click | Unknown, ambiguous and off-center targets require review. A single centered button click is exempt only for the exact English or Chinese navigation labels in the source. They cover back, forward, page changes, zoom, scrolling, more or less content, tabs, search, find, play and pause. A unique eligible hit may be centered again. |
| Dock or desktop icon | A centered single or double click on an exact routine name is exempt. A separately verified Dock switch must resolve the same app and path. Other double clicks and right clicks require review. |
| Open | Exact routine names are exempt. Additional switches require [local verification](app/main.js#L825) and the [app identity rules](app/mac-apps.js#L115). An already running app can be focused. Launching an unfamiliar app from a model proposal requires review. |
| Press | Exempt keys are Tab, Shift-Tab, Escape, arrows, Home, End, Page Up, Page Down, Command with L, F, T, A, equals, minus or 1–9, and Control-Tab with or without Shift. Model-proposed Command-W, Command-Q, Return, Space, Delete and paste require review. |
| Type | Always reviewed on the model path. |
| Move, scroll, wait, label, box, line | No review card. Input checks still apply. |
| Other actions | Default to review if accepted by the command validator. The [model tool definition](app/deepseek.js#L10) excludes quit, record and copy_region. A prompt instruction alone cannot approve an action. |

The navigation and routine-name expressions in [guard.js](app/controls/guard.js#L15) are the complete literal lists. Review operates on the proposed action and the identified target. It cannot guarantee understanding of every possible sensitive consequence.

## Why an allowed action can still stop

1. The [panel](app/controls/review.js#L132) must finish painting. Only its own frame may respond. A [trusted click](app/controls/review-preload.js#L48) or the registered Command-Shift-Return shortcut permits this step. Cancel, Esc, a closed panel, failed preview or a 24-second timeout stops it. While a review is pending, voice commands are ignored and silent audio maintains the connection.
2. After approval the [guard](app/controls/guard.js#L261) waits 85 ms and checks for user takeover and changed content. [Frame comparison](app/controls/review.js#L12) uses a crop up to 240 by 108 pixels for a click and the whole frame otherwise. A changed target, lost focus or new content can invalidate an approval. A second check guards pointer input.
3. Held mouse buttons or modifier keys, manual takeover, an invalid target, layout changes, duplicate input without an observed effect, missing screen data and a missing OS grant can all stop input. None grants permission. A failed reviewed action [ends the turn](app/main.js#L978) instead of asking the model to replay it.
4. [Electron media handlers](app/main.js#L1628) limit capture to the bar and the relevant voice or busy state. They silently reject unrelated requests. [Permission status](app/permissions.js#L21) and the setup screen report access. They do not grant it.

## Local verification

| Check | Result |
| --- | --- |
| Offline tests | 91 passed. Includes focus changes, cancellation, ambiguous requests, save dialogs and no repeated keypress. |
| Same 18 phrases in the packaged 0.1.9 routing harness | 18 local routes, zero reviews, screenshots or model calls. OS input and model responses were simulated. |
| Synthetic Mandarin audio through live Doubao ASR | 8 of 8 transcripts routed locally. Includes the observed transcription “by Excel 窗口关闭掉。” |
| Packaged code in an isolated Electron profile with real Excel | Typed and synthetic voice close each removed one new blank workbook with zero reviews. Separate interrupted runs stopped on an Excel save dialog and held input. |
| Installed 0.1.9 in Applications | Two actual switches to Excel, two new blank workbook closes and one normal process exit. Window counts returned from two to one after each close. The Excel process disappeared after quit. |
| Installed process counters after those commands | 2 local closes, 1 local quit, 3 shortcuts, 3 verified outcomes, 0 model actions, 0 review requests, 0 approvals, 0 review stops. |
| Three cold launches from the desktop shortcut | Accessibility, screen recording and microphone were all allowed in the application and macOS logs on all three launches. |

The live installation tests used the command box. They did not test live microphone speech, overlapping speakers, credential decryption, every other app or every possible utterance. The separate review UI test deliberately displayed three cards for cancellation, successful approval and a changed target. It used synthetic content and simulated input.

[Process counters](app/main.js#L175) reset each launch. The file `~/Library/Application Support/VocDive/control-counts.json` contains counts and a version only. The key count covers local window commands. It does not count every key the app sends.

## Updates and identity

The 0.1.8 and 0.1.9 ad hoc signatures had different designated requirements. The preflight detected the mismatch before the authorized local installation. macOS subsequently checked the stale 0.1.8 requirement. Only the three invalid VocDive permission records were reset and the user authorized the installed copy. The encrypted configuration was unchanged. The desktop shortcut points to the only registered VocDive installation. Older installed bundles were moved to Trash.

For future builds use a consistent signing identity, bundle identifier and compatible designated requirements. Run [the read-only update check](voc/check-update.sh) against the installed and proposed builds before replacement. Preserve valid grants. Do not reset permissions on launch. The first change from ad hoc signing can require approval again. A compatible signature improves continuity but cannot guarantee the decisions of macOS or Keychain. See [Apple Developer Technical Support on signing stability](https://developer.apple.com/forums/thread/751658).
