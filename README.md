# VoiceFlow

**VoiceFlow** is a two-way voice conversion web application that runs entirely in your browser:

- **Text-to-Speech (TTS)** — type or paste text and hear it spoken aloud with a voice, language, speed, pitch, and volume of your choice.
- **Speech-to-Text (STT)** — speak into your microphone and watch a live transcription appear, editable and ready to send back to Text-to-Speech.

No accounts, no uploads, no backend, no paid APIs. Text and speech stay on your device, except that Chrome's speech-recognition service processes microphone audio over the network when you use Speech-to-Text (see [Limitations](#web-speech-api-limitations)).

## Features

### Text-to-Speech
- Large text editor with live character and word counters
- Sample text, paste-from-clipboard, copy, and clear actions
- Play / Pause / Resume / Stop / Replay, with buttons that always reflect the real speech state
- System voices loaded dynamically (`getVoices()` + `voiceschanged`), filtered by speech language
- Rate 0.5×–2.0×, pitch 0–2, volume 0–100%
- Long-text handling: text is split into sentences, chunked to ~180 characters without breaking sentences where possible, and read in order with a progress bar — no overlap, no skipped or duplicated text
- Keyboard shortcut: **Ctrl+Enter** (Cmd+Enter on Mac) in the text box plays the speech

### Speech-to-Text
- Animated microphone button with a live level visualizer (Web Audio analyser, best-effort)
- Continuous recognition with interim results shown live and finalized results appended to an editable transcript
- Previously recognized text is preserved when recognition restarts automatically
- Copy transcription, clear, and **Send to Text-to-Speech** (loads the text into the TTS panel and switches tabs)
- Recognition languages: English (US/UK/Pakistan), Urdu (Pakistan), Hindi, Arabic, Spanish, French, German, Chinese (Mandarin)
- Friendly error messages for permission denied, no speech, network errors, unavailable microphone, and unsupported browsers

### Voice settings
- Voice, speech language, rate, pitch, volume, and recognition language
- Saved automatically in LocalStorage and restored on reload
- One-click **Restore default settings**

### History
- Every Play and every completed recording is saved locally (max 50 entries, oldest dropped first)
- Type badge (Text → Speech / Speech → Text), date/time, word count, and text preview
- Filter by type, **Reuse** any item into its panel, delete individual items, or clear all (with a confirmation dialog)
- Nothing is sent anywhere — history lives in LocalStorage only

### Experience
- Dark modern dashboard, responsive down to small phones (sidebar collapses below ~900px)
- Toast notifications, loading/status lines, empty states, confirmation before clearing history
- Keyboard-friendly, labelled controls, visible focus states, `aria-live` status regions
- Reduced-motion support (`prefers-reduced-motion`)

## Technology stack

| Layer | Technology |
|---|---|
| Markup | HTML5 |
| Styling | CSS3 (custom properties, no frameworks) |
| Logic | Vanilla JavaScript (ES6+, classic scripts, no modules/bundlers) |
| Speech | Web Speech API (`speechSynthesis` / `SpeechRecognition`) |
| Storage | LocalStorage |

No React, Next.js, Angular, Vue, TypeScript, backend, Firebase, Supabase, paid speech APIs, or external dependencies. No CDN fonts or scripts — the system font stack is used throughout, so the app works fully offline except for Chrome's cloud recognition service.

## Project structure

```text
VoiceFlow/
├── index.html                  # App shell: header, nav, panels, settings, history, modal, toasts
├── css/
│   ├── style.css               # Theme variables, layout, components
│   ├── responsive.css          # Breakpoints: 1024 / 900 / 640 px
│   └── animations.css          # Keyframes (mic pulse/bars, fade/slide, shimmer) + reduced motion
├── js/
│   ├── app.js                  # Init, navigation, compatibility checks, history wiring
│   ├── speech-synthesis.js     # TTS engine, voice loading, chunking, playback controls
│   ├── speech-recognition.js   # STT engine, mic lifecycle, live transcription, errors
│   ├── voice-settings.js       # Settings model + LocalStorage persistence
│   └── utilities.js            # Toasts, clipboard, counters, confirm modal, history store
├── assets/
│   ├── icons/                  # (reserved for future icon assets)
│   ├── images/                 # (reserved for future image assets)
│   └── sounds/                 # (reserved for future sound assets)
├── README.md
└── .gitignore
```

