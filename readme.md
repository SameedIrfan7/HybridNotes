# HybridNotes

Turn a lecture note into questions, inspect the passage behind an answer, and practise the concepts you missed. Notes and study progress stay in the browser. On supported Chrome profiles, Gemini Nano can generate text locally after setup. Cloud generation uses Firebase AI Logic with Gemini 3.5 Flash-Lite and asks for approval before sending.

Regular answers, summaries and deep analyses can include expandable citations. HybridNotes displays a citation only when the quoted passage occurs in the supplied note or included user history and the claim appears in the answer. Exact matching checks the quotation. Students can open the passage to judge whether it supports the claim.

The study planner groups weak questions within a note by concept. **Practise** starts a drill for that group. Local text requests reuse a Nano session within a note. Generating in a different note starts a separate conversation.

## Landing-page video

The landing page plays the bundled product demo by default. Set `VITE_DEMO_YOUTUBE_CHANNEL_URL` to show a separate channel link beside the player, even before the upload is published. To switch playback to YouTube, set `VITE_DEMO_YOUTUBE_ID` to the 11-character video ID from the published URL and rebuild. Leave embedding enabled for the upload. The page displays a local poster and loads the YouTube player only when a visitor chooses to play it.

## What works

- **Automatic and manual routing**: Auto mode considers task type, note length, Private mode, offline state, and the Firebase Remote Config threshold. You can also force **Gemini Nano** or **Gemini 3.5 Flash-Lite** from the model menu.
- **On-device desktop AI**: Uses Chrome's Prompt API (`LanguageModel`) for streaming Nano responses. Desktop users can opt in to the model download and manage persistent browser storage from the interface.
- **Cloud fallback**: Preferring Nano does not block the request if Nano is unavailable or fails; HybridNotes proposes a masked request to Flash-Lite. Review the outgoing prompt, included conversation and any image. Choose **Send to cloud** to continue or **Cancel** to stop.
- **Private and offline locks**: Private mode and the offline toggle prevent any cloud requests. Cloud-only tasks such as Deep Analyze and Translate are refused in those modes.
- **Identifier masking**: Locally masks email addresses, recognizable phone numbers, and numeric sequences of six or more digits before any cloud request (including conversation history). The result displays a per-response masking summary.
- **Long-note local processing**: Long Private or offline summaries and to-do extractions are split into 1,200-character chunks and processed via Map-Reduce one chunk at a time on-device.
- **Image OCR & Camera capture**: Uses Tesseract.js to extract printed text locally from uploaded images or live camera captures with an editable confirmation preview; OCR runs locally. When an original image is included in a cloud request, its pixels are shown in the confirmation dialog and sent as-is after approval.
- **Voice notes**: Transcribes speech directly into the current draft using browser speech recognition (note: browser speech recognition may rely on an online service provided by your browser vendor).
- **Interactive Quiz Me & Structured Parsing**: Validates and parses structured multiple-choice questions (with legacy fallback parsing), provides A–D answer controls, immediate grading, explanations, and stores quiz scores in local statistics.
- **Evidence-linked quizzes**: New quiz questions retain an exact supporting passage from the submitted notes, with a “View in my notes” evidence panel on the question and its review card.
- **Confidence-aware review**: Students mark answers as Sure, Unsure, or Guessing. Confident mistakes return sooner, while uncertain answers and lucky guesses remain in the review queue.
- **Spaced-Repetition Study Loop**: Incorrect quiz answers return as review cards the next day. Correct recall spaces the next review at 3, 7, and then 14 days; missed reviews reset to the next day. Schedule and progress are persisted alongside local notes.
- **Study planner and Teach it back**: The planner turns due cards and weak concepts into a timed exam session. Students can type or dictate an explanation, receive note-grounded feedback and follow-up questions, and save the attempt with the note.
- **Offline study packs**: A topic pack exports the note, questions, explanations, and review state as a local backup. The planner also checks browser storage persistence, cached app-shell readiness, and local Nano availability before travel.
- **Local history, migration, and backup**: Chats and messages persist in IndexedDB; legacy `localStorage` chats are automatically migrated on first run. Profile settings, guided tour state, and statistics remain in `localStorage`, complete with full JSON export and a clear-data action.
- **Context-aware conversations**: Requests include up to the latest eight messages from the active chat. On-device Nano history is dynamically trimmed against its reported input token quota; cloud context is identifier-masked before transmission.
- **Readable exports**: TXT, Markdown, and print/PDF exports include notes, AI responses, quiz answers and explanations, and due review cards.
- **Keyboard composer**: Press `Enter` to send a prompt or `Shift+Enter` to add a new line.
- **Routing telemetry opt-out**: Routing telemetry is strictly local and enabled by default. It can be inspected, disabled, or cleared from Profile settings.
- **Installable PWA**: Includes a web app manifest, icons, and a service worker cache for the app shell. Firebase Hosting deployment rewrites app routes to `index.html`.
- **Routing observability**: Displays the selected route, source, latency, privacy summary, and per-run reason. Stats estimate the UTF-8 byte size of note plus response text handled by on-device runs (excluding network overhead or model downloads).

