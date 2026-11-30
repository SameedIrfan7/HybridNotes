import { readEvidence, groundingInstruction } from "./evidence.js";
import { attachSources, sourceDetails, confidencePicker, recordConfidenceAnswer, openLearningHub } from "./learning.js";
import {
  runAI,
  initOnDeviceModel,
  getOnDeviceStatus,
  isMobileDevice,
  getMaxOnDeviceChars,
  runChunkedOnDevice,
  sanitizeForCloud,
  ASSISTANT_SYSTEM_PROMPT,
} from "./ai.js";
import { decideRoute } from "./router.js";
import {
  getDueStudyLoopItems,
  getStudyLoopItems,
  getStudyLoopSummary,
  getWeakSpotItems,
  recordReviewOutcome,
  scheduleMissedQuizItem,
} from "./study-loop.js";
import {
  QUIZ_RESPONSE_SCHEMA,
  parseQuizJson,
  parseLegacyQuizText,
} from "./quiz.js";
import { extractText } from "./vision.js";
import { getStorageInfo, requestPersistentStorage } from "./model-store.js";
import {
  BACKUP_SCHEMA,
  BACKUP_VERSION,
  countBackupItems,
  validateBackupPayload,
} from "./backup.js";
import {
  clearAll as clearStoredChats,
  createChat,
  deleteChat as deleteStoredChat,
  listChats,
  migrateLegacyChats,
  primeChatSignatures,
  saveChats,
  syncChats,
} from "./chat-store.js";

const NOTES_KEY = "hybridnotes_notes";
const STATS_KEY = "hybridnotes_stats";
const VIEW_KEY = "hybridnotes_active_view";
const ACTIVE_NOTE_KEY = "hybridnotes_active_note";
const TOUR_KEY = "hybridnotes_tour_done";
const PROFILE_KEY = "hybridnotes_profile";
const THEME_KEY = "hybridnotes_theme";
const BACKUP_TIMESTAMP_KEY = "hybridnotes_last_backup_at";
const themeToggleBtns = document.querySelectorAll(".theme-toggle");
const themeColorMeta = document.querySelector('meta[name="theme-color"]');

function applyTheme(theme) {
  const isLight = theme === "light";
  document.documentElement.dataset.theme = isLight ? "light" : "dark";
  themeColorMeta?.setAttribute("content", isLight ? "#f5f7fb" : "#070505");
  const label = `Switch to ${isLight ? "dark" : "light"} theme`;
  themeToggleBtns.forEach((button) => {
    button.setAttribute("aria-label", label);
    button.title = label;
  });
}

applyTheme(localStorage.getItem(THEME_KEY));
themeToggleBtns.forEach((button) => {
  button.addEventListener("click", () => {
    const nextTheme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    localStorage.setItem(THEME_KEY, nextTheme);
    applyTheme(nextTheme);
  });
});

const DEFAULT_PROFILE = {
  name: "Student",
  focus: "",
  defaultPrivate: false,
  routingTelemetry: true,
};
const DEFAULT_TITLE = "Untitled note";

const DEFAULT_STATS = {
  onDeviceCount: 0,
  cloudCount: 0,
  onDeviceTotalMs: 0,
  cloudTotalMs: 0,
  cloudCallsAvoided: 0,
  estimatedTextBytes: 0,
  totalMaskedCount: 0,
  onDeviceDurationsMs: [],
  cloudDurationsMs: [],
  recentRuns: [],
};

function createEmptyStats() {
  return {
    ...DEFAULT_STATS,
    onDeviceDurationsMs: [],
    cloudDurationsMs: [],
    recentRuns: [],
  };
}

const TASK_LABELS = {
  auto: "Auto",
  summarize: "Summarize",
  quiz: "Quiz Me",
  grammar: "Fix grammar",
  title: "Suggest title",
  todos: "Extract to-dos",
  "deep-analyze": "Deep Analyze",
  translate: "Translate",
};

const navHomeBtn = document.getElementById("nav-home-btn");
const brandHomeBtn = document.getElementById("brand-home-btn");
const navFeaturesBtn = document.getElementById("nav-features-btn");
const navPrivacyBtn = document.getElementById("nav-privacy-btn");
const navOssBtn = document.getElementById("nav-oss-btn");
const navWorkspaceBtn = document.getElementById("nav-workspace-btn");
const launchWorkspaceBtn = document.getElementById("launch-workspace-btn");
const footerLaunchBtn = document.getElementById("footer-launch-btn");
const footerPrivacyBtn = document.getElementById("footer-privacy-btn");
const homeView = document.getElementById("home-view");
const privacyView = document.getElementById("privacy-view");
const workspaceView = document.getElementById("workspace-view");
const workspaceMain = workspaceView.querySelector(".workspace");
const settingsView = document.getElementById("settings-view");
const settingsMenuBtn = document.getElementById("settings-menu-btn");
const settingsBackBtn = document.getElementById("settings-back-btn");
const settingsTabs = document.querySelectorAll(".settings-tab");
const settingsPanels = document.querySelectorAll(".settings-panel");
const simOfflineToggle = document.getElementById("sim-offline-toggle");
const mobileSimOfflineToggle = document.getElementById("mobile-sim-offline-toggle");
const nanoStatusPill = document.getElementById("nano-status-pill");
const profileNanoStatusPill = document.getElementById("profile-nano-status-pill");

const carouselTrack = document.getElementById("carousel-track");
const carouselPrev = document.getElementById("carousel-prev");
const carouselNext = document.getElementById("carousel-next");
const carouselDots = document.getElementById("carousel-dots");
const carouselToggle = document.getElementById("carousel-toggle");

const mobileMenuBtn = document.getElementById("mobile-menu-btn");
const closeDrawerBtn = document.getElementById("close-drawer-btn");
const drawerBackdrop = document.getElementById("drawer-backdrop");
const sidebar = document.getElementById("sidebar");
const sidebarHomeBtn = document.getElementById("sidebar-home-btn");

const offlineBanner = document.getElementById("offline-banner");
const noteListEl = document.getElementById("note-list");
const chatSearchInput = document.getElementById("chat-search-input");
const studyLoopBtn = document.getElementById("study-loop-btn");
const studyLoopCountEl = document.getElementById("study-loop-count");
const newNoteBtn = document.getElementById("new-note-btn");
const titleInput = document.getElementById("note-title");
const privateNoteLock = document.getElementById("private-note-lock");
const privateToggle = document.getElementById("private-toggle");
const contentInput = document.getElementById("note-content");
const actionBtns = document.querySelectorAll(".action-btn");
const translateLangEl = document.getElementById("translate-lang");
const taskMenuBtn = document.getElementById("task-menu-btn");
const taskPopover = document.getElementById("task-popover");
const addMenuBtn = document.getElementById("add-menu-btn");
const addPopover = document.getElementById("add-popover");
const selectedTaskChip = document.getElementById("selected-task-chip");
const modelMenuBtn = document.getElementById("model-menu-btn");
const modelPopover = document.getElementById("model-popover");
const selectedModelChip = document.getElementById("selected-model-chip");
const modelOptBtns = document.querySelectorAll(".model-opt");
const runAiBtn = document.getElementById("run-ai-btn");
const cancelAiBtn = document.getElementById("cancel-ai-btn");
const runTimerEl = document.getElementById("run-timer");
const imagePreviewDialog = document.getElementById("image-preview-dialog");
const imagePreviewImage = document.getElementById("image-preview-image");
const imagePreviewCloseBtn = document.getElementById("image-preview-close");

const resultsFeed = document.getElementById("results-feed");
const chatThreadEl = document.getElementById("chat-thread");

const resetStatsBtn = document.getElementById("reset-stats-btn");
const statsSummaryEl = document.getElementById("stats-summary");
const sidebarOnDevicePct = document.getElementById("sidebar-ondevice-pct");
const statOnDeviceMeta = document.getElementById("stat-ondevice-meta");
const statCloudMeta = document.getElementById("stat-cloud-meta");
const statOnDeviceBar = document.getElementById("stat-ondevice-bar");
const statCloudBar = document.getElementById("stat-cloud-bar");

const modalOnDevicePct = document.getElementById("modal-ondevice-pct");
const modalAvoided = document.getElementById("modal-avoided");
const modalKbSaved = document.getElementById("modal-kb-saved");
const modalThreshold = document.getElementById("modal-threshold");
const modalOnDeviceDetail = document.getElementById("modal-ondevice-detail");
const modalCloudDetail = document.getElementById("modal-cloud-detail");
const usageMetrics = document.getElementById("usage-metrics");
const usageDetails = document.getElementById("usage-details");
const usageRecentRuns = document.getElementById("usage-recent-runs");
const usageEmptyState = document.getElementById("usage-empty-state");
const usageRecentRunsBody = document.getElementById("usage-recent-runs-body");

const studyLoopModal = document.getElementById("study-loop-modal");
const closeStudyLoopBtn = document.getElementById("close-study-loop-btn");
const studyLoopSummaryEl = document.getElementById("study-loop-summary");
const studyLoopEmptyEl = document.getElementById("study-loop-empty");
const studyLoopCreateQuizBtn = document.getElementById("study-loop-create-quiz-btn");
const studyReviewCardEl = document.getElementById("study-review-card");
const studyReviewProgressEl = document.getElementById("study-review-progress");
const studyReviewNoteEl = document.getElementById("study-review-note");
const studyReviewQuestionEl = document.getElementById("study-review-question");
const studyReviewOptionsEl = document.getElementById("study-review-options");
const studyReviewFeedbackEl = document.getElementById("study-review-feedback");
const studyReviewNextBtn = document.getElementById("study-review-next-btn");

const demoModal = document.getElementById("demo-modal");
const demoStepBadge = document.getElementById("demo-step-badge");
const demoStepTitle = document.getElementById("demo-step-title");
const demoStepDesc = document.getElementById("demo-step-desc");
const demoStagePill = document.getElementById("demo-stage-pill");
const demoInputLabel = document.getElementById("demo-input-label");
const demoTypedText = document.getElementById("demo-typed-text");
const demoOutputBox = document.getElementById("demo-output-box");
const demoOutBadge = document.getElementById("demo-out-badge");
const demoOutStat = document.getElementById("demo-out-stat");
const demoOutText = document.getElementById("demo-out-text");
const demoDots = document.getElementById("demo-dots");
const demoPrevBtn = document.getElementById("demo-prev-btn");
const demoNextBtn = document.getElementById("demo-next-btn");
const demoSkipBtn = document.getElementById("demo-skip-btn");
const studyLoopDemoOptions = document.querySelectorAll(".study-loop-demo-option");
const studyLoopDemoFeedback = document.getElementById("study-loop-demo-feedback");
const studyLoopDemoResetBtn = document.getElementById("study-loop-demo-reset");
const studyLoopDemoStartBtn = document.getElementById("study-loop-demo-start-btn");

const profileBtn = document.getElementById("profile-btn");
const profileAvatarInitials = document.getElementById("profile-avatar-initials");
const settingsAvatarInitials = document.getElementById("settings-avatar-initials");
const profileNameInput = document.getElementById("profile-name-input");
const profileFocusInput = document.getElementById("profile-focus-input");
const profileDefaultPrivate = document.getElementById("profile-default-private");
const profileRoutingTelemetry = document.getElementById("profile-routing-telemetry");
const profileQuotaSummary = document.getElementById("profile-quota-summary");
const profileChatsCount = document.getElementById("profile-chats-count");
const profileQuotaBar = document.getElementById("profile-quota-bar");
const profileExportBtn = document.getElementById("profile-export-btn");
const profileImportBtn = document.getElementById("profile-import-btn");
const profileImportInput = document.getElementById("profile-import-input");
const profileTourBtn = document.getElementById("profile-tour-btn");
const profileClearBtn = document.getElementById("profile-clear-btn");
const lastBackupTimeEl = document.getElementById("last-backup-time");
const backupImportDialog = document.getElementById("backup-import-dialog");
const backupImportPreview = document.getElementById("backup-import-preview");
const backupImportError = document.getElementById("backup-import-error");
const backupImportModeNote = document.getElementById("backup-import-mode-note");
const backupImportActions = document.getElementById("backup-import-actions");
const backupImportCloseBtn = document.getElementById("backup-import-close-btn");
const backupImportMergeBtn = document.getElementById("backup-import-merge-btn");
const backupImportReplaceBtn = document.getElementById("backup-import-replace-btn");
const profileClearDialog = document.getElementById("profile-clear-dialog");
const profileClearExportBtn = document.getElementById("profile-clear-export-btn");
const profileClearCancelBtn = document.getElementById("profile-clear-cancel-btn");
const profileClearConfirmBtn = document.getElementById("profile-clear-confirm-btn");
const sidebarStatsBtn = document.getElementById("sidebar-stats-btn");
const sidebarProfileBtn = document.getElementById("sidebar-profile-btn");
const sidebarAvatarInitials = document.getElementById("sidebar-avatar-initials");
const sidebarProfileName = document.getElementById("sidebar-profile-name");

const nanoDownloadModal = document.getElementById("nano-download-modal");
const nanoDlClose = document.getElementById("nano-dl-close");
const nanoDlSkip = document.getElementById("nano-dl-skip");
const nanoDlConfirm = document.getElementById("nano-dl-confirm");
const nanoDlProgressWrap = document.getElementById("nano-dl-progress-wrap");
const nanoDlStatusText = document.getElementById("nano-dl-status-text");
const nanoDlPct = document.getElementById("nano-dl-pct");
const nanoDlBar = document.getElementById("nano-dl-bar");

const nanoHelpModal = document.getElementById("nano-help-modal");
const nanoHelpClose = document.getElementById("nano-help-close");
const nanoHelpOk = document.getElementById("nano-help-ok");
const nanoHelpAutoBtn = document.getElementById("nano-help-auto-btn");
const nanoHelpSub = document.getElementById("nano-help-sub");

let notes = [];
let activeId = null;
try {
  await requestPersistentStorage();
} catch (error) {
  console.warn("Could not request persistent browser storage:", error);
}
try {
  await migrateLegacyChats(NOTES_KEY);
} catch (error) {
  console.error("Could not migrate chats from localStorage:", error);
}
const storedChats = await listChats();
primeChatSignatures(storedChats);
notes = storedChats.map(migrateNote);
if (notes.length === 0) {
  const blankChat = createNote();
  notes = [blankChat];
  await createChat(blankChat);
}
const previousNoteId = sessionStorage.getItem(ACTIVE_NOTE_KEY);
activeId = notes.find((note) => note.id === previousNoteId)?.id || notes[0]?.id || null;
let stats = loadStats();
let profile = loadProfile();
let maxOnDeviceChars = 1500;
let selectedTask = "auto";
let selectedModel = "auto";
let activeAbortController = null;
let pendingAttachment = null;
let imagePreviewReturnFocus = null;
let previousImagePreviewOverflow = null;
let slideIndex = 0;
let carouselPaused = false;
let studyReviewQueue = [];
let studyReviewIndex = 0;
let chatSearchQuery = "";

function makeId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function initCarousel() {
  const slides = carouselTrack?.children?.length || 0;
  if (!slides || !carouselDots) return;

  carouselDots.innerHTML = "";
  for (let i = 0; i < slides; i += 1) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = `carousel-dot${i === 0 ? " active" : ""}`;
    dot.setAttribute("aria-label", `Feature ${i + 1}`);
    dot.addEventListener("click", () => goToSlide(i));
    carouselDots.appendChild(dot);
  }

  carouselPrev?.addEventListener("click", () => goToSlide(slideIndex - 1));
  carouselNext?.addEventListener("click", () => goToSlide(slideIndex + 1));
  carouselToggle?.addEventListener("click", () => {
    carouselPaused = !carouselPaused;
    carouselToggle.textContent = carouselPaused ? "Play" : "Pause";
  });

  setInterval(() => {
    if (!homeView.hidden && !carouselPaused) goToSlide(slideIndex + 1);
  }, 5000);
}

function goToSlide(idx) {
  const slides = carouselTrack?.children?.length || 0;
  if (!slides || !carouselDots) return;
  slideIndex = (idx + slides) % slides;
  carouselTrack.style.transform = `translateX(-${slideIndex * 100}%)`;
  Array.from(carouselDots.children).forEach((dot, i) => {
    dot.classList.toggle("active", i === slideIndex);
  });
}

function setDrawerOpen(open) {
  sidebar.classList.toggle("drawer-open", open);
  drawerBackdrop.hidden = !open;
  mobileMenuBtn.setAttribute("aria-expanded", String(open));
  settingsMenuBtn?.setAttribute("aria-expanded", String(open));
  if (window.matchMedia("(max-width: 820px)").matches) {
    closeDrawerBtn.setAttribute("aria-expanded", String(open));
    closeDrawerBtn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }
}

const MODEL_CHIP_LABELS = {
  auto: "Auto",
  nano: "Gemini Nano",
  "flash-lite": "Flash-Lite",
};

function formatSec(ms) {
  if (typeof ms !== "number" || Number.isNaN(ms)) return "—";
  return `${(ms / 1000).toFixed(1)}s`;
}

function setPopoverOpen(open) {
  taskPopover.hidden = !open;
  taskMenuBtn.setAttribute("aria-expanded", String(open));
  if (open) {
    if (modelPopover) setModelPopoverOpen(false);
    addPopover.hidden = true;
    addMenuBtn.setAttribute("aria-expanded", "false");
  }
}

function setAddPopoverOpen(open) {
  addPopover.hidden = !open;
  addMenuBtn.setAttribute("aria-expanded", String(open));
  if (open) {
    taskPopover.hidden = true;
    taskMenuBtn.setAttribute("aria-expanded", "false");
    if (modelPopover) {
      modelPopover.hidden = true;
      modelMenuBtn.setAttribute("aria-expanded", "false");
    }
  }
}

function setModelPopoverOpen(open) {
  if (!modelPopover || !modelMenuBtn) return;
  modelPopover.hidden = !open;
  modelMenuBtn.setAttribute("aria-expanded", String(open));
  if (open) {
    taskPopover.hidden = true;
    taskMenuBtn.setAttribute("aria-expanded", "false");
    addPopover.hidden = true;
    addMenuBtn.setAttribute("aria-expanded", "false");
  }
}

function selectModel(model) {
  selectedModel = model;
  modelOptBtns.forEach((btn) => {
    const active = btn.dataset.model === model;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-checked", String(active));
  });
  if (selectedModelChip) {
    const label = MODEL_CHIP_LABELS[model] || "Auto";
    selectedModelChip.textContent = label;
    modelMenuBtn.title = `Model: ${label}`;
    modelMenuBtn.setAttribute("aria-label", `Choose model (current: ${label})`);
  }
}