Scripts load in this order (classic `<script>` tags, so the app also works over `file://`): `utilities.js`, `voice-settings.js`, `speech-synthesis.js`, `speech-recognition.js`, `app.js`. They share one namespace: `window.VoiceFlow = { Utils, Settings, Synthesis, Recognition, App }`.

## Setup & how to run

No build step and no installation. Any static file server works.

### Option A — VS Code Live Server (recommended)
1. Open this folder in VS Code.
2. Install the **Live Server** extension (Ritwick Dey) if you don't have it.
3. Right-click `index.html` → **Open with Live Server**.
4. The app opens at `http://127.0.0.1:5500` (or similar).

### Option B — Python (built in)
```bash
cd VoiceFlow
python3 -m http.server 8000
# then open http://localhost:8000 in Chrome or Edge
```

### Option C — any static server
```bash
npx serve .
# or: php -S localhost:8000
```

> Opening `index.html` directly with `file://` works for TTS, but **microphone access requires localhost or HTTPS**, so use a server for Speech-to-Text.

## Browser compatibility

| Browser | Text-to-Speech | Speech-to-Text |
|---|---|---|
| Chrome (desktop) | ✅ Yes | ✅ Yes |
| Microsoft Edge (desktop) | ✅ Yes | ✅ Yes |
| Firefox (desktop) | ✅ Yes | ❌ No — `SpeechRecognition` is not implemented |
| Safari (desktop) | ✅ Partial (voices vary) | ⚠️ Partial / varies by version |

VoiceFlow detects support on load: if an API is missing it shows a warning banner, disables that feature's controls, and keeps the other feature working. It never pretends an unsupported feature works.

## Microphone permission requirements

- Serve the app over **localhost or HTTPS** — browsers block `getUserMedia` / recognition on plain `http://` origins and `file://`.
- On first use, click **Allow** when the browser asks for microphone access.
- If you clicked **Block**, re-allow it via the padlock/site-settings icon in the address bar, then reload.
- Close other apps using the microphone (video calls, recorders) if recognition reports the microphone as unavailable.

## Web Speech API limitations

- **Voices vary by OS and browser.** The voice list comes from the device; the same browser on Windows, macOS, Android, and Linux offers different voices. A stored voice that no longer exists falls back to the best matching voice.
- **Speech recognition in Chrome uses a network service.** Audio is sent to Google's servers for recognition, so STT needs an internet connection even though everything else in VoiceFlow is local. Firefox has no `SpeechRecognition` at all.
- **Language support varies.** `en-PK` and `ur-PK` are offered because the API accepts them, but whether they actually work depends on the browser's recognition service — the app says so in the settings note and reports `language-not-supported` if the service refuses.
- **Long text:** browsers can truncate or misbehave with very large single utterances, which is why VoiceFlow chunks text into ~180-character pieces and queues them one at a time.
- **Chrome quirk:** `speechSynthesis.getVoices()` may initially return an empty list; VoiceFlow listens for `voiceschanged` and repopulates the list when voices arrive.

## Troubleshooting

| Problem | What to try |
|---|---|
| No voices in the dropdown | Reload the page; voices load asynchronously in Chrome. Check another browser to compare — the list is OS-provided. |
| Play does nothing / no sound | Check system volume and that the browser tab isn't muted; try another voice; check the status line under the buttons for the error. |
| Speech stops mid-sentence | Some browsers pause synthesis when the tab is hidden — bring the tab back to the front; press Resume. |
| Microphone button disabled | Your browser doesn't support Speech Recognition (e.g. Firefox). Use Chrome or Edge. |
| "Microphone permission denied" | Allow the microphone in the browser's site settings (padlock icon), then reload. |
| "No speech detected" | Speak closer to the mic, check the mic isn't muted in the OS, and close apps holding the mic. |
| "Network error" during recognition | STT needs the internet in Chrome — check your connection and retry. |
| Settings/history don't persist | LocalStorage may be disabled (private mode, browser settings, or storage full). The app keeps working, but nothing is saved. |
| Console shows no errors but STT hears nothing | Make sure the correct input device is selected in your OS sound settings, and that the page is served over localhost/HTTPS. |

## Security & privacy

- No `eval()`, no `innerHTML` with user text (all user content is rendered via `textContent` / DOM APIs).
- No data is collected or transmitted by VoiceFlow itself; history and settings stay in your browser's LocalStorage.
- The only network use is the browser's own speech-recognition service in Chrome, and the OS/browser voice data for TTS.

## License

Free to use and modify for personal and commercial projects.