## Nano response benchmark

The cold measurement includes creating a fresh text session and obtaining its first complete response. The warm measurement repeats the prompt in that session. Both exclude model download. The test profile below reported `unavailable` before generation.

| Device | Chrome | Completed pairs | Median cold | Median warm |
| --- | --- | ---: | ---: | ---: |
| Windows, Intel Core i5-1245U | 158.0.8127.38, clean headless profile | 0 | Unavailable | Unavailable |

To collect five measured pairs, open the local Vite development app on a Nano-ready Chrome profile and run the following in DevTools. Each pair starts with a new note ID. Record the CPU, Chrome version and medians alongside the sample count. A cold session here can still use a model already resident in memory.

```js
const { runAI } = await import("/src/ai.js");
const samples = [];
for (let i = 0; i < 5; i++) {
  const request = { noteId: crypto.randomUUID(), mode: "ONLY_ON_DEVICE",
    prompt: "In one short sentence, explain why cells need ATP." };
  const cold = await runAI(request);
  const warm = await runAI(request);
  samples.push({ cold: cold.ms, warm: warm.ms });
}
const median = key => samples.map(row => row[key]).sort((a, b) => a - b)[2];
console.table({ pairs: samples.length, coldMs: median("cold"), warmMs: median("warm") });
```

On pushes and pull requests, CI builds the production app, runs every Node unit suite including learning and chat synchronization, and runs the Chromium browser tests.

## System & Routing Architecture

### End-to-End Input, Storage & Study Flow

```mermaid
flowchart LR
    subgraph Input["1. Multimodal Input"]
        T[Typed Note / Prompt]
        I[Image / Camera] -->|Local Tesseract.js OCR| P[Editable Text Preview]
        V[Voice Dictation] -->|Browser Speech API| P
        P --> T
    end

    subgraph Storage["2. Local Persistence"]
        IDB[(IndexedDB: Chats & Messages)]
        LS[(localStorage: Settings, Stats & Telemetry)]
        MS[(Browser Storage: Resumable Model/OCR Assets)]
    end

    subgraph Engine["3. Hybrid AI & Context Engine"]
        CTX[Last 8 Messages]
        R[Routing Decision Engine]
        N[Chrome Built-in Gemini Nano]
        C[Firebase AI: Gemini 3.5 Flash-Lite]
    end

    subgraph Output["4. Active Learning & Export"]
        QM[Interactive Quiz Me]
        SL[Spaced-Repetition Study Loop]
        EX[JSON / MD / TXT / PDF Export]
    end

    T --> R
    IDB <-->|Trimmed / Masked Context| CTX
    CTX --> R
    R -->|On-Device| N
    R -->|Masked Cloud| C
    N & C --> IDB
    N & C --> QM
    QM -->|1d / 3d / 7d / 14d Schedule| SL
    SL <--> IDB
    IDB --> EX
    LS -.-> R
    MS -.-> N
    MS -.-> I
```

### Routing Decision Map

The routing engine evaluates the task intent, note length, privacy mode, connectivity state, and `on_device_max_chars` Remote Config threshold.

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
    M -- Yes --> N[Trim history to quota & stream from Gemini Nano]
    M -- No --> O[Review masked request before Flash-Lite]
    
    E --> P{Long summary/to-dos?}
    P -- Yes --> Q[1,200-char Map-Reduce in Nano]
    P -- No --> N
    
    G --> O
    L --> O
