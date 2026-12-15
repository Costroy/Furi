/**
 * Furi For All — Mobile PWA Controller (Phase 3)
 * Zero-framework Vanilla JS app sharing `core/storage.js`, `core/resolver.js`,
 * `utils/license.js`, `config.js`, and `src/touch-reader.js`.
 */

import {
  IS_ADMIN,
  IS_PLAY_STORE,
  DEFAULT_PLAN,
  CHECKOUT_URLS,
  SUPPORT_EMAIL,
} from "./config.js";
import storage from "./core/storage.js";
import {
  configureResolver,
  loadLocalDict,
  lookupHoveredWord,
  translateSentenceWithGoogle,
  scanWordsByJlpt,
} from "./core/resolver.js";
import { validateLicenseKey } from "./utils/license.js";
import { createTouchReader, DEFAULT_TOUCH_SETTINGS } from "./src/touch-reader.js";
import { SAMPLE_TEXTS } from "./samples.js";

const STORAGE_KEYS = {
  USER_PLAN: "userPlan",
  HOVER_SETTINGS: "hoverSettings",
  SAVED_WORDS: "savedWords",
  TARGET_JLPT: "targetJlpt",
  LICENSE_KEY: "licenseKey",
  LICENSE_CHECKED_AT: "licenseCheckedAt",
  FONT_SIZE: "readerFontSize",
  CUSTOM_ARTICLE: "customArticle",
  RECENT_PAGES: "recentPages",
};

const MASTERY_MS = 21 * 24 * 60 * 60 * 1000;
const LICENSE_RECHECK_MS = 24 * 60 * 60 * 1000;
const PLAN_LABELS = { free: "◆ FREE", reader: "◆ PRO", pro: "◆ SUPER" };

// DOM References
const planBadge = document.getElementById("planBadge");
const headerThemeBtn = document.getElementById("headerThemeBtn");
const modeTextBtn = document.getElementById("modeTextBtn");
const modeWebBtn = document.getElementById("modeWebBtn");
const textModeView = document.getElementById("textModeView");
const webModeView = document.getElementById("webModeView");
const webUrlForm = document.getElementById("webUrlForm");
const webUrlInput = document.getElementById("webUrlInput");
const recentPagesSection = document.getElementById("recentPagesSection");
const recentPagesList = document.getElementById("recentPagesList");
const webBookmarksHome = document.getElementById("webBookmarksHome");
const webFrameWrap = document.getElementById("webFrameWrap");
const webFrame = document.getElementById("webFrame");
const webBackHomeBtn = document.getElementById("webBackHomeBtn");
const webCurrentHost = document.getElementById("webCurrentHost");
const webOpenExternalBtn = document.getElementById("webOpenExternalBtn");
const bookmarkBtns = Array.from(document.querySelectorAll(".bookmark-card[data-url]"));

const openPasteBtn = document.getElementById("openPasteBtn");
const txtFileInput = document.getElementById("txtFileInput");
const toggleSamplesBtn = document.getElementById("toggleSamplesBtn");
const toolbarScanBtn = document.getElementById("toolbarScanBtn");
const samplesBar = document.getElementById("samplesBar");
const offlineDictStatus = document.getElementById("offlineDictStatus");
const articleLevelBadge = document.getElementById("articleLevelBadge");
const articleTitle = document.getElementById("articleTitle");
const readerCanvas = document.getElementById("readerCanvas");

// Thumb Dock & Quick Menu
const thumbDock = document.querySelector(".thumb-dock");
const fabToggleFuri = document.getElementById("fabToggleFuri");
const fabScan = document.getElementById("fabScan");
const fabQuickMenu = document.getElementById("fabQuickMenu");
const fabSettings = document.getElementById("fabSettings");
const fabSheet = document.getElementById("fabSheet");
const dockDeckBadge = document.getElementById("dockDeckBadge");

const quickMenuPopover = document.getElementById("quickMenuPopover");
const qmCloseBtn = document.getElementById("qmCloseBtn");
const qmHiraBtn = document.getElementById("qmHiraBtn");
const qmRomajiBtn = document.getElementById("qmRomajiBtn");
const qmTransToggle = document.getElementById("qmTransToggle");
const qmTransLock = document.getElementById("qmTransLock");
const qmFontDownBtn = document.getElementById("qmFontDownBtn");
const qmFontUpBtn = document.getElementById("qmFontUpBtn");
const qmFontVal = document.getElementById("qmFontVal");
const qmThemeAutoBtn = document.getElementById("qmThemeAutoBtn");
const qmThemeDarkBtn = document.getElementById("qmThemeDarkBtn");
const qmThemeLightBtn = document.getElementById("qmThemeLightBtn");

// Bottom Sheet
const sheetBackdrop = document.getElementById("sheetBackdrop");
const bottomSheet = document.getElementById("bottomSheet");
const closeSheetBtn = document.getElementById("closeSheetBtn");
const tabBtns = Array.from(document.querySelectorAll(".sheet-tab"));
const deckCountBadge = document.getElementById("deckCountBadge");
const views = {
  reader: document.getElementById("viewReader"),
  deck: document.getElementById("viewDeck"),
  plans: document.getElementById("viewPlans"),
  settings: document.getElementById("viewSettings"),
};

// Reader Scanner
const jlptBadgePill = document.getElementById("jlptBadgePill");
const scanTargetLabel = document.getElementById("scanTargetLabel");
const jlptBtns = Array.from(document.querySelectorAll(".jlpt-btn"));
const scanPageBtn = document.getElementById("scanPageBtn");
const scanProgressCard = document.getElementById("scanProgressCard");
const scanProgressPct = document.getElementById("scanProgressPct");
const scanBarFill = document.getElementById("scanBarFill");
const scanResultsWrap = document.getElementById("scanResultsWrap");
const scanSummaryText = document.getElementById("scanSummaryText");
const addAllScanBtn = document.getElementById("addAllScanBtn");
const scanList = document.getElementById("scanList");

// Remember & Flashcards
const masteryLockBadge = document.getElementById("masteryLockBadge");
const masteryPercent = document.getElementById("masteryPercent");
const masteryStats = document.getElementById("masteryStats");
const masteryBarFill = document.getElementById("masteryBarFill");
const masteryHint = document.getElementById("masteryHint");
const startFlashcardsBtn = document.getElementById("startFlashcardsBtn");
const clearDeckBtn = document.getElementById("clearDeckBtn");
const deckList = document.getElementById("deckList");

