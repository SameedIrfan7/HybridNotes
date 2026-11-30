import { CLOUD_LIMITS, reserveBrowserCloudRequest } from "./cloud-limits.js";
import { readEvidence, groundingInstruction } from "./evidence.js";
import { reviewCloudRequest } from "./cloud-review.js";
import { initializeApp } from "firebase/app";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
} from "firebase/app-check";
import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
} from "firebase/ai";
import {
  getRemoteConfig,
  fetchAndActivate,
  getNumber,
} from "firebase/remote-config";
import { QUIZ_RESPONSE_SCHEMA } from "./quiz.js";
import { trimHistoryToInputQuota } from "./chat-store.js";

export const ASSISTANT_SYSTEM_PROMPT =
  "Use a calm, plain, direct tone. Reply in plain sentences. No emoji. No closing offers. Use bullet points only for three or more parallel items. Use bold emphasis sparingly.";

const firebaseConfig = {
  apiKey: import.meta.env?.VITE_FIREBASE_API_KEY,
  authDomain: "hybrid-3dd4b.firebaseapp.com",
  projectId: "hybrid-3dd4b",
  storageBucket: "hybrid-3dd4b.firebasestorage.app",
  messagingSenderId: "355630928254",
  appId: "1:355630928254:web:d64700b472feaf69f8232f",
  measurementId: "G-S877EEDQ7J",
};

let app = null;
let remoteConfig = null;
let ai = null;

try {
  if (firebaseConfig.apiKey) {
    app = initializeApp(firebaseConfig);
    if (import.meta.env?.DEV) {
      self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
    }
    const recaptchaSiteKey = import.meta.env?.VITE_RECAPTCHA_SITE_KEY;
    if (recaptchaSiteKey) {
      initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
    }
    remoteConfig = getRemoteConfig(app);
    remoteConfig.defaultConfig = { on_device_max_chars: 1500 };
    remoteConfig.settings.minimumFetchIntervalMillis = import.meta.env?.DEV
      ? 60_000
      : 300_000;
    ai = getAI(app, { backend: new GoogleAIBackend() });
  }
} catch {
  // Keep app bootable even if Firebase env config is missing.
}

/**
 * Fetches the routing character threshold from Firebase Remote Config,
 * falling back to cached/default (1500) when offline.
 * @returns {Promise<number>}
 */
export async function getMaxOnDeviceChars() {
  const cacheKey = "hybridnotes_on_device_max_chars";
  const timestampKey = "hybridnotes_on_device_max_chars_updated";
  const readCached = () => {
    try {
      const cached = Number(localStorage.getItem(cacheKey));
      const timestamp = Number(localStorage.getItem(timestampKey));
      return cached > 0 && Number.isFinite(timestamp) ? cached : null;
    } catch {
      return null;
    }
  };
  const cached = readCached();
  if (!remoteConfig) return cached || 1500;
  try {
    if (navigator.onLine) {
      await fetchAndActivate(remoteConfig);
    }
    const value = getNumber(remoteConfig, "on_device_max_chars");
    if (value > 0) {
      try {
        localStorage.setItem(cacheKey, String(value));
        localStorage.setItem(timestampKey, String(Date.now()));
      } catch {}
      return value;
    }
    return cached || 1500;
  } catch {
    return cached || 1500;
  }
}

const CLOUD_MODEL = "gemini-3.5-flash-lite";

const models = ai
  ? {
      PREFER_ON_DEVICE: getGenerativeModel(ai, {
        mode: InferenceMode.PREFER_ON_DEVICE,
        inCloudParams: { model: CLOUD_MODEL, generationConfig: { maxOutputTokens: CLOUD_LIMITS.maxOutputTokens } },
      }),
      ONLY_IN_CLOUD: getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_IN_CLOUD,
        inCloudParams: { model: CLOUD_MODEL, generationConfig: { maxOutputTokens: CLOUD_LIMITS.maxOutputTokens } },
      }),
      ONLY_ON_DEVICE: getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_ON_DEVICE,
      }),
      PREFER_IN_CLOUD: getGenerativeModel(ai, {
        mode: InferenceMode.PREFER_IN_CLOUD,
        inCloudParams: { model: CLOUD_MODEL, generationConfig: { maxOutputTokens: CLOUD_LIMITS.maxOutputTokens } },
      }),
    }
  : {};

let deviceInitPromise = null;
let cachedNanoSession = null;

