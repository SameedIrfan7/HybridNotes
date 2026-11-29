# HybridNotes

A **private-by-default, installable PWA** for AI study notes that routes prompts between **Chrome Built-in AI (Gemini Nano)** and **Gemini 3.5 Flash-Lite** through **Firebase AI Logic**. HybridNotes explains each routing decision, masks common sensitive identifiers before supported cloud requests, and stores chats and messages locally in IndexedDB. Profile settings and routing telemetry remain in `localStorage`.

**Works fully offline after a one-time setup on supported desktop browsers.** This does not mean HybridNotes is completely independent of the internet: first-time model downloads, updates, and cloud-only tasks require connectivity.

## What works

- **Automatic and manual routing**: Auto mode considers task type, note length, Private mode, offline state, and the Firebase Remote Config threshold. You can also force **Gemini Nano** or **Gemini 3.5 Flash-Lite** from the model menu.
- **On-device desktop AI**: Uses Chrome's Prompt API (`LanguageModel`) for streaming Nano responses. Desktop users can opt in to the model download from the interface.
- **Cloud fallback**: Preferring Nano does not block the request if Nano is unavailable or fails; compatible requests can fall back to cloud Flash-Lite.
- **Private and offline locks**: Private mode and the offline toggle prevent cloud use. Cloud-only tasks such as Deep Analyze and Translate are refused in those modes.
- **Identifier masking**: Locally masks email addresses, recognizable phone numbers, and numeric sequences of six or more digits before a cloud request. The result shows a per-response masking summary.
- **Long-note local processing**: Long Private or offline summaries and to-do extraction are split into 1,200-character chunks and processed one chunk at a time on-device.
- **Interactive Quiz Me**: Parses generated multiple-choice questions, provides A-D answer controls, grading, explanations, and stores the resulting quiz scores in local statistics.
- **Keyboard composer**: Press Enter to send a prompt or Shift+Enter to add a new line.
- **Study Loop**: Incorrect quiz answers return as review cards the next day. Correct recall spaces the next review at 3, 7, then 14 days; missed reviews return the next day. Schedule and progress are stored with local notes.
- **Local history and backup**: Chats and messages persist in IndexedDB; existing `localStorage` chats are migrated on first run. Profile settings, tour state, and statistics remain in `localStorage`, with JSON export and a clear-data action.
- **Conversation context**: Requests include up to the latest eight messages from the active chat. Nano history is trimmed against its reported input quota; cloud context is identifier-masked before sending.
- **Readable exports**: TXT, Markdown, and print/PDF exports include notes, AI responses, quiz answers and explanations, and due review cards.
- **Routing telemetry opt-out**: Routing telemetry is local and enabled by default. It can be disabled or cleared from Profile settings.
- **Image OCR**: Tesseract.js extracts printed text locally with an editable confirmation preview; images are not uploaded.
- **Camera and voice notes**: Capture a photo for local OCR, or transcribe speech into the current draft with browser speech recognition. Speech recognition may use an online service provided by the browser.
- **Installable PWA**: Includes a web app manifest, icons, and a service worker cache for the app shell. Firebase Hosting deployment rewrites app routes to `index.html`.
- **Routing observability**: Displays the selected route, source, latency, privacy summary, and per-run reason. Stats estimate the UTF-8 size of note plus response text handled by on-device runs; they do not measure total network traffic or model-download data.

## Routing map

The routing engine uses the actual task, note length, privacy mode, connectivity mode, and `on_device_max_chars` threshold.

![HybridNotes routing flow](./public/hybrid-routing.svg)

```mermaid
flowchart TD
    A[User prompt or study note] --> B{Valid note?}
    B -- Empty or bare URL --> C[Blocked]
    B -- Valid --> D{Manual model choice?}
    D -- Gemini Nano --> E[ONLY_ON_DEVICE]
    D -- Flash-Lite --> F{Private or offline?}
    F -- Yes --> C
    F -- No --> G[ONLY_IN_CLOUD]
    D -- Auto --> H{Private or offline?}
    H -- Private/offline + cloud-only task --> C
    H -- Private/offline + local task --> E
    H -- Online --> I{Deep Analyze or Translate?}
    I -- Yes --> G
    I -- No --> J{Shorter than Remote Config threshold?}
    J -- Yes --> K[PREFER_ON_DEVICE]
    J -- No --> L[PREFER_IN_CLOUD]
    K --> M{Nano available?}
    M -- Yes --> N[Stream from Gemini Nano]
    M -- No --> O[Mask identifiers then fallback to Flash-Lite]
    E --> P{Long summary/to-dos?}
    P -- Yes --> Q[1,200-char Map-Reduce in Nano]
    P -- No --> N
    G --> O
    L --> O
```