const flashcardsOverlay = document.getElementById("flashcardsOverlay");
const fcProgress = document.getElementById("fcProgress");
const fcExitBtn = document.getElementById("fcExitBtn");
const fcCard = document.getElementById("fcCard");
const fcJlpt = document.getElementById("fcJlpt");
const fcWord = document.getElementById("fcWord");
const fcTapHint = document.getElementById("fcTapHint");
const fcBack = document.getElementById("fcBack");
const fcReading = document.getElementById("fcReading");
const fcMeaning = document.getElementById("fcMeaning");
const fcSentence = document.getElementById("fcSentence");
const fcAgainBtn = document.getElementById("fcAgainBtn");
const fcKnownBtn = document.getElementById("fcKnownBtn");

// Plans & Settings
const badgeFreeActive = document.getElementById("badgeFreeActive");
const badgeProActive = document.getElementById("badgeProActive");
const badgeSuperActive = document.getElementById("badgeSuperActive");
const cardFreeBtn = document.getElementById("cardFreeBtn");
const cardProBtn = document.getElementById("cardProBtn");
const cardSuperBtn = document.getElementById("cardSuperBtn");
const plansLicenseInput = document.getElementById("plansLicenseInput");
const plansActivateBtn = document.getElementById("plansActivateBtn");
const plansLicenseStatus = document.getElementById("plansLicenseStatus");

const setEnabledToggle = document.getElementById("setEnabledToggle");
const setHiraBtn = document.getElementById("setHiraBtn");
const setRomajiBtn = document.getElementById("setRomajiBtn");
const setThemeAutoBtn = document.getElementById("setThemeAutoBtn");
const setThemeLightBtn = document.getElementById("setThemeLightBtn");
const setThemeDarkBtn = document.getElementById("setThemeDarkBtn");
const setTransRow = document.getElementById("setTransRow");
const setTransToggle = document.getElementById("setTransToggle");
const setTransLock = document.getElementById("setTransLock");

const customColorsToggle = document.getElementById("customColorsToggle");
const colorsLockBadge = document.getElementById("colorsLockBadge");
const colorPickersWrap = document.getElementById("colorPickersWrap");
const colorBgInput = document.getElementById("colorBgInput");
const colorFuriInput = document.getElementById("colorFuriInput");
const colorTradInput = document.getElementById("colorTradInput");
const resetColorsBtn = document.getElementById("resetColorsBtn");

const licenseKeyInput = document.getElementById("licenseKeyInput");
const activateLicenseBtn = document.getElementById("activateLicenseBtn");
const deactivateLicenseBtn = document.getElementById("deactivateLicenseBtn");
const licenseStatus = document.getElementById("licenseStatus");
const contactSupportBtn = document.getElementById("contactSupportBtn");
const reportBugBtn = document.getElementById("reportBugBtn");

const adminCard = document.getElementById("adminCard");
const adminFreeBtn = document.getElementById("adminFreeBtn");
const adminProBtn = document.getElementById("adminProBtn");
const adminSuperBtn = document.getElementById("adminSuperBtn");
const adminStatus = document.getElementById("adminStatus");

// Paste Modal
const pasteModal = document.getElementById("pasteModal");
const closePasteBtn = document.getElementById("closePasteBtn");
const pasteTitleInput = document.getElementById("pasteTitleInput");
const pasteTextarea = document.getElementById("pasteTextarea");
const clearPasteBtn = document.getElementById("clearPasteBtn");
const applyPasteBtn = document.getElementById("applyPasteBtn");

// State
let userPlan = DEFAULT_PLAN;
let settings = {
  ...DEFAULT_TOUCH_SETTINGS,
  customColors: { ...DEFAULT_TOUCH_SETTINGS.customColors },
};
let targetJlpt = "N3";
let readerFontSize = 19;
let activeSheetTab = "reader";
let currentMainMode = "web";
let currentArticleTitle = SAMPLE_TEXTS[2].title;
let currentSampleId = SAMPLE_TEXTS[2].id; // Default N3 sample
let lastScannedWords = [];
let fcQueue = [];
let fcIndex = 0;

/* ==================== TOUCH READER & RESOLVER INIT ==================== */

configureResolver({ dictUrl: "./data/dict.json" });

const touchReader = createTouchReader({
  container: readerCanvas,
  lookupWord: lookupHoveredWord,
  translateSentence: translateSentenceWithGoogle,
  storage,
  defaultPlan: DEFAULT_PLAN,
  isPlayStore: IS_PLAY_STORE,
  onOpenPlans: () => openSheet("plans"),
});

const MOON_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
const SUN_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>';

/* ==================== UI HELPERS ==================== */

function isEffectiveDark() {
  const theme = settings.theme || "auto";
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return Boolean(window.matchMedia?.("(prefers-color-scheme: dark)")?.matches);
}

function applyAppTheme() {
  const theme = settings.theme || "auto";
  if (theme === "light" || theme === "dark") {
    document.documentElement.dataset.theme = theme;
  } else {
    delete document.documentElement.dataset.theme;
  }
  if (headerThemeBtn) {
    headerThemeBtn.innerHTML = isEffectiveDark() ? MOON_SVG : SUN_SVG;
  }
}

function applyFontSize(px) {
  readerFontSize = Math.max(15, Math.min(28, Number(px) || 19));
  document.documentElement.style.setProperty("--reader-font-size", `${readerFontSize}px`);
  qmFontVal.textContent = `${readerFontSize}px`;
}

function updateScanTargetHeading() {
  if (!scanTargetLabel) return;
  scanTargetLabel.textContent = `Scanning text: ${currentArticleTitle}`;
}

function renderArticle({ title, level, body }) {
  const cleanTitle = title || "Custom Japanese Text";
  currentArticleTitle = cleanTitle;
  articleTitle.textContent = cleanTitle;
  articleLevelBadge.textContent = level || "TEXT";
  updateScanTargetHeading();
  readerCanvas.replaceChildren();

  const paragraphs = String(body || "")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) {
    const p = document.createElement("p");
    p.textContent = "Paste any Japanese text using the button above to start reading.";
    readerCanvas.appendChild(p);
    return;
  }

  for (const para of paragraphs) {
    const p = document.createElement("p");
    p.textContent = para;
    readerCanvas.appendChild(p);
  }
}

function renderSamplesBar() {
  samplesBar.replaceChildren();
  for (const sample of SAMPLE_TEXTS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `sample-chip${sample.id === currentSampleId ? " active" : ""}`;
    btn.innerHTML = `<span class="jlpt-badge">${sample.level}</span><span>${sample.title.split("—")[0].trim()}</span>`;
    btn.addEventListener("click", async () => {
      currentSampleId = sample.id;
      renderArticle(sample);
      renderSamplesBar();
      samplesBar.classList.add("hidden");
      await storage.remove(STORAGE_KEYS.CUSTOM_ARTICLE);
    });
    samplesBar.appendChild(btn);
  }
}