/**
 * Checks Chrome's built-in LanguageModel availability if present.
 * @returns {Promise<"available" | "downloading" | "downloadable" | "unavailable">}
 */
export function isMobileDevice() {
  try {
    if (navigator.userAgentData && typeof navigator.userAgentData.mobile === "boolean") {
      return navigator.userAgentData.mobile;
    }
    return /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent || "");
  } catch {
    return false;
  }
}

const NANO_MODEL_OPTS = {
  expectedOutputs: [{ type: "text", languages: ["en"] }],
};

export async function getOnDeviceStatus() {
  try {
    if (isMobileDevice()) {
      return "unavailable";
    }
    if (typeof LanguageModel === "undefined" || !LanguageModel.availability) {
      return "unavailable";
    }
    const status = await LanguageModel.availability(NANO_MODEL_OPTS);
    if (status && status !== "unavailable") return status;
    return await LanguageModel.availability();
  } catch {
    try {
      return await LanguageModel.availability();
    } catch {
      return "unavailable";
    }
  }
}

/**
 * Masks sensitive identifiers (emails, phone numbers, 6+ digit IDs) locally
 * before any cloud call and returns a human-readable privacy report.
 * @param {string} text
 * @returns {{ sanitizedText: string, maskedCount: number, summary: string }}
 */
export function sanitizeForCloud(text) {
  let emails = 0;
  let phones = 0;
  let ids = 0;

  let sanitizedText = text.replace(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    () => {
      emails += 1;
      return "[REDACTED_EMAIL]";
    }
  );
  sanitizedText = sanitizedText.replace(
    /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/g,
    () => {
      phones += 1;
      return "[REDACTED_PHONE]";
    }
  );
  sanitizedText = sanitizedText.replace(/\b\d{6,}\b/g, () => {
    ids += 1;
    return "[REDACTED_ID]";
  });

  const parts = [];
  if (emails) parts.push(`${emails} ${emails === 1 ? "email" : "emails"}`);
  if (phones) parts.push(`${phones} ${phones === 1 ? "phone" : "phones"}`);
  if (ids) parts.push(`${ids} ${ids === 1 ? "ID" : "IDs"}`);

  const maskedCount = emails + phones + ids;
  const summary = maskedCount ? `${parts.join(", ")} masked locally` : "";

  return { sanitizedText, maskedCount, summary };
}

/**
 * Ensures Chrome's on-device model is initialized before running an on-device request.
 * @param {(percent: number) => void} [onProgress]
 */
async function getBaseNanoSession(onProgress, allowDownload = false) {
  if (cachedNanoSession) return cachedNanoSession;
  if (typeof LanguageModel !== "undefined" && LanguageModel.create) {
    const status = await getOnDeviceStatus();
    const canStart =
      status === "available" ||
      (allowDownload && (status === "downloading" || status === "downloadable") && navigator.onLine);
    if (canStart) {
      cachedNanoSession = await LanguageModel.create({
        ...NANO_MODEL_OPTS,
        systemPrompt: ASSISTANT_SYSTEM_PROMPT,
        monitor(m) {
          if (typeof onProgress === "function" && status !== "available") {
            m.addEventListener("downloadprogress", (e) => {
              if (typeof e.loaded === "number" && e.loaded < 1) {
                onProgress(Math.round(e.loaded * 100));
              }
            });
          }
        },
      });
      return cachedNanoSession;
    }
  }
  return null;
}

export async function initOnDeviceModel(onProgress, { allowDownload = false } = {}) {
  if (!deviceInitPromise || allowDownload) {
    deviceInitPromise = getBaseNanoSession(onProgress, allowDownload).then((session) => {
      if (!session) deviceInitPromise = null;
      return session;
    }).catch((err) => {
      deviceInitPromise = null;
      cachedNanoSession = null;
      throw err;
    });
  }
  return deviceInitPromise;
}

function raceWithAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(new DOMException("Aborted", "AbortError"));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener("abort", onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener("abort", onAbort);
        reject(err);
      }
    );
  });
}

/**
 * Converts raw SDK/network errors into friendly messages without losing user text.
 * @param {unknown} err
 * @param {string} mode
 * @returns {string}
 */
