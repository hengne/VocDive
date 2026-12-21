# Model profiles in VocDive 0.2.0

A profile describes one connection. Select a control model, a speech recognizer and a speech synthesizer independently. You can use two copies of the same model with different endpoints, keys or sampling settings. The four built-in profiles share the existing Ark Agent Plan key until you change their key references.

## Add a provider without a terminal

1. Open **VocDive Settings** and click **Show JSON**. Finder selects `~/Library/Application Support/VocDive/model-profiles.json`. The first click creates a private copy of the [example](app/model-profiles.example.json). Open it in a plain-text editor.
2. Duplicate one entry inside `profiles`. Keep the originals until the replacement works. Separate entries with commas. Give the copy a unique `id`, a recognizable `name`, its full API URL, a model identifier, a new `keyRef` and its own `params`.
3. Save the file and click **Reload**. Select the new entry under **Control**, **Voice input** or **Voice output**. **Key for** selects the credential you are editing. Changing **Key for** alone does not change the active model.
4. Check the endpoint shown below **Key for**. Paste the API key in the password field and click **Save key**. Repeat for any other new credential. A shared credential is marked with the number of profiles that use it.
5. Choose **Test models** to run a short online check with a fixed image and synthetic speech. This needs working credentials for all three services and can consume quota. It does not capture your display or microphone. Click **Apply** to save selections. You can use text commands without voice by leaving voice input off and clearing **Read replies aloud**.

### Example of a second control profile

Append this object inside the array. Replace the example URL and model with the provider's actual values. The example domain does not provide a service.

```json
{
  "id": "office",
  "name": "Office tasks",
  "adapter": "chat-completions",
  "url": "https://api.example.org/v1/chat/completions",
  "model": "example/vision-model",
  "keyRef": "office-account",
  "params": { "temperature": 0.2, "max_tokens": 2048 }
}
```

For a second account at the same URL, copy this object and change both `id` and `keyRef`. To use the same key with different parameters, keep the adapter, exact URL and key reference identical. Give the copy its own ID. These rules also apply to voice profiles.

## Protocols

| Adapter | Connection and authentication | Model and settings |
| --- | --- | --- |
| `chat-completions` | HTTPS POST with Bearer authentication, streamed Chat Completions | `model` is the provider model ID. Desktop control requires image input and function calls. |
| `doubao-asr` | WSS, Doubao binary streaming with X-Api-Key | `model` sets model_name. Set `resource` to the provider's speech resource ID. VocDive streams mono 16 kHz PCM and expects cumulative final utterances. |
| `doubao-tts` | HTTPS POST, Doubao unidirectional synthesis with X-Api-Key | `model` sets X-Api-Resource-Id. A speaker is required. VocDive decodes the service's line-delimited responses into mono 16 kHz PCM. |

A different service must speak the selected protocol. A different URL alone cannot adapt an unrelated message format. The application does not automatically forward a failed request to a second provider.

## Parameters and validation

- Keep `version` at 1. Use a JSON object with a `profiles` array containing at most 128 entries and at least one of each adapter. The file size limit is 256 KiB.
- IDs and key references start with a lowercase ASCII letter. Use up to 63 lowercase letters, digits, hyphens or underscores. The name is a display label. The URL is the full canonical request URL without embedded credentials, query strings or fragments.
- Control accepts `temperature` (0–2), `top_p` (0–1), one of `max_tokens` and `max_completion_tokens` (1–1,000,000), `frequency_penalty` and `presence_penalty` (−2 to 2), and integer `seed` (0–2,147,483,647). Optional `reasoning_effort` accepts none, minimal, low, medium, high or xhigh. Optional `thinking` is an object with a single `type` of enabled, disabled or auto. Use an empty object for provider defaults. Remove unsupported parameters when copying an Ark profile.
- Recognition accepts booleans `enable_itn` and `enable_punc`, integer `end_window_size` in milliseconds (100–5,000) and a `hotwords` array of up to 100 phrases.
- Synthesis accepts `speaker` and optional integer `speech_rate` and `loudness_rate` (−50 to 100).
- Invalid edits leave the previous in-memory configuration active. On an invalid cold start, control is blocked until the file is fixed and reloaded. If you remove a selected profile, VocDive selects the first remaining entry of that type. Check all three selections after reloading.

## Credentials and privacy

Never put secrets in profile JSON, URLs, prompts, tickets or release files. VocDive encrypts credentials on the Mac using Electron safeStorage. The reserved reference `ark` uses the existing `ark-config.json` and is valid only at the three built-in Ark endpoints. Each other reference uses a separate encrypted file bound to the reference, adapter and full URL. Editing a URL requires a credential for that destination. Returning to a previously configured destination can recover its saved key. **Remove** deletes the selected local credential for all profiles that share it. It does not revoke a provider key. Remove the key before deleting its last profile if you no longer need it.

A control service can receive instructions and desktop screenshots. Voice input receives microphone audio. Voice output receives the text to read aloud. Only configure services you trust. Do not share your Application Support folder or log credential values.

## Sharing a preview

For a limited group, send the verified DMG and its SHA-256 file through a folder restricted to named testers. Send the expected checksum separately. Each tester supplies their own key. GitHub pre-releases in a public repository are public. An ad hoc preview is not notarized and macOS may block it. Avoid replacing an existing installation with a differently signed preview. A normal distribution build requires a Developer ID Application certificate and Apple notarization.