function syncViewLayout() {
  const isWorkspace = !workspaceView.hidden && !workspaceView.classList.contains("mobile-drawer-host");
  const isMobile = window.matchMedia("(max-width: 820px)").matches;
  if (!isWorkspace && isMobile && ( !homeView.hidden || (privacyView && !privacyView.hidden) )) {
    workspaceView.hidden = false;
    workspaceView.classList.add("mobile-drawer-host");
  } else if (homeView.hidden && (!privacyView || privacyView.hidden)) {
    workspaceView.classList.remove("mobile-drawer-host");
    workspaceView.hidden = false;
  } else {
    workspaceView.classList.remove("mobile-drawer-host");
    workspaceView.hidden = true;
  }
}

function showView(view, scrollTargetId = null) {
  localStorage.setItem(VIEW_KEY, view === "settings" ? "workspace" : view);
  const isHome = view === "home";
  if (!isHome) {
    landingDemoVideo.pause();
    demoFrame?.remove();
    demoFrame = undefined;
    if (useYouTubeDemo) landingDemoYouTubePlay.hidden = false;
  }
  const isPrivacy = view === "privacy";
  const isSettings = view === "settings";
  const isWorkspace = view === "workspace" || isSettings;
  const wasWorkspaceView = !workspaceView.hidden;

  if (wasWorkspaceView && view !== "workspace") {
    removeEmptyChat(activeId);
  }
  if (view === "workspace" && notes.length === 0) {
    const newChat = createNote();
    notes.push(newChat);
    activeId = newChat.id;
    saveNotes();
  }

  document.body.classList.toggle("workspace-active", isWorkspace);
  homeView.hidden = !isHome;
  if (privacyView) privacyView.hidden = !isPrivacy;
  workspaceView.classList.remove("mobile-drawer-host");
  workspaceView.hidden = !isWorkspace;
  workspaceMain.hidden = isSettings;
  settingsView.hidden = !isSettings;

  navHomeBtn.classList.toggle("active", isHome);
  navPrivacyBtn?.classList.toggle("active", isPrivacy);
  navWorkspaceBtn.classList.toggle("active", isWorkspace);
  navWorkspaceBtn.textContent = isWorkspace ? "Workspace" : "Open workspace";
  navHomeBtn.setAttribute("aria-selected", String(isHome));
  navPrivacyBtn?.setAttribute("aria-selected", String(isPrivacy));
  navWorkspaceBtn.setAttribute("aria-selected", String(isWorkspace));

  setDrawerOpen(false);
  setPopoverOpen(false);
  setModelPopoverOpen(false);
  if (!isWorkspace) syncViewLayout();

  if (scrollTargetId && isHome) {
    requestAnimationFrame(() => {
      document.getElementById(scrollTargetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

  if (isPrivacy) renderPrivacyTester();

  if (isSettings) {
    renderProfile();
    renderStats();
  }

  if (isWorkspace && !isSettings) {
    autoResizeEditor();
    scrollFeedToBottom();
  }
}

function isAppOffline() {
  return !navigator.onLine || simOfflineToggle.checked;
}

function autoResizeEditor() {
  contentInput.style.height = "auto";
  const maxHeight = Number.parseFloat(getComputedStyle(contentInput).maxHeight);
  contentInput.style.height = `${Math.min(contentInput.scrollHeight, maxHeight)}px`;
  syncComposerSendButton();
}

function syncComposerSendButton() {
  document.getElementById("try-sample-note").disabled = Boolean(pendingAttachment);
  runAiBtn.disabled =
    Boolean(activeAbortController) ||
    !(contentInput.value.trim() || (pendingAttachment && !pendingAttachment.displayOnly));
}

function scrollFeedToBottom() {
  if (!resultsFeed) return;
  resultsFeed.scrollTop = resultsFeed.scrollHeight;
}

function deriveTitle(content) {
  const candidate = String(content || "").replace(/\s+/g, " ").trim();
  return candidate ? candidate.slice(0, 40).trimEnd() : DEFAULT_TITLE;
}

function selectTask(task) {
  selectedTask = task;
  actionBtns.forEach((btn) => {
    const isSelected = btn.dataset.task === task;
    btn.classList.toggle("active", isSelected);
    btn.setAttribute("aria-checked", String(isSelected));
  });
  document.querySelectorAll(".quick-study-task").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.task === task));
  });
  updateSelectedChip();
}

function updateSelectedChip() {
  const base = TASK_LABELS[selectedTask] || "Summarize";
  const label =
    selectedTask === "translate"
      ? `Translate (${translateLangEl.value})`
      : base;
  selectedTaskChip.textContent = label;
  taskMenuBtn.title = `Task: ${label}`;
  taskMenuBtn.setAttribute("aria-label", `Choose task (current: ${label})`);
}

function createNote(initial = {}) {
  return {
    id: makeId(),
    title: initial.title || DEFAULT_TITLE,
    draft: initial.draft || "",
    isPrivate: Boolean(initial.isPrivate),
    autoTitled: initial.title ? false : true,
    messages: Array.isArray(initial.messages) ? initial.messages : [],
    updatedAt: Date.now(),
  };
}

function migrateNote(raw) {
  const messages = Array.isArray(raw.messages) ? [...raw.messages] : [];
  if (messages.length === 0 && typeof raw.content === "string" && raw.content.trim()) {
    messages.push({
      id: makeId(),
      role: "user",
      taskLabel: "Study Note",
      text: raw.content.trim(),
      createdAt: raw.updatedAt || Date.now(),
    });
  }
  const firstUserMessage = messages.find((message) => message.role === "user");
  const autoTitled =
    typeof raw.autoTitled === "boolean"
      ? raw.autoTitled
      : !raw.title || raw.title === DEFAULT_TITLE;
  return {
    id: raw.id || makeId(),
    title:
      autoTitled && firstUserMessage?.text
        ? deriveTitle(firstUserMessage.text)
        : raw.title || DEFAULT_TITLE,
    draft: typeof raw.draft === "string" ? raw.draft : "",
    isPrivate: Boolean(raw.isPrivate),
    autoTitled: autoTitled && !firstUserMessage?.text,
    messages,
    updatedAt: raw.updatedAt || Date.now(),
  };
}

let chatSaveTimer = null;
let chatSavePromise = null;
let chatSaveAgain = false;

async function flushChatSave() {
  if (chatSaveTimer !== null) {
    clearTimeout(chatSaveTimer);
    chatSaveTimer = null;
  }
  if (chatSavePromise) {
    chatSaveAgain = true;
    await chatSavePromise;
    if (chatSaveAgain) await flushChatSave();
    return;
  }

  chatSavePromise = (async () => {
    try {
      do {
        chatSaveAgain = false;
        const snapshot = notes.map((note) => ({
          ...note,
          messages: note.messages.map((message) => ({ ...message })),
        }));
        await syncChats(snapshot);
      } while (chatSaveAgain);
    } catch (error) {
      chatSaveAgain = false;
      console.error("Could not save chats to IndexedDB:", error);
    }
  })();
  try {
    await chatSavePromise;
  } finally {
    chatSavePromise = null;
    if (chatSaveAgain) await flushChatSave();
  }
}

function saveNotes(delay = 100) {
  chatSaveAgain = true;
  if (chatSaveTimer !== null) clearTimeout(chatSaveTimer);
  chatSaveTimer = setTimeout(() => {
    chatSaveTimer = null;
    void flushChatSave();
  }, delay);
  updateStudyLoopButton();
}

function loadStats() {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return normalizeStats(parsed);
      }
    }
  } catch {
    // Ignore malformed stats.
  }
  return createEmptyStats();
}

function normalizeStats(parsed = {}) {
  return {
    ...createEmptyStats(),
    ...parsed,
    onDeviceDurationsMs: Array.isArray(parsed.onDeviceDurationsMs)
      ? parsed.onDeviceDurationsMs.filter(Number.isFinite)
      : [],
    cloudDurationsMs: Array.isArray(parsed.cloudDurationsMs)
      ? parsed.cloudDurationsMs.filter(Number.isFinite)
      : [],
    recentRuns: Array.isArray(parsed.recentRuns)
      ? parsed.recentRuns.filter((run) => run && typeof run === "object").slice(-20)
      : [],
    estimatedTextBytes: Number.isFinite(parsed.estimatedTextBytes)
      ? parsed.estimatedTextBytes
      : Number.isFinite(parsed.bytesSaved)
        ? parsed.bytesSaved
        : 0,
  };
}

function saveStats() {
  localStorage.setItem(STATS_KEY, JSON.stringify(stats));
}

function recordStat(source, ms, estimatedTextBytes = 0, maskedCount = 0, run = {}) {
  if (!profile.routingTelemetry) return;
  const durationMs = Math.max(0, Math.round(ms));
  if (source === "on-device") {
    stats.onDeviceCount += 1;
    stats.onDeviceTotalMs += durationMs;
    stats.cloudCallsAvoided += 1;
    stats.estimatedTextBytes += estimatedTextBytes;
    stats.onDeviceDurationsMs.push(durationMs);
  } else {
    stats.cloudCount += 1;
    stats.cloudTotalMs += durationMs;
    stats.totalMaskedCount = (stats.totalMaskedCount || 0) + (maskedCount || 0);
    stats.cloudDurationsMs.push(durationMs);
  }
  stats.recentRuns = [
    ...(stats.recentRuns || []),
    {
      createdAt: Date.now(),
      task: run.task || "Task",
      route: source === "on-device" ? "On-device" : "Cloud",
      durationMs,
      reason: run.reason || "",
    },
  ].slice(-20);
  saveStats();
  renderStats();
}

function getMedian(samples) {
  if (!Array.isArray(samples) || samples.length === 0) return null;
  const sorted = samples.filter(Number.isFinite).sort((left, right) => left - right);
  if (sorted.length === 0) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

function formatRunTime(timestamp) {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function renderStats() {
  const telemetryEnabled = profile.routingTelemetry !== false;
  if (!telemetryEnabled) stats = createEmptyStats();
  const total = stats.onDeviceCount + stats.cloudCount;
  const onPct = total ? Math.round((stats.onDeviceCount / total) * 100) : 0;
  const cloudPct = total ? 100 - onPct : 0;
  const onMedian = getMedian(stats.onDeviceDurationsMs);
  const cloudMedian = getMedian(stats.cloudDurationsMs);
  const estimatedKb = (stats.estimatedTextBytes / 1024).toFixed(1);

  statsSummaryEl.textContent = !total ? "No runs yet" : `${onPct}% on-device · an estimated ${stats.cloudCallsAvoided} cloud calls avoided · ~${estimatedKb} KB text`;
  statsSummaryEl.title =
    "Estimated UTF-8 size of note and response text for on-device runs; not total network usage.";
  if (sidebarOnDevicePct) sidebarOnDevicePct.textContent = total ? `${onPct}%` : "No runs yet";
  statOnDeviceMeta.textContent = `${stats.onDeviceCount} local`;
  statCloudMeta.textContent = `${stats.cloudCount} cloud`;
  statOnDeviceBar.style.width = `${onPct}%`;
  statCloudBar.style.width = `${cloudPct}%`;
  usageMetrics.hidden = !telemetryEnabled;
  usageDetails.hidden = !telemetryEnabled;
  usageRecentRuns.hidden = !telemetryEnabled;
  usageEmptyState.hidden = telemetryEnabled;
  if (!telemetryEnabled) {
    usageEmptyState.textContent =
      "Routing telemetry is off. New runs are not recorded; turn it on in Profile to see usage here.";
  }

  document.querySelectorAll(".hn-route-bar").forEach((bar) => {
    const [onDeviceSegment, cloudSegment] = bar.children;
    if (onDeviceSegment && cloudSegment) {
      onDeviceSegment.style.width = `${onPct}%`;
      cloudSegment.style.width = `${cloudPct}%`;
    }
  });
  document.querySelectorAll(".hn-route-summary").forEach((summary) => {
    summary.textContent = total
      ? `${stats.onDeviceCount} on-device · ${stats.cloudCount} cloud runs`
      : "Run a task to see your route counts.";
  });

  modalOnDevicePct.textContent = `${onPct}%`;
  document.getElementById("usage-total-runs").textContent = String(total);
  document.getElementById("usage-ondevice-median").textContent =
    onMedian === null ? "—" : formatSec(onMedian);
  document.getElementById("usage-cloud-median").textContent =
    cloudMedian === null ? "—" : formatSec(cloudMedian);
  modalAvoided.textContent = String(stats.cloudCallsAvoided);
  modalKbSaved.textContent = `~${estimatedKb} KB`;
  modalThreshold.textContent = `${maxOnDeviceChars} chars`;
  modalOnDeviceDetail.textContent = `${stats.onDeviceCount} runs · ${onMedian !== null ? `${formatSec(onMedian)} median` : "—"}`;
  modalCloudDetail.textContent = `${stats.cloudCount} runs · ${cloudMedian !== null ? `${formatSec(cloudMedian)} median` : "—"}`;
  const modalMaskedEl = document.getElementById("modal-masked-total");
  const compareOnEl = document.getElementById("compare-ondevice-stats");
  const compareCloudEl = document.getElementById("compare-cloud-stats");
  const maskedTotal = stats.totalMaskedCount || 0;
  if (modalMaskedEl) {
    modalMaskedEl.textContent = `${maskedTotal} sensitive ${maskedTotal === 1 ? "detail" : "details"} masked`;
  }
  if (compareOnEl) {
    compareOnEl.textContent = `${stats.onDeviceCount} runs · ${onMedian !== null ? `${formatSec(onMedian)} median` : "—"}`;
  }
  if (compareCloudEl) {
    compareCloudEl.textContent = `${stats.cloudCount} runs · ${cloudMedian !== null ? `${formatSec(cloudMedian)} median` : "—"}`;
  }

  if (usageRecentRunsBody) {
    usageRecentRunsBody.replaceChildren();
    const recentRuns = [...(stats.recentRuns || [])].slice(-20).reverse();
    if (recentRuns.length === 0) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5;
      cell.textContent = "No runs recorded yet.";
      row.appendChild(cell);
      usageRecentRunsBody.appendChild(row);
    } else {
      for (const run of recentRuns) {
        const row = document.createElement("tr");
        for (const value of [
          formatRunTime(run.createdAt),
          run.task || "Task",
          run.route || "—",
          formatSec(run.durationMs),
          run.reason || "—",
        ]) {
          const cell = document.createElement("td");
          cell.textContent = value;
          row.appendChild(cell);
        }
        usageRecentRunsBody.appendChild(row);
      }
    }
  }
}

const DEVICE_CHIP_SVG =
  '<svg class="inline-logo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/></svg>';

let lastNanoStatus = "unavailable";

async function refreshNanoStatus() {
  const mobile = isMobileDevice();
  const status = await getOnDeviceStatus();
  lastNanoStatus = status;
  const pills = [nanoStatusPill, profileNanoStatusPill].filter(Boolean);
  for (const pill of pills) {
    pill.classList.remove("nano-ready", "nano-warn", "nano-clickable");
    if (status === "available") {
      pill.innerHTML = `${DEVICE_CHIP_SVG}<span>Offline AI ready</span>`;
      pill.classList.add("nano-ready");
    } else if (status === "downloading" && !mobile) {
      pill.innerHTML = `${DEVICE_CHIP_SVG}<span>Downloading Offline AI…</span>`;
      pill.classList.add("nano-warn", "nano-clickable");
    } else if (status === "downloadable" && !mobile) {
      pill.innerHTML = `${DEVICE_CHIP_SVG}<span>Enable Offline AI</span>`;
      pill.classList.add("nano-warn", "nano-clickable");
      pill.title = "Click to download the ~2–4 GB offline model once";
    } else {
      const statusText = mobile
        ? "Cloud ready · on-device AI unavailable"
        : "Cloud AI ready (PII masked) · On-device unavailable";
      pill.innerHTML = `${DEVICE_CHIP_SVG}<span>${statusText}</span>`;
      pill.classList.add("nano-warn", "nano-clickable");
      pill.title = "Click to see why on-device AI is unavailable here";
    }
  }

  const composerStatus = document.getElementById("composer-nano-status");
  composerStatus.classList.toggle("is-ready", status === "available");
  composerStatus.textContent = {
    available: "Offline AI ready",
    downloadable: "Offline AI setup required",
    downloading: "Downloading offline AI…",
  }[status] || "Offline AI unavailable on this device";

  const nanoOpt = document.querySelector('.model-opt[data-model="nano"] span');
  if (nanoOpt) {
    nanoOpt.textContent =
      status === "available" || status === "downloadable" || status === "downloading"
        ? "Gemini Nano (On-device)"
        : "Gemini Nano (Unavailable here)";
  }
}

function openNanoDownloadModal() {
  if (!nanoDownloadModal) return;
  if (lastNanoStatus === "unavailable") {
    setDrawerOpen(false);
    if (nanoHelpSub) {
      nanoHelpSub.textContent = isMobileDevice()
        ? "Chrome's built-in Gemini Nano currently runs only on Desktop Chrome, not on mobile browsers. Switch to Auto mode below to study right now using Cloud Flash-Lite (with identifiers masked)."
        : "Chrome's built-in Gemini Nano isn't active on this profile yet. Follow these steps to enable it, or switch to Auto mode to use Cloud Flash-Lite right away.";
    }
    nanoHelpModal?.showModal();
    return;
  }
  if (isMobileDevice()) return;
  if (lastNanoStatus !== "downloadable" && lastNanoStatus !== "downloading") return;
  setDrawerOpen(false);
  nanoDlConfirm.disabled = false;
  nanoDlConfirm.textContent = "Enable Offline AI (~2–4 GB)";
  nanoDlProgressWrap.hidden = lastNanoStatus !== "downloading";
  nanoDownloadModal.showModal();
}

nanoStatusPill?.addEventListener("click", openNanoDownloadModal);
document.getElementById("composer-nano-status").addEventListener("click", () => {
  if (lastNanoStatus === "available") void openOfflineReadiness();
  else openNanoDownloadModal();
});
profileNanoStatusPill?.addEventListener("click", openNanoDownloadModal);
nanoDlClose?.addEventListener("click", () => nanoDownloadModal?.close());
nanoHelpClose?.addEventListener("click", () => nanoHelpModal?.close());
document.querySelectorAll(".copy-flag-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(btn.dataset.copy || "");
      btn.textContent = "Copied!";
      setTimeout(() => {
        btn.textContent = "Copy";
      }, 1400);
    } catch {
      // Clipboard unavailable.
    }
  });
});
nanoHelpOk?.addEventListener("click", () => nanoHelpModal?.close());
nanoHelpAutoBtn?.addEventListener("click", () => {
  selectModel("auto");
  nanoHelpModal?.close();
});
nanoHelpModal?.addEventListener("click", (e) => {
  if (e.target === nanoHelpModal) nanoHelpModal.close();
});
nanoDlSkip?.addEventListener("click", () => nanoDownloadModal?.close());
nanoDownloadModal?.addEventListener("click", (e) => {
  if (e.target === nanoDownloadModal) nanoDownloadModal.close();
});