function closeQuickMenu() {
  quickMenuPopover.classList.add("hidden");
  fabQuickMenu.classList.remove("active-tool");
  thumbDock?.classList.remove("dock-engaged");
}

function openSheet(tabName = activeSheetTab) {
  closeQuickMenu();
  touchReader.hidePopup();
  touchReader.hideSelectionPopup();
  activeSheetTab = tabName;
  sheetBackdrop.classList.remove("hidden");
  bottomSheet.classList.remove("hidden");
  switchSheetTab(tabName);
}

function closeSheet() {
  sheetBackdrop.classList.add("hidden");
  bottomSheet.classList.add("hidden");
}

function switchSheetTab(tabName) {
  activeSheetTab = tabName;
  for (const [name, el] of Object.entries(views)) {
    el.classList.toggle("hidden", name !== tabName);
  }
  for (const btn of tabBtns) {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  }
  if (tabName === "reader") updateScanTargetHeading();
  if (tabName === "deck") renderDeckView();
  if (tabName === "plans") renderPlansUI();
}

function renderAllUI() {
  applyAppTheme();

  // Plan pill
  planBadge.textContent = PLAN_LABELS[userPlan] || "◆ FREE";
  planBadge.className = `plan-pill plan-${userPlan}`;

  // Dock Furigana state
  fabToggleFuri.classList.toggle("active", Boolean(settings.enabled));

  // Quick menu & Settings sync
  const isFree = userPlan === "free";
  const isSuper = userPlan === "pro";

  qmHiraBtn.classList.toggle("active", settings.readingMode === "hiragana");
  qmRomajiBtn.classList.toggle("active", settings.readingMode === "romaji");
  setHiraBtn.classList.toggle("active", settings.readingMode === "hiragana");
  setRomajiBtn.classList.toggle("active", settings.readingMode === "romaji");

  const theme = settings.theme || "auto";
  qmThemeAutoBtn.classList.toggle("active", theme === "auto");
  qmThemeDarkBtn.classList.toggle("active", theme === "dark");
  qmThemeLightBtn.classList.toggle("active", theme === "light");
  setThemeAutoBtn.classList.toggle("active", theme === "auto");
  setThemeDarkBtn.classList.toggle("active", theme === "dark");
  setThemeLightBtn.classList.toggle("active", theme === "light");

  setEnabledToggle.checked = Boolean(settings.enabled);
  qmTransToggle.checked = Boolean(settings.showTranslation);
  qmTransToggle.disabled = isFree;
  qmTransLock.classList.toggle("hidden", !isFree);

  setTransToggle.checked = Boolean(settings.showTranslation);
  setTransToggle.disabled = isFree;
  setTransRow.classList.toggle("locked", isFree);
  setTransLock.classList.toggle("hidden", !isFree);

  // Custom Popup Colors (Super)
  const cc = { ...DEFAULT_TOUCH_SETTINGS.customColors, ...(settings.customColors || {}) };
  customColorsToggle.checked = Boolean(cc.enabled);
  customColorsToggle.disabled = !isSuper;
  colorsLockBadge.classList.toggle("hidden", isSuper);
  colorPickersWrap.classList.toggle("disabled", !isSuper || !cc.enabled);
  colorBgInput.value = cc.bg;
  colorFuriInput.value = cc.furi;
  colorTradInput.value = cc.trad;
  resetColorsBtn.disabled = !isSuper;

  // Scanner button
  scanPageBtn.textContent = isSuper ? "Remember this Page" : "Unlock Page Scanner · Super";
  jlptBadgePill.textContent = targetJlpt === "ALL" ? "All" : targetJlpt;
  for (const btn of jlptBtns) {
    btn.classList.toggle("active", btn.dataset.jlpt === targetJlpt);
  }

  // Admin card
  if (adminCard) {
    adminCard.classList.toggle("hidden", !IS_ADMIN);
    adminFreeBtn?.classList.toggle("active", userPlan === "free");
    adminProBtn?.classList.toggle("active", userPlan === "reader");
    adminSuperBtn?.classList.toggle("active", userPlan === "pro");
  }

  deactivateLicenseBtn.classList.toggle("hidden", !licenseKeyInput.value.trim());

  renderPlansUI();
}

function renderPlansUI() {
  badgeFreeActive.classList.toggle("hidden", userPlan !== "free");
  badgeProActive.classList.toggle("hidden", userPlan !== "reader");
  badgeSuperActive.classList.toggle("hidden", userPlan !== "pro");

  cardFreeBtn.disabled = userPlan === "free";
  cardFreeBtn.textContent = userPlan === "free" ? "Active Plan" : "Select Free";

  if (IS_PLAY_STORE) {
    // Google Play Payments Policy compliance: hide external checkout links & prices
    cardProBtn.classList.add("hidden");
    cardSuperBtn.classList.add("hidden");
    for (const priceEl of document.querySelectorAll(".plan-card-pro .plan-price, .plan-card-super .plan-price")) {
      priceEl.classList.add("hidden");
    }
  } else {
    cardProBtn.classList.remove("hidden");
    cardSuperBtn.classList.remove("hidden");
    cardProBtn.disabled = userPlan === "reader";
    cardProBtn.textContent = userPlan === "reader" ? "Active Plan" : "Get your Pro Key";

    cardSuperBtn.disabled = userPlan === "pro";
    cardSuperBtn.textContent = userPlan === "pro" ? "Active Plan" : "Get your Super Key";
  }
}

async function updateSettings(patch) {
  settings = {
    ...settings,
    ...patch,
    customColors: {
      ...settings.customColors,
      ...(patch.customColors || {}),
    },
  };
  touchReader.setSettings(settings);
  await storage.set({ [STORAGE_KEYS.HOVER_SETTINGS]: settings });
  renderAllUI();
}

async function setPlan(nextPlan) {
  userPlan = nextPlan;
  touchReader.setPlan(nextPlan);
  await storage.set({ [STORAGE_KEYS.USER_PLAN]: nextPlan });
  renderAllUI();
  if (!views.deck.classList.contains("hidden")) renderDeckView();
}

/* ==================== JLPT SCANNER ==================== */