```

## Route behavior

| Mode | Behavior |
| --- | --- |
| `ONLY_ON_DEVICE` | Uses Nano only. Enforced in Private/offline mode or when Nano is manually selected. Fails gracefully if Nano is unavailable. |
| `PREFER_ON_DEVICE` | Uses Nano for short supported tasks, with a user-approved, identifier-masked cloud fallback if Nano is unavailable or generation fails. |
| `PREFER_IN_CLOUD` | Prefers Flash-Lite for longer supported tasks (with identifier masking applied). |
| `ONLY_IN_CLOUD` | Uses Flash-Lite for Deep Analyze or Translate (blocked in Private or offline modes). |

Thresholds are fetched from Firebase Remote Config with a default of `1,500` characters. Long summaries and to-do extractions use `1,200`-character Map-Reduce chunks exclusively in the strict on-device path.

## Privacy and limitations

- **Application-level privacy**: Privacy mode and offline routing are application-level restrictions, not a guarantee that underlying browser or OS network software has zero telemetry.
- **Best-effort redaction**: Client-side identifier masking is regex/pattern-based and can miss names, physical addresses, alphanumeric IDs, or non-standard formats. It is not a formal data-loss prevention (DLP) solution.
- **Local browser storage**: IndexedDB and `localStorage` are scoped to a single browser profile and origin. They are unencrypted at rest by HybridNotes, do not sync across devices, and will be wiped if browser site data is cleared.
- **Hardware & platform availability**: Gemini Nano availability depends on desktop browser support, hardware capabilities, model download status, and Chrome feature rollouts. Mobile devices currently fall back to cloud routing when online.
- **Offline scope**: The service worker caches the app shell, and local assets/models work offline once downloaded, but cloud-only tasks and initial asset downloads require internet access.
- **OCR & Speech caveats**: Tesseract.js OCR language data must be downloaded once before offline use; printed-text accuracy is high, while handwriting accuracy is limited. Voice dictation uses the browser's native Speech Recognition API, which may stream audio to browser-vendor servers.

## Project Structure

- `index.html` — Landing page, workspace UI, camera/OCR preview, guided demo, profile, and telemetry dialogs
- `src/ai.js` — Firebase setup, App Check, Remote Config, Nano Prompt API streaming, identifier masking, and cloud execution
- `src/chat-store.js` — IndexedDB chat/message persistence, legacy `localStorage` migration, and Nano input-quota history trimming
- `src/router.js` — Pure routing decision engine
- `src/main.js` — Chat state, intent detection, prompts, Quiz Me UI, Study Loop integration, exports, and statistics
- `src/study-loop.js` — Local spaced-repetition scheduling (`1d`, `3d`, `7d`, `14d`) and due-card selection
- `src/quiz.js` — Structured quiz schema, JSON validation, and legacy text fallback parser
- `src/vision.js` — Local OCR adapter contract for Tesseract.js
- `src/model-store.js` — Persistent browser storage and resumable local asset management
- `src/style.css` — Responsive PWA, modal, and Study Loop styling
- `public/sw.js` — Service worker for offline app-shell caching
- `public/manifest.webmanifest` and `public/icon.svg` — PWA metadata and vector icon
- `public/hybrid-routing.svg` — Static routing diagram asset
- `firebase.json` — Firebase Hosting rewrite and caching configuration
- `.env.example` — Required browser environment variables

## Local Setup & Testing

### Prerequisites

- Node.js and npm
- A Firebase project with **Firebase AI Logic** and **Remote Config** configured
- A reCAPTCHA Enterprise site key if **App Check** is enabled
- Desktop Chrome (with Prompt API / Gemini Nano enabled) when testing on-device AI

### Installation & Running

1. Install dependencies:
   ```bash
   npm install
   ```
2. Install the Playwright browser binary used by UI tests:
   ```bash
   npx playwright install chromium
   ```
3. Copy `.env.example` to `.env` and provide your Firebase values:
   ```env
   VITE_FIREBASE_API_KEY=your_firebase_api_key_here
   VITE_RECAPTCHA_SITE_KEY=your_recaptcha_site_key_here
   ```
4. Start the local development server:
   ```bash
   npm run dev
   ```
5. Run the automated test suite:
   ```bash
   npm test
   ```
   *The test command runs Node unit suites for routing, Study Loop scheduling, structured quiz validation, and the OCR adapter, followed by Playwright end-to-end UI checks for settings navigation, telemetry, and the mobile drawer.*
6. Build and preview the production bundle:
   ```bash
   npm run build
   npm run preview
   ```
7. Deploy to Firebase Hosting:
   ```bash
   firebase deploy --only hosting
   ```

> **Note:** Automated tests use mocks for Firebase services and on-device models. Before releasing, manually smoke-test Private/offline locks, short vs. long Map-Reduce notes, Deep Analyze, Translate, Image OCR, voice dictation, and JSON/PDF exports in a live browser.

## Firebase configuration

- Firebase web configuration is initialized in `src/ai.js`.
- `on_device_max_chars` is fetched from Firebase Remote Config and defaults to `1500`.
- App Check debug mode is enabled automatically only when running in Vite's development mode (`import.meta.env.DEV`).
- Cloud model: `gemini-3.5-flash-lite`.

## License

Licensed under the [Apache License 2.0](./license.md).