nanoDlConfirm?.addEventListener("click", async () => {
  if (!navigator.onLine) {
    nanoDlStatusText.textContent = "Connect to the internet before downloading Offline AI.";
    return;
  }
  nanoDlConfirm.disabled = true;
  nanoDlConfirm.textContent = "Preparing download…";
  nanoDlProgressWrap.hidden = false;
  nanoDlPct.textContent = "Preparing…";
  nanoDlBar.style.width = "0%";
  nanoDlStatusText.textContent = "Chrome is preparing Gemini Nano. This can take a few minutes before progress appears.";
  let progressSeen = false;
  const progressWatchdog = setTimeout(() => {
    if (!progressSeen) {
      nanoDlPct.textContent = "Preparing…";
      nanoDlStatusText.textContent = "Still preparing the model. Keep this tab open; Cloud Flash remains available while Nano is unavailable.";
    }
  }, 2500);
  try {
    await initOnDeviceModel(
      (pct) => {
        progressSeen = true;
        nanoDlConfirm.textContent = `Downloading… ${pct}%`;
        nanoDlPct.textContent = `${pct}%`;
        nanoDlBar.style.width = `${pct}%`;
      },
      { allowDownload: true }
    );
    nanoDlPct.textContent = "100%";
    nanoDlBar.style.width = "100%";
    nanoDlStatusText.textContent = "Gemini Nano ready for offline use!";
    await refreshNanoStatus();
    setTimeout(() => nanoDownloadModal?.close(), 800);
  } catch (err) {
    clearTimeout(progressWatchdog);
    nanoDlStatusText.textContent = err?.message || "Download failed or cancelled.";
    nanoDlConfirm.disabled = false;
    nanoDlConfirm.textContent = "Retry Download";
    await refreshNanoStatus();
  } finally {
    clearTimeout(progressWatchdog);
  }
});

function getActiveNote() {
  return notes.find((n) => n.id === activeId) || null;
}

function removeEmptyChat(chatId) {
  if (!chatId) return false;
  const chat = notes.find((note) => note.id === chatId);
  if (!chat || chat.messages.length !== 0 || chat.draft?.trim()) return false;

  notes = notes.filter((note) => note.id !== chatId);
  if (activeId === chatId) activeId = notes[0]?.id || null;
  void deleteStoredChat(chatId).catch((error) => {
    console.error("Could not delete empty chat from IndexedDB:", error);
  });
  saveNotes();
  return true;
}

// --- Delete note, retry, and screen-reader announcements (start) ---
const TRASH_SVG =
  '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M4 6h12M8 6V4.5A1.5 1.5 0 019.5 3h1A1.5 1.5 0 0112 4.5V6m-6.5 0l.7 9.2a1.5 1.5 0 001.5 1.3h4.6a1.5 1.5 0 001.5-1.3L14.5 6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

let liveRegionEl = null;

function announce(message) {
  if (!liveRegionEl) {
    liveRegionEl = document.createElement("div");
    liveRegionEl.className = "sr-only";
    liveRegionEl.setAttribute("role", "status");
    liveRegionEl.setAttribute("aria-live", "polite");
    document.body.appendChild(liveRegionEl);
  }
  liveRegionEl.textContent = "";
  window.setTimeout(() => {
    liveRegionEl.textContent = message;
  }, 50);
}

let deleteChatDialog = null;
let deleteChatTarget = null;
let deleteChatReturnFocus = null;

function ensureDeleteChatDialog() {
  if (deleteChatDialog) return deleteChatDialog;
  const dialog = document.createElement("dialog");
  dialog.className = "settings-dialog";
  dialog.setAttribute("aria-labelledby", "delete-chat-title");
  dialog.innerHTML = `
    <form method="dialog" class="settings-dialog-content">
      <h2 id="delete-chat-title">Delete this note?</h2>
      <p id="delete-chat-text"></p>
      <div class="settings-dialog-actions">
        <button type="submit" value="cancel" id="delete-chat-cancel" class="data-button data-button-secondary">Cancel</button>
        <button type="submit" value="delete" id="delete-chat-confirm" class="data-button data-button-danger">Delete note</button>
      </div>
    </form>`;
  dialog.addEventListener("close", () => {
    const chatId = deleteChatTarget;
    const confirmed = dialog.returnValue === "delete";
    deleteChatTarget = null;
    if (confirmed && chatId) {
      void deleteChatById(chatId);
    } else if (deleteChatReturnFocus?.isConnected) {
      deleteChatReturnFocus.focus();
    }
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  document.body.appendChild(dialog);
  deleteChatDialog = dialog;
  return dialog;
}

function requestDeleteChat(chatId, returnFocusEl = null) {
  const chat = notes.find((note) => note.id === chatId);
  if (!chat) return;
  if (activeAbortController && chatId === activeId) {
    window.alert("An answer is still being generated in this chat. Stop it first, then delete the chat.");
    return;
  }
  const dialog = ensureDeleteChatDialog();
  const count = chat.messages.length;
  const cards = chat.messages.reduce(
    (sum, message) => sum + (Array.isArray(message.quizItems) ? message.quizItems.length : 0),
    0
  );
  const cardNote = cards
    ? ` Its ${cards} Study Loop review ${cards === 1 ? "card" : "cards"} will be removed too.`
    : "";
  dialog.querySelector("#delete-chat-text").textContent =
    `"${chat.title.trim() || DEFAULT_TITLE}" and its ${count} ${count === 1 ? "message" : "messages"} ` +
    `will be removed from this device.${cardNote} This can't be undone.`;
  deleteChatTarget = chatId;
  deleteChatReturnFocus = returnFocusEl;
  dialog.returnValue = "";
  dialog.showModal();
  dialog.querySelector("#delete-chat-cancel").focus();
}

async function deleteChatById(chatId) {
  const index = notes.findIndex((note) => note.id === chatId);
  if (index === -1) return;
  const wasActive = activeId === chatId;
  notes.splice(index, 1);
  if (notes.length === 0) notes.push(createNote({ isPrivate: profile.defaultPrivate }));
  if (wasActive || !notes.some((note) => note.id === activeId)) activeId = notes[0].id;
  renderAll();
  announce("Note deleted.");
  await flushChatSave();
}

function makeRetryButton(label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "pill-btn btn-ghost";
  button.textContent = label;
  button.disabled = Boolean(activeAbortController);
  button.addEventListener("click", onClick);
  return button;
}

function restoreDisplayAttachment(attachment) {
  if (!attachment?.dataUrl) return;
  pendingAttachment = {
    name: attachment.name || "image",
    dataUrl: attachment.dataUrl,
    displayOnly: true,
  };
  if (attachmentThumbEl) attachmentThumbEl.src = attachment.dataUrl;
  if (attachmentNameEl) attachmentNameEl.textContent = pendingAttachment.name;
  if (attachmentPreviewEl) attachmentPreviewEl.hidden = false;
  if (attachmentPreviewOpenBtn) attachmentPreviewOpenBtn.hidden = false;
}

// Re-runs the last prompt. With forceCloud it uses Gemini Flash-Lite for this one run only.
async function retryMessage(assistantMessageId, { forceCloud = false } = {}) {
  const chat = getActiveNote();
  if (!chat || activeAbortController) return;
  const assistantIndex = chat.messages.findIndex((message) => message.id === assistantMessageId);
  if (assistantIndex < 1 || assistantIndex !== chat.messages.length - 1) return;
  const userIndex = assistantIndex - 1;
  const userMessage = chat.messages[userIndex];
  if (userMessage.role !== "user") return;
  if (forceCloud && (chat.isPrivate || isAppOffline())) {
    window.alert("Private or offline chats can't use the cloud.");
    return;
  }

  chat.messages.splice(userIndex, 2);
  contentInput.value = userMessage.text || "";
  selectTask(userMessage.taskKey || "auto");
  restoreDisplayAttachment(userMessage.attachment);
  const previousModel = selectedModel;
  if (forceCloud) selectModel("flash-lite");
  saveNotes();
  renderThread();
  try {
    await handleRun();
  } finally {
    if (forceCloud) selectModel(previousModel);
  }
}
// --- Delete note, retry, and screen-reader announcements (end) ---

function renderSidebar() {
  noteListEl.innerHTML = "";
  const q = chatSearchQuery.trim().toLowerCase();
  const visibleNotes = q
    ? notes.filter((n) => {
        const inTitle = (n.title || "").toLowerCase().includes(q);
        const inMsgs = (n.messages || []).some((m) => (m.text || "").toLowerCase().includes(q));
        return inTitle || inMsgs;
      })
    : notes;

  if (visibleNotes.length === 0) {
    const emptyLi = document.createElement("li");
    emptyLi.className = "note-empty-search";
    emptyLi.textContent = "No matching notes found.";
    noteListEl.appendChild(emptyLi);
    return;
  }

  for (const note of visibleNotes) {
    const li = document.createElement("li");
    li.className = `note-row${note.id === activeId ? " active" : ""}`;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `note-item${note.id === activeId ? " active" : ""}`;
    btn.style.setProperty("--stagger-i", String(Math.min(noteListEl.children.length, 10)));
    btn.setAttribute("role", "option");
    btn.setAttribute("aria-selected", String(note.id === activeId));
    btn.addEventListener("click", () => {
      const previousId = activeId;
      activeId = note.id;
      if (previousId !== note.id) removeEmptyChat(previousId);
      if (!homeView.hidden) showView("workspace");
      else setDrawerOpen(false);
      renderAll();
    });

    const titleSpan = document.createElement("span");
    titleSpan.className = "note-item-title";
    titleSpan.textContent = note.title.trim() || DEFAULT_TITLE;
    btn.appendChild(titleSpan);

    if (note.isPrivate) {
      const lock = document.createElement("span");
      lock.className = "note-lock";
      lock.textContent = "Private";
      btn.appendChild(lock);
    }

    li.appendChild(btn);

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "note-delete-btn";
    deleteBtn.title = "Delete note";
    deleteBtn.setAttribute("aria-label", `Delete note: ${note.title.trim() || DEFAULT_TITLE}`);
    deleteBtn.innerHTML = TRASH_SVG;
    deleteBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      requestDeleteChat(note.id, deleteBtn);
    });
    li.appendChild(deleteBtn);
    noteListEl.appendChild(li);
  }
}

const COPY_SVG =
  '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="7" y="7" width="9" height="9" rx="2"/><path d="M5 13H4a1.5 1.5 0 01-1.5-1.5v-7A1.5 1.5 0 014 3h7a1.5 1.5 0 011.5 1.5V6" stroke-linecap="round"/></svg>';
const CHECK_SVG =
  '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4.5 10.5l3.5 3.5 7.5-8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const EDIT_SVG =
  '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M13.5 3.5l3 3L6.5 16.5H3.5v-3L13.5 3.5z" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function makeCopyBtn(getText) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "msg-action-icon";
  btn.setAttribute("aria-label", "Copy message");
  btn.title = "Copy";
  btn.innerHTML = COPY_SVG;
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(getText());
      btn.innerHTML = CHECK_SVG;
      btn.classList.add("copied");
      setTimeout(() => {
        btn.innerHTML = COPY_SVG;
        btn.classList.remove("copied");
      }, 1500);
    } catch {
      // Clipboard unavailable.
    }
  });
  return btn;
}

function getLocalImageSource(attachment) {
  const source = attachment?.dataUrl || attachment?.thumbnail || "";
  return /^data:image\//i.test(source) ? source : "";
}

function openImagePreview(trigger, source, altText) {
  if (!imagePreviewDialog || !imagePreviewImage || !source) return;

  imagePreviewReturnFocus = trigger;
  imagePreviewImage.src = source;
  imagePreviewImage.alt = altText || "Image preview";

  if (!imagePreviewDialog.open) {
    previousImagePreviewOverflow = {
      document: document.documentElement.style.overflow,
      body: document.body.style.overflow,
    };
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    imagePreviewDialog.showModal();
  }
  imagePreviewCloseBtn.focus();
}

