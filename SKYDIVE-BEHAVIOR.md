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

## Desktop control in VocDive 0.1.5

The previous direct switch used Launch Services. Its desktop path normalized coordinates against the main display only. A second display above the main display can have negative y coordinates. In addition, the old Dock validation compared the front application's process ID with the Dock's process ID. This could reject valid targets.

Direct switches now search the system Dock for a visible application item whose file URL matches the installed app. The switch checks the item at the actual pointer position after magnification, sends a single Quartz click, and verifies foreground identity. Moving the pointer during targeting, holding modifiers or losing the target stops the switch. A missing icon before pointer movement allows a Launch Services fallback. An already active app needs no click. This path does not use the browser's extension, automation protocol or page data. It makes no guarantee about how a receiving application identifies synthesized input.

For screen tasks the main display remains the default. Enabling **Share all displays with Ark for screen tasks** combines the displays in logical desktop coordinates. The same layout maps proposed actions to the system pointer. A point in a gap between displays is rejected. A display layout change stops an active task. macOS button clicks use the pointer after local target checks. Sensitive and ambiguous proposals still require a decision. Keyboard input uses the system keyboard event stream. Other Spaces, obscured windows and protected content may require additional steps or be unavailable.

## Application switching in VocDive 0.1.6

The "Review this action" card is drawn by VocDive. Granting additional macOS privileges does not change its policy. Version 0.1.5 matched a short list of application names in both the command parser and the review policy. For example, a request to switch to Outlook could take the screenshot and inference route, followed by a review on an unrecognized app.

The direct path now resolves explicit names against regular running applications and standard application directories. It filters background helpers, checks bundle identity and stops on ambiguous matches. It keeps the app list local. A direct typed switch can use the macOS launcher even when the test copy has no Accessibility permission. A verified Dock switch uses the system pointer when available. While the voice session is active, speech uses the existing Ark client.

For a proposed switch inside a longer task, a local resolver checks the target independently. A Dock coordinate must hit a real application item owned by the Dock. The file URL, local target and screenshot patch must match. Model-provided approval flags, unrelated screen labels and arbitrary commands cannot trigger this path. Unknown targets, sensitive actions and non-routine launches may still require review.
