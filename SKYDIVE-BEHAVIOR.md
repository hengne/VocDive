# How desktop permissions and action review interact

## Evidence and limits

The [Skydive guide](https://learn.chatgpt.com/docs/features/skydive) describes Mac permissions, a continuing voice session, steering and manual takeover. [OpenAI's product description](https://openai.com/index/meet-skydive/) describes action checks and brief review pauses for actions such as sending and permanent deletion.

A read-only inspection of the installed Mac build 26.1217.1002610 found separate microphone and screen usage descriptions, accessibility and foreground application tracking components, and names including GuardianCheck, GuardianWait and GuardianDenial. These establish that the client has separate concepts for access and action review. Names alone cannot reveal the server decision rules, timing, or how speech is handled during review. No connection to the original service was opened. VocDive implements its own policy and media handling.

## What changed in VocDive 0.1.4

| Event | Previous behavior | Revised behavior |
| --- | --- | --- |
| Switch to the browser | The direct matcher missed switch commands. Its browser entry targeted Safari. A model could try a Dock click or an unfamiliar app name and trigger review. | Recognize direct switch requests, resolve the macOS HTTPS handler without visiting a URL, activate it through Launch Services and check foreground identity. Named browsers stay explicit. |
| Navigate | Even an unambiguous hit on a known navigation button could require review if it missed the center. | Use the verified center only when the original point and the center both identify a single routine target. Recheck screen stability and native identity. Browser shortcuts also check the active app. |
| Wait for review | VocDive discarded microphone packets. A long review could leave the speech connection without incoming audio. | Pass silence during review, ignore new spoken commands while review is pending, and resume audio after the decision. A connection timeout allows bounded recognition recovery without replaying actions. |
| Sensitive or ambiguous action | Explicit review required. | Continue requiring a decision. A timeout cancels the action. Stop and Esc remain available. |

macOS remains responsible for recording and input permissions. The app's review card has its own Allow once and Cancel buttons. A speech timeout message alone cannot identify the earlier prompt. Replacing an ad hoc build may require a fresh system grant.

## Reproduction

The optional test in [voc/live-switch.cjs](voc/live-switch.cjs) uses the packaged resources and a development key. It activates the real default browser without visiting a URL. It blocks display capture, uses generated speech in place of the microphone, and lets a synthetic approval expire. A third utterance injected during that wait must be suppressed. The test requires two successful browser activations, one speech session, no screenshots, and no review beyond the deliberate test card. It does not test physical microphone quality or grant macOS access.