export function formatAIError(err, mode) {
  if (err?.name === "CloudUsageLimitError") return err.message;
  console.error("[HybridNotes] AI request failed:", err);

  if (err?.name === "AbortError") {
    return "Generation cancelled. Your note is saved locally.";
  }

  const raw = String(err?.message || err || "");
  const msg = raw.toLowerCase();
  const code = raw.match(/\[(\d{3})/)?.[1] || "";

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "You're offline. Your note is saved locally. Use on-device mode, or try again when connected.";
  }
  if (code === "429" || /resource_exhausted|quota exceeded|rate limit/.test(msg)) {
    return "Cloud limit reached. Try again in a minute, or use on-device on desktop Chrome.";
  }
  if (code === "401" || code === "403" || /app.?check|permission_denied|api key not valid/.test(msg)) {
    return `Cloud request was rejected (${code || "auth"}). Check App Check, the API key restrictions, and allowed domains in Firebase.`;
  }
  if (code === "404" || /is not found|model.*not found/.test(msg)) {
    return "Cloud model or API not found (404). Check that Firebase AI Logic is enabled for this project.";
  }
  if (/failed to fetch|networkerror|network request failed/.test(msg)) {
    return "Couldn't reach the cloud service. Check your connection and any ad blocker.";
  }
  if (/timed out|timeout/.test(msg)) {
    return mode === "ONLY_ON_DEVICE"
      ? "On-device Gemini Nano timed out. Try a shorter note or retry."
      : "The cloud request timed out. Try again.";
  }
  if (mode === "ONLY_ON_DEVICE" || /languagemodel|on-device/.test(msg)) {
    return "On-device Gemini Nano failed. Details are in the browser console.";
  }
  return `Cloud request failed${code ? ` (code ${code})` : ""}. Details are in the browser console.`;
}

/**
 * Runs a prompt through Firebase AI Logic with optional AbortSignal support.
 * @param {{ prompt: string, history?: Array<{ role: string, text: string }>, mode?: keyof typeof models, onDownloadProgress?: (pct: number) => void, signal?: AbortSignal }} params
 * @returns {Promise<{ text: string, source: "on-device" | "cloud", ms: number }>}
 */
function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function createMultimodalNanoSession(initialPrompts) {
  if (typeof LanguageModel === "undefined" || !LanguageModel.create) {
    throw new Error("Chrome LanguageModel API is unavailable.");
  }
  return LanguageModel.create({
    expectedInputs: [{ type: "text", languages: ["en"] }, { type: "image" }],
    expectedOutputs: [{ type: "text", languages: ["en"] }],
    systemPrompt: ASSISTANT_SYSTEM_PROMPT,
    initialPrompts,
  });
}

let idleTextSession = null;
let sessionGeneration = 0;

async function runNativeOnDevice(
  prompt,
  image,
  history,
  signal,
  onDownloadProgress,
  onStatus,
  onStream,
  structuredOutput = null,
  noteId = null
) {
  if (typeof LanguageModel === "undefined" || !LanguageModel.create) {
    throw new Error("Chrome LanguageModel API is unavailable.");
  }
  onStatus?.("Thinking on-device… preparing Gemini Nano.");
  const owner = noteId || Symbol("isolated request");
  let session = idleTextSession?.owner === owner && !image ? idleTextSession.session : null;
  const fresh = !session;
  if (idleTextSession && idleTextSession.session !== session) idleTextSession.session.destroy?.();
  idleTextSession = null;
  const generation = ++sessionGeneration;
  if (!session && !image && cachedNanoSession) {
    session = cachedNanoSession;
    cachedNanoSession = null;
    deviceInitPromise = null;
  }
  if (!session) {
    const creation = image ? createMultimodalNanoSession([]) : LanguageModel.create(NANO_MODEL_OPTS);
    let expired = false;
    try {
      session = await withTimeout(creation.then((value) => {
        if (expired) value.destroy?.();
        return value;
      }), 45000, "Nano session creation timed out.");
    } catch (error) { expired = true; throw error; }
  }
  const context = fresh ? trimHistoryToInputQuota(history, prompt, session.inputQuota) : [];
  const text = context.length ? JSON.stringify(context) + "\n\n" + prompt : prompt;
  const nanoInput = image?.blob
    ? [{ role: "user", content: [{ type: "text", value: text }, { type: "image", value: image.blob }] }]
    : text;
  let succeeded = false;
  try {
    onStatus?.("Thinking on-device… generating a response.");
    const promptOptions = { signal };
    if (
      structuredOutput &&
      typeof LanguageModel !== "undefined" &&
      "responseConstraint" in session
    ) {
      promptOptions.responseConstraint = structuredOutput;
    }
    if (typeof session.promptStreaming === "function") {
      const stream = session.promptStreaming(nanoInput, promptOptions);
      let fullText = "";
      let idleTimer = null;

      const streamWithIdleWatchdog = new Promise((resolve, reject) => {
        const armIdleTimer = (ms) => {
          if (idleTimer) clearTimeout(idleTimer);
          idleTimer = setTimeout(() => {
            reject(new Error("On-device generation timed out before responding."));
          }, ms);
        };

        armIdleTimer(45_000);

        (async () => {
          try {
            for await (const chunk of stream) {
              if (signal?.aborted) {
                throw new DOMException("Aborted", "AbortError");
              }
              if (typeof chunk === "string" && chunk.length > 0) {
                armIdleTimer(30_000);
                if (fullText && chunk.startsWith(fullText)) {
                  fullText = chunk;
                } else {
                  fullText += chunk;
                }
                if (typeof onStream === "function") {
                  onStream(fullText);
                }
              }
            }
            resolve(fullText);
          } catch (err) {
            reject(err);
          } finally {
            if (idleTimer) clearTimeout(idleTimer);
          }
        })();
      });

      const output = await raceWithAbort(streamWithIdleWatchdog, signal);
      succeeded = true;
      return output;
    }

    const text = await withTimeout(
      raceWithAbort(session.prompt(nanoInput, promptOptions), signal),
      90_000,
      "On-device generation timed out."
    );
    succeeded = true;
    return text;
  } finally {
    if (succeeded && noteId && !image && generation === sessionGeneration) idleTextSession = { owner, session };
    else session.destroy?.();
  }
}