async function saveWordsBulk(entries) {
  const data = await storage.get(STORAGE_KEYS.SAVED_WORDS);
  const existing = Array.isArray(data?.[STORAGE_KEYS.SAVED_WORDS])
    ? data[STORAGE_KEYS.SAVED_WORDS]
    : [];
  const map = new Map(existing.map((w) => [w.word, w]));
  const now = Date.now();

  for (const entry of entries) {
    const prev = map.get(entry.word);
    map.set(entry.word, {
      word: entry.word,
      reading: entry.reading || "",
      romaji: entry.romaji || "",
      meaning: entry.meaning || "",
      jlpt: entry.jlpt || "",
      sentence: entry.sentence || prev?.sentence || entry.word,
      savedAt: prev?.savedAt || now,
      lastClickedAt: now,
      clickCount: (prev?.clickCount || 0) + 1,
      manualMastered: false,
    });
  }

  const next = Array.from(map.values()).sort(
    (a, b) => (b.lastClickedAt || b.savedAt) - (a.lastClickedAt || a.savedAt)
  );
  await storage.set({ [STORAGE_KEYS.SAVED_WORDS]: next });
  await updateDeckBadges();
}

function renderScanResults() {
  scanList.replaceChildren();
  const label = targetJlpt === "ALL" ? "Japanese" : targetJlpt;
  scanSummaryText.textContent =
    lastScannedWords.length > 0
      ? `Found ${lastScannedWords.length} ${label} words`
      : `No ${label} words found in current text`;
  addAllScanBtn.disabled = lastScannedWords.length === 0;
  addAllScanBtn.textContent = `+ Add All (${lastScannedWords.length})`;

  for (const item of lastScannedWords) {
    const card = document.createElement("div");
    card.className = "word-item";
    const readingText =
      settings.readingMode === "romaji" ? item.romaji || item.reading : item.reading;

    const top = document.createElement("div");
    top.className = "word-item-top";
    const main = document.createElement("div");
    main.className = "word-main";
    main.innerHTML = `<span class="word-kanji"></span><span class="word-reading"></span>`;
    main.querySelector(".word-kanji").textContent = item.word;
    main.querySelector(".word-reading").textContent = readingText ? `[${readingText}]` : "";
    if (item.jlpt) {
      const badge = document.createElement("span");
      badge.className = "jlpt-badge";
      badge.textContent = item.jlpt;
      main.appendChild(badge);
    }

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "btn btn-subtle btn-sm";
    addBtn.textContent = "+";
    addBtn.addEventListener("click", async () => {
      await saveWordsBulk([item]);
      addBtn.textContent = "✓";
    });

    top.appendChild(main);
    top.appendChild(addBtn);
    card.appendChild(top);

    if (item.meaning) {
      const m = document.createElement("div");
      m.className = "word-meaning";
      m.textContent = item.meaning;
      card.appendChild(m);
    }
    scanList.appendChild(card);
  }
}

async function runTextScan() {
  if (userPlan !== "pro") {
    switchSheetTab("plans");
    return;
  }

  const extracted = touchReader.extractWords(readerCanvas);
  scanResultsWrap.classList.add("hidden");
  scanProgressCard.classList.remove("hidden");
  scanProgressPct.textContent = "0%";
  scanBarFill.style.width = "0%";
  scanPageBtn.disabled = true;

  try {
    const { words } = await scanWordsByJlpt(extracted, targetJlpt, ({ percent }) => {
      scanProgressPct.textContent = `${percent}%`;
      scanBarFill.style.width = `${percent}%`;
    });
    lastScannedWords = words;
    renderScanResults();
    scanResultsWrap.classList.remove("hidden");
  } finally {
    scanProgressCard.classList.add("hidden");
    scanPageBtn.disabled = false;
  }
}

/* ==================== REMEMBER LIST, 21-DAY MASTERY & FLASHCARDS ==================== */

function isWordMastered(item) {
  if (item.manualMastered) return true;
  const last = item.lastClickedAt || item.savedAt || Date.now();
  return Date.now() - last >= MASTERY_MS;
}

function getDaysUntilMastery(item) {
  const last = item.lastClickedAt || item.savedAt || Date.now();
  const rem = Math.max(0, MASTERY_MS - (Date.now() - last));
  return Math.max(1, Math.ceil(rem / (24 * 60 * 60 * 1000)));
}

async function updateDeckBadges() {
  const data = await storage.get(STORAGE_KEYS.SAVED_WORDS);
  const items = Array.isArray(data?.[STORAGE_KEYS.SAVED_WORDS])
    ? data[STORAGE_KEYS.SAVED_WORDS]
    : [];
  const count = items.length;
  deckCountBadge.textContent = String(count);
  deckCountBadge.classList.toggle("hidden", count === 0);
  dockDeckBadge.textContent = String(count);
  dockDeckBadge.classList.toggle("hidden", count === 0);
  return items;
}

async function renderDeckView() {
  const items = await updateDeckBadges();
  deckList.replaceChildren();
  const isSuper = userPlan === "pro";

  clearDeckBtn.disabled = items.length === 0;
  startFlashcardsBtn.disabled = items.length === 0 || !isSuper;
  startFlashcardsBtn.textContent = !isSuper
    ? "Study Flashcards (Super)"
    : items.length > 0
    ? `Study Flashcards (${items.length})`
    : "Study Flashcards";

  const total = items.length;
  const masteredCount = items.filter(isWordMastered).length;
  const pct = total > 0 ? Math.round((masteredCount / total) * 100) : 0;

  masteryLockBadge.classList.toggle("hidden", isSuper);
  if (isSuper) {
    masteryStats.textContent = `${masteredCount} / ${total} known`;
    masteryPercent.textContent = `${pct}%`;
    masteryBarFill.style.width = `${pct}%`;
    masteryHint.textContent =
      "Words unclicked for 21 days become Mastered (re-clicking resets timer).";
  } else {
    masteryStats.textContent = `${total} saved words`;
    masteryPercent.textContent = "🔒";
    masteryBarFill.style.width = "0%";
    masteryHint.textContent = IS_PLAY_STORE
      ? "21-day Mastery tracking & Flashcards are included with an active Super key."
      : "Unlock 21-day Mastery tracking & Flashcards with Super (€4.99/mo).";
  }

  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No words yet. Tap any word and press +Remember.";
    deckList.appendChild(empty);
    return;
  }

  for (const item of items) {
    const card = document.createElement("div");
    card.className = "word-item";

    const top = document.createElement("div");
    top.className = "word-item-top";

    const main = document.createElement("div");
    main.className = "word-main";
    const wSpan = document.createElement("span");
    wSpan.className = "word-kanji";
    wSpan.textContent = item.word;
    main.appendChild(wSpan);

    const readingText =
      settings.readingMode === "romaji" ? item.romaji || item.reading : item.reading;
    if (readingText) {
      const rSpan = document.createElement("span");
      rSpan.className = "word-reading";
      rSpan.textContent = `[${readingText}]`;
      main.appendChild(rSpan);
    }
    if (item.jlpt) {
      const jlpt = document.createElement("span");
      jlpt.className = "jlpt-badge";
      jlpt.textContent = item.jlpt;
      main.appendChild(jlpt);
    }

    const mastered = isWordMastered(item);
    if (isSuper) {
      const mp = document.createElement("span");
      mp.className = `mastery-pill${mastered ? " mastered" : ""}`;
      mp.textContent = mastered ? "★ Mastered" : `${getDaysUntilMastery(item)}d left`;
      main.appendChild(mp);
    }

    const actions = document.createElement("div");
    actions.className = "word-item-actions";

    if (isSuper) {
      const okBtn = document.createElement("button");
      okBtn.type = "button";
      okBtn.className = "icon-mini-btn";
      okBtn.textContent = "✓";
      okBtn.title = mastered ? "Mark still learning" : "Mark mastered";
      okBtn.addEventListener("click", async () => {
        const cur = await updateDeckBadges();
        const updated = cur.map((w) => {
          if (w.word !== item.word) return w;
          const nextManual = !isWordMastered(w);
          return {
            ...w,
            manualMastered: nextManual,
            lastClickedAt: nextManual ? w.lastClickedAt : Date.now(),
          };
        });
        await storage.set({ [STORAGE_KEYS.SAVED_WORDS]: updated });
        await renderDeckView();
      });
      actions.appendChild(okBtn);
    }

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "icon-mini-btn";
    delBtn.textContent = "×";
    delBtn.addEventListener("click", async () => {
      const cur = await updateDeckBadges();
      await storage.set({
        [STORAGE_KEYS.SAVED_WORDS]: cur.filter((w) => w.word !== item.word),
      });
      await renderDeckView();
    });
    actions.appendChild(delBtn);

    top.appendChild(main);
    top.appendChild(actions);
    card.appendChild(top);

    if (item.meaning) {
      const m = document.createElement("div");
      m.className = "word-meaning";
      m.textContent = item.meaning;
      card.appendChild(m);
    }
    if (item.sentence) {
      const s = document.createElement("div");
      s.className = "word-sentence";
      s.textContent = item.sentence;
      card.appendChild(s);
    }

    deckList.appendChild(card);
  }
}