imagePreviewCloseBtn?.addEventListener("click", () => imagePreviewDialog.close());
imagePreviewDialog?.addEventListener("click", (event) => {
  if (event.target === imagePreviewDialog) imagePreviewDialog.close();
});
imagePreviewDialog?.addEventListener("keydown", (event) => {
  if (event.key !== "Tab") return;
  const focusable = imagePreviewDialog.querySelectorAll(
    'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  );
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (!first) {
    event.preventDefault();
    return;
  }
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
imagePreviewDialog?.addEventListener("close", () => {
  const returnFocus = imagePreviewReturnFocus;
  const source = imagePreviewImage.getAttribute("src");
  imagePreviewReturnFocus = null;
  if (previousImagePreviewOverflow) {
    document.documentElement.style.overflow = previousImagePreviewOverflow.document;
    document.body.style.overflow = previousImagePreviewOverflow.body;
    previousImagePreviewOverflow = null;
  }
  if (returnFocus?.isConnected) returnFocus.focus();

  const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 160;
  window.setTimeout(() => {
    if (!imagePreviewDialog.open && imagePreviewImage.getAttribute("src") === source) {
      imagePreviewImage.removeAttribute("src");
      imagePreviewImage.alt = "";
    }
  }, delay);
});

const quizPositions = new WeakMap();

function renderThread({ focusQuiz = null } = {}) {
  const chat = getActiveNote();
  chatThreadEl.innerHTML = "";
  resultsFeed.classList.toggle("is-empty", !chat?.messages.length);
  document.getElementById("try-sample-note").hidden = Boolean(chat?.messages.length);
  if (!chat || chat.messages.length === 0) {
    const empty = document.createElement("div");
    empty.className = "chat-empty";
    const heading = document.createElement("h3");
    heading.textContent = "What are you studying?";
    const intro = document.createElement("p");
    intro.textContent = "Paste your notes or add a file to get started.";
    const demo = document.createElement("button");
    demo.type = "button";
    demo.className = "pill-btn btn-ghost chat-empty-btn";
    demo.textContent = "Watch quick demo";
    demo.addEventListener("click", () => openDemoModal(0));
    empty.append(heading, intro, demo);
    chatThreadEl.appendChild(empty);
    return;
  }

  for (const msg of chat.messages) {
    if (msg.role === "user") {
      const bubble = document.createElement("article");
      bubble.className = "chat-msg-user";

      const meta = document.createElement("div");
      meta.className = "chat-msg-meta";
      const tag = document.createElement("span");
      tag.className = "chat-task-tag";
      tag.textContent = msg.taskLabel || "Prompt";
      const chars = document.createElement("span");
      chars.className = "mono";
      chars.textContent = `${msg.text.length} chars`;
      meta.append(tag, chars);

      const lineCount = msg.text.split(/\r?\n/).length;
      const isLong = msg.text.length > 260 || lineCount > 5;

      const textEl = document.createElement("div");
      textEl.className = `chat-msg-text${isLong ? " is-collapsed" : ""}`;
      textEl.textContent = msg.text;

      bubble.append(meta);
      const imageSource = getLocalImageSource(msg.attachment);
      if (imageSource) {
        const previewButton = document.createElement("button");
        previewButton.type = "button";
        previewButton.className = "image-preview-trigger message-image-trigger";
        const imageLabel = msg.attachment.name
          ? `Open image: ${msg.attachment.name}`
          : "Open image";
        previewButton.setAttribute("aria-label", imageLabel);
        previewButton.title = imageLabel;

        const imgEl = document.createElement("img");
        imgEl.className = "msg-attachment-img";
        imgEl.src = imageSource;
        imgEl.alt = "";
        previewButton.appendChild(imgEl);
        previewButton.addEventListener("click", () => {
          openImagePreview(previewButton, imageSource, msg.attachment.name || "Attached study image");
        });
        bubble.appendChild(previewButton);
      }
      bubble.append(textEl);

      if (isLong) {
        const expandBtn = document.createElement("button");
        expandBtn.type = "button";
        expandBtn.className = "msg-expand-btn";
        expandBtn.setAttribute("aria-expanded", "false");
        expandBtn.innerHTML =
          '<span>Show full</span><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 7.5l5 5 5-5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        expandBtn.addEventListener("click", () => {
          const collapsed = textEl.classList.toggle("is-collapsed");
          expandBtn.setAttribute("aria-expanded", String(!collapsed));
          expandBtn.querySelector("span").textContent = collapsed ? "Show full" : "Show less";
        });
        bubble.appendChild(expandBtn);
      }

      const userActions = document.createElement("div");
      userActions.className = "msg-hover-actions";
      userActions.appendChild(makeCopyBtn(() => msg.text));

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "msg-action-icon";
      editBtn.setAttribute("aria-label", "Edit and reuse prompt");
      editBtn.title = "Edit in composer";
      editBtn.innerHTML = EDIT_SVG;
      editBtn.addEventListener("click", () => {
        contentInput.value = msg.text;
        chat.draft = msg.text;
        autoResizeEditor();
        saveNotes();
        contentInput.focus();
      });
      userActions.appendChild(editBtn);
      bubble.appendChild(userActions);

      chatThreadEl.appendChild(bubble);
    } else {
      const card = document.createElement("article");
      card.className = "result-card chat-msg-ai";

      const hasRouteDetails = Boolean((msg.reason && !msg.hideReason) || msg.privacySummary || msg.accuracyNote);
      const metadata = document.createElement(hasRouteDetails ? "details" : "div");
      metadata.className = "response-routing";
      const routeLine = document.createElement(hasRouteDetails ? "summary" : "div");
      routeLine.className = "response-route-line";
      const routeLabel = document.createElement("span");
      routeLabel.textContent = msg.badgeText || "On-device";
      routeLine.appendChild(routeLabel);
      if (msg.latencyText) {
        const latency = document.createElement("span");
        latency.className = "response-latency mono";
        latency.textContent = msg.latencyText;
        routeLine.appendChild(latency);
      }
      metadata.appendChild(routeLine);

      if (hasRouteDetails) {
        for (const detail of [
          !msg.hideReason && msg.reason,
          msg.privacySummary,
          msg.accuracyNote && "On-device models can be less accurate than cloud models.",
        ]) {
          if (!detail) continue;
          const line = document.createElement("p");
          line.textContent = detail;
          metadata.appendChild(line);
        }
      }

      if (Array.isArray(msg.quizItems) && msg.quizItems.length > 0) {
        const quizList = document.createElement("div");
        quizList.className = "quiz-list";

        const items = msg.quizItems;
        const answeredCount = items.filter((item) => typeof item.selectedIndex === "number").length;
        const correctCount = items.filter((item) => typeof item.selectedIndex === "number" && item.selectedIndex === item.answerIndex).length;
        const reviewCount = items.filter((item) => item.review).length;
        const firstUnanswered = items.findIndex((item) => typeof item.selectedIndex !== "number");
        const position = quizPositions.get(msg) ?? (firstUnanswered < 0 ? items.length : firstUnanswered);
        const item = items[position];
        const showQuestion = (index) => {
          quizPositions.set(msg, index);
          renderThread({ focusQuiz: msg });
        };

        const progress = document.createElement("p");
        progress.className = "quiz-score-bar mono";
        progress.textContent = item
          ? `Question ${position + 1} of ${items.length} · ${answeredCount} answered`
          : `Quiz complete · ${correctCount} / ${items.length} correct`;
        quizList.appendChild(progress);

        if (item) {
          const qCard = document.createElement("div");
          qCard.className = "quiz-card";

          const question = document.createElement("h3");
          question.className = "quiz-q";
          question.textContent = item.q;
          qCard.appendChild(question);

          const confidence = confidencePicker(item, () => saveNotes());
          if (typeof item.selectedIndex !== "number") qCard.appendChild(confidence);
          const options = document.createElement("div");
          options.className = "quiz-options";
          const answered = typeof item.selectedIndex === "number";
          item.options.forEach((answer, index) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "quiz-opt-btn";
            button.textContent = `${String.fromCharCode(65 + index)}. ${answer}`;
            button.disabled = answered;
            if (answered && index === item.answerIndex) button.classList.add("is-correct");
            if (answered && index === item.selectedIndex && index !== item.answerIndex) {
              button.classList.add("is-wrong");
            }
            button.addEventListener("click", () => {
              if (!item.confidence) {
                confidence.focus();
                return;
              }
              recordConfidenceAnswer(item, index);
              saveNotes();
              showQuestion(position);
            });
            options.appendChild(button);
          });
          qCard.appendChild(options);

          if (answered) {
            const correct = item.selectedIndex === item.answerIndex;
            const feedback = document.createElement("p");
            feedback.className = `quiz-feedback ${correct ? "correct" : "wrong"}`;
            feedback.setAttribute("role", "status");
            feedback.textContent = item.explanation || `Correct answer: ${item.options[item.answerIndex]}.`;
            qCard.appendChild(feedback);
            qCard.appendChild(sourceDetails(item));
            if (!correct && item.review) {
              const review = document.createElement("p");
              review.className = "quiz-review-date";
              review.textContent = `Study Loop review · ${formatReviewDate(item.review.dueAt)}`;
              qCard.appendChild(review);
            }
          }
          quizList.appendChild(qCard);
        } else {
          progress.textContent += ` · ${reviewCount} added to Study Loop`;
        }

        const navigation = document.createElement("div");
        navigation.className = "quiz-navigation";
        const previous = document.createElement("button");
        previous.type = "button";
        previous.className = "pill-btn btn-ghost";
        previous.textContent = item ? "Previous question" : "Review answers";
        previous.disabled = position === 0;
        previous.addEventListener("click", () => showQuestion(item ? position - 1 : 0));
        navigation.appendChild(previous);
        if (item) {
          const next = document.createElement("button");
          next.type = "button";
          next.className = "pill-btn btn-primary";
          next.textContent = position === items.length - 1 ? "See results" : "Next question";
          next.disabled = typeof item.selectedIndex !== "number";
          next.addEventListener("click", () => showQuestion(position + 1));
          navigation.appendChild(next);
        }
        quizList.appendChild(navigation);
        if (focusQuiz === msg) {
          const feedback = quizList.querySelector(".quiz-feedback");
          const focusTarget = feedback || quizList.querySelector(".quiz-q") || progress;
          focusTarget.tabIndex = -1;
          requestAnimationFrame(() => {
            if (feedback) navigation.scrollIntoView({ block: "nearest" });
            focusTarget.focus({ preventScroll: Boolean(feedback) });
          });
        }

        card.append(quizList, metadata);
      } else {
        const body = document.createElement("div");
        const isThinking = msg.badgeText === "Running...";
        body.className = `result-body${isThinking ? " is-thinking" : ""}`;
        if (isThinking) {
          body.innerHTML = `<span class="thinking-row"><span class="typing-wave" aria-hidden="true"><i></i><i></i><i></i></span><span>${escapeHtml(msg.text || "Thinking…")}</span></span>`;
        } else {
          body.innerHTML = renderMarkdownSafe(msg.text || "");
        }
        card.append(body);
        for (const evidence of msg.evidence || []) {
          const citation = sourceDetails(evidence);
          citation.querySelector("summary").textContent = "View passage for: " + evidence.claim;
          card.append(citation);
        }
        card.append(metadata);
        if (msg.badgeClass === "badge-cloud" && msg.sanitizedPrompt) {
          const proofWrap = document.createElement("div");
          proofWrap.className = "privacy-proof-wrap";

          const proofBtn = document.createElement("button");
          proofBtn.type = "button";
          proofBtn.className = "privacy-proof-pill";
          proofBtn.setAttribute("aria-expanded", "false");
          proofBtn.textContent = msg.privacySummary
            ? `Privacy Proof · ${msg.privacySummary}`
            : "Privacy Proof · View cloud payload";

          const proofBox = document.createElement("pre");
          proofBox.className = "privacy-proof-box mono";
          proofBox.hidden = true;
          proofBox.textContent = msg.sanitizedPrompt;

          proofBtn.addEventListener("click", () => {
            const nextHidden = !proofBox.hidden;
            proofBox.hidden = nextHidden;
            proofBtn.setAttribute("aria-expanded", String(!nextHidden));
          });

          proofWrap.append(proofBtn, proofBox);
          card.appendChild(proofWrap);
        }

        if (msg.badgeText === "Error" && /gemini nano|on-device/i.test(msg.text || "")) {
          const errActions = document.createElement("div");
          errActions.className = "error-action-row";

          const guideBtn = document.createElement("button");
          guideBtn.type = "button";
          guideBtn.className = "pill-btn btn-ghost";
          guideBtn.textContent = "How to Enable";
          guideBtn.addEventListener("click", () => openNanoDownloadModal());

          const autoSwitchBtn = document.createElement("button");
          autoSwitchBtn.type = "button";
          autoSwitchBtn.className = "pill-btn btn-primary";
          autoSwitchBtn.textContent = "Switch to Auto (Cloud)";
          autoSwitchBtn.addEventListener("click", () => {
            const activeChat = getActiveNote();
            if (activeChat?.isPrivate) {
              activeChat.isPrivate = false;
              if (privateToggle) privateToggle.checked = false;
              saveNotes();
              renderAll();
            }
            selectModel("auto");
            contentInput.focus();
          });

          errActions.append(guideBtn, autoSwitchBtn);
          card.appendChild(errActions);
        }
      }
      const isLatestMessage = msg.id === chat.messages[chat.messages.length - 1]?.id;
      const canRetryCloud = !chat.isPrivate && !isAppOffline();
      if (isLatestMessage && (msg.badgeText === "Error" || msg.badgeText === "Cancelled")) {
        let retryRow = card.querySelector(".error-action-row");
        if (!retryRow) {
          retryRow = document.createElement("div");
          retryRow.className = "error-action-row";
          card.appendChild(retryRow);
        }
        retryRow.appendChild(makeRetryButton("Retry", () => retryMessage(msg.id)));
        if (canRetryCloud) {
          retryRow.appendChild(
            makeRetryButton("Retry with cloud", () => retryMessage(msg.id, { forceCloud: true }))
          );
        }
      }
      if (msg.badgeText !== "Running..." && msg.text) {
        const aiActions = document.createElement("div");
        aiActions.className = "msg-hover-actions";
        aiActions.appendChild(makeCopyBtn(() => msg.text));
        if (isLatestMessage && canRetryCloud && msg.badgeText === "Gemini Nano" && !msg.quizItems?.length) {
          aiActions.appendChild(
            makeRetryButton("Retry with cloud", () => retryMessage(msg.id, { forceCloud: true }))
          );
        }
        card.appendChild(aiActions);
      }

      chatThreadEl.appendChild(card);
    }
  }

  if (!focusQuiz) requestAnimationFrame(scrollFeedToBottom);
}

function renderEditor() {
  const note = getActiveNote();
  if (!note) return;
  sessionStorage.setItem(ACTIVE_NOTE_KEY, note.id);
  titleInput.value = note.title;
  if (privateNoteLock) privateNoteLock.hidden = !note.isPrivate;
  contentInput.value = note.draft || "";
  privateToggle.checked = note.isPrivate;
  autoResizeEditor();
  renderThread();
}

function renderAll() {
  renderSidebar();
  renderEditor();
  renderStats();
  updateStudyLoopButton();
}

function formatReviewDate(timestamp) {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
  }).format(new Date(timestamp));
}

function updateStudyLoopButton() {
  if (!studyLoopBtn || !studyLoopCountEl) return;
  const summary = getStudyLoopSummary(notes);
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const nextReview = new Date(summary.nextDueAt);
  const nextLabel = nextReview.toDateString() === tomorrow.toDateString()
    ? "Next tomorrow"
    : summary.upcoming && `Next ${formatReviewDate(summary.nextDueAt)}`;
  studyLoopCountEl.textContent = summary.due
    ? `${summary.due} due`
    : summary.upcoming
      ? nextLabel
      : "No reviews yet";
  const reviewAction = document.getElementById("composer-review-btn");
  reviewAction.hidden = !summary.due;
  reviewAction.textContent = `Review ${summary.due} ${summary.due === 1 ? "card" : "cards"}`;
  studyLoopBtn.setAttribute(
    "aria-label",
    summary.due
      ? `Study Loop, ${summary.due} reviews due`
      : summary.upcoming
        ? `Study Loop, ${summary.upcoming} upcoming reviews`
        : "Study Loop, no reviews scheduled"
  );
}

function updateStudyLoopSummary() {
  const summary = getStudyLoopSummary(notes);
  if (summary.due) {
    studyLoopSummaryEl.textContent =
      `${summary.due} due now · ${summary.upcoming} coming up · ` +
      `${summary.completedReviews} reviews finished`;
  } else if (summary.upcoming) {
    studyLoopSummaryEl.textContent =
      `All caught up. ${summary.upcoming} coming up; next review ${formatReviewDate(summary.nextDueAt)}.`;
  } else {
    studyLoopSummaryEl.textContent = "Miss a quiz answer to add it here for review tomorrow.";
  }
}

function renderStudyReviewCard() {
  const entry = studyReviewQueue[studyReviewIndex];
  if (!entry) {
    studyReviewCardEl.hidden = true;
    studyLoopEmptyEl.hidden = false;
    const summary = getStudyLoopSummary(notes);
    studyLoopCreateQuizBtn.hidden = summary.due > 0 || summary.upcoming > 0;
    studyLoopEmptyEl.textContent = summary.upcoming
      ? `Review complete. Your next card is due ${formatReviewDate(summary.nextDueAt)}.`
      : summary.completedReviews
        ? "Review complete. You are all caught up."
        : "No review cards yet. Create a Quiz Me set and miss an answer to start.";
    studyReviewProgressEl.textContent = "";
    updateStudyLoopSummary();
    return;
  }

  studyLoopCreateQuizBtn.hidden = true;
  studyLoopEmptyEl.hidden = true;
  studyReviewCardEl.hidden = false;
  studyReviewProgressEl.textContent =
    `Card ${studyReviewIndex + 1} of ${studyReviewQueue.length}`;
  studyReviewNoteEl.textContent = entry.noteTitle;
  studyReviewQuestionEl.textContent = entry.item.q;
  studyReviewOptionsEl.replaceChildren();
  studyReviewCardEl.querySelector(".source-evidence")?.remove();
  studyReviewFeedbackEl.hidden = true;
  studyReviewFeedbackEl.className = "quiz-feedback";
  studyReviewNextBtn.hidden = true;

  entry.item.options.forEach((option, optionIndex) => {
    const optionBtn = document.createElement("button");
    optionBtn.type = "button";
    optionBtn.className = "quiz-opt-btn";
    optionBtn.textContent = `${String.fromCharCode(65 + optionIndex)}. ${String(option)}`;
    optionBtn.addEventListener("click", () => answerStudyReview(entry, optionIndex));
    studyReviewOptionsEl.appendChild(optionBtn);
  });
}

function answerStudyReview(entry, selectedIndex) {
  if (studyReviewNextBtn.hidden === false) return;

  const remembered = selectedIndex === entry.item.answerIndex;
  entry.item.lastAttempt = { correct: remembered, at: Date.now() };
  const review = recordReviewOutcome(entry.item, remembered);
  Array.from(studyReviewOptionsEl.children).forEach((button, optionIndex) => {
    button.disabled = true;
    if (optionIndex === entry.item.answerIndex) button.classList.add("is-correct");
    else if (optionIndex === selectedIndex) button.classList.add("is-wrong");
  });

  studyReviewFeedbackEl.className = `quiz-feedback ${remembered ? "correct" : "wrong"}`;
  studyReviewFeedbackEl.textContent = remembered
    ? `Correct. Next review: ${formatReviewDate(review.dueAt)}. ${entry.item.explanation || ""}`
    : `Not quite. This card is scheduled again for ${formatReviewDate(review.dueAt)}. ${entry.item.explanation || ""}`;
  studyReviewFeedbackEl.hidden = false;
  studyReviewCardEl.appendChild(sourceDetails(entry.item));
  studyReviewNextBtn.textContent =
    studyReviewIndex === studyReviewQueue.length - 1 ? "Finish review" : "Next card";
  studyReviewNextBtn.hidden = false;

  saveNotes();
  renderStudyLoopSummary();
  renderThread();
}

function renderStudyLoopSummary() {
  updateStudyLoopSummary();
  updateStudyLoopButton();
}

function refreshStudyLoopToolbar() {
  const weakBtn = document.getElementById("study-loop-weak-btn");
  const exportAnkiLoopBtn = document.getElementById("study-loop-export-anki-btn");
  const weakItems = getWeakSpotItems(notes);
  const allItems = getStudyLoopItems(notes);
  if (weakBtn) {
    weakBtn.hidden = weakItems.length === 0;
    weakBtn.textContent = `Weak-Spot Drill (${weakItems.length}) · Offline`;
  }
  if (exportAnkiLoopBtn) {
    exportAnkiLoopBtn.hidden = allItems.length === 0;
  }
}

function openStudyLoop({ weakSpotOnly = false } = {}) {
  setDrawerOpen(false);
  studyReviewQueue = weakSpotOnly ? getWeakSpotItems(notes) : getDueStudyLoopItems(notes);
  studyReviewIndex = 0;
  updateStudyLoopSummary();
  refreshStudyLoopToolbar();
  if (studyReviewQueue.length) {
    renderStudyReviewCard();
  } else {
    studyReviewCardEl.hidden = true;
    studyLoopEmptyEl.hidden = false;
    const summary = getStudyLoopSummary(notes);
    const weakItems = getWeakSpotItems(notes);
    studyLoopCreateQuizBtn.hidden = summary.upcoming > 0;
    studyLoopEmptyEl.textContent = summary.upcoming
      ? `You're all caught up. Your next review is ${formatReviewDate(summary.nextDueAt)}.${weakItems.length ? " Use Weak-Spot Drill above to practice missed cards offline anytime." : ""}`
      : "No review cards yet. Create a Quiz Me set, then miss an answer to start.";
    studyReviewProgressEl.textContent = "";
  }
  if (!studyLoopModal.open) studyLoopModal.showModal();
}

function startQuizInWorkspace() {
  if (studyLoopModal?.open) studyLoopModal.close();
  showView("workspace");
  selectTask("quiz");
  if (!demoModal?.open) contentInput.focus();
}

function resetStudyLoopDemo() {
  studyLoopDemoOptions.forEach((option) => {
    option.disabled = false;
    option.classList.remove("is-correct", "is-wrong");
  });
  studyLoopDemoFeedback.hidden = true;
  studyLoopDemoFeedback.textContent = "";
  studyLoopDemoFeedback.className = "quiz-feedback study-loop-demo-feedback";
  studyLoopDemoResetBtn.hidden = true;
}

studyLoopDemoOptions.forEach((option) => {
  option.addEventListener("click", () => {
    const remembered = option.dataset.correct === "true";
    studyLoopDemoOptions.forEach((choice) => {
      choice.disabled = true;
      if (choice.dataset.correct === "true") choice.classList.add("is-correct");
      else if (choice === option) choice.classList.add("is-wrong");
    });
    studyLoopDemoFeedback.className =
      `quiz-feedback study-loop-demo-feedback ${remembered ? "correct" : "wrong"}`;
    studyLoopDemoFeedback.textContent = remembered
      ? "That's right. Next review: 3 days; later it spaces out to 7, then 14 days."
      : "Not quite. This question would return tomorrow. The answer is the mitochondrion.";
    studyLoopDemoFeedback.hidden = false;
    studyLoopDemoResetBtn.hidden = false;
  });
});

studyLoopDemoResetBtn?.addEventListener("click", resetStudyLoopDemo);
studyLoopDemoStartBtn?.addEventListener("click", startQuizInWorkspace);
studyLoopBtn?.addEventListener("click", openStudyLoop);
closeStudyLoopBtn?.addEventListener("click", () => studyLoopModal.close());
studyLoopCreateQuizBtn?.addEventListener("click", startQuizInWorkspace);
studyReviewNextBtn?.addEventListener("click", () => {
  studyReviewIndex += 1;
  renderStudyReviewCard();
});
studyLoopModal?.addEventListener("click", (event) => {
  if (event.target === studyLoopModal) studyLoopModal.close();
});

function updateOfflineBanner() {
  offlineBanner.hidden = !isAppOffline();
}

const offlineReadinessModal = document.getElementById("offline-readiness-modal");
const offlineReadinessOpen = document.getElementById("offline-readiness-open");
const offlineReadinessClose = document.getElementById("offline-readiness-close");

async function openOfflineReadiness() {
  const modal = offlineReadinessModal;
  if (!modal) return;
  modal.showModal();
  const status = await getOnDeviceStatus();
  document.getElementById("offline-nano-status").textContent =
    status === "available" ? "Ready" : status === "downloadable" ? "Downloadable" : status;
  await requestPersistentStorage();
  const refreshed = await getStorageInfo();
  const fmt = (bytes) => bytes ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : "0 MB";
  document.getElementById("offline-storage-summary").textContent =
    `${fmt(refreshed.usage)} used · ${fmt(refreshed.quota)} quota · ${refreshed.persisted ? "persistent" : "not persistent"}`;
  document.getElementById("offline-readiness-summary").textContent =
    isAppOffline()
      ? "You are offline. Only locally ready components and cached app features are available."
      : "Review what can continue offline after setup.";
}
offlineReadinessOpen?.addEventListener("click", openOfflineReadiness);
offlineReadinessClose?.addEventListener("click", () => offlineReadinessModal?.close());

const HYBRIDNOTES_SELF_CONTEXT =
  "You are the assistant inside HybridNotes, a private-by-default hybrid AI study notes PWA. HybridNotes routes supported tasks and Private/Offline notes to on-device Chrome Gemini Nano when available, and routes longer or deep tasks to Cloud Gemini 3.5 Flash-Lite after masking common identifiers locally. Chats and messages are stored locally in IndexedDB; stats and profiles are stored in localStorage.";