## Route behavior

| Mode | Behavior |
| --- | --- |
| `ONLY_ON_DEVICE` | Uses Nano only. Used in Private/offline mode or when Nano is manually selected. |
| `PREFER_ON_DEVICE` | Uses Nano for short supported tasks, with a masked cloud fallback if Nano is unavailable or generation fails. |
| `PREFER_IN_CLOUD` | Prefers Flash-Lite for longer supported tasks. |
| `ONLY_IN_CLOUD` | Uses Flash-Lite for Deep Analyze or Translate. |

Thresholds are fetched from Firebase Remote Config with a default of 1,500 characters. Long summaries and to-do extraction use 1,200-character chunks only in the strict on-device path.

## Privacy and limitations

- Privacy mode and offline routing are application-level restrictions, not a guarantee that browser or network software has no telemetry.
- Redaction is pattern-based and can miss names, addresses, alphanumeric IDs, or identifiers with unusual formats. It is not formal data-loss prevention.
- IndexedDB and `localStorage` are local to one browser profile and origin. They are not encrypted by HybridNotes, are not cross-device synced, and can be removed when browser data is cleared.
- Nano availability depends on the browser, device, hardware support, model download state, and Chrome feature rollout. Mobile is treated as unavailable in the current implementation.
- The PWA can cache the app shell, but remote Firebase responses require connectivity unless Nano is available.
- The identifier-masking regex runs in JavaScript on the client before the cloud request; it is best-effort, not a substitute for a secure backend policy.
- OCR data and optional assets must be downloaded once when available. Printed-text OCR is local; handwriting accuracy is limited.

## Project Structure

- `index.html` — Landing page, workspace UI, guided demo, profile, and telemetry dialogs
- `src/ai.js` — Firebase setup, App Check, Remote Config, Nano Prompt API streaming, masking, and cloud execution
- `src/chat-store.js` — IndexedDB chat/message persistence, legacy migration, and Nano history trimming
- `src/router.js` — Pure routing decision engine
- `src/main.js` — Chat state, intent detection, prompts, Quiz Me UI, Study Loop, JSON export, and statistics
- `src/study-loop.js` — Local spaced-review scheduling and due-card selection
- `src/quiz.js` — Structured quiz schema, validation, and legacy fallback parser
- `src/vision.js` — Local OCR adapter contract for Tesseract.js
- `src/model-store.js` — Persistent browser storage and resumable local asset management
- `src/style.css` — Responsive PWA and Study Loop styling
- `public/sw.js` — Service worker for app-shell caching
- `public/manifest.webmanifest` and `public/icon.svg` — PWA metadata and icon
- `firebase.json` — Firebase Hosting configuration
- `.env.example` — Required browser environment variables

## Local Setup & Testing

### Prerequisites

- Node.js and npm
- A Firebase project with Firebase AI Logic configured
- A reCAPTCHA Enterprise site key if App Check is enabled
- Desktop Chrome for Gemini Nano when testing on-device AI

1. Install dependencies:
   ```bash
   npm install
   ```
2. Install the Playwright browser used by UI tests:
   ```bash
   npx playwright install chromium
   ```
3. Copy `.env.example` to `.env` and provide your Firebase values:
   ```env
   VITE_FIREBASE_API_KEY=your_firebase_api_key_here
   VITE_RECAPTCHA_SITE_KEY=your_recaptcha_site_key_here
   ```
4. Start the development server:
   ```bash
   npm run dev
   ```
5. Run the automated tests:
   ```bash
   npm test
   ```
   The test command runs Node suites for routing, Study Loop, structured quizzes, and the OCR adapter, plus Playwright UI checks for settings navigation, telemetry, and the mobile drawer.
6. Build the production bundle:
   ```bash
   npm run build
   npm run preview
   ```
7. Deploy:
   ```bash
   firebase deploy --only hosting
   ```

The automated tests do not cover the browser UI or Firebase service configuration. Also smoke-test Private/offline requests, short and long notes, Deep Analyze, Translate, and JSON export in the browser.

## Firebase configuration

- Firebase web configuration is initialized in `src/ai.js`.
- `on_device_max_chars` is read from Firebase Remote Config and defaults to `1500`.
- App Check debug mode is enabled only by Vite's development mode.
- Cloud model: `gemini-3.5-flash-lite`.

## License

Licensed under the [Apache License 2.0](./license.md).