function renderFlashcard() {
  if (fcIndex >= fcQueue.length) {
    flashcardsOverlay.classList.add("hidden");
    renderDeckView();
    return;
  }
  const item = fcQueue[fcIndex];
  fcProgress.textContent = `${fcIndex + 1} / ${fcQueue.length}`;
  fcWord.textContent = item.word;
  fcJlpt.textContent = item.jlpt || "";
  fcJlpt.classList.toggle("hidden", !item.jlpt);
  fcReading.textContent =
    settings.readingMode === "romaji" ? item.romaji || item.reading : item.reading;
  fcMeaning.textContent = item.meaning || "";
  fcSentence.textContent = item.sentence && item.sentence !== item.word ? item.sentence : "";
  fcTapHint.classList.remove("hidden");
  fcBack.classList.add("hidden");
}

async function handleLicenseActivation(inputEl, statusEl) {
  const raw = inputEl.value.trim();
  statusEl.textContent = "Validating license key...";
  const res = await validateLicenseKey(raw);
  if (!res.valid) {
    statusEl.textContent = res.error || "Invalid license key.";
    return;
  }
  licenseKeyInput.value = raw;
  plansLicenseInput.value = raw;
  await storage.set({
    [STORAGE_KEYS.LICENSE_KEY]: raw,
    [STORAGE_KEYS.LICENSE_CHECKED_AT]: Date.now(),
  });
  await setPlan(res.plan);
  statusEl.textContent = `Activated ${PLAN_LABELS[res.plan]}!`;
}

/* ==================== EVENT WIRING ==================== */

planBadge.addEventListener("click", () => openSheet("plans"));

headerThemeBtn?.addEventListener("click", () => {
  const nextTheme = isEffectiveDark() ? "light" : "dark";
  updateSettings({ theme: nextTheme });
});

function switchMainMode(mode) {
  currentMainMode = mode;
  modeWebBtn.classList.toggle("active", mode === "web");
  modeTextBtn.classList.toggle("active", mode === "text");

  webModeView.classList.toggle("hidden", mode !== "web");
  textModeView.classList.toggle("hidden", mode !== "text");

  touchReader.hidePopup();
  touchReader.hideSelectionPopup();
  updateScanTargetHeading();
}

modeTextBtn.addEventListener("click", () => switchMainMode("text"));
modeWebBtn.addEventListener("click", () => switchMainMode("web"));

// Native Android Back gesture hook (called by MainActivity.java)
window.__furiHandleBack = () => {
  if (!flashcardsOverlay.classList.contains("hidden")) {
    flashcardsOverlay.classList.add("hidden");
    return true;
  }
  if (!pasteModal.classList.contains("hidden")) {
    pasteModal.classList.add("hidden");
    return true;
  }
  if (!bottomSheet.classList.contains("hidden")) {
    closeSheet();
    return true;
  }
  if (!quickMenuPopover.classList.contains("hidden")) {
    closeQuickMenu();
    return true;
  }
  if (!webFrameWrap.classList.contains("hidden")) {
    webBackHomeBtn?.click();
    return true;
  }
  if (currentMainMode !== "web") {
    switchMainMode("web");
    return true;
  }
  return false;
};

let currentWebUrl = "";

function getNativeBrowserPlugin() {
  return globalThis.Capacitor?.isNativePlatform?.()
    ? globalThis.Capacitor?.Plugins?.FuriBrowser || null
    : null;
}

async function recordRecentPages(entries) {
  const list = Array.isArray(entries) ? entries : [entries];
  const data = await storage.get(STORAGE_KEYS.RECENT_PAGES);
  let existing = Array.isArray(data?.[STORAGE_KEYS.RECENT_PAGES])
    ? data[STORAGE_KEYS.RECENT_PAGES]
    : [];

  for (const item of list) {
    if (!item?.url || !/^https?:\/\//i.test(item.url)) continue;
    if (item.url.includes("google.com/search")) continue;
    existing = existing.filter((p) => p.url !== item.url);
    existing.unshift({
      title: (item.title || item.url).trim(),
      url: item.url,
      visitedAt: item.visitedAt || Date.now(),
    });
  }

  const trimmed = existing.slice(0, 3);
  await storage.set({ [STORAGE_KEYS.RECENT_PAGES]: trimmed });
  renderRecentPages(trimmed);
}

function renderRecentPages(pages) {
  if (!recentPagesSection || !recentPagesList) return;
  const list = Array.isArray(pages) ? pages.slice(0, 3) : [];
  recentPagesList.replaceChildren();
  recentPagesSection.classList.toggle("hidden", list.length === 0);

  for (const page of list) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "recent-page-card";
    let host = page.url;
    try {
      host = new URL(page.url).hostname;
    } catch {
      // keep raw url
    }
    const info = document.createElement("div");
    info.className = "recent-page-info";
    const t = document.createElement("span");
    t.className = "recent-page-title";
    t.textContent = page.title || host;
    const h = document.createElement("span");
    h.className = "recent-page-host";
    h.textContent = host;
    info.appendChild(t);
    info.appendChild(h);

    const arrow = document.createElement("span");
    arrow.style.color = "var(--text-muted)";
    arrow.textContent = "↗";

    btn.appendChild(info);
    btn.appendChild(arrow);
    btn.addEventListener("click", () => openInAppWebUrl(page.url, page.title));
    recentPagesList.appendChild(btn);
  }
}