function inferAutoIntent(text) {
  const t = text.trim().toLowerCase();
  if (/\b(quiz me|test me|mcq|flashcards?|practice questions?)\b/.test(t)) return "quiz";
  if (/\b(fix grammar|proofread|spell\s*check)\b/.test(t)) return "grammar";
  if (/\b(extract to-?dos?|action items?|checklist)\b/.test(t)) return "todos";
  if (/\b(suggest title|give.*title)\b/.test(t)) return "title";
  if (/^(summarize|tl;?dr|summary)\b/.test(t)) return "summarize";
  return "chat";
}

function getChatHistory(chat) {
  if (!chat || !Array.isArray(chat.messages) || chat.messages.length === 0) return [];
  return chat.messages
    .filter(
      (message) =>
        message.text &&
        ["user", "assistant"].includes(message.role) &&
        !["Running...", "Error", "Blocked"].includes(message.badgeText)
    )
    .slice(-8)
    .map(({ role, text }) => ({ role, text }));
}

function buildPrompt(task, text) {
  const mentionsApp = /hybrid\s*notes|this app|this tool|how do you work/i.test(text);
  const appPrefix = mentionsApp ? `${HYBRIDNOTES_SELF_CONTEXT}\n\n` : "";
  const stylePrefix = `${ASSISTANT_SYSTEM_PROMPT}\n\n`;

  const effectiveTask = task === "auto" ? inferAutoIntent(text) : task;

  if (effectiveTask === "chat") {
    return `${appPrefix}${stylePrefix}You are a helpful, concise study and coding assistant. Answer the user's message, question, doubt, or code explanation directly and clearly (use short bullet points or code blocks when helpful):\n\n${text}`;
  }

  switch (effectiveTask) {
    case "summarize":
      return `${appPrefix}${stylePrefix}Summarize these study notes clearly in 3-4 bullet points:\n\n${text}`;
    case "quiz": {
      return `${stylePrefix}For each question include sourceQuote containing an exact supporting passage copied from the material and concept containing a short topic name. Create 3-4 multiple-choice quiz questions based ONLY on the study material below. Return exactly this JSON shape with no markdown or extra text: {"questions":[{"question":"Question text?","options":["Option A","Option B","Option C","Option D"],"answerIndex":0,"explanation":"Short 1-sentence explanation.","sourceQuote":"Exact supporting passage","concept":"Topic name"}]}\n\nMaterial:\n${text}`;
    }
    case "grammar":
      return `${stylePrefix}Fix grammar and spelling in these study notes while keeping the meaning:\n\n${text}`;
    case "title":
      return `${stylePrefix}Suggest one concise, clear title (max 8 words) for these study notes:\n\n${text}`;
    case "todos":
      return `${stylePrefix}Extract actionable study to-dos or review items from these notes as a short bullet list:\n\n${text}`;
    case "deep-analyze":
      return `${stylePrefix}Provide a deep study analysis of these notes: key concepts, potential exam questions, and gaps to review:\n\n${text}`;
    case "translate":
      return `${stylePrefix}Translate these study notes accurately into ${translateLangEl.value}. Do not add a greeting or sign-off:\n\n${text}`;
    default:
      return text;
  }
}

let runTimerInterval = null;

function startRunTimer(aiMsg) {
  stopRunTimer();
  const startedAt = performance.now();
  if (runTimerEl) {
    runTimerEl.hidden = false;
    runTimerEl.textContent = "0.0s";
  }
  runTimerInterval = setInterval(() => {
    const secs = ((performance.now() - startedAt) / 1000).toFixed(1);
    if (runTimerEl) runTimerEl.textContent = `${secs}s`;
    if (aiMsg) {
      aiMsg.latencyText = `${secs}s…`;
      const latencyNodes = chatThreadEl.querySelectorAll(".response-latency");
      const lastLatency = latencyNodes[latencyNodes.length - 1];
      if (lastLatency) lastLatency.textContent = `${secs}s…`;
    }
  }, 100);
}