export async function runAI({
  noteId = null,
  prompt,
  history = [],
  image = null,
  mode = "PREFER_ON_DEVICE",
  onDownloadProgress,
  onStatus,
  onStream,
  signal,
  structuredOutput = null,
}) {
  const safePrompt = (prompt || "").trim() || (image ? "Summarize this study image and highlight key concepts." : "");
  if (!safePrompt && !image) {
    throw new Error("Please write or paste some study notes first.");
  }

  const start = performance.now();

  if (mode === "ONLY_ON_DEVICE" || mode === "PREFER_ON_DEVICE") {
    onStatus?.("Checking local Gemini Nano…");
    const nanoStatus = await getOnDeviceStatus();

    if (nanoStatus === "available") {
      try {
        const text = await runNativeOnDevice(
          safePrompt,
          image,
          history,
          signal,
          onDownloadProgress,
          onStatus,
          onStream,
          structuredOutput,
          noteId
        );
        return {
          text,
          source: "on-device",
          ms: Math.round(performance.now() - start),
          privacySummary: "",
          maskedCount: 0,
          sanitizedPrompt: "",
        };
      } catch (nativeErr) {
        if (nativeErr?.name === "AbortError") throw nativeErr;
        if (mode === "ONLY_ON_DEVICE") {
          throw new Error(formatAIError(nativeErr, mode));
        }
        onStatus?.("Local Nano unavailable — switching to Cloud Flash-Lite…");
      }
    } else if (mode === "ONLY_ON_DEVICE") {
      if (isMobileDevice()) {
        throw new Error(
          "On-device Gemini Nano isn't supported on mobile browsers yet. Switch the model selector to Auto or Flash-Lite to run in the cloud with identifiers masked."
        );
      }
      if (nanoStatus === "downloadable" || nanoStatus === "downloading") {
        throw new Error(
          "Gemini Nano isn't downloaded yet. Click 'Enable Offline AI' in the top bar to download it once (about 22 GB free disk space required)."
        );
      }
      throw new Error(
        "Gemini Nano isn't enabled on this Chrome profile (requires Chrome Desktop 139+, Prompt API flags or ~22 GB free disk & >4 GB VRAM). Switch to Auto or Flash-Lite to use cloud AI."
      );
    } else {
      onStatus?.(
        nanoStatus === "downloadable"
          ? "Offline AI not downloaded yet — using Cloud Flash-Lite…"
          : "Nano unavailable — switching to Cloud Flash-Lite…"
      );
    }
  } else {
    onStatus?.("Connecting to Cloud Gemini Flash-Lite…");
  }

  const cloudModel =
    mode === "PREFER_ON_DEVICE" ? models.ONLY_IN_CLOUD : models[mode] || models.ONLY_IN_CLOUD;
  const effectiveCloudModel =
    structuredOutput && ai
      ? getGenerativeModel(ai, {
          mode: InferenceMode.ONLY_IN_CLOUD,
          inCloudParams: {
            model: CLOUD_MODEL,
            generationConfig: {
              maxOutputTokens: CLOUD_LIMITS.maxOutputTokens,
              responseMimeType: "application/json",
              responseSchema: structuredOutput,
            },
          },
        })
      : cloudModel;

  try {
    onStatus?.("Thinking & compiling response on Cloud Flash-Lite…");
    const clean = sanitizeForCloud(safePrompt);
    const relevantHistory = history
      .filter((message) => message && ["user", "assistant"].includes(message.role) && message.text)
      .slice(-8)
      .map((message) => {
        const sanitized = sanitizeForCloud(message.text);
        return {
          role: message.role === "assistant" ? "model" : "user",
          text: sanitized.sanitizedText,
        };
      });
    const allSanitizedText = sanitizeForCloud(
      [...relevantHistory.map((message) => message.text), safePrompt].join("\n")
    );
    const sanitizedHistory = relevantHistory.map((message) => ({
      role: message.role,
      parts: [{ text: message.text }],
    }));
    while (sanitizedHistory[0]?.role === "model") sanitizedHistory.shift();
    const currentParts = [{ text: clean.sanitizedText }];
    if (image?.base64) {
      currentParts.push({
        inlineData: {
          data: image.base64,
          mimeType: image.mimeType || "image/png",
        },
      });
    }
    const contents = [
      ...sanitizedHistory,
      { role: "user", parts: currentParts },
    ];
    onStatus?.("Waiting for cloud review…");
    const reviewStart = performance.now();
    await reviewCloudRequest(contents, signal);
    const reviewMs = performance.now() - reviewStart;
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    if (idleTextSession?.owner === noteId) {
      idleTextSession.session.destroy?.();
      idleTextSession = null;
    }
    await reserveBrowserCloudRequest(contents.reduce((n, item) => n + item.parts.reduce((sum, part) => sum + (part.text?.length || 0), 0), 0));
    onStatus?.("Generating a response with Cloud Flash-Lite…");
    const result = await withTimeout(
      raceWithAbort(effectiveCloudModel.generateContent({ contents }), signal),
      30_000,
      "Cloud request timed out. Please check your connection and try again."
    );
    const response = result.response;
    const ms = Math.round(performance.now() - start - reviewMs);

    const source = response.inferenceSource === "ON_DEVICE" ? "on-device" : "cloud";
    return {
      text: response.text(),
      source,
      ms,
      privacySummary: source === "cloud" ? allSanitizedText.summary : "",
      maskedCount: source === "cloud" ? allSanitizedText.maskedCount : 0,
      sanitizedPrompt: source === "cloud" ? clean.sanitizedText : "",
    };
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new Error(formatAIError(err, mode));
  }
}