async function syncNativeSavedWords() {
  const nativeBrowser = getNativeBrowserPlugin();
  if (!nativeBrowser?.drainSavedWords) return;
  try {
    const res = await nativeBrowser.drainSavedWords();

    // Sync any settings / theme / plan changes made inside the native WebView
    if (res?.stateJson) {
      try {
        const nextState = JSON.parse(res.stateJson);
        if (
          nextState?.userPlan === "free" ||
          nextState?.userPlan === "reader" ||
          nextState?.userPlan === "pro"
        ) {
          userPlan = nextState.userPlan;
          touchReader.setPlan(userPlan);
          await storage.set({ [STORAGE_KEYS.USER_PLAN]: userPlan });
        }
        if (nextState?.hoverSettings && typeof nextState.hoverSettings === "object") {
          settings = {
            ...DEFAULT_TOUCH_SETTINGS,
            ...settings,
            ...nextState.hoverSettings,
            customColors: {
              ...DEFAULT_TOUCH_SETTINGS.customColors,
              ...(settings.customColors || {}),
              ...(nextState.hoverSettings.customColors || {}),
            },
          };
          touchReader.setSettings(settings);
          await storage.set({ [STORAGE_KEYS.HOVER_SETTINGS]: settings });
        }
        renderAllUI();
      } catch {
        // Ignore malformed state JSON
      }
    }

    // Sync full Remember deck changes (additions, mastery checks, removals, clears)
    if (res?.fullDeckJson) {
      try {
        const fullDeck = JSON.parse(res.fullDeckJson);
        if (Array.isArray(fullDeck)) {
          await storage.set({ [STORAGE_KEYS.SAVED_WORDS]: fullDeck });
          await updateDeckBadges();
          if (!views.deck.classList.contains("hidden")) {
            await renderDeckView();
          }
        }
      } catch {
        // Ignore malformed deck JSON
      }
    } else {
      const rawItems = Array.isArray(res?.items) ? res.items : [];
      const parsed = rawItems
        .map((str) => {
          try {
            return JSON.parse(str);
          } catch {
            return null;
          }
        })
        .filter((item) => item && item.word);
      if (parsed.length > 0) {
        await saveWordsBulk(parsed);
        if (!views.deck.classList.contains("hidden")) {
          await renderDeckView();
        }
      }
    }

    // Sync recent pages visited inside the native WebView (keep last 3)
    if (Array.isArray(res?.recentPages) && res.recentPages.length > 0) {
      const recents = res.recentPages
        .map((str) => {
          try {
            return JSON.parse(str);
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      if (recents.length > 0) {
        await recordRecentPages(recents);
      }
    }

    if (res?.returnTab === "deck" || res?.returnTab === "plans" || res?.returnTab === "settings") {
      openSheet(res.returnTab);
    }
  } catch {
    // Ignore native bridge sync errors
  }
}

function resolveUrlOrSearch(rawInput) {
  const trimmed = (rawInput || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (!/\s/.test(trimmed) && /\.[a-z]{2,}$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return `https://www.google.com/search?hl=ja&q=${encodeURIComponent(trimmed)}`;
}

async function openInAppWebUrl(rawUrl, knownTitle = "") {
  const url = resolveUrlOrSearch(rawUrl);
  if (!url) return;
  currentWebUrl = url;
  webUrlInput.value = rawUrl.trim();

  if (!url.includes("google.com/search")) {
    recordRecentPages({ title: knownTitle || url, url }).catch(() => {});
  }

  const nativeBrowser = getNativeBrowserPlugin();
  if (nativeBrowser?.openUrl) {
    const deckData = await storage.get(STORAGE_KEYS.SAVED_WORDS);
    const savedWords = Array.isArray(deckData?.[STORAGE_KEYS.SAVED_WORDS])
      ? deckData[STORAGE_KEYS.SAVED_WORDS]
      : [];
    nativeBrowser
      .openUrl({
        url,
        state: { userPlan, hoverSettings: settings, savedWords },
      })
      .catch(() => {});
    return;
  }

  // In PWA browser mode, Google blocks iframes — open search in new tab, embed frame-friendly sites
  if (url.startsWith("https://www.google.com/search")) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }

  try {
    webCurrentHost.textContent = new URL(url).hostname;
  } catch {
    webCurrentHost.textContent = url;
  }
  webBookmarksHome.classList.add("hidden");
  webFrameWrap.classList.remove("hidden");
  webFrame.src = url;
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    syncNativeSavedWords();
  }
});
window.addEventListener("focus", syncNativeSavedWords);

for (const btn of bookmarkBtns) {
  btn.addEventListener("click", () => {
    const title = btn.querySelector("strong")?.textContent?.trim() || "";
    openInAppWebUrl(btn.dataset.url, title);
  });
}

webBackHomeBtn?.addEventListener("click", () => {
  webFrame.src = "about:blank";
  currentWebUrl = "";
  webFrameWrap.classList.add("hidden");
  webBookmarksHome.classList.remove("hidden");
});

webOpenExternalBtn?.addEventListener("click", () => {
  if (currentWebUrl) {
    window.open(currentWebUrl, "_blank", "noopener,noreferrer");
  }
});

webUrlForm.addEventListener("submit", (e) => {
  e.preventDefault();
  openInAppWebUrl(webUrlInput.value);
});

// Paste & Import .txt
openPasteBtn.addEventListener("click", () => {
  closeQuickMenu();
  pasteTitleInput.value = "";
  pasteTextarea.value = "";
  pasteModal.classList.remove("hidden");
  pasteTextarea.focus();
});
closePasteBtn.addEventListener("click", () => pasteModal.classList.add("hidden"));
clearPasteBtn.addEventListener("click", () => {
  pasteTitleInput.value = "";
  pasteTextarea.value = "";
});
applyPasteBtn.addEventListener("click", async () => {
  const body = pasteTextarea.value.trim();
  if (!body) return;
  const article = {
    title: pasteTitleInput.value.trim() || "Pasted Japanese Text",
    level: "TEXT",
    body,
  };
  currentSampleId = "";
  renderArticle(article);
  renderSamplesBar();
  await storage.set({ [STORAGE_KEYS.CUSTOM_ARTICLE]: article });
  pasteModal.classList.add("hidden");
});

txtFileInput.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const body = await file.text();
  const article = {
    title: file.name.replace(/\.txt$/i, ""),
    level: "TXT",
    body,
  };
  currentSampleId = "";
  renderArticle(article);
  renderSamplesBar();
  await storage.set({ [STORAGE_KEYS.CUSTOM_ARTICLE]: article });
  txtFileInput.value = "";
});