function stopRunTimer() {
  if (runTimerInterval) {
    clearInterval(runTimerInterval);
    runTimerInterval = null;
  }
  if (runTimerEl) {
    runTimerEl.hidden = true;
    runTimerEl.textContent = "0.0s";
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatInlineMd(escapedLine) {
  return escapedLine
    .replace(/`([^`]+)`/g, '<code class="md-inline-code">$1</code>')
    .replace(/\$([^\s$](?:[^$\n]{0,30}[^\s$])?)\$/g, '<code class="md-inline-code">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}

function renderMarkdownSafe(raw) {
  if (!raw) return "";
  const parts = String(raw).split(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g);
  let html = "";

  for (let i = 0; i < parts.length; i += 3) {
    const textPart = parts[i] || "";
    const lines = textPart.split(/\r?\n/);
    let inList = false;

    for (const line of lines) {
      const trimmed = line.trim();
      const bulletMatch = trimmed.match(/^(?:\*|-)\s+(.*)$/);
      const headingMatch = trimmed.match(/^#{1,3}\s+(.*)$/);

      if (bulletMatch) {
        if (!inList) {
          html += '<ul class="md-list">';
          inList = true;
        }
        html += `<li>${formatInlineMd(escapeHtml(bulletMatch[1]))}</li>`;
      } else {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        if (headingMatch) {
          html += `<h4 class="md-heading">${formatInlineMd(escapeHtml(headingMatch[1]))}</h4>`;
        } else if (trimmed === "") {
          html += '<div class="md-spacer"></div>';
        } else {
          html += `<p class="md-p">${formatInlineMd(escapeHtml(line))}</p>`;
        }
      }
    }
    if (inList) html += "</ul>";

    if (i + 2 < parts.length) {
      const codeBody = escapeHtml((parts[i + 2] || "").replace(/\n$/, ""));
      html += `<pre class="md-code-block"><code>${codeBody}</code></pre>`;
    }
  }
  return html;
}

function parseQuizItems(rawText) {
  const structured = parseQuizJson(rawText);
  if (structured) {
    return structured.map((item) => ({
      q: item.question,
      options: item.options,
      answerIndex: item.answerIndex,
      explanation: item.explanation,
      sourceQuote: item.sourceQuote,
      concept: item.concept,
    }));
  }
  return parseLegacyQuizText(rawText);
}

function setRunning(running, aiMsg = null) {
  runAiBtn.hidden = running;
  syncComposerSendButton();
  taskMenuBtn.disabled = running;
  if (modelMenuBtn) modelMenuBtn.disabled = running;
  cancelAiBtn.hidden = !running;
  if (running) {
    startRunTimer(aiMsg);
  } else {
    stopRunTimer();
  }
}

async function handleRun() {
  const chat = getActiveNote();
  if (!chat || activeAbortController) return;
  setPopoverOpen(false);

  const rawText = contentInput.value.trim();
  const attachment = pendingAttachment ? { ...pendingAttachment } : null;
  const text =
    rawText ||
    (attachment && !attachment.displayOnly
      ? "Summarize this study image and highlight key concepts."
      : "");
  const task = selectedTask;
  const history = getChatHistory(chat);
  const taskLabel =
    task === "translate"
      ? `Translate (${translateLangEl.value})`
      : TASK_LABELS[task] || "Prompt";

  if (!text) {
    contentInput.focus();
    return;
  }

  let route = decideRoute({
    task,
    text,
    isPrivate: chat.isPrivate,
    isOffline: isAppOffline(),
    maxOnDeviceChars,
  });

  if (!route.blocked && selectedModel === "nano") {
    route = {
      mode: "ONLY_ON_DEVICE",
      reason: "Model set to Gemini Nano (prompt processed on-device only).",
    };
  } else if (!route.blocked && selectedModel === "flash-lite") {
    if (chat.isPrivate || isAppOffline()) {
      route = {
        mode: null,
        blocked: true,
        reason: "Refused: Gemini 3.5 Flash-Lite requires cloud access, while Private or Offline mode locks this chat on-device.",
      };
    } else {
      route = {
        mode: "ONLY_IN_CLOUD",
        reason: "Model set to Gemini 3.5 Flash-Lite (cloud with identifier masking).",
      };
    }
  }

  if (chat.autoTitled && !chat.messages.some((message) => message.role === "user")) {
    chat.title = deriveTitle(text);
    chat.autoTitled = false;
    titleInput.value = chat.title;
  }

  const userMsg = {
    id: makeId(),
    role: "user",
    taskLabel,
    taskKey: task,
    text,
    attachment: attachment ? { name: attachment.name, dataUrl: attachment.dataUrl } : null,
    createdAt: Date.now(),
  };
  clearPendingAttachment();

  chat.messages.push(userMsg);
  chat.draft = "";
  chat.updatedAt = Date.now();
  contentInput.value = "";
  autoResizeEditor();

  if (route.blocked || !route.mode) {
    chat.messages.push({
      id: makeId(),
      role: "assistant",
      badgeText: "Blocked",
      badgeClass: "badge-blocked",
      privacySummary: "",
      latencyText: "",
      reason: route.reason,
      text: "",
      createdAt: Date.now(),
    });
    saveNotes();
    renderAll();
    return;
  }

  const preferLocal = route.mode.includes("ON_DEVICE");
  const aiMsg = {
    id: makeId(),
    role: "assistant",
    badgeText: "Running...",
    badgeClass: preferLocal ? "badge-on-device" : "badge-cloud",
    privacySummary: "",
    latencyText: "0.0s…",
    reason: route.reason,
    text: preferLocal ? "Thinking on-device…" : "Thinking with identifiers masked…",
    hideReason: chat.isPrivate && preferLocal,
    createdAt: Date.now(),
  };

  chat.messages.push(aiMsg);
  saveNotes();
  renderAll();

  activeAbortController = new AbortController();
  const { signal } = activeAbortController;
  setRunning(true, aiMsg);
  announce("Generating an answer.");

  try {
    let res;
    let privacySummary = "";
    let extraReason = "";

    if (
      route.mode === "ONLY_ON_DEVICE" &&
      text.length >= maxOnDeviceChars &&
      (task === "summarize" || task === "todos")
    ) {
      res = await runChunkedOnDevice({
        text,
        task,
        history,
        signal,
        onProgress: (msg) => {
          aiMsg.text = msg;
          renderThread();
        },
      });
      extraReason = ` (Split into ${res.chunks} chunks on-device.)`;
    } else {
      let inputText = text;

      let streamTarget = "";
      let streamShown = 0;
      let streamRaf = null;

      const paintStream = () => {
        const bodies = chatThreadEl.querySelectorAll(".result-body");
        const lastBody = bodies[bodies.length - 1];
        if (!lastBody) return;
        lastBody.classList.remove("is-thinking");
        const slice = streamTarget.slice(0, streamShown);
        lastBody.innerHTML = `${renderMarkdownSafe(slice)}<span class="stream-cursor" aria-hidden="true"></span>`;
        scrollFeedToBottom();
      };

      const stepStream = () => {
        if (streamShown < streamTarget.length) {
          const remaining = streamTarget.length - streamShown;
          const step = Math.max(1, Math.min(6, Math.ceil(remaining / 10)));
          streamShown = Math.min(streamTarget.length, streamShown + step);
          paintStream();
          streamRaf = requestAnimationFrame(stepStream);
        } else {
          streamRaf = null;
        }
      };

      const updateLiveStatus = (statusText) => {
        aiMsg.text = statusText;
        const bodies = chatThreadEl.querySelectorAll(".result-body");
        const lastBody = bodies[bodies.length - 1];
        if (lastBody && !streamTarget) {
          lastBody.innerHTML = `<span class="thinking-row"><span class="typing-wave" aria-hidden="true"><i></i><i></i><i></i></span><span>${escapeHtml(statusText)}</span></span>`;
          scrollFeedToBottom();
        }
      };

      const onStreamToken = (partial) => {
        streamTarget = partial.split(/^EVIDENCE:/m)[0];
        aiMsg.text = streamTarget;
        if (!streamRaf) {
          streamRaf = requestAnimationFrame(stepStream);
        }
      };

      const isQuiz = task === "quiz" || (task === "auto" && inferAutoIntent(text) === "quiz");

      try {
        const runQuizRequest = () => runAI({
          noteId: chat.id,
          prompt: buildPrompt(task, inputText) + (["chat", "ask", "summarize", "deep-analyze"].includes(task === "auto" ? inferAutoIntent(text) : task) ? groundingInstruction : ""),
          history,
          image: attachment && !attachment.displayOnly ? attachment : null,
          mode: route.mode,
          signal,
          onStatus: updateLiveStatus,
          onStream: isQuiz ? undefined : onStreamToken,
          onDownloadProgress: (pct) => {
            updateLiveStatus(`Downloading Gemini Nano locally: ${pct}%`);
          },
          structuredOutput: isQuiz ? QUIZ_RESPONSE_SCHEMA : null,
        });
        res = await runQuizRequest();
        if (isQuiz && !parseQuizItems(res.text)) {
          res = await runQuizRequest();
        }
      } finally {
        if (streamRaf) {
          cancelAnimationFrame(streamRaf);
          streamRaf = null;
        }
      }
    }

    const estimatedTextBytes = new Blob([text, res.text]).size;
    const isOnDevice = res.source === "on-device";
    privacySummary = isOnDevice ? "" : (res.privacySummary || privacySummary);
    const reasonText =
      route.mode === "PREFER_ON_DEVICE" && !isOnDevice
        ? `${route.reason} (Fell back to cloud.)`
        : `${route.reason}${extraReason}`;
    recordStat(res.source, res.ms, estimatedTextBytes, res.maskedCount || 0, {
      task: taskLabel,
      reason: reasonText,
    });

    aiMsg.badgeText = isOnDevice ? "Gemini Nano" : "Gemini 3.5 Flash-Lite";
    aiMsg.badgeClass = isOnDevice ? "badge-on-device" : "badge-cloud";
    aiMsg.accuracyNote = isOnDevice;
    aiMsg.hideReason = chat.isPrivate && isOnDevice;
    aiMsg.privacySummary = !isOnDevice ? privacySummary : "";
    aiMsg.sanitizedPrompt = !isOnDevice ? (res.sanitizedPrompt || "") : "";
    aiMsg.latencyText = formatSec(res.ms);
    aiMsg.reason = reasonText;
    aiMsg.text = res.text;
    const effectiveTask = task === "auto" ? inferAutoIntent(text) : task;
    if (["chat", "ask", "summarize", "deep-analyze"].includes(effectiveTask)) {
      const grounded = readEvidence(res.text, [text, ...history.filter(m => m.role === "user").map(m => m.text)]);
      aiMsg.text = grounded.text;
      aiMsg.evidence = res.evidence ?? grounded.evidence;
    }
    if (effectiveTask === "quiz") {
      const parsedQuiz = parseQuizItems(res.text);
      if (parsedQuiz) {
        aiMsg.quizItems = attachSources(parsedQuiz, text);
        if (!aiMsg.quizItems.length) aiMsg.text = "No questions could be linked to an exact passage in your notes. Try Quiz me with a longer passage of study material.";
      }
    }

    if (task === "title" && res.text.trim()) {
      chat.title = res.text.trim().replace(/^["']|["']$/g, "").slice(0, 60);
      chat.autoTitled = false;
      titleInput.value = chat.title;
    }

    chat.updatedAt = Date.now();
    saveNotes();
    renderAll();
    announce("Answer ready.");
  } catch (err) {
    if (err?.name === "AbortError") {
      aiMsg.badgeText = "Cancelled";
      aiMsg.badgeClass = "badge-blocked";
      aiMsg.reason = "Stopped by user. Your chat is saved locally.";
      aiMsg.text = "";
    } else {
      aiMsg.badgeText = "Error";
      aiMsg.badgeClass = "badge-blocked";
      aiMsg.reason = route.reason;
      aiMsg.text = err?.message || "AI request failed. Your chat is saved locally.";
    }
    saveNotes();
    renderThread();
    announce(aiMsg.badgeText === "Cancelled" ? "Stopped." : "The request failed.");
  } finally {
    activeAbortController = null;
    setRunning(false);
  }
}

navHomeBtn.addEventListener("click", () => showView("home"));
brandHomeBtn?.addEventListener("click", () => showView("home"));
sidebarHomeBtn?.addEventListener("click", () => showView("home"));
document.getElementById("chat-home-btn")?.addEventListener("click", () => showView("home"));
navFeaturesBtn?.addEventListener("click", () => showView("home", "features"));
navPrivacyBtn?.addEventListener("click", () => showView("privacy"));
navOssBtn?.addEventListener("click", () => showView("home", "oss"));
navWorkspaceBtn.addEventListener("click", () => showView("workspace"));
launchWorkspaceBtn.addEventListener("click", () => showView("workspace"));
footerLaunchBtn?.addEventListener("click", () => showView("workspace"));
footerPrivacyBtn?.addEventListener("click", () => showView("privacy"));
document.getElementById("priv-open-ws-btn")?.addEventListener("click", () => showView("workspace"));
document.getElementById("priv-footer-home-btn")?.addEventListener("click", () => showView("home"));
document.getElementById("priv-profile-btn")?.addEventListener("click", () => {
  openSettings();
});

// === Privacy Page Live PII Redactor ===
const privTestInput = document.getElementById("priv-test-input");
const privTestOutput = document.getElementById("priv-test-output");
const privMaskCount = document.getElementById("priv-mask-count");
const privSimPrivate = document.getElementById("priv-sim-private");
const privSimDeep = document.getElementById("priv-sim-deep");
const privRouteBadge = document.getElementById("priv-route-badge");

function renderPrivacyTester() {
  if (!privTestInput || !privTestOutput) return;
  if (!privTestInput.value) {
    privTestInput.value = "Bio lab partner: sam.irfan@college.edu, phone +91 98765 43210, ID 20264819. Review ATP synthesis.";
  }
  const { sanitizedText, maskedCount } = sanitizeForCloud(privTestInput.value);
  privTestOutput.innerHTML = escapeHtml(sanitizedText).replace(
    /\[(REDACTED_EMAIL|REDACTED_PHONE|REDACTED_ID)\]/g,
    '<span class="hn-redact-token">[$1]</span>'
  );
  if (privMaskCount) {
    privMaskCount.textContent = maskedCount
      ? `${maskedCount} identifier${maskedCount === 1 ? "" : "s"} masked`
      : "No identifiers matched by the current rules";
  }

  if (privRouteBadge) {
    const r = decideRoute({
      task: privSimDeep?.checked ? "deep-analyze" : "auto",
      text: privTestInput.value,
      isPrivate: Boolean(privSimPrivate?.checked),
      isOffline: isAppOffline(),
      maxOnDeviceChars,
    });
    privRouteBadge.textContent = `Route: ${r.mode || "BLOCKED"}`;
    privRouteBadge.className = `badge mono ${r.mode?.includes("ON_DEVICE") ? "badge-on-device" : "badge-cloud"}`;
  }
}

privTestInput?.addEventListener("input", renderPrivacyTester);
privSimPrivate?.addEventListener("change", renderPrivacyTester);
privSimDeep?.addEventListener("change", renderPrivacyTester);
document.querySelectorAll(".priv-preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (!privTestInput) return;
    if (btn.dataset.preset === "email") {
      privTestInput.value = "Email Dr. Rao at rao.lab@university.edu with student ID 20264819 before Friday.";
    } else if (btn.dataset.preset === "phone") {
      privTestInput.value = "Call lab partner on +91 98765 43210 or 555-019-2834 for organic chem notes.";
    } else {
      privTestInput.value = "Mitochondria produce ATP via oxidative phosphorylation across the inner membrane.";
    }
    renderPrivacyTester();
  });
});

simOfflineToggle.addEventListener("change", () => {
  if (mobileSimOfflineToggle) mobileSimOfflineToggle.checked = simOfflineToggle.checked;
  updateOfflineBanner();
});
mobileSimOfflineToggle?.addEventListener("change", () => {
  simOfflineToggle.checked = mobileSimOfflineToggle.checked;
  updateOfflineBanner();
});
window.addEventListener("resize", syncViewLayout);

mobileMenuBtn.addEventListener("click", () => {
  setDrawerOpen(!sidebar.classList.contains("drawer-open"));
});
settingsMenuBtn?.addEventListener("click", () => {
  setDrawerOpen(!sidebar.classList.contains("drawer-open"));
});
closeDrawerBtn.addEventListener("click", () => {
  if (window.matchMedia("(max-width: 820px)").matches) {
    setDrawerOpen(false);
    return;
  }
  const isExpanded = closeDrawerBtn.getAttribute("aria-expanded") === "true";
  workspaceView.classList.toggle("sidebar-collapsed", isExpanded);
  closeDrawerBtn.setAttribute("aria-expanded", String(!isExpanded));
  closeDrawerBtn.setAttribute(
    "aria-label",
    isExpanded ? "Expand sidebar" : "Collapse sidebar"
  );
});
drawerBackdrop.addEventListener("click", () => setDrawerOpen(false));

taskMenuBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  setPopoverOpen(taskPopover.hidden);
});

addMenuBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  setAddPopoverOpen(addPopover.hidden);
});

modelMenuBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  setModelPopoverOpen(modelPopover.hidden);
});

modelOptBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    selectModel(btn.dataset.model);
    setModelPopoverOpen(false);
  });
});

document.addEventListener("click", (e) => {
  if (!taskPopover.hidden && !taskPopover.contains(e.target) && !taskMenuBtn.contains(e.target)) {
    setPopoverOpen(false);
  }
  if (!addPopover.hidden && !addPopover.contains(e.target) && !addMenuBtn.contains(e.target)) {
    setAddPopoverOpen(false);
  }
  if (modelPopover && !modelPopover.hidden && !modelPopover.contains(e.target) && !modelMenuBtn?.contains(e.target)) {
    setModelPopoverOpen(false);
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !addPopover.hidden) {
    setAddPopoverOpen(false);
    addMenuBtn.focus();
  }
});

function addNote(initial = {}) {
  const previousId = activeId;
  const note = createNote({ isPrivate: profile.defaultPrivate, ...initial });
  notes.unshift(note);
  activeId = note.id;
  removeEmptyChat(previousId);
  saveNotes();
  showView("workspace");
  renderAll();
}

newNoteBtn.addEventListener("click", () => {
  addNote();
  contentInput.focus();
});

document.querySelectorAll(".quick-study-task").forEach((button) => {
  button.addEventListener("click", () => {
    const task = button.dataset.task;
    selectTask(selectedTask === task ? "auto" : task);
    contentInput.focus();
  });
});

document.getElementById("try-sample-note").addEventListener("click", () => {
  const title = "Cell biology sample";
  const draft = "Mitochondria produce most of a cell's ATP during aerobic respiration. The electron transport chain in the inner mitochondrial membrane builds a proton gradient. ATP synthase uses that gradient to generate ATP.";
  const note = getActiveNote();
  if (note && !note.messages.length && !note.draft?.trim() && !pendingAttachment) {
    Object.assign(note, { title, draft, autoTitled: false, updatedAt: Date.now() });
    saveNotes();
    renderAll();
  } else {
    addNote({ title, draft });
  }
  selectTask("quiz");
  contentInput.focus();
});

document.getElementById("learning-hub-btn").addEventListener("click", () => {
  openLearningHub({
    getNotes: () => notes,
    save: () => { saveNotes(); renderAll(); },
    openNote: (id) => { activeId = id; showView("workspace"); renderAll(); },
    review: (entries) => {
      studyReviewQueue = entries;
      studyReviewIndex = 0;
      renderStudyReviewCard();
      studyLoopModal.showModal();
    },
    generate: async (prompt, note, signal) => {
      const route = decideRoute({ task: "ask", text: prompt, isPrivate: note.isPrivate, isOffline: isAppOffline(), maxOnDeviceChars });
      if (route.blocked) throw new Error(route.reason);
      if (selectedModel === "nano") route.mode = "ONLY_ON_DEVICE";
      if (selectedModel === "cloud" && !note.isPrivate && !isAppOffline()) route.mode = "ONLY_IN_CLOUD";
      return runAI({ prompt, mode: route.mode, signal });
    },
    localOnly: (note) => note.isPrivate || isAppOffline(),
    readiness: getOnDeviceStatus,
    persist: requestPersistentStorage,
    flush: flushChatSave,
  });
});

document.getElementById("composer-review-btn").addEventListener("click", () => openStudyLoop());

const heroSampleOptions = document.getElementById("hero-sample-options");
const heroSampleButtons = [...heroSampleOptions.querySelectorAll("button")];
const heroSampleFeedback = document.getElementById("hero-sample-feedback");
const heroSampleReset = document.getElementById("hero-sample-reset");
const heroSampleHint = heroSampleFeedback.textContent;

for (const option of heroSampleButtons) {
  option.addEventListener("click", () => {
    const correct = option.hasAttribute("data-correct");
    heroSampleOptions.disabled = true;
    heroSampleOptions.querySelector("[data-correct]").classList.add("is-correct");
    if (!correct) option.classList.add("is-wrong");
    heroSampleFeedback.textContent = correct
      ? "Correct. Mitochondria produce most ATP during aerobic respiration."
      : "Mitochondria produce most ATP. In a workspace quiz, this card would return tomorrow.";
    heroSampleReset.hidden = false;
    heroSampleReset.focus();
  });
}
heroSampleReset.addEventListener("click", () => {
  heroSampleOptions.disabled = false;
  heroSampleButtons.forEach((button) => button.classList.remove("is-correct", "is-wrong"));
  heroSampleFeedback.textContent = heroSampleHint;
  heroSampleReset.hidden = true;
  heroSampleButtons[0].focus();
});

resetStatsBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  if (!window.confirm("Clear all routing statistics and recent runs stored on this device?")) return;
  stats = createEmptyStats();
  saveStats();
  renderStats();
});

titleInput.addEventListener("input", () => {
  const note = getActiveNote();
  if (!note) return;
  note.title = titleInput.value;
  note.autoTitled = false;
  note.updatedAt = Date.now();
  saveNotes();
  renderSidebar();
});

contentInput.addEventListener("input", () => {
  autoResizeEditor();
  const note = getActiveNote();
  if (!note) return;
  note.draft = contentInput.value;
  note.updatedAt = Date.now();
  saveNotes(800);
});

contentInput.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  if (!e.ctrlKey && !e.metaKey) handleRun();
});

privateToggle.addEventListener("change", () => {
  const note = getActiveNote();
  if (!note) return;
  note.isPrivate = privateToggle.checked;
  note.updatedAt = Date.now();
  saveNotes();
  renderSidebar();
});

actionBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    selectTask(btn.dataset.task);
    if (btn.dataset.task !== "translate") {
      setPopoverOpen(false);
    }
  });
});

translateLangEl.addEventListener("change", () => {
  selectTask("translate");
  setPopoverOpen(false);
});

runAiBtn.addEventListener("click", handleRun);

cancelAiBtn.addEventListener("click", () => {
  if (activeAbortController) {
    activeAbortController.abort();
  }
});

window.addEventListener("online", updateOfflineBanner);
window.addEventListener("offline", updateOfflineBanner);
window.addEventListener("pagehide", () => {
  void flushChatSave();
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" })
      .then((registration) => registration.update())
      .catch(() => {});
  });
}

// Fetch Remote Config threshold and pre-warm on-device model in the background.
getMaxOnDeviceChars().then((val) => {
  maxOnDeviceChars = val;
  renderStats();
});

refreshNanoStatus();

function initScrollReveals() {
  const targets = document.querySelectorAll(".reveal-drop");
  if (!targets.length) return;
  if (!("IntersectionObserver" in window)) {
    targets.forEach((el) => el.classList.add("is-visible"));
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        }
      }
    },
    { root: homeView, threshold: 0.12, rootMargin: "0px 0px -24px 0px" }
  );
  targets.forEach((el) => observer.observe(el));
}

const DEMO_STEPS = [
  {
    badge: "Step 1 of 3",
    title: "1. Paste your notes & tap Send",
    desc: "Type or paste class notes and tap Send. With Gemini Nano available, supported short tasks can run on-device.",
    pill: "Summarize · On-Device",
    inputLabel: "YOU TYPE",
    typed: "Photosynthesis turns sunlight, water, and CO2 into glucose and oxygen inside chloroplasts.",
    outBadge: "On-device",
    outBadgeClass: "badge-on-device",
    outStat: "Example · prompt stays local",
    outText: "• Plants use sunlight + water + CO2 to make glucose.\n• Happens inside chloroplasts and releases oxygen.",
  },
  {
    badge: "Step 2 of 3",
    title: "2. Choose a study task",
    desc: "Choose Quiz me above the composer, or use the task menu for more options.",
    pill: "Quiz me",
    inputLabel: "YOU PICK QUIZ ME",
    typed: "Newton's 2nd Law: Force equals mass times acceleration (F = m × a).",
    outBadge: "On-device",
    outBadgeClass: "badge-on-device",
    outStat: "Flashcards ready",
    outText: "Q: What is Newton's 2nd Law formula?\nA: F = m × a (Force = mass × acceleration).",
  },
  {
    badge: "Step 3 of 3",
    title: "3. Choose how notes are processed",
    desc: "Turn on Private to lock notes on your phone, or let HybridNotes hide emails & IDs before cloud calls.",
    pill: "Identifier Masking",
    inputLabel: "BEFORE CLOUD CALL",
    typed: "Email sara@uni.edu or student ID 20264819 for lab notes.",
    outBadge: "Cloud · Masked",
    outBadgeClass: "badge-cloud",
    outStat: "1 email, 1 ID masked",
    outText: "Sent safely as: Email [REDACTED_EMAIL] or student ID [REDACTED_ID] for lab notes.",
  },
];

let demoIndex = 0;
let demoTimer = null;

function stopDemoTyping() {
  if (demoTimer) {
    clearTimeout(demoTimer);
    demoTimer = null;
  }
}

function playDemoTyping(step) {
  stopDemoTyping();
  demoTypedText.textContent = "";
  demoOutputBox.classList.remove("show");

  let i = 0;
  function tick() {
    if (!demoModal?.open) return;
    if (i < step.typed.length) {
      demoTypedText.textContent += step.typed[i];
      i += 1;
      demoTimer = setTimeout(tick, 22);
    } else {
      demoTimer = setTimeout(() => {
        if (!demoModal?.open) return;
        demoOutputBox.classList.add("show");
      }, 260);
    }
  }
  demoTimer = setTimeout(tick, 180);
}

function renderDemoStep(idx) {
  demoIndex = Math.max(0, Math.min(idx, DEMO_STEPS.length - 1));
  const step = DEMO_STEPS[demoIndex];
  demoStepBadge.textContent = step.badge;
  demoStepTitle.textContent = step.title;
  demoStepDesc.textContent = step.desc;
  demoStagePill.textContent = step.pill;
  demoInputLabel.textContent = step.inputLabel;
  demoOutBadge.textContent = step.outBadge;
  demoOutBadge.className = `badge ${step.outBadgeClass}`;
  demoOutStat.textContent = step.outStat;
  demoOutText.textContent = step.outText;

  demoPrevBtn.hidden = demoIndex === 0;
  demoNextBtn.textContent = demoIndex === DEMO_STEPS.length - 1 ? "Start Studying →" : "Next →";

  demoDots.innerHTML = "";
  DEMO_STEPS.forEach((_, i) => {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = `carousel-dot${i === demoIndex ? " active" : ""}`;
    dot.setAttribute("aria-label", `Step ${i + 1}`);
    dot.addEventListener("click", () => renderDemoStep(i));
    demoDots.appendChild(dot);
  });

  playDemoTyping(step);
}

function openDemoModal(startIdx = 0) {
  if (!demoModal) return;
  if (!demoModal.open) demoModal.showModal();
  renderDemoStep(startIdx);
}

function closeDemoModal() {
  stopDemoTyping();
  localStorage.setItem(TOUR_KEY, "1");
  if (demoModal?.open) demoModal.close();
  renderThread();
  contentInput.focus();
}

demoSkipBtn?.addEventListener("click", closeDemoModal);
demoPrevBtn?.addEventListener("click", () => renderDemoStep(demoIndex - 1));
demoNextBtn?.addEventListener("click", () => {
  if (demoIndex < DEMO_STEPS.length - 1) {
    renderDemoStep(demoIndex + 1);
  } else {
    closeDemoModal();
  }
});
demoModal?.addEventListener("click", (e) => {
  if (e.target === demoModal) closeDemoModal();
});
demoModal?.addEventListener("cancel", () => {
  stopDemoTyping();
  localStorage.setItem(TOUR_KEY, "1");
});

function loadProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (raw) return { ...DEFAULT_PROFILE, ...JSON.parse(raw) };
  } catch {
    // Ignore malformed profile.
  }
  return { ...DEFAULT_PROFILE };
}

function saveProfile() {
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

function renderLastBackupLabel() {
  if (!lastBackupTimeEl) return;
  const timestamp = localStorage.getItem(BACKUP_TIMESTAMP_KEY);
  if (!timestamp) {
    lastBackupTimeEl.textContent = "Last backup: never";
    return;
  }
  const date = new Date(timestamp);
  lastBackupTimeEl.textContent = Number.isNaN(date.getTime())
    ? "Last backup: never"
    : `Last backup: ${date.toLocaleString()}`;
}

function getInitials(name) {
  const parts = String(name || "S").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function renderProfile() {
  const initials = getInitials(profile.name);
  if (profileAvatarInitials) profileAvatarInitials.textContent = initials;
  if (settingsAvatarInitials) settingsAvatarInitials.textContent = initials;
  if (sidebarAvatarInitials) sidebarAvatarInitials.textContent = initials;
  if (sidebarProfileName) sidebarProfileName.textContent = profile.name || "Student";
  if (profileNameInput && profileNameInput.value !== profile.name) {
    profileNameInput.value = profile.name;
  }
  if (profileFocusInput && profileFocusInput.value !== profile.focus) {
    profileFocusInput.value = profile.focus;
  }
  if (profileDefaultPrivate) {
    profileDefaultPrivate.checked = Boolean(profile.defaultPrivate);
  }
  if (profileRoutingTelemetry) {
    profileRoutingTelemetry.checked = profile.routingTelemetry !== false;
  }

  const chatBytes = new Blob([JSON.stringify(notes)]).size;
  let smallBytes = 0;
  for (const key of [STATS_KEY, PROFILE_KEY, TOUR_KEY, BACKUP_TIMESTAMP_KEY]) {
    smallBytes += new Blob([key, localStorage.getItem(key) || ""]).size;
  }
  const appBytes = chatBytes + smallBytes;
  const msgCount = notes.reduce((acc, n) => acc + (n.messages?.length || 0), 0);
  const formatBytes = (bytes) =>
    bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`;

  if (profileQuotaSummary) {
    profileQuotaSummary.textContent = `Your notes: ${formatBytes(appBytes)}`;
  }
  getStorageInfo()
    .then(({ usage, quota, persisted }) => {
      if (profileQuotaSummary) {
        profileQuotaSummary.textContent =
          `Your notes: ${formatBytes(appBytes)} · Browser storage for this site: ` +
          `${formatBytes(usage)} of ${formatBytes(quota)}${persisted ? " (persistent)" : ""}`;
      }
      if (profileQuotaBar) {
        const pct = quota ? Math.min(100, Math.max(1, Math.round((usage / quota) * 100))) : 1;
        profileQuotaBar.style.width = `${pct}%`;
      }
    })
    .catch(() => {});
  if (profileChatsCount) {
    profileChatsCount.textContent = `${notes.length} chats · ${msgCount} messages`;
  }
  renderLastBackupLabel();

}

function selectSettingsTab(activeTab) {
  const selectedTab = Array.from(settingsTabs).find((tab) => tab.dataset.settingsTab === activeTab);
  if (!selectedTab) return;

  settingsTabs.forEach((tab) => {
    const isActive = tab === selectedTab;
    tab.classList.toggle("active", isActive);
    tab.setAttribute("aria-selected", String(isActive));
  });
  settingsPanels.forEach((panel) => {
    panel.hidden = panel.id !== `settings-panel-${activeTab}`;
  });
}

function openSettings(tab = "profile") {
  selectSettingsTab(tab);
  showView("settings");
}

profileBtn?.addEventListener("click", () => openSettings());
sidebarProfileBtn?.addEventListener("click", () => {
  setDrawerOpen(false);
  openSettings();
});
settingsBackBtn?.addEventListener("click", () => showView("workspace"));
settingsTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    selectSettingsTab(tab.dataset.settingsTab);
  });
});
sidebarStatsBtn?.addEventListener("click", () => {
  setDrawerOpen(false);
  openSettings("usage");
});

profileNameInput?.addEventListener("input", () => {
  profile.name = profileNameInput.value || "Student";
  saveProfile();
  renderProfile();
});
profileFocusInput?.addEventListener("input", () => {
  profile.focus = profileFocusInput.value;
  saveProfile();
});
profileDefaultPrivate?.addEventListener("change", () => {
  profile.defaultPrivate = profileDefaultPrivate.checked;
  saveProfile();
});
profileRoutingTelemetry?.addEventListener("change", () => {
  profile.routingTelemetry = profileRoutingTelemetry.checked;
  saveProfile();
  if (!profile.routingTelemetry) {
    stats = createEmptyStats();
  }
  saveStats();
  renderStats();
  renderProfile();
});

chatSearchInput?.addEventListener("input", () => {
  chatSearchQuery = chatSearchInput.value || "";
  renderSidebar();
});