/**
 * Splits long notes into ~1200-char chunks and runs Map-Reduce strictly on-device.
 * @param {{ text: string, task: "summarize" | "todos", onProgress?: (step: string) => void, signal?: AbortSignal }} params
 * @returns {Promise<{ text: string, source: "on-device", ms: number, chunks: number }>}
 */
export async function runChunkedOnDevice({ text, task, history = [], onProgress, signal }) {
  const CHUNK_SIZE = 1200;
  const chunks = [];
  for (let i = 0; i < text.length; i += CHUNK_SIZE) {
    chunks.push(text.slice(i, i + CHUNK_SIZE));
  }

  const start = performance.now();
  const partials = [];
  const evidence = [];
  for (let i = 0; i < chunks.length; i += 1) {
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    if (typeof onProgress === "function") {
      onProgress(`Processing chunk ${i + 1}/${chunks.length} on-device...`);
    }
    const prompt =
      task === "todos"
        ? `Extract key study to-dos from this excerpt as concise bullets:\n\n${chunks[i]}`
        : `Summarize the key points from this excerpt in 2-3 concise bullets:\n\n${chunks[i]}`;
    const res = await runAI({
      prompt: task === "summarize" ? prompt + groundingInstruction : prompt,
      history, mode: "ONLY_ON_DEVICE", signal,
    });
    const part = task === "summarize" ? readEvidence(res.text, [chunks[i]]) : { text: res.text, evidence: [] };
    partials.push(part.text.trim());
    evidence.push(...part.evidence);
  }

  return {
    text: partials.join("\n\n"),
    evidence,
    source: "on-device",
    ms: Math.round(performance.now() - start),
    chunks: chunks.length,
  };
}