toggleSamplesBtn.addEventListener("click", () => {
  samplesBar.classList.toggle("hidden");
});

// Floating Thumb Dock
fabToggleFuri.addEventListener("click", () => {
  updateSettings({ enabled: !settings.enabled });
});

fabQuickMenu.addEventListener("click", () => {
  const isOpen = !quickMenuPopover.classList.contains("hidden");
  if (isOpen) {
    closeQuickMenu();
  } else {
    quickMenuPopover.classList.remove("hidden");
    fabQuickMenu.classList.add("active-tool");
    thumbDock?.classList.add("dock-engaged");
  }
});
qmCloseBtn.addEventListener("click", closeQuickMenu);

fabSettings.addEventListener("click", () => openSheet("settings"));
fabScan?.addEventListener("click", () => openSheet("reader"));
fabSheet.addEventListener("click", () => openSheet("deck"));
toolbarScanBtn?.addEventListener("click", () => openSheet("reader"));

// Auto-close Quick Menu when tapping the text or scrolling
document.addEventListener("scroll", closeQuickMenu, { passive: true, capture: true });
readerCanvas.addEventListener("touchstart", closeQuickMenu, { passive: true });
readerCanvas.addEventListener("click", closeQuickMenu);

// Quick Menu Switches
qmHiraBtn.addEventListener("click", () => updateSettings({ readingMode: "hiragana" }));
qmRomajiBtn.addEventListener("click", () => updateSettings({ readingMode: "romaji" }));
qmTransToggle.addEventListener("change", () =>
  updateSettings({ showTranslation: qmTransToggle.checked })
);
qmFontDownBtn.addEventListener("click", async () => {
  applyFontSize(readerFontSize - 2);
  await storage.set({ [STORAGE_KEYS.FONT_SIZE]: readerFontSize });
});
qmFontUpBtn.addEventListener("click", async () => {
  applyFontSize(readerFontSize + 2);
  await storage.set({ [STORAGE_KEYS.FONT_SIZE]: readerFontSize });
});
qmThemeAutoBtn.addEventListener("click", () => updateSettings({ theme: "auto" }));
qmThemeDarkBtn.addEventListener("click", () => updateSettings({ theme: "dark" }));
qmThemeLightBtn.addEventListener("click", () => updateSettings({ theme: "light" }));

// Bottom Sheet Navigation
sheetBackdrop.addEventListener("click", closeSheet);
closeSheetBtn.addEventListener("click", closeSheet);
for (const btn of tabBtns) {
  btn.addEventListener("click", () => switchSheetTab(btn.dataset.tab));
}

// Reader JLPT Scanner
for (const btn of jlptBtns) {
  btn.addEventListener("click", async () => {
    targetJlpt = btn.dataset.jlpt;
    await storage.set({ [STORAGE_KEYS.TARGET_JLPT]: targetJlpt });
    renderAllUI();
  });
}
scanPageBtn.addEventListener("click", runTextScan);
addAllScanBtn.addEventListener("click", async () => {
  if (lastScannedWords.length === 0) return;
  await saveWordsBulk(lastScannedWords);
  addAllScanBtn.textContent = "Added ✓";
});

// Remember & Flashcards
clearDeckBtn.addEventListener("click", async () => {
  await storage.set({ [STORAGE_KEYS.SAVED_WORDS]: [] });
  await renderDeckView();
});

startFlashcardsBtn.addEventListener("click", async () => {
  if (userPlan !== "pro") {
    switchSheetTab("plans");
    return;
  }
  const items = await updateDeckBadges();
  if (items.length === 0) return;
  fcQueue = [...items].sort(() => Math.random() - 0.5);
  fcIndex = 0;
  closeSheet();
  flashcardsOverlay.classList.remove("hidden");
  renderFlashcard();
});

fcCard.addEventListener("click", () => {
  fcTapHint.classList.add("hidden");
  fcBack.classList.remove("hidden");
});
fcExitBtn.addEventListener("click", () => {
  flashcardsOverlay.classList.add("hidden");
});
fcAgainBtn.addEventListener("click", async () => {
  const item = fcQueue[fcIndex];
  const cur = await updateDeckBadges();
  await storage.set({
    [STORAGE_KEYS.SAVED_WORDS]: cur.map((w) =>
      w.word === item.word ? { ...w, manualMastered: false, lastClickedAt: Date.now() } : w
    ),
  });
  fcIndex++;
  renderFlashcard();
});
fcKnownBtn.addEventListener("click", async () => {
  const item = fcQueue[fcIndex];
  const cur = await updateDeckBadges();
  await storage.set({
    [STORAGE_KEYS.SAVED_WORDS]: cur.map((w) =>
      w.word === item.word ? { ...w, manualMastered: true } : w
    ),
  });
  fcIndex++;
  renderFlashcard();
});

// Plans & Polar License
cardFreeBtn.addEventListener("click", () => setPlan("free"));
cardProBtn.addEventListener("click", () => {
  if (IS_PLAY_STORE) return;
  window.open(CHECKOUT_URLS.reader, "_blank", "noopener,noreferrer");
});
cardSuperBtn.addEventListener("click", () => {
  if (IS_PLAY_STORE) return;
  window.open(CHECKOUT_URLS.pro, "_blank", "noopener,noreferrer");
});
plansActivateBtn.addEventListener("click", () =>
  handleLicenseActivation(plansLicenseInput, plansLicenseStatus)
);
activateLicenseBtn.addEventListener("click", () =>
  handleLicenseActivation(licenseKeyInput, licenseStatus)
);
deactivateLicenseBtn.addEventListener("click", async () => {
  licenseKeyInput.value = "";
  plansLicenseInput.value = "";
  await storage.remove(STORAGE_KEYS.LICENSE_KEY);
  await setPlan("free");
  licenseStatus.textContent = "License removed.";
});