function exportFullBackup() {
  const timestamp = new Date();
  const payload = {
    schema: BACKUP_SCHEMA,
    version: BACKUP_VERSION,
    exportedAt: timestamp.toISOString(),
    profile,
    stats,
    chats: notes,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `hybridnotes-backup-${timestamp.toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  try {
    localStorage.setItem(BACKUP_TIMESTAMP_KEY, timestamp.toISOString());
  } catch (error) {
    console.warn("Backup exported, but its timestamp could not be saved:", error);
  }
  renderLastBackupLabel();
}

profileExportBtn?.addEventListener("click", exportFullBackup);

profileImportBtn?.addEventListener("click", () => {
  profileImportInput?.click();
});

let pendingBackupImport = null;

function openBackupImportDialog(errorText = "") {
  if (!backupImportDialog) return;
  backupImportError.textContent = errorText;
  backupImportError.hidden = !errorText;
  backupImportPreview.hidden = !pendingBackupImport;
  backupImportModeNote.hidden = !pendingBackupImport;
  backupImportActions.hidden = !pendingBackupImport;
  backupImportDialog.showModal();
}

profileImportInput?.addEventListener("change", async () => {
  const file = profileImportInput.files?.[0];
  profileImportInput.value = "";
  if (!file) return;
  try {
    pendingBackupImport = validateBackupPayload(JSON.parse(await file.text()));
    const counts = countBackupItems(pendingBackupImport.chats);
    backupImportPreview.textContent =
      `This backup contains ${counts.chats} ${counts.chats === 1 ? "chat" : "chats"}, ` +
      `${counts.messages} ${counts.messages === 1 ? "message" : "messages"}, and ` +
      `${counts.cards} ${counts.cards === 1 ? "study card" : "study cards"}.`;
    openBackupImportDialog();
  } catch (error) {
    pendingBackupImport = null;
    openBackupImportDialog(error?.message || "This file is not a valid HybridNotes backup.");
  }
});

async function applyBackupImport(mode) {
  if (!pendingBackupImport) return;
  try {
    await flushChatSave();
    const incoming = pendingBackupImport.chats.map(migrateNote);
    let nextNotes;
    let nextActiveId = activeId;
    let nextProfile = profile;
    let nextStats = stats;
    if (mode === "replace") {
      nextNotes = incoming.length ? incoming : [createNote()];
      nextActiveId = nextNotes[0]?.id || null;
      if (pendingBackupImport.profile) {
        nextProfile = { ...DEFAULT_PROFILE, ...pendingBackupImport.profile };
      }
      if (pendingBackupImport.stats) {
        nextStats = normalizeStats(pendingBackupImport.stats);
      }
    } else {
      nextNotes = [...notes];
      const existingIds = new Set(nextNotes.map((chat) => chat.id));
      for (const chat of incoming) {
        if (!existingIds.has(chat.id)) {
          nextNotes.push(chat);
          existingIds.add(chat.id);
        }
      }
      nextNotes.sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0));
      nextActiveId = nextNotes[0]?.id || nextActiveId;
    }

    await saveChats(nextNotes);
    notes = nextNotes;
    activeId = nextActiveId;
    if (mode === "replace" && pendingBackupImport.profile) {
      profile = nextProfile;
      saveProfile();
    }
    if (mode === "replace" && pendingBackupImport.stats) {
      stats = nextStats;
      saveStats();
    }
    renderAll();
    renderProfile();
    renderStats();
    backupImportDialog.close();
    pendingBackupImport = null;
  } catch (error) {
    console.error("Could not apply the selected backup:", error);
    backupImportError.textContent = "The backup could not be applied. Your existing local data was not intentionally cleared.";
    backupImportError.hidden = false;
  }
}

backupImportCloseBtn?.addEventListener("click", () => {
  backupImportDialog?.close();
  pendingBackupImport = null;
});
backupImportMergeBtn?.addEventListener("click", () => applyBackupImport("merge"));
backupImportReplaceBtn?.addEventListener("click", () => applyBackupImport("replace"));

profileTourBtn?.addEventListener("click", () => {
  showView("workspace");
  openDemoModal(0);
});

profileClearBtn?.addEventListener("click", () => profileClearDialog?.showModal());
profileClearCancelBtn?.addEventListener("click", () => profileClearDialog?.close());
profileClearExportBtn?.addEventListener("click", exportFullBackup);
profileClearConfirmBtn?.addEventListener("click", async () => {
  profileClearDialog?.close();
  try {
    await flushChatSave();
    await clearStoredChats();
  } catch (error) {
    console.error("Could not clear chats from IndexedDB:", error);
    window.alert("Could not clear saved chats. Please try again.");
    return;
  }
  localStorage.removeItem(NOTES_KEY);
  localStorage.removeItem(STATS_KEY);
  localStorage.removeItem(PROFILE_KEY);
  localStorage.removeItem(TOUR_KEY);
  localStorage.removeItem(BACKUP_TIMESTAMP_KEY);
  profile = { ...DEFAULT_PROFILE };
  stats = createEmptyStats();
  const blankChat = createNote();
  notes = [blankChat];
  activeId = notes[0]?.id || null;
  try {
    await createChat(blankChat);
  } catch (error) {
    console.error("Could not create a new chat after clearing storage:", error);
    window.alert("The data was cleared, but a new chat could not be saved.");
  }
  renderAll();
  renderProfile();
});

initCarousel();
initScrollReveals();
const landingDemo = document.getElementById("product-demo");
const landingDemoVideo = document.getElementById("landing-demo-video");
const landingDemoYouTubePlay = document.getElementById("landing-demo-youtube-play");
const landingDemoYouTubeLink = document.getElementById("landing-demo-youtube-link");
const demoChannelLink = document.getElementById("landing-demo-youtube-channel");
let demoChannelUrl;
try {
  demoChannelUrl = new URL(import.meta.env.VITE_DEMO_YOUTUBE_CHANNEL_URL?.trim() || "");
} catch {
  // The channel link is optional.
}
if (
  demoChannelUrl &&
  ["https://www.youtube.com", "https://youtube.com"].includes(demoChannelUrl.origin) &&
  /^\/(?:@[^/]+|(?:channel|c|user)\/[^/]+)\/?$/.test(demoChannelUrl.pathname)
) {
  demoChannelLink.href = `https://www.youtube.com${demoChannelUrl.pathname}`;
  demoChannelLink.hidden = false;
}
const demoVideoId = import.meta.env.VITE_DEMO_YOUTUBE_ID?.trim();
const useYouTubeDemo = /^[a-zA-Z0-9_-]{11}$/.test(demoVideoId || "");
let demoFrame;

if (useYouTubeDemo) {
  landingDemoVideo.hidden = true;
  landingDemoYouTubePlay.hidden = false;
  landingDemoYouTubeLink.href = `https://www.youtube.com/watch?v=${demoVideoId}`;
  landingDemoYouTubeLink.hidden = false;
}

function playLandingDemo() {
  if (!useYouTubeDemo) {
    landingDemoVideo.focus({ preventScroll: true });
    void landingDemoVideo.play().catch(() => {});
    return;
  }

  if (!demoFrame) {
    demoFrame = document.createElement("iframe");
    demoFrame.title = "HybridNotes product demo on YouTube";
    demoFrame.src = `https://www.youtube-nocookie.com/embed/${demoVideoId}?autoplay=1`;
    demoFrame.allow = "autoplay; encrypted-media; picture-in-picture";
    demoFrame.allowFullscreen = true;
    demoFrame.referrerPolicy = "strict-origin-when-cross-origin";
    landingDemoYouTubePlay.after(demoFrame);
    landingDemoYouTubePlay.hidden = true;
  }
  demoFrame.focus({ preventScroll: true });
}

landingDemoYouTubePlay.addEventListener("click", playLandingDemo);
document.getElementById("hero-demo-btn").addEventListener("click", () => {
  landingDemo.scrollIntoView();
  playLandingDemo();
});

const savedView = localStorage.getItem(VIEW_KEY) || sessionStorage.getItem(VIEW_KEY);
showView(savedView === "workspace" || savedView === "privacy" ? savedView : "home");
updateOfflineBanner();
updateSelectedChip();
renderAll();

// === Composer File & Image Drop / Paste ===
const editorWrapEl = document.getElementById("editor-wrap");
const attachmentPreviewEl = document.getElementById("attachment-preview");
const attachmentPreviewOpenBtn = document.getElementById("attachment-preview-open");
const attachmentThumbEl = document.getElementById("attachment-thumb");
const attachmentNameEl = document.getElementById("attachment-name");
const attachmentRemoveBtn = document.getElementById("attachment-remove-btn");
const attachFileBtn = document.getElementById("attach-file-btn");
const attachFileInput = document.getElementById("attach-file-input");
const cameraCaptureBtn = document.getElementById("camera-capture-btn");
const cameraCaptureInput = document.getElementById("camera-capture-input");
const voiceNoteBtn = document.getElementById("voice-note-btn");
const voiceNoteStatus = document.getElementById("voice-note-status");
const ocrModal = document.getElementById("ocr-preview-modal");
const ocrClose = document.getElementById("ocr-preview-close");
const ocrText = document.getElementById("ocr-preview-text");
const ocrConfirm = document.getElementById("ocr-preview-confirm");
const ocrProgress = document.getElementById("ocr-progress");

function setVoiceNoteStatus(message) {
  voiceNoteStatus.textContent = message;
  voiceNoteStatus.hidden = !message;
}

function updateVoiceDraft(transcript) {
  const base = voiceNoteBaseDraft.trim();
  const spoken = String(transcript || "").trim();
  contentInput.value = [base, spoken].filter(Boolean).join("\n\n");
  contentInput.dispatchEvent(new Event("input", { bubbles: true }));
}

function clearPendingAttachment() {
  pendingAttachment = null;
  if (attachmentPreviewEl) attachmentPreviewEl.hidden = true;
  if (attachmentPreviewOpenBtn) attachmentPreviewOpenBtn.hidden = true;
  if (attachmentThumbEl) attachmentThumbEl.removeAttribute("src");
  if (attachmentNameEl) attachmentNameEl.textContent = "";
  if (attachFileInput) attachFileInput.value = "";
  syncComposerSendButton();
}

attachmentPreviewOpenBtn?.addEventListener("click", () => {
  const imageSource = getLocalImageSource({ dataUrl: attachmentThumbEl?.getAttribute("src") });
  const filename = attachmentNameEl?.textContent.trim();
  const imageLabel = filename ? `Open image: ${filename}` : "Open image";
  attachmentPreviewOpenBtn.setAttribute("aria-label", imageLabel);
  attachmentPreviewOpenBtn.title = imageLabel;
  openImagePreview(attachmentPreviewOpenBtn, imageSource, filename || "Attached study image");
});

function appendToDraft(text, { focus = true } = {}) {
  const addition = String(text || "").trim();
  if (!addition) return;
  const prefix = contentInput.value.trim() ? `${contentInput.value.trim()}\n\n` : "";
  contentInput.value = `${prefix}${addition}`;
  const chat = getActiveNote();
  if (chat) {
    chat.draft = contentInput.value;
    saveNotes();
  }
  autoResizeEditor();
  if (focus) contentInput.focus();
}

let pendingOcrFile = null;

async function fileToThumbnailDataUrl(file, maxSide = 1280) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return canvas.toDataURL("image/jpeg", 0.82);
  } catch {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }
}

// Attach the image for visual questions, without running OCR.
async function attachImageForAI(file) {
  const dataUrl = await fileToThumbnailDataUrl(file);
  pendingAttachment = { name: file.name || "image", dataUrl, displayOnly: false,
    blob: dataUrlToBlob(dataUrl), base64: dataUrl.split(",")[1],
    mimeType: dataUrl.match(/^data:([^;]+)/)?.[1] || "image/jpeg" };
  if (attachmentThumbEl) attachmentThumbEl.src = dataUrl;
  if (attachmentNameEl) attachmentNameEl.textContent = pendingAttachment.name;
  if (attachmentPreviewEl) attachmentPreviewEl.hidden = false;
  if (attachmentPreviewOpenBtn) attachmentPreviewOpenBtn.hidden = false;
  syncComposerSendButton();
}

let ocrRequestId = 0;
let ocrAbortController = null;
let ocrStatusEl = null;
let ocrAiBtn = null;

const OCR_AI_PROMPT =
  "Transcribe all readable text in this image exactly as written. Keep the line breaks. " +
  "Return only the transcribed text and nothing else. If there is no readable text, reply exactly: NO_TEXT";

function dataUrlToBlob(dataUrl) {
  const [header, base64] = String(dataUrl).split(",");
  const mimeType = header.match(/^data:([^;]+)/)?.[1] || "image/jpeg";
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: mimeType });
}

function ensureOcrFallbackUi() {
  if (!ocrStatusEl && ocrText) {
    ocrStatusEl = document.createElement("p");
    ocrStatusEl.className = "demo-desc";
    ocrStatusEl.setAttribute("role", "status");
    ocrStatusEl.hidden = true;
    (ocrProgress || ocrText).after(ocrStatusEl);
  }
  if (!ocrAiBtn && ocrConfirm) {
    ocrAiBtn = document.createElement("button");
    ocrAiBtn.type = "button";
    ocrAiBtn.className = "pill-btn btn-ghost";
    ocrAiBtn.hidden = true;
    ocrAiBtn.addEventListener("click", runOcrAiFallback);
    ocrConfirm.before(ocrAiBtn);
  }
}

function setOcrStatus(message) {
  ensureOcrFallbackUi();
  if (!ocrStatusEl) return;
  ocrStatusEl.textContent = message || "";
  ocrStatusEl.hidden = !message;
}

function showOcrFallback(reason) {
  ensureOcrFallbackUi();
  if (!ocrAiBtn) return;
  const lead = /[.!?]["')]?$/.test(String(reason).trim()) ? reason : `${reason}.`;
  const mustStayLocal = isAppOffline() || Boolean(getActiveNote()?.isPrivate);
  if (mustStayLocal) {
    if (lastNanoStatus === "available") {
      ocrAiBtn.textContent = "Read with Gemini Nano";
      ocrAiBtn.hidden = false;
      setOcrStatus(
        `${lead} This chat is Private or offline, so you can try on-device Gemini Nano. Nothing leaves your device.`
      );
    } else {
      ocrAiBtn.hidden = true;
      setOcrStatus(
        `${lead} Private and offline mode keep images on your device, and on-device AI isn't available here. ` +
          "Try a clearer, closer photo of printed text, or type the note."
      );
    }
    return;
  }
  ocrAiBtn.textContent = "Read with AI instead";
  ocrAiBtn.hidden = false;
  setOcrStatus(
    `${lead} You can try AI instead: it uses on-device Gemini Nano if available, otherwise it sends this image ` +
      "to Google's Gemini. Names and numbers inside an image can't be masked."
  );
}

async function runOcrAiFallback() {
  const file = pendingOcrFile;
  if (!file || ocrAbortController) return;
  const mustStayLocal = isAppOffline() || Boolean(getActiveNote()?.isPrivate);
  ocrAbortController = new AbortController();
  const controller = ocrAbortController;
  const { signal } = controller;
  if (ocrAiBtn) ocrAiBtn.disabled = true;
  setOcrStatus(
    mustStayLocal ? "Reading the image with Gemini Nano on your device…" : "Reading the image with AI…"
  );
  try {
    const dataUrl = await fileToThumbnailDataUrl(file, 1600);
    if (signal.aborted) return;
    const image = {
      name: file.name || "image",
      blob: dataUrlToBlob(dataUrl),
      base64: dataUrl.split(",")[1],
      mimeType: "image/jpeg",
    };
    const res = await runAI({
      prompt: OCR_AI_PROMPT,
      history: [],
      image,
      mode: mustStayLocal ? "ONLY_ON_DEVICE" : "PREFER_ON_DEVICE",
      signal,
      onStatus: (message) => setOcrStatus(message),
    });
    if (signal.aborted) return;
    const text = String(res.text || "").trim();
    recordStat(res.source, res.ms, new Blob([text]).size, 0, {
      task: "Read image text",
      reason: "Local OCR could not read the image, so the AI read it.",
    });
    const via = res.source === "on-device" ? "Gemini Nano on your device" : "Gemini in the cloud";
    if (!text || /^NO_TEXT\b/i.test(text)) {
      setOcrStatus(`${via} couldn't find readable text in this image.`);
    } else {
      if (ocrText) ocrText.value = text;
      if (ocrConfirm) ocrConfirm.disabled = false;
      setOcrStatus(`Text read by ${via}. Check it, then insert.`);
    }
  } catch (error) {
    if (error?.name !== "AbortError") {
      console.warn("[HybridNotes] AI image reading failed:", error);
      setOcrStatus(error?.message || "The AI could not read this image.");
    }
  } finally {
    if (ocrAbortController === controller) {
      ocrAbortController = null;
      if (ocrAiBtn) ocrAiBtn.disabled = false;
    }
  }
}

let imageChoiceFile = null;
const imageActionDialog = document.getElementById("image-action-dialog");
imageActionDialog.addEventListener("close", () => {
  imageChoiceFile = null;
  if (attachFileInput) attachFileInput.value = "";
});
document.getElementById("image-action-cancel").addEventListener("click", () => imageActionDialog.close());
document.getElementById("image-action-extract").addEventListener("click", () => {
  const file = imageChoiceFile;
  imageActionDialog.close();
  void handleIncomingFile(file, "extract");
});
document.getElementById("image-action-send").addEventListener("click", async () => {
  const file = imageChoiceFile;
  if (!file) return;
  const button = document.getElementById("image-action-send");
  button.disabled = true;
  try {
    await attachImageForAI(file);
    imageActionDialog.close();
    contentInput.focus();
  } finally { button.disabled = false; }
});

async function handleIncomingFile(file, imageAction = null) {
  if (!file) return;
  const isText =
    file.type.startsWith("text/") || /\.(txt|md|markdown|csv)$/i.test(file.name || "");
  if (isText) {
    const fileText = (await file.text()).trim();
    if (!fileText) return;
    const prefix = contentInput.value.trim() ? `${contentInput.value.trim()}\n\n` : "";
    contentInput.value = `${prefix}${fileText}`;
    const chat = getActiveNote();
    if (chat) {
      chat.draft = contentInput.value;
      saveNotes();
    }
    autoResizeEditor();
    contentInput.focus();
    return;
  }

  if (file.type.startsWith("image/") && !imageAction) {
    imageChoiceFile = file;
    imageActionDialog.showModal();
    return;
  }
  if (file.type.startsWith("image/")) {
    const requestId = ++ocrRequestId;
    pendingOcrFile = file;
    ocrAbortController?.abort();
    ocrAbortController = null;
    if (ocrModal && !ocrModal.open) ocrModal.showModal();
    if (ocrText) {
      ocrText.value = "";
      ocrText.disabled = true;
    }
    if (ocrConfirm) ocrConfirm.disabled = true;
    ensureOcrFallbackUi();
    if (ocrAiBtn) ocrAiBtn.hidden = true;
    setOcrStatus("Reading text on your device…");
    if (ocrProgress) {
      ocrProgress.hidden = false;
      ocrProgress.value = 0;
    }
    let failure = "";
    try {
      const result = await extractText(file, {
        lang: "eng",
        onProgress: (progress) => {
          if (requestId === ocrRequestId && ocrProgress) ocrProgress.value = progress;
        },
      });
      if (requestId !== ocrRequestId) return;
      if ((result.text || "").trim()) {
        if (ocrText) ocrText.value = result.text;
        if (ocrConfirm) ocrConfirm.disabled = false;
        if (Number.isFinite(result.confidence) && result.confidence < 55) {
          showOcrFallback("Local OCR wasn't confident about this text (handwriting is hard for it).");
        } else {
          setOcrStatus("Text found on your device. Check it, then insert.");
        }
      } else {
        failure = "Local OCR didn't find any text in this image.";
      }
    } catch (error) {
      console.warn("[HybridNotes] Local OCR failed:", error);
      failure = "Local text reading is unavailable.";
    } finally {
      if (requestId === ocrRequestId) {
        if (ocrText) ocrText.disabled = false;
        if (ocrProgress) ocrProgress.hidden = true;
      }
    }
    if (requestId !== ocrRequestId) return;
    if (failure) {
      showOcrFallback(failure);
      if (!ocrAiBtn.hidden) await runOcrAiFallback();
    }
  }
}

attachFileBtn?.addEventListener("click", () => {
  setAddPopoverOpen(false);
  attachFileInput?.click();
});
attachFileInput?.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (file) handleIncomingFile(file);
});
cameraCaptureBtn?.addEventListener("click", () => {
  setAddPopoverOpen(false);
  cameraCaptureInput?.click();
});
cameraCaptureInput?.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (file) handleIncomingFile(file);
  cameraCaptureInput.value = "";
});
attachmentRemoveBtn?.addEventListener("click", clearPendingAttachment);
ocrClose?.addEventListener("click", () => ocrModal?.close());
ocrModal?.addEventListener("close", () => {
  ++ocrRequestId;
  pendingOcrFile = null;
  if (attachFileInput) attachFileInput.value = "";
  ocrAbortController?.abort();
  ocrAbortController = null;
});
ocrModal?.addEventListener("click", (event) => {
  if (event.target === ocrModal) ocrModal.close();
});
ocrConfirm?.addEventListener("click", async () => {
  const extracted = ocrText?.value.trim();
  if (!extracted) return;
  appendToDraft(extracted);
  ocrModal?.close();
  pendingOcrFile = null;
  clearPendingAttachment();
});