// Settings Controls
setEnabledToggle.addEventListener("change", () =>
  updateSettings({ enabled: setEnabledToggle.checked })
);
setHiraBtn.addEventListener("click", () => updateSettings({ readingMode: "hiragana" }));
setRomajiBtn.addEventListener("click", () => updateSettings({ readingMode: "romaji" }));
setThemeAutoBtn.addEventListener("click", () => updateSettings({ theme: "auto" }));
setThemeLightBtn.addEventListener("click", () => updateSettings({ theme: "light" }));
setThemeDarkBtn.addEventListener("click", () => updateSettings({ theme: "dark" }));
setTransToggle.addEventListener("change", () =>
  updateSettings({ showTranslation: setTransToggle.checked })
);

customColorsToggle.addEventListener("change", () =>
  updateSettings({ customColors: { enabled: customColorsToggle.checked } })
);
colorBgInput.addEventListener("input", () =>
  updateSettings({ customColors: { bg: colorBgInput.value } })
);
colorFuriInput.addEventListener("input", () =>
  updateSettings({ customColors: { furi: colorFuriInput.value } })
);
colorTradInput.addEventListener("input", () =>
  updateSettings({ customColors: { trad: colorTradInput.value } })
);
resetColorsBtn.addEventListener("click", () =>
  updateSettings({
    customColors: { ...DEFAULT_TOUCH_SETTINGS.customColors, enabled: false },
  })
);

// Admin tier switcher
adminFreeBtn?.addEventListener("click", async () => {
  await setPlan("free");
  if (adminStatus) adminStatus.textContent = "Switched to Free.";
});
adminProBtn?.addEventListener("click", async () => {
  await setPlan("reader");
  if (adminStatus) adminStatus.textContent = "Switched to Pro.";
});
adminSuperBtn?.addEventListener("click", async () => {
  await setPlan("pro");
  if (adminStatus) adminStatus.textContent = "Switched to Super.";
});

function openHiddenSupportMail(subject) {
  if (!SUPPORT_EMAIL) return;
  const link = document.createElement("a");
  link.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
  link.click();
}

contactSupportBtn?.addEventListener("click", () =>
  openHiddenSupportMail("Furi For All — Support Request")
);
reportBugBtn?.addEventListener("click", () =>
  openHiddenSupportMail("Furi For All — Bug Report")
);

/* ==================== BOOTSTRAP ==================== */

async function bootstrap() {
  const saved = await storage.get([
    STORAGE_KEYS.USER_PLAN,
    STORAGE_KEYS.HOVER_SETTINGS,
    STORAGE_KEYS.TARGET_JLPT,
    STORAGE_KEYS.LICENSE_KEY,
    STORAGE_KEYS.LICENSE_CHECKED_AT,
    STORAGE_KEYS.FONT_SIZE,
    STORAGE_KEYS.CUSTOM_ARTICLE,
    STORAGE_KEYS.RECENT_PAGES,
  ]);

  if (saved[STORAGE_KEYS.HOVER_SETTINGS]) {
    settings = {
      ...DEFAULT_TOUCH_SETTINGS,
      ...saved[STORAGE_KEYS.HOVER_SETTINGS],
      customColors: {
        ...DEFAULT_TOUCH_SETTINGS.customColors,
        ...(saved[STORAGE_KEYS.HOVER_SETTINGS].customColors || {}),
      },
    };
  }
  if (
    saved[STORAGE_KEYS.USER_PLAN] === "free" ||
    saved[STORAGE_KEYS.USER_PLAN] === "reader" ||
    saved[STORAGE_KEYS.USER_PLAN] === "pro"
  ) {
    userPlan = saved[STORAGE_KEYS.USER_PLAN];
  }
  if (saved[STORAGE_KEYS.TARGET_JLPT]) {
    targetJlpt = saved[STORAGE_KEYS.TARGET_JLPT];
  }
  const savedKey = String(saved[STORAGE_KEYS.LICENSE_KEY] || "").trim();
  if (savedKey) {
    licenseKeyInput.value = savedKey;
    plansLicenseInput.value = savedKey;
  }

  // Enforce license integrity in non-Admin builds
  if (!IS_ADMIN) {
    if (!savedKey) {
      userPlan = "free";
      await storage.set({ [STORAGE_KEYS.USER_PLAN]: "free" });
    } else {
      const lastCheck = Number(saved[STORAGE_KEYS.LICENSE_CHECKED_AT] || 0);
      if (Date.now() - lastCheck >= LICENSE_RECHECK_MS) {
        validateLicenseKey(savedKey)
          .then(async (res) => {
            if (res.status === "network_error") return; // Stay generous when offline
            if (res.valid) {
              await storage.set({ [STORAGE_KEYS.LICENSE_CHECKED_AT]: Date.now() });
              if (res.plan !== userPlan) await setPlan(res.plan);
            } else {
              await storage.remove([STORAGE_KEYS.LICENSE_KEY, STORAGE_KEYS.LICENSE_CHECKED_AT]);
              licenseKeyInput.value = "";
              plansLicenseInput.value = "";
              await setPlan("free");
            }
          })
          .catch(() => {});
      }
    }
  }

  applyFontSize(saved[STORAGE_KEYS.FONT_SIZE] || 19);
  renderRecentPages(saved[STORAGE_KEYS.RECENT_PAGES] || []);

  if (saved[STORAGE_KEYS.CUSTOM_ARTICLE]?.body) {
    currentSampleId = "";
    renderArticle(saved[STORAGE_KEYS.CUSTOM_ARTICLE]);
  } else {
    renderArticle(SAMPLE_TEXTS[2]);
  }
  renderSamplesBar();

  touchReader.setSettings(settings);
  touchReader.setPlan(userPlan);
  touchReader.mount();

  storage.onChanged((changes) => {
    if (changes[STORAGE_KEYS.SAVED_WORDS]) {
      updateDeckBadges();
    }
  });

  renderAllUI();
  await updateDeckBadges();

  // Preload 7,695-entry offline JLPT dictionary
  const dict = await loadLocalDict("./data/dict.json");
  const count = Object.keys(dict || {}).length;
  offlineDictStatus.textContent =
    count > 0 ? `Offline · ${count.toLocaleString()} words` : "Online mode";

  // Register offline Service Worker ONLY in Web PWA (never inside native Capacitor APK,
  // where assets are already local and SW caching can serve stale builds after updates).
  if ("serviceWorker" in navigator) {
    if (globalThis.Capacitor?.isNativePlatform?.()) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          const hadSw = regs.length > 0;
          return Promise.all(regs.map((r) => r.unregister())).then(() => {
            if (typeof caches !== "undefined") {
              return caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))));
            }
          }).then(() => {
            if (hadSw && !sessionStorage.getItem("furi_sw_purged")) {
              sessionStorage.setItem("furi_sw_purged", "1");
              window.location.reload();
            }
          });
        })
        .catch(() => {});
    } else {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }
}

bootstrap();