let speechRecognition = null;
let isRecordingVoiceNote = false;
let hasVoiceTranscript = false;
let voiceNoteBaseDraft = "";
let voiceFinalTranscript = "";

let voiceStopChip = null;

function syncVoiceStopChip(isRecording) {
  if (!voiceNoteStatus) return;
  if (!voiceStopChip) {
    voiceStopChip = document.createElement("button");
    voiceStopChip.type = "button";
    voiceStopChip.className = "voice-stop-chip";
    voiceStopChip.setAttribute("aria-label", "Stop recording");
    voiceStopChip.innerHTML =
      '<span class="voice-stop-dot" aria-hidden="true"></span><span>Recording… Stop</span>';
    voiceStopChip.addEventListener("click", stopVoiceNote);
    voiceNoteStatus.after(voiceStopChip);
  }
  voiceStopChip.hidden = !isRecording;
}

function setVoiceNoteButtonLabel(label) {
  if (!voiceNoteBtn) return;
  voiceNoteBtn.setAttribute("aria-label", label);
  voiceNoteBtn.setAttribute("title", label);
  voiceNoteBtn.querySelector("span").textContent = label;
  syncVoiceStopChip(label === "Stop recording");
}

function stopVoiceNote() {
  if (!speechRecognition || !isRecordingVoiceNote) return;
  isRecordingVoiceNote = false;
  voiceNoteBtn?.setAttribute("aria-pressed", "false");
  setVoiceNoteButtonLabel("Record a voice note");
  speechRecognition.stop();
}

const SPEECH_ERROR_MESSAGES = {
  "not-allowed": "Microphone access is blocked. Allow it in the browser's site settings, then try again.",
  "service-not-allowed": "Speech recognition is blocked in this browser or by a policy.",
  "audio-capture": "No microphone was found. Check that one is connected and selected in your system sound settings.",
  "no-speech": "No speech was detected. Check that the right microphone is selected, then try again.",
  "network": "Couldn't reach the speech service. Browser dictation needs an internet connection.",
  "language-not-supported": "This language isn't supported for voice notes.",
};

async function prepareLocalSpeech(SpeechRecognitionAPI, lang) {
  if (typeof SpeechRecognitionAPI.available !== "function") return false;
  try {
    const status = await SpeechRecognitionAPI.available({ langs: [lang], processLocally: true });
    if (status === "unavailable") return false;
    if (status !== "available") {
      setVoiceNoteStatus("Downloading the on-device speech pack…");
      return Boolean(await SpeechRecognitionAPI.install({ langs: [lang], processLocally: true }));
    }
    return true;
  } catch {
    return false;
  }
}

voiceNoteBtn?.addEventListener("click", async () => {
  if (isRecordingVoiceNote) {
    stopVoiceNote();
    return;
  }

  const SpeechRecognitionAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognitionAPI) {
    setVoiceNoteStatus("Voice transcription is not supported by this browser.");
    return;
  }

  const lang = navigator.language || "en-US";
  const mustStayLocal = isAppOffline() || Boolean(getActiveNote()?.isPrivate);
  if (mustStayLocal && !(await prepareLocalSpeech(SpeechRecognitionAPI, lang))) {
    setVoiceNoteStatus(
      "Private and offline mode need on-device speech recognition, which isn't available here. Turn off Private mode to use online dictation, or type your note."
    );
    return;
  }

  speechRecognition = new SpeechRecognitionAPI();
  speechRecognition.continuous = true;
  speechRecognition.interimResults = true;
  speechRecognition.lang = lang;
  if (mustStayLocal) speechRecognition.processLocally = true;

  speechRecognition.onresult = (event) => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const text = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        voiceFinalTranscript = `${voiceFinalTranscript} ${text}`.replace(/\s+/g, " ").trim();
      } else {
        interim += text;
      }
    }
    const spoken = `${voiceFinalTranscript} ${interim}`.trim();
    if (spoken) {
      hasVoiceTranscript = true;
      updateVoiceDraft(spoken);
    }
  };

  speechRecognition.onerror = (event) => {
    console.warn("[HybridNotes] Speech error:", event.error, event.message);
    setVoiceNoteStatus(
      SPEECH_ERROR_MESSAGES[event.error] || `Voice transcription failed: ${event.error}.`
    );
    isRecordingVoiceNote = false;
    voiceNoteBtn.setAttribute("aria-pressed", "false");
    setVoiceNoteButtonLabel("Record a voice note");
  };

  speechRecognition.onend = () => {
    // Chrome ends sessions on its own after a pause. Keep going until the user presses stop.
    if (isRecordingVoiceNote) {
      try {
        speechRecognition.start();
        return;
      } catch {
        // fall through and finish normally
      }
    }
    isRecordingVoiceNote = false;
    voiceNoteBtn?.setAttribute("aria-pressed", "false");
    setVoiceNoteButtonLabel("Record a voice note");
    if (voiceNoteStatus.textContent.startsWith("Listening")) {
      setVoiceNoteStatus(
        hasVoiceTranscript
          ? "Voice note added to your draft."
          : "Nothing was transcribed. Check your microphone and internet connection, then try again."
      );
    }
  };

  hasVoiceTranscript = false;
  voiceFinalTranscript = "";
  voiceNoteBaseDraft = contentInput.value;
  setVoiceNoteStatus(
    mustStayLocal
      ? "Listening… Speech is processed on your device."
      : "Listening… Browser dictation may send audio to an online service."
  );
  isRecordingVoiceNote = true;
  voiceNoteBtn.setAttribute("aria-pressed", "true");
  setVoiceNoteButtonLabel("Stop recording");
  try {
    speechRecognition.start();
  } catch (error) {
    isRecordingVoiceNote = false;
    voiceNoteBtn.setAttribute("aria-pressed", "false");
    setVoiceNoteButtonLabel("Record a voice note");
    setVoiceNoteStatus(error?.message || "Could not start voice transcription.");
  }
});

editorWrapEl?.addEventListener("dragover", (e) => {
  e.preventDefault();
  editorWrapEl.classList.add("is-dragover");
});
editorWrapEl?.addEventListener("dragleave", () => {
  editorWrapEl.classList.remove("is-dragover");
});
editorWrapEl?.addEventListener("drop", (e) => {
  e.preventDefault();
  editorWrapEl.classList.remove("is-dragover");
  const file = e.dataTransfer?.files?.[0];
  if (file) handleIncomingFile(file);
});

contentInput?.addEventListener("paste", (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) {
        e.preventDefault();
        handleIncomingFile(file);
        break;
      }
    }
  }
});

// === Export Markdown (.md) & Anki (.csv) ===
function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function buildReadableExport(format) {
  const chat = getActiveNote();
  const title = chat?.title || "Untitled Study Note";
  const sections = [format === "md" ? `# ${title}` : title];
  for (const msg of chat?.messages || []) {
    if (msg.role === "user") {
      sections.push(format === "md" ? `## Prompt (${msg.taskLabel || "Note"})\n\n${msg.text || ""}` : `\nPROMPT (${msg.taskLabel || "Note"})\n${msg.text || ""}`);
    } else if (msg.quizItems?.length) {
      const heading = format === "md" ? "## Quiz" : "\nQUIZ";
      sections.push(heading);
      msg.quizItems.forEach((item, idx) => {
        const options = (item.options || []).map((option, oIdx) =>
          format === "md"
            ? `- ${String.fromCharCode(65 + oIdx)}. ${option}${oIdx === item.answerIndex ? " *(Correct)*" : ""}`
            : `${String.fromCharCode(65 + oIdx)}. ${option}${oIdx === item.answerIndex ? " (Correct)" : ""}`
        ).join("\n");
        sections.push(format === "md"
          ? `### ${idx + 1}. ${item.q}\n\n${options}\n\n**Explanation:** ${item.explanation || ""}`
          : `${idx + 1}. ${item.q}\n${options}\nExplanation: ${item.explanation || ""}`);
      });
    } else if (msg.text) {
      sections.push(format === "md"
        ? `## Response (${msg.badgeText || "AI"})\n\n${msg.text}`
        : `\nRESPONSE (${msg.badgeText || "AI"})\n${msg.text}`);
    }
  }
  const due = getDueStudyLoopItems(notes);
  if (due.length) {
    sections.push(format === "md" ? "## Due Review Cards" : "\nDUE REVIEW CARDS");
    due.forEach((entry, idx) => {
      const item = entry.item;
      sections.push(format === "md"
        ? `### ${idx + 1}. ${item.q}\n\n**Answer:** ${item.options?.[item.answerIndex] || ""}\n\n**Explanation:** ${item.explanation || ""}`
        : `${idx + 1}. ${item.q}\nAnswer: ${item.options?.[item.answerIndex] || ""}\nExplanation: ${item.explanation || ""}`);
    });
  }
  return sections.join(format === "md" ? "\n\n" : "\n\n");
}

function safeSlug(title) {
  return (title || "hybridnotes-study")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "hybridnotes-study";
}

function csvEscape(val) {
  const s = String(val ?? "").replace(/"/g, '""');
  return `"${s}"`;
}

document.getElementById("export-md-btn")?.addEventListener("click", () => {
  const chat = getActiveNote();
  if (!chat) return;
  const lines = [`# ${chat.title || "Untitled Study Note"}`, ""];
  for (const msg of chat.messages || []) {
    if (msg.role === "user") {
      lines.push(`## Prompt (${msg.taskLabel || "Note"})`, "", msg.text || "", "");
    } else if (msg.quizItems?.length) {
      lines.push(`## Quiz (${msg.badgeText || "AI"})`, "");
      msg.quizItems.forEach((item, idx) => {
        lines.push(`${idx + 1}. **${item.q}**`);
        (item.options || []).forEach((opt, oIdx) => {
          const mark = oIdx === item.answerIndex ? " *(Answer)*" : "";
          lines.push(`   - ${String.fromCharCode(65 + oIdx)}. ${opt}${mark}`);
        });
        if (item.explanation) lines.push(`   - _Why:_ ${item.explanation}`);
        lines.push("");
      });
    } else if (msg.text) {
      lines.push(`## Response (${msg.badgeText || "AI"})`, "", msg.text, "");
    }
  }
  triggerDownload(`${safeSlug(chat.title)}.md`, lines.join("\n"), "text/markdown;charset=utf-8");
});

document.getElementById("profile-export-txt-btn")?.addEventListener("click", () => {
  const chat = getActiveNote();
  if (!chat) return;
  triggerDownload(`${safeSlug(chat.title)}.txt`, buildReadableExport("txt"), "text/plain;charset=utf-8");
});

document.getElementById("profile-export-md-btn")?.addEventListener("click", () => {
  const chat = getActiveNote();
  if (!chat) return;
  triggerDownload(`${safeSlug(chat.title)}.md`, buildReadableExport("md"), "text/markdown;charset=utf-8");
});

document.getElementById("profile-export-pdf-btn")?.addEventListener("click", () => {
  const chat = getActiveNote();
  if (!chat) return;
  const printArea = document.getElementById("hn-print-area");
  if (!printArea) return;
  printArea.innerHTML = escapeHtml(buildReadableExport("txt"))
    .replace(/^(.+)$/gm, "<p>$1</p>")
    .replace(/<p><\/p>/g, "");
  printArea.hidden = false;
  window.print();
  printArea.hidden = true;
});

function exportAnkiFromQuizItems(items, filename) {
  if (!items.length) {
    alert("No Quiz Me cards found yet. Generate a Quiz Me set first to export Anki flashcards.");
    return;
  }
  const rows = ["Front,Back,Explanation"];
  for (const item of items) {
    const answer = item.options?.[item.answerIndex] || "";
    rows.push([csvEscape(item.q), csvEscape(answer), csvEscape(item.explanation || "")].join(","));
  }
  triggerDownload(filename, rows.join("\n"), "text/csv;charset=utf-8");
}

document.getElementById("export-anki-btn")?.addEventListener("click", () => {
  const chat = getActiveNote();
  const chatCards = [];
  for (const msg of chat?.messages || []) {
    if (Array.isArray(msg.quizItems)) chatCards.push(...msg.quizItems);
  }
  const items = chatCards.length ? chatCards : getStudyLoopItems(notes).map((x) => x.item);
  exportAnkiFromQuizItems(items, `${safeSlug(chat?.title)}-anki.csv`);
});

document.getElementById("study-loop-weak-btn")?.addEventListener("click", () => {
  openStudyLoop({ weakSpotOnly: true });
});

document.getElementById("study-loop-export-anki-btn")?.addEventListener("click", () => {
  const items = getStudyLoopItems(notes).map((x) => x.item);
  exportAnkiFromQuizItems(items, "hybridnotes-study-loop-anki.csv");
});

// === Why Hybrid? Live Split View Toggle ===
const toggleHybridCompareBtn = document.getElementById("toggle-hybrid-compare-btn");
const hybridCompareView = document.getElementById("hybrid-compare-view");
toggleHybridCompareBtn?.addEventListener("click", () => {
  if (!hybridCompareView) return;
  const nextHidden = !hybridCompareView.hidden;
  hybridCompareView.hidden = nextHidden;
  toggleHybridCompareBtn.setAttribute("aria-expanded", String(!nextHidden));
});
document.getElementById("usage-privacy-link")?.addEventListener("click", () => {
  showView("privacy");
});

// === Live 3D Hero & Touchable Surface Controller ===
function initTouchable3DSurfaces() {
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  if (reducedMotion) return;

  const surfaces = document.querySelectorAll(
    ".hero-mockup, .bento-card, .experience-card-blue, .landing-title-tile"
  );

  surfaces.forEach((el) => {
    el.classList.add("touch-3d");
    const isTile = el.classList.contains("landing-title-tile");
    const maxTilt = isTile ? 10 : 5.5;
    let rafId = null;

    const updateTilt = (clientX, clientY) => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const px = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const py = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      const tiltY = (px - 0.5) * maxTilt * 2;
      const tiltX = (0.5 - py) * maxTilt * 2;

      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        el.classList.add("is-interacting");
        el.style.setProperty("--tilt-x", `${tiltX.toFixed(2)}deg`);
        el.style.setProperty("--tilt-y", `${tiltY.toFixed(2)}deg`);
        el.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
        el.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
        el.style.setProperty("--glow-opacity", "1");
      });
    };

    const resetTilt = () => {
      if (rafId) cancelAnimationFrame(rafId);
      el.classList.remove("is-interacting");
      el.style.setProperty("--tilt-x", "0deg");
      el.style.setProperty("--tilt-y", "0deg");
      el.style.setProperty("--glow-opacity", "0");
    };

    el.addEventListener("pointermove", (e) => {
      updateTilt(e.clientX, e.clientY);
    });
    el.addEventListener("pointerdown", (e) => {
      updateTilt(e.clientX, e.clientY);
    });
    el.addEventListener("pointerleave", resetTilt);
    el.addEventListener("pointerup", resetTilt);
    el.addEventListener("pointercancel", resetTilt);
  });
}

initTouchable3DSurfaces();



const chatMenuBtn = document.getElementById("chat-menu-btn");
const chatMenuPopover = document.getElementById("chat-menu-popover");
const chatRenameBtn = document.getElementById("chat-rename-btn");
const chatDeleteBtn = document.getElementById("chat-delete-btn");

function setChatMenuOpen(open) {
  if (!chatMenuBtn || !chatMenuPopover) return;
  chatMenuPopover.hidden = !open;
  chatMenuBtn.setAttribute("aria-expanded", String(open));
}

chatMenuBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  setChatMenuOpen(chatMenuPopover.hidden);
});

chatMenuPopover?.addEventListener("click", () => {
  setChatMenuOpen(false);
});

document.addEventListener("click", (e) => {
  if (!chatMenuPopover?.hidden && !chatMenuPopover.contains(e.target) && e.target !== chatMenuBtn) {
    setChatMenuOpen(false);
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !chatMenuPopover?.hidden) {
    setChatMenuOpen(false);
    chatMenuBtn?.focus();
  }
});

chatRenameBtn?.addEventListener("click", () => {
  const titleInput = document.getElementById("note-title");
  titleInput?.focus();
  titleInput?.select();
});

chatDeleteBtn?.addEventListener("click", () => {
  // Trigger the active chat's delete action in the sidebar
  document.querySelector(".note-row.active .note-delete-btn")?.click();
});
