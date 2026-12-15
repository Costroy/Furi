/**
 * Furi For All — Touch Reader Engine (Phase 2 + Phase 4 In-Web Controls)
 *
 * Features:
 * - Strict Tap vs Scroll detection (delta < 10px, elapsed < 300ms)
 * - Instant <16ms tap highlight + silky GPU-accelerated fade-in / fade-out transitions
 * - Closed Shadow DOM (`mode: "closed"`) with Dark / Light / Auto theme & Custom Colors
 * - VisualViewport-aware positioning (selection popup placed BELOW selection)
 * - Super tier auto-translates selected sentences; Free/Pro shows upgrade pill
 * - Optional embedded Floating Semi-Transparent Dock (`文` ON/OFF, `Aa` Quick Menu, `⚙` Settings)
 *   for native Android WebView browsing on external Japanese websites
 */

const JAPANESE_CHAR_RE =
  /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF\u3400-\u4DBF々〆ヶ]/;

export const DEFAULT_TOUCH_SETTINGS = {
  enabled: true,
  readingMode: "hiragana", // "hiragana" | "romaji"
  showTranslation: true,
  theme: "auto", // "auto" | "light" | "dark"
  customColors: {
    enabled: false,
    bg: "#1B1B20",
    furi: "#CA94FF",
    trad: "#FF5168",
  },
};

/**
 * Extracts up to 60 unique 2–4 character kanji compounds with surrounding snippets
 * from a root element (default `document.body`) for the JLPT Page Scanner.
 *
 * @param {HTMLElement} [rootEl]
 * @returns {Array<{ word: string, snippet: string }>}
 */
export function extractPageWords(rootEl = globalThis.document?.body) {
  if (!rootEl) return [];
  const text = (rootEl.innerText || rootEl.textContent || "").slice(0, 24000);
  const matches = text.match(/[\u4E00-\u9FAF\u3400-\u4DBF]{2,4}/g) || [];
  const words = [];
  const seen = new Set();

  for (const word of matches) {
    if (seen.has(word)) continue;
    seen.add(word);
    const idx = text.indexOf(word);
    const snippet = text
      .slice(Math.max(0, idx - 14), Math.min(text.length, idx + 22))
      .replace(/\s+/g, " ")
      .trim();
    words.push({ word, snippet });
    if (words.length >= 60) break;
  }

  return words;
}

/**
 * Creates a touch-first Japanese Furigana & translation reader instance.
 */
export function createTouchReader(options = {}) {
  const {
    container = globalThis.document,
    lookupWord,
    translateSentence,
    scanWords = null,
    storage = null,
    defaultPlan = "free", // Patched to "free" in production release build
    isAdmin = false,
    isPlayStore = false,
    showFloatingControls = false,
    onOpenPlans = null,
    onOpenLink = null,
    onSettingsChange = null,
    onExitBrowser = null,
    onScanMangaScreen = null,
  } = options;

  let settings = {
    ...DEFAULT_TOUCH_SETTINGS,
    customColors: { ...DEFAULT_TOUCH_SETTINGS.customColors },
  };
  let userPlan = defaultPlan;

  let mounted = false;
  let shadowHost = null;
  let shadowRoot = null;
  let highlightEl = null;
  let popupEl = null;
  let selectionEl = null;

  // Optional embedded floating controls (for external web browsing in Android WebView)
  let dockEl = null;
  let scanPanelEl = null;
  let deckPanelEl = null;
  let fcOverlayEl = null;
  let quickPanelEl = null;
  let settingsPanelEl = null;
  let ocrViewerEl = null;
  let ocrStageEl = null;
  let ocrCanvasWrapEl = null;
  let ocrImgEl = null;
  let ocrBoxesLayerEl = null;
  let ocrZoomBadgeEl = null;
  let ocrBubbleCardEl = null;
  let ocrTransform = { scale: 1, tx: 0, ty: 0 };
  let dockRefs = null;
  let inWebJlpt = "N3";
  let inWebScannedWords = [];
  let inWebFcQueue = [];
  let inWebFcIndex = 0;
  let ocrTransSeq = 0;
  const INWEB_MASTERY_MS = 21 * 24 * 60 * 60 * 1000;

  // Crisp minimalist inline SVG icons (18x18, stroke="currentColor")
  const ICONS = {
    scanImage:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V6a2 2 0 0 1 2-2h2"/><path d="M16 4h2a2 2 0 0 1 2 2v2"/><path d="M20 16v2a2 2 0 0 1-2 2h-2"/><path d="M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M8 12h8"/><path d="M12 8v8"/></svg>',
    scanPage:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><polyline points="14 3 14 8 19 8"/><circle cx="11.5" cy="14" r="2.5"/><path d="m13.5 16 2 2"/></svg>',
    remember:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
    sliders:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2" fill="currentColor"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2" fill="currentColor"/></svg>',
    gear:
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  };

  let lastQueryKey = "";
  let lastTapContext = null;
  let lookupSeq = 0;
  let loadingTimer = null;
  let touchStart = null;
  let lastTouchEndAt = 0;
  let suppressNextLinkClickUntil = 0;
  let selectionTimer = null;
  let selectionRequestId = 0;
  let unsubStorage = null;

  const MAX_LOCAL_CACHE = 500;
  const localWordCache = new Map();

  function setLocalCache(key, value) {
    if (localWordCache.size >= MAX_LOCAL_CACHE) {
      const oldestKey = localWordCache.keys().next().value;
      localWordCache.delete(oldestKey);
    }
    localWordCache.set(key, value);
  }

  function hexToRgba(hex, alpha) {
    const clean = String(hex || "").replace("#", "").trim();
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "";
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function mergeSettings(raw) {
    if (!raw || typeof raw !== "object") return;
    settings = {
      ...DEFAULT_TOUCH_SETTINGS,
      ...settings,
      ...raw,
      customColors: {
        ...DEFAULT_TOUCH_SETTINGS.customColors,
        ...(settings.customColors || {}),
        ...(raw.customColors || {}),
      },
    };
  }

  function applyCustomColors() {
    const targets = [popupEl, selectionEl].filter(Boolean);
    const cc = settings.customColors;
    const isCustom = userPlan === "pro" && cc?.enabled;

    for (const target of targets) {
      if (isCustom) {
        if (cc.bg) target.style.setProperty("--kl-bg", cc.bg);
        if (cc.furi) target.style.setProperty("--kl-violet", cc.furi);
        if (cc.trad) target.style.setProperty("--kl-pink", cc.trad);
      } else {
        target.style.removeProperty("--kl-bg");
        target.style.removeProperty("--kl-violet");
        target.style.removeProperty("--kl-pink");
      }
    }

    if (highlightEl) {
      const rgba = isCustom && cc.furi ? hexToRgba(cc.furi, 0.28) : "";
      if (rgba) {
        highlightEl.style.setProperty("--kl-highlight", rgba);
      } else {
        highlightEl.style.removeProperty("--kl-highlight");
      }
    }
  }

  function applyTheme() {
    if (!shadowHost) return;
    const theme = settings.theme || "auto";
    if (theme === "light" || theme === "dark") {
      shadowHost.setAttribute("data-theme", theme);
    } else {
      shadowHost.removeAttribute("data-theme");
    }
    applyCustomColors();
    syncFloatingControlsUI();
  }

  function notifySettingsChanged() {
    if (typeof onSettingsChange === "function") {
      try {
        onSettingsChange(
          { ...settings, customColors: { ...settings.customColors } },
          userPlan
        );
      } catch {
        // Ignore bridge callback errors
      }
    }
  }

  async function persistAndApplySettings(patch, nextPlan = null) {
    if (patch) mergeSettings(patch);
    if (nextPlan === "free" || nextPlan === "reader" || nextPlan === "pro") {
      userPlan = nextPlan;
    }
    applyTheme();
    if (!settings.enabled) {
      hidePopup();
      hideSelectionPopup();
    }
    if (storage?.set) {
      const payload = { hoverSettings: settings };
      if (nextPlan) payload.userPlan = userPlan;
      storage.set(payload).catch(() => {});
    }
    notifySettingsChanged();
  }

  function closeFloatingPanels() {
    if (scanPanelEl) scanPanelEl.classList.remove("visible");
    if (deckPanelEl) deckPanelEl.classList.remove("visible");
    if (quickPanelEl) quickPanelEl.classList.remove("visible");
    if (settingsPanelEl) settingsPanelEl.classList.remove("visible");
    if (dockEl) dockEl.classList.remove("engaged");
    if (dockRefs) {
      dockRefs.scanBtn?.classList.remove("active-tool");
      dockRefs.deckBtn?.classList.remove("active-tool");
      dockRefs.aaBtn.classList.remove("active-tool");
      dockRefs.gearBtn.classList.remove("active-tool");
    }
  }

  function syncFloatingControlsUI() {
    if (!dockRefs) return;
    const isFree = userPlan === "free";
    const isSuper = userPlan === "pro";
    const theme = settings.theme || "auto";

    dockRefs.furiBtn.classList.toggle("active", Boolean(settings.enabled));

    // Quick panel
    dockRefs.qmHira.classList.toggle("active", settings.readingMode === "hiragana");
    dockRefs.qmRomaji.classList.toggle("active", settings.readingMode === "romaji");
    dockRefs.qmTrans.checked = Boolean(settings.showTranslation);
    dockRefs.qmTrans.disabled = isFree;
    dockRefs.qmTransLock.style.display = isFree ? "inline-block" : "none";
    dockRefs.qmAuto.classList.toggle("active", theme === "auto");
    dockRefs.qmDark.classList.toggle("active", theme === "dark");
    dockRefs.qmLight.classList.toggle("active", theme === "light");

    // Settings panel
    const planNames = { free: "◆ FREE", reader: "◆ PRO", pro: "◆ SUPER" };
    dockRefs.planPill.textContent = planNames[userPlan] || "◆ FREE";
    dockRefs.setEnabled.checked = Boolean(settings.enabled);
    dockRefs.setHira.classList.toggle("active", settings.readingMode === "hiragana");
    dockRefs.setRomaji.classList.toggle("active", settings.readingMode === "romaji");
    dockRefs.setAuto.classList.toggle("active", theme === "auto");
    dockRefs.setDark.classList.toggle("active", theme === "dark");
    dockRefs.setLight.classList.toggle("active", theme === "light");
    dockRefs.setTrans.checked = Boolean(settings.showTranslation);
    dockRefs.setTrans.disabled = isFree;
    dockRefs.setTransLock.style.display = isFree ? "inline-block" : "none";

    const cc = { ...DEFAULT_TOUCH_SETTINGS.customColors, ...(settings.customColors || {}) };
    dockRefs.ccToggle.checked = Boolean(cc.enabled);
    dockRefs.ccToggle.disabled = !isSuper;
    dockRefs.ccLock.style.display = isSuper ? "none" : "inline-block";
    dockRefs.ccWrap.classList.toggle("disabled", !isSuper || !cc.enabled);
    dockRefs.ccBg.value = cc.bg;
    dockRefs.ccFuri.value = cc.furi;
    dockRefs.ccTrad.value = cc.trad;

    if (dockRefs.scanActionBtn) {
      dockRefs.scanActionBtn.textContent = isSuper
        ? "Remember this Page"
        : "Unlock Scanner · Super";
    }
    if (dockRefs.jlptBtns) {
      for (const b of dockRefs.jlptBtns) {
        b.classList.toggle("active", b.dataset.jlpt === inWebJlpt);
      }
    }

    if (dockRefs.adminWrap) {
      dockRefs.adminWrap.style.display = isAdmin ? "block" : "none";
      dockRefs.admFree.classList.toggle("active", userPlan === "free");
      dockRefs.admPro.classList.toggle("active", userPlan === "reader");
      dockRefs.admSuper.classList.toggle("active", userPlan === "pro");
    }
  }

  function applyOcrTransform() {
    if (!ocrStageEl) return;
    ocrStageEl.style.transform = `translate3d(${ocrTransform.tx.toFixed(1)}px, ${ocrTransform.ty.toFixed(1)}px, 0) scale(${ocrTransform.scale.toFixed(3)})`;
    if (ocrZoomBadgeEl) {
      ocrZoomBadgeEl.textContent = `${Math.round(ocrTransform.scale * 100)}%`;
    }
  }

  function resetOcrTransform() {
    ocrTransform = { scale: 1, tx: 0, ty: 0 };
    applyOcrTransform();
  }

  function clampOcrPan() {
    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 640;
    const maxTx = Math.max(0, (vw * (ocrTransform.scale - 1)) / 2 + 80);
    const maxTy = Math.max(0, (vh * (ocrTransform.scale - 1)) / 2 + 120);
    ocrTransform.tx = Math.max(-maxTx, Math.min(maxTx, ocrTransform.tx));
    ocrTransform.ty = Math.max(-maxTy, Math.min(maxTy, ocrTransform.ty));
  }

  function wireOcrStageGestures() {
    if (!ocrViewerEl) return;
    let mode = "none"; // "pan" | "pinch"
    let startX = 0;
    let startY = 0;
    let startTx = 0;
    let startTy = 0;
    let pinchStartDist = 0;
    let pinchStartScale = 1;
    let pinchMidX = 0;
    let pinchMidY = 0;
    let lastTapAt = 0;
    let didDrag = false;

    ocrViewerEl.addEventListener(
      "touchstart",
      (e) => {
        if (e.target?.closest?.(".kl-ocr-top-bar")) return;
        didDrag = false;
        if (e.touches.length === 2) {
          mode = "pinch";
          const [t1, t2] = [e.touches[0], e.touches[1]];
          pinchStartDist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY) || 1;
          pinchStartScale = ocrTransform.scale;
          pinchMidX = (t1.clientX + t2.clientX) / 2;
          pinchMidY = (t1.clientY + t2.clientY) / 2;
          startTx = ocrTransform.tx;
          startTy = ocrTransform.ty;
        } else if (e.touches.length === 1) {
          mode = "pan";
          startX = e.touches[0].clientX;
          startY = e.touches[0].clientY;
          startTx = ocrTransform.tx;
          startTy = ocrTransform.ty;
        }
      },
      { passive: true }
    );

    ocrViewerEl.addEventListener(
      "touchmove",
      (e) => {
        if (mode === "pinch" && e.touches.length === 2) {
          e.preventDefault();
          didDrag = true;
          const [t1, t2] = [e.touches[0], e.touches[1]];
          const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY) || 1;
          const nextScale = Math.max(1, Math.min(4.5, pinchStartScale * (dist / pinchStartDist)));
          const midX = (t1.clientX + t2.clientX) / 2;
          const midY = (t1.clientY + t2.clientY) / 2;

          // Keep zoom anchored around finger midpoint (relative to viewport center)
          const cx = (window.innerWidth || 360) / 2;
          const cy = (window.innerHeight || 640) / 2;
          const ratio = nextScale / pinchStartScale;
          ocrTransform.scale = nextScale;
          ocrTransform.tx = (midX - cx) - ((pinchMidX - cx - startTx) * ratio);
          ocrTransform.ty = (midY - cy) - ((pinchMidY - cy - startTy) * ratio);
          clampOcrPan();
          applyOcrTransform();
        } else if (mode === "pan" && e.touches.length === 1) {
          const dx = e.touches[0].clientX - startX;
          const dy = e.touches[0].clientY - startY;
          if (Math.hypot(dx, dy) > 8) {
            e.preventDefault();
            didDrag = true;
            if (ocrTransform.scale > 1.01) {
              ocrTransform.tx = startTx + dx;
              ocrTransform.ty = startTy + dy;
              clampOcrPan();
              applyOcrTransform();
            }
          }
        }
      },
      { passive: false }
    );

    ocrViewerEl.addEventListener("touchend", (e) => {
      if (e.touches.length === 0) {
        if (!didDrag && !e.target?.closest?.(".kl-ocr-box") && !e.target?.closest?.(".kl-ocr-top-bar")) {
          const now = Date.now();
          if (now - lastTapAt < 280) {
            // Double-tap toggles 1x <-> 2.2x zoom
            if (ocrTransform.scale > 1.2) {
              resetOcrTransform();
            } else {
              ocrTransform.scale = 2.2;
              clampOcrPan();
              applyOcrTransform();
            }
            lastTapAt = 0;
          } else {
            lastTapAt = now;
          }
        }
        mode = "none";
      }
    });
  }

  function clearOcrOverlay() {
    if (ocrBoxesLayerEl) ocrBoxesLayerEl.replaceChildren();
    if (ocrImgEl) ocrImgEl.removeAttribute("src");
    if (ocrViewerEl) ocrViewerEl.classList.remove("visible");
    if (ocrBubbleCardEl) ocrBubbleCardEl.classList.remove("visible");
    if (dockRefs?.ocrBtn) dockRefs.ocrBtn.classList.remove("active-tool");
    resetOcrTransform();
    hidePopup();
  }

  function renderOcrOverlay(ocrResult) {
    ensureShadowPopup();
    if (!ocrViewerEl || !ocrImgEl || !ocrBoxesLayerEl || !ocrBubbleCardEl) return;

    const blocks = Array.isArray(ocrResult?.blocks) ? ocrResult.blocks : [];
    const imgW = Number(ocrResult?.width) || 1;
    const imgH = Number(ocrResult?.height) || 1;
    const imageDataUrl = ocrResult?.imageDataUrl || "";

    const jpBlocks = blocks.filter((b) => b?.text && JAPANESE_CHAR_RE.test(b.text));
    if (jpBlocks.length === 0 || !imageDataUrl) {
      clearOcrOverlay();
      ocrBubbleCardEl.replaceChildren();
      const empty = document.createElement("div");
      empty.className = "kl-ocr-msg";
      empty.textContent = "No Japanese text found on this image.";
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "kl-fp-close";
      closeBtn.textContent = "×";
      closeBtn.addEventListener("click", clearOcrOverlay);
      const head = document.createElement("div");
      head.className = "kl-fp-head";
      head.innerHTML = "<span>Image Scan</span>";
      head.appendChild(closeBtn);
      ocrBubbleCardEl.appendChild(head);
      ocrBubbleCardEl.appendChild(empty);
      ocrBubbleCardEl.classList.add("visible");
      return;
    }

    resetOcrTransform();
    ocrImgEl.src = imageDataUrl;
    ocrBoxesLayerEl.replaceChildren();

    for (const block of jpBlocks) {
      const box = block.box;
      if (!box) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "kl-ocr-box";
      btn.style.left = `${(box.left / imgW) * 100}%`;
      btn.style.top = `${(box.top / imgH) * 100}%`;
      btn.style.width = `${Math.max(3, ((box.right - box.left) / imgW) * 100)}%`;
      btn.style.height = `${Math.max(2.5, ((box.bottom - box.top) / imgH) * 100)}%`;
      btn.title = block.text;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        for (const other of ocrBoxesLayerEl.querySelectorAll(".kl-ocr-box")) {
          other.classList.remove("active");
        }
        btn.classList.add("active");
        openOcrBubbleCard(block.text);
      });
      ocrBoxesLayerEl.appendChild(btn);
    }

    ocrViewerEl.classList.add("visible");
    dockRefs?.ocrBtn?.classList.add("active-tool");
    openOcrBubbleCard(jpBlocks[0].text, jpBlocks.length);
  }

  function openOcrBubbleCard(jpText, totalDetected = 0) {
    if (!ocrBubbleCardEl) return;
    ocrBubbleCardEl.replaceChildren();

    const head = document.createElement("div");
    head.className = "kl-fp-head";
    const label = document.createElement("span");
    label.textContent = totalDetected > 1
      ? `Tap any highlighted text (${totalDetected})`
      : "Tap any word for Furigana";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "kl-fp-close";
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      clearOcrOverlay();
    });
    head.appendChild(label);
    head.appendChild(closeBtn);
    ocrBubbleCardEl.appendChild(head);

    const textDiv = document.createElement("div");
    textDiv.className = "kl-ocr-text";
    const chars = Array.from(String(jpText || ""));
    const charSpans = chars.map((ch, idx) => {
      const sp = document.createElement("span");
      sp.className = "kl-ocr-ch";
      sp.dataset.idx = String(idx);
      sp.textContent = ch;
      textDiv.appendChild(sp);
      return sp;
    });

    textDiv.addEventListener("click", (e) => {
      e.stopPropagation();
      const targetSpan = e.target?.closest?.(".kl-ocr-ch");
      if (!targetSpan) return;
      let offset = Number(targetSpan.dataset.idx);
      if (Number.isNaN(offset) || offset < 0 || offset >= chars.length) return;
      if (!JAPANESE_CHAR_RE.test(chars[offset])) {
        if (offset > 0 && JAPANESE_CHAR_RE.test(chars[offset - 1])) {
          offset -= 1;
        } else {
          return;
        }
      }
      const fullText = chars.join("");
      const slice = fullText.slice(offset, offset + 12);
      const prevSlice =
        offset > 0 && JAPANESE_CHAR_RE.test(fullText[offset - 1])
          ? fullText.slice(offset - 1, offset + 11)
          : "";
      const rect = charSpans[offset].getBoundingClientRect();
      performLookup({
        node: { textContent: fullText },
        charSpans,
        offset,
        slice,
        prevSlice,
        sentence: fullText,
        rect,
        linkHref: "",
      });
    });
    ocrBubbleCardEl.appendChild(textDiv);

    const transWrap = document.createElement("div");
    transWrap.className = "kl-ocr-trans";
    ocrBubbleCardEl.appendChild(transWrap);
    ocrBubbleCardEl.classList.add("visible");

    // Auto-translate tapped OCR text immediately on Super tier (zero extra tap!)
    if (userPlan === "pro" && typeof translateSentence === "function") {
      const seq = ++ocrTransSeq;
      const loading = document.createElement("div");
      loading.className = "kl-ocr-msg";
      loading.textContent = "Translating...";
      transWrap.appendChild(loading);

      translateSentence(jpText)
        .then((res) => {
          if (seq !== ocrTransSeq) return;
          transWrap.replaceChildren();
          if (res?.translation) {
            const t = document.createElement("div");
            t.className = "kl-sel-trad";
            t.textContent = res.translation;
            transWrap.appendChild(t);
          }
          if (res?.romaji) {
            const r = document.createElement("div");
            r.className = "kl-sel-romaji";
            r.textContent = res.romaji;
            transWrap.appendChild(r);
          }
        })
        .catch(() => {
          if (seq !== ocrTransSeq) return;
          transWrap.replaceChildren();
        });
    } else if (userPlan !== "pro") {
      const hint = document.createElement("div");
      hint.className = "kl-ocr-msg";
      hint.textContent = "Full translation available with Super.";
      transWrap.appendChild(hint);
    }
  }

  function buildFloatingControls() {
    dockEl = document.createElement("div");
    dockEl.className = "kl-dock";
    dockEl.innerHTML = `
      <button type="button" class="kl-dock-btn kl-dock-ruby active" data-act="toggle-furi" aria-label="Toggle Furigana">
        <span class="kl-kanji-mark">文</span>
        <span class="kl-dot"></span>
      </button>
      ${typeof onScanMangaScreen === "function" ? `<button type="button" class="kl-dock-btn" data-act="ocr" aria-label="Scan Image Text" title="Scan Image">${ICONS.scanImage}</button>` : ""}
      <button type="button" class="kl-dock-btn" data-act="scan" aria-label="Scan Page JLPT" title="Scan Page JLPT">${ICONS.scanPage}</button>
      <button type="button" class="kl-dock-btn" data-act="deck" aria-label="Remember and Flashcards" title="Remember & Flashcards">${ICONS.remember}</button>
      <button type="button" class="kl-dock-btn" data-act="quick" aria-label="Quick Switches" title="Quick Switches">${ICONS.sliders}</button>
      <button type="button" class="kl-dock-btn" data-act="settings" aria-label="Settings" title="Settings">${ICONS.gear}</button>
    `;

    ocrViewerEl = document.createElement("div");
    ocrViewerEl.className = "kl-ocr-viewer";
    ocrViewerEl.innerHTML = `
      <div class="kl-ocr-top-bar">
        <button type="button" class="kl-pill" data-ocr-ui="zoom">100%</button>
        <button type="button" class="kl-fp-close" data-ocr-ui="close" aria-label="Exit frozen scan">×</button>
      </div>
      <div class="kl-ocr-stage" data-ocr-ui="stage">
        <div class="kl-ocr-canvas-wrap" data-ocr-ui="wrap">
          <img class="kl-ocr-img" data-ocr-ui="img" alt="" draggable="false" />
          <div class="kl-ocr-boxes" data-ocr-ui="boxes"></div>
        </div>
      </div>
    `;
    ocrStageEl = ocrViewerEl.querySelector('[data-ocr-ui="stage"]');
    ocrCanvasWrapEl = ocrViewerEl.querySelector('[data-ocr-ui="wrap"]');
    ocrImgEl = ocrViewerEl.querySelector('[data-ocr-ui="img"]');
    ocrBoxesLayerEl = ocrViewerEl.querySelector('[data-ocr-ui="boxes"]');
    ocrZoomBadgeEl = ocrViewerEl.querySelector('[data-ocr-ui="zoom"]');
    ocrZoomBadgeEl.addEventListener("click", (e) => {
      e.stopPropagation();
      resetOcrTransform();
    });
    ocrViewerEl.querySelector('[data-ocr-ui="close"]').addEventListener("click", (e) => {
      e.stopPropagation();
      clearOcrOverlay();
    });
    wireOcrStageGestures();

    ocrBubbleCardEl = document.createElement("div");
    ocrBubbleCardEl.className = "kl-float-panel kl-ocr-card";

    scanPanelEl = document.createElement("div");
    scanPanelEl.className = "kl-float-panel kl-scan-panel";
    scanPanelEl.innerHTML = `
      <div class="kl-fp-head">
        <span>JLPT Page Scanner</span>
        <button type="button" class="kl-fp-close" data-act="close">×</button>
      </div>
      <div class="kl-scan-page-title" data-scan="title"></div>
      <div class="kl-jlpt-grid">
        <button type="button" class="kl-seg-btn" data-jlpt="N5">N5</button>
        <button type="button" class="kl-seg-btn" data-jlpt="N4">N4</button>
        <button type="button" class="kl-seg-btn active" data-jlpt="N3">N3</button>
        <button type="button" class="kl-seg-btn" data-jlpt="N2">N2</button>
        <button type="button" class="kl-seg-btn" data-jlpt="N1">N1</button>
        <button type="button" class="kl-seg-btn" data-jlpt="ALL">All</button>
      </div>
      <button type="button" class="kl-ruby-btn" data-scan="run">Remember this Page</button>
      <div class="kl-scan-prog" data-scan="prog" style="display:none;">
        <div class="kl-fp-row"><span>Scanning page...</span><strong data-scan="pct">0%</strong></div>
        <div class="kl-prog-track"><div class="kl-prog-fill" data-scan="fill" style="width:0%"></div></div>
      </div>
      <div class="kl-scan-res" data-scan="res" style="display:none;">
        <div class="kl-fp-row">
          <span data-scan="summary"></span>
          <button type="button" class="kl-pill" data-scan="add-all">+ Add All</button>
        </div>
        <div class="kl-scan-list" data-scan="list"></div>
      </div>
      <button type="button" class="kl-back-app-btn" data-scan="open-deck">Open Remember & Flashcards</button>
    `;

    deckPanelEl = document.createElement("div");
    deckPanelEl.className = "kl-float-panel kl-deck-panel";
    deckPanelEl.innerHTML = `
      <div class="kl-fp-head">
        <span>Remember <strong class="kl-plan-tag" data-deck="count">0</strong></span>
        <button type="button" class="kl-fp-close" data-act="close">×</button>
      </div>
      <div class="kl-deck-mastery">
        <div class="kl-fp-row"><span data-deck="stats">0 / 0 known</span><strong data-deck="pct">0%</strong></div>
        <div class="kl-prog-track"><div class="kl-prog-fill" data-deck="bar" style="width:0%"></div></div>
      </div>
      <div class="kl-deck-btns">
        <button type="button" class="kl-ruby-btn" data-deck="fc" style="flex:1;">Study Flashcards</button>
        <button type="button" class="kl-pill" data-deck="clear">Clear</button>
      </div>
      <div class="kl-scan-list" data-deck="list"></div>
    `;

    fcOverlayEl = document.createElement("div");
    fcOverlayEl.className = "kl-fc-overlay";
    fcOverlayEl.innerHTML = `
      <div class="kl-fc-top">
        <span data-fc="prog">1 / 1</span>
        <button type="button" class="kl-pill" data-fc="exit">Done</button>
      </div>
      <div class="kl-fc-card" data-fc="card">
        <span class="kl-jlpt-tag" data-fc="jlpt" style="display:none;"></span>
        <div class="kl-fc-word" data-fc="word"></div>
        <div class="kl-ocr-msg" data-fc="hint">Tap card to reveal</div>
        <div class="kl-fc-back" data-fc="back" style="display:none;">
          <div class="kl-fc-reading" data-fc="reading"></div>
          <div class="kl-fc-meaning" data-fc="meaning"></div>
          <div class="kl-ocr-msg" data-fc="sentence"></div>
        </div>
      </div>
      <div class="kl-fc-actions">
        <button type="button" class="kl-back-app-btn" data-fc="again" style="margin:0;flex:1;">Still Learning</button>
        <button type="button" class="kl-ruby-btn" data-fc="known" style="flex:1;">I Know It ✓</button>
      </div>
    `;

    quickPanelEl = document.createElement("div");
    quickPanelEl.className = "kl-float-panel kl-quick-panel";
    quickPanelEl.innerHTML = `
      <div class="kl-fp-head">
        <span>Quick Switches</span>
        <button type="button" class="kl-fp-close" data-act="close">×</button>
      </div>
      <div class="kl-fp-row">
        <span>Reading</span>
        <div class="kl-seg">
          <button type="button" class="kl-seg-btn" data-qm="hira">あ</button>
          <button type="button" class="kl-seg-btn" data-qm="romaji">Abc</button>
        </div>
      </div>
      <div class="kl-fp-row">
        <span>Translation <em class="kl-lock" data-qm="trans-lock">Pro</em></span>
        <label class="kl-sw"><input type="checkbox" data-qm="trans" checked /><span class="kl-sl"></span></label>
      </div>
      <div class="kl-fp-row">
        <span>Theme</span>
        <div class="kl-seg">
          <button type="button" class="kl-seg-btn" data-qm="auto">Auto</button>
          <button type="button" class="kl-seg-btn" data-qm="dark">Dark</button>
          <button type="button" class="kl-seg-btn" data-qm="light">Light</button>
        </div>
      </div>
    `;

    settingsPanelEl = document.createElement("div");
    settingsPanelEl.className = "kl-float-panel kl-settings-panel";
    settingsPanelEl.innerHTML = `
      <div class="kl-fp-head">
        <span>Furi Settings <strong class="kl-plan-tag" data-set="plan">◆ SUPER</strong></span>
        <button type="button" class="kl-fp-close" data-act="close">×</button>
      </div>
      <div class="kl-fp-row">
        <span>Tap Furigana</span>
        <label class="kl-sw"><input type="checkbox" data-set="enabled" checked /><span class="kl-sl"></span></label>
      </div>
      <div class="kl-fp-row">
        <span>Reading</span>
        <div class="kl-seg">
          <button type="button" class="kl-seg-btn" data-set="hira">Hiragana</button>
          <button type="button" class="kl-seg-btn" data-set="romaji">Romaji</button>
        </div>
      </div>
      <div class="kl-fp-row">
        <span>Theme</span>
        <div class="kl-seg">
          <button type="button" class="kl-seg-btn" data-set="auto">Auto</button>
          <button type="button" class="kl-seg-btn" data-set="dark">Dark</button>
          <button type="button" class="kl-seg-btn" data-set="light">Light</button>
        </div>
      </div>
      <div class="kl-fp-row">
        <span>Word Translation <em class="kl-lock" data-set="trans-lock">Pro</em></span>
        <label class="kl-sw"><input type="checkbox" data-set="trans" checked /><span class="kl-sl"></span></label>
      </div>
      <div class="kl-fp-divider"></div>
      <div class="kl-fp-row">
        <span>Custom Colors <em class="kl-lock" data-set="cc-lock">Super</em></span>
        <label class="kl-sw"><input type="checkbox" data-set="cc-toggle" /><span class="kl-sl"></span></label>
      </div>
      <div class="kl-cc-grid" data-set="cc-wrap">
        <label><span>Bg</span><input type="color" data-set="cc-bg" value="#1B1B20" /></label>
        <label><span>Furi</span><input type="color" data-set="cc-furi" value="#CA94FF" /></label>
        <label><span>Trad</span><input type="color" data-set="cc-trad" value="#FF5168" /></label>
      </div>
      <div class="kl-admin-box" data-set="admin-wrap">
        <div class="kl-fp-sub">Admin Tier Test</div>
        <div class="kl-seg kl-seg-full">
          <button type="button" class="kl-seg-btn" data-adm="free">Free</button>
          <button type="button" class="kl-seg-btn" data-adm="reader">Pro</button>
          <button type="button" class="kl-seg-btn" data-adm="pro">Super</button>
        </div>
      </div>
      <button type="button" class="kl-back-app-btn" data-set="exit">← Furi Home (Remember & Flashcards)</button>
    `;

    dockRefs = {
      furiBtn: dockEl.querySelector('[data-act="toggle-furi"]'),
      ocrBtn: dockEl.querySelector('[data-act="ocr"]'),
      scanBtn: dockEl.querySelector('[data-act="scan"]'),
      deckBtn: dockEl.querySelector('[data-act="deck"]'),
      aaBtn: dockEl.querySelector('[data-act="quick"]'),
      gearBtn: dockEl.querySelector('[data-act="settings"]'),
      scanTitle: scanPanelEl.querySelector('[data-scan="title"]'),
      jlptBtns: Array.from(scanPanelEl.querySelectorAll('[data-jlpt]')),
      scanActionBtn: scanPanelEl.querySelector('[data-scan="run"]'),
      scanProg: scanPanelEl.querySelector('[data-scan="prog"]'),
      scanPct: scanPanelEl.querySelector('[data-scan="pct"]'),
      scanFill: scanPanelEl.querySelector('[data-scan="fill"]'),
      scanRes: scanPanelEl.querySelector('[data-scan="res"]'),
      scanSummary: scanPanelEl.querySelector('[data-scan="summary"]'),
      scanAddAll: scanPanelEl.querySelector('[data-scan="add-all"]'),
      scanList: scanPanelEl.querySelector('[data-scan="list"]'),
      scanOpenDeck: scanPanelEl.querySelector('[data-scan="open-deck"]'),
      deckCount: deckPanelEl.querySelector('[data-deck="count"]'),
      deckStats: deckPanelEl.querySelector('[data-deck="stats"]'),
      deckPct: deckPanelEl.querySelector('[data-deck="pct"]'),
      deckBar: deckPanelEl.querySelector('[data-deck="bar"]'),
      deckFcBtn: deckPanelEl.querySelector('[data-deck="fc"]'),
      deckClearBtn: deckPanelEl.querySelector('[data-deck="clear"]'),
      deckList: deckPanelEl.querySelector('[data-deck="list"]'),
      fcProg: fcOverlayEl.querySelector('[data-fc="prog"]'),
      fcExit: fcOverlayEl.querySelector('[data-fc="exit"]'),
      fcCard: fcOverlayEl.querySelector('[data-fc="card"]'),
      fcJlpt: fcOverlayEl.querySelector('[data-fc="jlpt"]'),
      fcWord: fcOverlayEl.querySelector('[data-fc="word"]'),
      fcHint: fcOverlayEl.querySelector('[data-fc="hint"]'),
      fcBack: fcOverlayEl.querySelector('[data-fc="back"]'),
      fcReading: fcOverlayEl.querySelector('[data-fc="reading"]'),
      fcMeaning: fcOverlayEl.querySelector('[data-fc="meaning"]'),
      fcSentence: fcOverlayEl.querySelector('[data-fc="sentence"]'),
      fcAgain: fcOverlayEl.querySelector('[data-fc="again"]'),
      fcKnown: fcOverlayEl.querySelector('[data-fc="known"]'),
      qmHira: quickPanelEl.querySelector('[data-qm="hira"]'),
      qmRomaji: quickPanelEl.querySelector('[data-qm="romaji"]'),
      qmTrans: quickPanelEl.querySelector('[data-qm="trans"]'),
      qmTransLock: quickPanelEl.querySelector('[data-qm="trans-lock"]'),
      qmAuto: quickPanelEl.querySelector('[data-qm="auto"]'),
      qmDark: quickPanelEl.querySelector('[data-qm="dark"]'),
      qmLight: quickPanelEl.querySelector('[data-qm="light"]'),
      planPill: settingsPanelEl.querySelector('[data-set="plan"]'),
      setEnabled: settingsPanelEl.querySelector('[data-set="enabled"]'),
      setHira: settingsPanelEl.querySelector('[data-set="hira"]'),
      setRomaji: settingsPanelEl.querySelector('[data-set="romaji"]'),
      setAuto: settingsPanelEl.querySelector('[data-set="auto"]'),
      setDark: settingsPanelEl.querySelector('[data-set="dark"]'),
      setLight: settingsPanelEl.querySelector('[data-set="light"]'),
      setTrans: settingsPanelEl.querySelector('[data-set="trans"]'),
      setTransLock: settingsPanelEl.querySelector('[data-set="trans-lock"]'),
      ccToggle: settingsPanelEl.querySelector('[data-set="cc-toggle"]'),
      ccLock: settingsPanelEl.querySelector('[data-set="cc-lock"]'),
      ccWrap: settingsPanelEl.querySelector('[data-set="cc-wrap"]'),
      ccBg: settingsPanelEl.querySelector('[data-set="cc-bg"]'),
      ccFuri: settingsPanelEl.querySelector('[data-set="cc-furi"]'),
      ccTrad: settingsPanelEl.querySelector('[data-set="cc-trad"]'),
      adminWrap: settingsPanelEl.querySelector('[data-set="admin-wrap"]'),
      admFree: settingsPanelEl.querySelector('[data-adm="free"]'),
      admPro: settingsPanelEl.querySelector('[data-adm="reader"]'),
      admSuper: settingsPanelEl.querySelector('[data-adm="pro"]'),
      exitBtn: settingsPanelEl.querySelector('[data-set="exit"]'),
    };

    function openScanPanel() {
      closeFloatingPanels();
      const pageTitle = (document.title || globalThis.location?.hostname || "Current Page").trim();
      dockRefs.scanTitle.textContent = `Page: ${pageTitle}`;
      scanPanelEl.classList.add("visible");
      dockEl.classList.add("engaged");
      dockRefs.scanBtn.classList.add("active-tool");
    }

    // Wire dock actions
    dockRefs.furiBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      persistAndApplySettings({ enabled: !settings.enabled });
    });

    dockRefs.ocrBtn?.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (ocrViewerEl?.classList.contains("visible")) {
        clearOcrOverlay();
        return;
      }
      closeFloatingPanels();
      dockRefs.ocrBtn.classList.add("active-tool");
      try {
        const result = await onScanMangaScreen();
        renderOcrOverlay(result);
      } catch {
        clearOcrOverlay();
      }
    });

    function isInWebMastered(item) {
      if (item.manualMastered) return true;
      const last = item.lastClickedAt || item.savedAt || Date.now();
      return Date.now() - last >= INWEB_MASTERY_MS;
    }

    async function renderInWebDeck() {
      const data = storage?.get ? await storage.get("savedWords") : { savedWords: [] };
      const items = Array.isArray(data?.savedWords) ? data.savedWords : [];
      const isSuper = userPlan === "pro";

      dockRefs.deckCount.textContent = String(items.length);
      dockRefs.deckClearBtn.disabled = items.length === 0;
      dockRefs.deckFcBtn.disabled = items.length === 0 || !isSuper;
      dockRefs.deckFcBtn.textContent = !isSuper
        ? "Flashcards · Super"
        : items.length > 0
        ? `Study Flashcards (${items.length})`
        : "Study Flashcards";

      const masteredCount = items.filter(isInWebMastered).length;
      const pct = items.length > 0 ? Math.round((masteredCount / items.length) * 100) : 0;
      if (isSuper) {
        dockRefs.deckStats.textContent = `${masteredCount} / ${items.length} known`;
        dockRefs.deckPct.textContent = `${pct}%`;
        dockRefs.deckBar.style.width = `${pct}%`;
      } else {
        dockRefs.deckStats.textContent = `${items.length} saved words`;
        dockRefs.deckPct.textContent = "Super";
        dockRefs.deckBar.style.width = "0%";
      }

      dockRefs.deckList.replaceChildren();
      if (items.length === 0) {
        const empty = document.createElement("div");
        empty.className = "kl-ocr-msg";
        empty.textContent = "No saved words yet. Tap any word and press +Remember.";
        dockRefs.deckList.appendChild(empty);
        return;
      }

      for (const item of items) {
        const row = document.createElement("div");
        row.className = "kl-scan-item";
        const reading =
          settings.readingMode === "romaji" ? item.romaji || item.reading : item.reading;
        const info = document.createElement("div");
        info.className = "kl-scan-info";
        info.innerHTML = `<strong></strong> <span class="kl-scan-rd"></span><div class="kl-scan-mn"></div>`;
        info.querySelector("strong").textContent = item.word;
        info.querySelector(".kl-scan-rd").textContent = reading ? `[${reading}]` : "";
        info.querySelector(".kl-scan-mn").textContent = item.meaning || "";

        const acts = document.createElement("div");
        acts.style.display = "flex";
        acts.style.gap = "4px";

        if (isSuper) {
          const mastered = isInWebMastered(item);
          const okBtn = document.createElement("button");
          okBtn.type = "button";
          okBtn.className = "kl-pill";
          okBtn.textContent = mastered ? "★" : "✓";
          okBtn.addEventListener("click", async () => {
            const cur = (await storage.get("savedWords"))?.savedWords || [];
            const next = cur.map((w) => {
              if (w.word !== item.word) return w;
              const nextManual = !isInWebMastered(w);
              return { ...w, manualMastered: nextManual, lastClickedAt: nextManual ? w.lastClickedAt : Date.now() };
            });
            await storage.set({ savedWords: next });
            renderInWebDeck();
          });
          acts.appendChild(okBtn);
        }

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "kl-pill";
        delBtn.textContent = "×";
        delBtn.addEventListener("click", async () => {
          const cur = (await storage.get("savedWords"))?.savedWords || [];
          await storage.set({ savedWords: cur.filter((w) => w.word !== item.word) });
          renderInWebDeck();
        });
        acts.appendChild(delBtn);

        row.appendChild(info);
        row.appendChild(acts);
        dockRefs.deckList.appendChild(row);
      }
    }

    function openDeckPanel() {
      closeFloatingPanels();
      deckPanelEl.classList.add("visible");
      dockEl.classList.add("engaged");
      dockRefs.deckBtn.classList.add("active-tool");
      renderInWebDeck();
    }

    function renderInWebFlashcard() {
      if (inWebFcIndex >= inWebFcQueue.length) {
        fcOverlayEl.classList.remove("visible");
        renderInWebDeck();
        return;
      }
      const item = inWebFcQueue[inWebFcIndex];
      dockRefs.fcProg.textContent = `${inWebFcIndex + 1} / ${inWebFcQueue.length}`;
      dockRefs.fcWord.textContent = item.word;
      dockRefs.fcJlpt.textContent = item.jlpt || "";
      dockRefs.fcJlpt.style.display = item.jlpt ? "inline-block" : "none";
      dockRefs.fcReading.textContent =
        settings.readingMode === "romaji" ? item.romaji || item.reading : item.reading;
      dockRefs.fcMeaning.textContent = item.meaning || "";
      dockRefs.fcSentence.textContent = item.sentence && item.sentence !== item.word ? item.sentence : "";
      dockRefs.fcHint.style.display = "block";
      dockRefs.fcBack.style.display = "none";
    }

    dockRefs.deckBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (deckPanelEl.classList.contains("visible")) {
        closeFloatingPanels();
      } else {
        openDeckPanel();
      }
    });

    dockRefs.deckClearBtn.addEventListener("click", async () => {
      if (storage?.set) await storage.set({ savedWords: [] });
      renderInWebDeck();
    });

    dockRefs.deckFcBtn.addEventListener("click", async () => {
      if (userPlan !== "pro") return;
      const cur = (await storage?.get?.("savedWords"))?.savedWords || [];
      if (cur.length === 0) return;
      inWebFcQueue = [...cur].sort(() => Math.random() - 0.5);
      inWebFcIndex = 0;
      closeFloatingPanels();
      fcOverlayEl.classList.add("visible");
      renderInWebFlashcard();
    });

    dockRefs.fcCard.addEventListener("click", () => {
      dockRefs.fcHint.style.display = "none";
      dockRefs.fcBack.style.display = "flex";
    });
    dockRefs.fcExit.addEventListener("click", () => {
      fcOverlayEl.classList.remove("visible");
    });
    dockRefs.fcAgain.addEventListener("click", async () => {
      const item = inWebFcQueue[inWebFcIndex];
      const cur = (await storage?.get?.("savedWords"))?.savedWords || [];
      await storage?.set?.({
        savedWords: cur.map((w) =>
          w.word === item.word ? { ...w, manualMastered: false, lastClickedAt: Date.now() } : w
        ),
      });
      inWebFcIndex++;
      renderInWebFlashcard();
    });
    dockRefs.fcKnown.addEventListener("click", async () => {
      const item = inWebFcQueue[inWebFcIndex];
      const cur = (await storage?.get?.("savedWords"))?.savedWords || [];
      await storage?.set?.({
        savedWords: cur.map((w) => (w.word === item.word ? { ...w, manualMastered: true } : w)),
      });
      inWebFcIndex++;
      renderInWebFlashcard();
    });

    dockRefs.scanBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (scanPanelEl.classList.contains("visible")) {
        closeFloatingPanels();
      } else {
        openScanPanel();
      }
    });

    dockRefs.aaBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = !quickPanelEl.classList.contains("visible");
      closeFloatingPanels();
      if (willOpen) {
        quickPanelEl.classList.add("visible");
        dockEl.classList.add("engaged");
        dockRefs.aaBtn.classList.add("active-tool");
      }
    });

    dockRefs.gearBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const willOpen = !settingsPanelEl.classList.contains("visible");
      closeFloatingPanels();
      if (willOpen) {
        settingsPanelEl.classList.add("visible");
        dockEl.classList.add("engaged");
        dockRefs.gearBtn.classList.add("active-tool");
      }
    });

    for (const closeBtn of [
      scanPanelEl.querySelector('[data-act="close"]'),
      deckPanelEl.querySelector('[data-act="close"]'),
      quickPanelEl.querySelector('[data-act="close"]'),
      settingsPanelEl.querySelector('[data-act="close"]'),
    ]) {
      closeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        closeFloatingPanels();
      });
    }

    // Wire In-Web JLPT Scanner
    for (const btn of dockRefs.jlptBtns) {
      btn.addEventListener("click", () => {
        inWebJlpt = btn.dataset.jlpt;
        syncFloatingControlsUI();
      });
    }

    dockRefs.scanActionBtn.addEventListener("click", async () => {
      if (userPlan !== "pro") {
        if (typeof onExitBrowser === "function") {
          closeFloatingPanels();
          onExitBrowser("plans");
        }
        return;
      }
      if (typeof scanWords !== "function") return;
      const extracted = extractPageWords(document.body);
      dockRefs.scanRes.style.display = "none";
      dockRefs.scanProg.style.display = "block";
      dockRefs.scanPct.textContent = "0%";
      dockRefs.scanFill.style.width = "0%";
      dockRefs.scanActionBtn.disabled = true;

      try {
        const { words } = await scanWords(extracted, inWebJlpt, ({ percent }) => {
          dockRefs.scanPct.textContent = `${percent}%`;
          dockRefs.scanFill.style.width = `${percent}%`;
        });
        inWebScannedWords = words || [];
        dockRefs.scanList.replaceChildren();
        const lbl = inWebJlpt === "ALL" ? "Japanese" : inWebJlpt;
        dockRefs.scanSummary.textContent =
          inWebScannedWords.length > 0
            ? `Found ${inWebScannedWords.length} ${lbl} words`
            : `No ${lbl} words found on this page`;
        dockRefs.scanAddAll.style.display = inWebScannedWords.length > 0 ? "inline-block" : "none";
        dockRefs.scanAddAll.textContent = `+ Add All (${inWebScannedWords.length})`;

        for (const item of inWebScannedWords) {
          const row = document.createElement("div");
          row.className = "kl-scan-item";
          const reading =
            settings.readingMode === "romaji" ? item.romaji || item.reading : item.reading;
          const info = document.createElement("div");
          info.className = "kl-scan-info";
          info.innerHTML = `<strong></strong> <span class="kl-scan-rd"></span><div class="kl-scan-mn"></div>`;
          info.querySelector("strong").textContent = item.word;
          info.querySelector(".kl-scan-rd").textContent = reading ? `[${reading}]` : "";
          info.querySelector(".kl-scan-mn").textContent = item.meaning || "";

          const plus = document.createElement("button");
          plus.type = "button";
          plus.className = "kl-pill";
          plus.textContent = "+";
          plus.addEventListener("click", async () => {
            await saveWordToDeck(item, item.sentence || item.word);
            plus.textContent = "✓";
          });

          row.appendChild(info);
          row.appendChild(plus);
          dockRefs.scanList.appendChild(row);
        }
        dockRefs.scanRes.style.display = "block";
      } finally {
        dockRefs.scanProg.style.display = "none";
        dockRefs.scanActionBtn.disabled = false;
      }
    });

    dockRefs.scanAddAll.addEventListener("click", async () => {
      for (const item of inWebScannedWords) {
        await saveWordToDeck(item, item.sentence || item.word);
      }
      dockRefs.scanAddAll.textContent = "Added ✓";
    });

    dockRefs.scanOpenDeck.addEventListener("click", () => {
      openDeckPanel();
    });

    // Wire Quick Menu switches
    dockRefs.qmHira.addEventListener("click", () => persistAndApplySettings({ readingMode: "hiragana" }));
    dockRefs.qmRomaji.addEventListener("click", () => persistAndApplySettings({ readingMode: "romaji" }));
    dockRefs.qmTrans.addEventListener("change", () =>
      persistAndApplySettings({ showTranslation: dockRefs.qmTrans.checked })
    );
    dockRefs.qmAuto.addEventListener("click", () => persistAndApplySettings({ theme: "auto" }));
    dockRefs.qmDark.addEventListener("click", () => persistAndApplySettings({ theme: "dark" }));
    dockRefs.qmLight.addEventListener("click", () => persistAndApplySettings({ theme: "light" }));

    // Wire Settings switches
    dockRefs.setEnabled.addEventListener("change", () =>
      persistAndApplySettings({ enabled: dockRefs.setEnabled.checked })
    );
    dockRefs.setHira.addEventListener("click", () => persistAndApplySettings({ readingMode: "hiragana" }));
    dockRefs.setRomaji.addEventListener("click", () => persistAndApplySettings({ readingMode: "romaji" }));
    dockRefs.setAuto.addEventListener("click", () => persistAndApplySettings({ theme: "auto" }));
    dockRefs.setDark.addEventListener("click", () => persistAndApplySettings({ theme: "dark" }));
    dockRefs.setLight.addEventListener("click", () => persistAndApplySettings({ theme: "light" }));
    dockRefs.setTrans.addEventListener("change", () =>
      persistAndApplySettings({ showTranslation: dockRefs.setTrans.checked })
    );

    dockRefs.ccToggle.addEventListener("change", () =>
      persistAndApplySettings({ customColors: { enabled: dockRefs.ccToggle.checked } })
    );
    dockRefs.ccBg.addEventListener("input", () =>
      persistAndApplySettings({ customColors: { bg: dockRefs.ccBg.value } })
    );
    dockRefs.ccFuri.addEventListener("input", () =>
      persistAndApplySettings({ customColors: { furi: dockRefs.ccFuri.value } })
    );
    dockRefs.ccTrad.addEventListener("input", () =>
      persistAndApplySettings({ customColors: { trad: dockRefs.ccTrad.value } })
    );

    dockRefs.admFree.addEventListener("click", () => persistAndApplySettings(null, "free"));
    dockRefs.admPro.addEventListener("click", () => persistAndApplySettings(null, "reader"));
    dockRefs.admSuper.addEventListener("click", () => persistAndApplySettings(null, "pro"));

    if (typeof onExitBrowser === "function") {
      dockRefs.exitBtn.addEventListener("click", () => {
        closeFloatingPanels();
        onExitBrowser("web");
      });
    } else {
      dockRefs.exitBtn.style.display = "none";
    }

    shadowRoot.appendChild(ocrViewerEl);
    shadowRoot.appendChild(ocrBubbleCardEl);
    shadowRoot.appendChild(scanPanelEl);
    shadowRoot.appendChild(deckPanelEl);
    shadowRoot.appendChild(quickPanelEl);
    shadowRoot.appendChild(settingsPanelEl);
    shadowRoot.appendChild(fcOverlayEl);
    shadowRoot.appendChild(dockEl);
    syncFloatingControlsUI();
  }

  function ensureShadowPopup() {
    if (popupEl) return popupEl;

    shadowHost = document.createElement("div");
    shadowHost.id = "furi-touch-root";
    shadowHost.setAttribute("data-furi-ui", "true");
    shadowHost.style.all = "initial";
    shadowHost.style.position = "fixed";
    shadowHost.style.top = "0";
    shadowHost.style.left = "0";
    shadowHost.style.width = "0";
    shadowHost.style.height = "0";
    shadowHost.style.zIndex = "2147483647";
    shadowHost.style.pointerEvents = "none";

    shadowRoot = shadowHost.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = `
      :host {
        --kl-bg: rgba(252, 246, 255, 0.97);
        --kl-panel-bg: rgba(255, 255, 255, 0.97);
        --kl-surface-2: #F1E9F8;
        --kl-surface-pill: rgba(123, 65, 180, 0.12);
        --kl-surface-pill-hover: rgba(123, 65, 180, 0.22);
        --kl-text: #1B1B20;
        --kl-text-muted: #5B5263;
        --kl-border: rgba(76, 68, 82, 0.2);
        --kl-violet: #7B41B4;
        --kl-pink: #D40045;
        --kl-ruby: #FF2E54;
        --kl-highlight: rgba(186, 128, 255, 0.30);
        --kl-shadow: 0 10px 28px rgba(19, 19, 24, 0.16), 0 2px 6px rgba(19, 19, 24, 0.08);
        font-family: "Instrument Sans", "Noto Sans JP", "Yu Gothic", "Hiragino Kaku Gothic ProN", sans-serif;
      }

      @media (prefers-color-scheme: dark) {
        :host(:not([data-theme="light"])) {
          --kl-bg: rgba(24, 24, 30, 0.97);
          --kl-panel-bg: rgba(27, 27, 34, 0.97);
          --kl-surface-2: #252430;
          --kl-surface-pill: rgba(202, 148, 255, 0.16);
          --kl-surface-pill-hover: rgba(202, 148, 255, 0.26);
          --kl-text: #EBE7F0;
          --kl-text-muted: #BEB4C8;
          --kl-border: rgba(202, 148, 255, 0.22);
          --kl-violet: #CA94FF;
          --kl-pink: #FF5168;
          --kl-ruby: #FF2E54;
          --kl-highlight: rgba(202, 148, 255, 0.27);
          --kl-shadow: 0 14px 32px rgba(0, 0, 0, 0.62), 0 2px 8px rgba(0, 0, 0, 0.4);
        }
      }

      :host([data-theme="dark"]) {
        --kl-bg: rgba(24, 24, 30, 0.97);
        --kl-panel-bg: rgba(27, 27, 34, 0.97);
        --kl-surface-2: #252430;
        --kl-surface-pill: rgba(202, 148, 255, 0.16);
        --kl-surface-pill-hover: rgba(202, 148, 255, 0.26);
        --kl-text: #EBE7F0;
        --kl-text-muted: #BEB4C8;
        --kl-border: rgba(202, 148, 255, 0.22);
        --kl-violet: #CA94FF;
        --kl-pink: #FF5168;
        --kl-ruby: #FF2E54;
        --kl-highlight: rgba(202, 148, 255, 0.27);
        --kl-shadow: 0 14px 32px rgba(0, 0, 0, 0.62), 0 2px 8px rgba(0, 0, 0, 0.4);
      }

      /* Smooth GPU Fade-In & Fade-Out Highlight */
      .kl-highlight {
        position: fixed;
        z-index: 40;
        pointer-events: none;
        background: var(--kl-highlight);
        border-radius: 4px;
        opacity: 0;
        visibility: hidden;
        will-change: opacity;
        transition: opacity 0.13s ease-out, visibility 0s linear 0.13s;
      }

      .kl-highlight.visible {
        opacity: 1;
        visibility: visible;
        transition: opacity 0.14s ease-out, visibility 0s linear 0s;
      }

      /* Smooth GPU Fade-In & Fade-Out Word Popup */
      .kl-popup {
        position: fixed;
        z-index: 50;
        pointer-events: none;
        min-width: 120px;
        max-width: min(300px, calc(100vw - 20px));
        background: var(--kl-bg);
        color: var(--kl-text);
        border: 1px solid var(--kl-border);
        border-radius: 12px;
        padding: 9px 12px;
        box-shadow: var(--kl-shadow);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        font-family: "Instrument Sans", "Noto Sans JP", "Yu Gothic", "Hiragino Kaku Gothic ProN", sans-serif;
        font-size: 13.5px;
        line-height: 1.4;
        opacity: 0;
        visibility: hidden;
        transform: translate3d(0, 5px, 0) scale(0.97);
        will-change: opacity, transform;
        transition:
          opacity 0.13s ease-out,
          transform 0.13s ease-out,
          visibility 0s linear 0.13s;
        box-sizing: border-box;
        touch-action: manipulation;
      }

      .kl-popup.visible {
        pointer-events: auto;
        opacity: 1;
        visibility: visible;
        transform: translate3d(0, 0, 0) scale(1);
        transition:
          opacity 0.16s cubic-bezier(0.22, 1, 0.36, 1),
          transform 0.16s cubic-bezier(0.22, 1, 0.36, 1),
          visibility 0s linear 0s;
      }

      .kl-loading-dots {
        color: var(--kl-violet);
        font-weight: 700;
        letter-spacing: 2px;
        font-size: 13px;
        text-align: center;
        padding: 1px 6px;
        animation: klPulse 0.8s ease-in-out infinite alternate;
      }

      @keyframes klPulse {
        from { opacity: 0.45; }
        to { opacity: 1; }
      }

      .kl-trad-pink {
        color: var(--kl-pink);
        font-size: 13px;
        font-weight: 600;
        margin-bottom: 4px;
        word-break: break-word;
      }

      .kl-trad-locked {
        display: inline-block;
        color: var(--kl-violet);
        font-size: 11.5px;
        font-weight: 650;
        padding: 4px 9px;
        margin-bottom: 6px;
        border-radius: 8px;
        border: 1px solid rgba(202, 148, 255, 0.6);
        background: rgba(202, 148, 255, 0.12);
        box-shadow: 0 0 10px rgba(202, 148, 255, 0.24);
        cursor: pointer;
      }

      .kl-bottom-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .kl-furi-violet {
        color: var(--kl-violet);
        font-size: 14px;
        font-weight: 650;
        white-space: nowrap;
      }

      .kl-jlpt-tag {
        font-size: 10px;
        font-weight: 700;
        padding: 2px 6px;
        border-radius: 999px;
        background: var(--kl-surface-pill);
        color: var(--kl-text-muted);
        border: 1px solid var(--kl-border);
      }

      .kl-pills {
        display: flex;
        align-items: center;
        gap: 5px;
        margin-left: auto;
      }

      .kl-pill {
        appearance: none;
        border: 1px solid var(--kl-border);
        background: var(--kl-surface-pill);
        color: var(--kl-violet);
        border-radius: 999px;
        padding: 4px 10px;
        min-height: 28px;
        font-family: inherit;
        font-size: 11px;
        font-weight: 650;
        line-height: 1.2;
        cursor: pointer;
        white-space: nowrap;
        touch-action: manipulation;
      }

      .kl-pill:active {
        background: var(--kl-surface-pill-hover);
      }

      .kl-pill-link {
        padding: 4px 8px;
        color: var(--kl-text);
      }

      .kl-pitch {
        margin-top: 6px;
        padding-top: 6px;
        border-top: 1px solid var(--kl-border);
        font-size: 11.5px;
        color: var(--kl-text-muted);
      }

      /* Smooth GPU Fade-In & Fade-Out Selection Popup */
      .kl-sel-popup {
        position: fixed;
        z-index: 50;
        pointer-events: none;
        max-width: min(330px, calc(100vw - 20px));
        background: var(--kl-bg);
        color: var(--kl-text);
        border: 1px solid var(--kl-border);
        border-radius: 12px;
        padding: 8px 12px;
        box-shadow: var(--kl-shadow);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        font-family: "Instrument Sans", "Noto Sans JP", "Yu Gothic", "Hiragino Kaku Gothic ProN", sans-serif;
        font-size: 13px;
        line-height: 1.45;
        opacity: 0;
        visibility: hidden;
        transform: translate3d(0, -4px, 0) scale(0.97);
        will-change: opacity, transform;
        transition:
          opacity 0.13s ease-out,
          transform 0.13s ease-out,
          visibility 0s linear 0.13s;
        box-sizing: border-box;
        touch-action: manipulation;
      }

      .kl-sel-popup.visible {
        pointer-events: auto;
        opacity: 1;
        visibility: visible;
        transform: translate3d(0, 0, 0) scale(1);
        transition:
          opacity 0.16s cubic-bezier(0.22, 1, 0.36, 1),
          transform 0.16s cubic-bezier(0.22, 1, 0.36, 1),
          visibility 0s linear 0s;
      }

      .kl-sel-trigger {
        appearance: none;
        border: none;
        background: transparent;
        color: var(--kl-pink);
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 700;
        padding: 4px 6px;
        min-height: 30px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        white-space: nowrap;
      }

      .kl-sel-result {
        font-size: 13px;
        color: var(--kl-text);
        padding: 2px;
        word-break: break-word;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .kl-sel-trad {
        color: var(--kl-pink);
        font-weight: 600;
      }

      .kl-sel-romaji {
        color: var(--kl-violet);
        font-size: 12px;
        font-weight: 600;
      }

      /* ==================== IN-WEB FLOATING SEMI-TRANSPARENT DOCK ==================== */
      .kl-dock {
        position: fixed;
        z-index: 25;
        right: 12px;
        bottom: calc(14px + env(safe-area-inset-bottom, 0px));
        pointer-events: auto;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 5px 6px;
        border-radius: 999px;
        background: var(--kl-panel-bg);
        border: 1px solid var(--kl-border);
        box-shadow: var(--kl-shadow);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        opacity: 0.45;
        transition: opacity 0.18s ease, transform 0.18s ease;
        touch-action: manipulation;
      }

      .kl-dock:hover,
      .kl-dock:active,
      .kl-dock.engaged {
        opacity: 0.98;
      }

      .kl-dock-btn {
        position: relative;
        appearance: none;
        border: 1px solid transparent;
        background: var(--kl-surface-2);
        color: var(--kl-text);
        width: 38px;
        height: 38px;
        border-radius: 999px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-family: inherit;
        font-size: 13.5px;
        font-weight: 700;
        cursor: pointer;
        padding: 0;
      }

      .kl-dock-ruby.active {
        border-color: var(--kl-ruby);
        box-shadow: 0 0 10px rgba(255, 46, 84, 0.35);
      }

      .kl-dock-ruby:not(.active) {
        opacity: 0.55;
        filter: grayscale(0.8);
      }

      .kl-kanji-mark {
        font-size: 15px;
        font-weight: 800;
        background: linear-gradient(135deg, #FF2E54, #CA94FF);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
      }

      .kl-dot {
        position: absolute;
        right: 4px;
        bottom: 4px;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #22c55e;
      }

      .kl-dock-ruby:not(.active) .kl-dot {
        background: #9ca3af;
      }

      .kl-dock-btn.active-tool {
        border-color: var(--kl-violet);
        color: var(--kl-violet);
        background: var(--kl-surface-pill);
      }

      /* Floating Quick Menu & Settings Panels */
      .kl-float-panel {
        position: fixed;
        z-index: 20;
        right: 12px;
        bottom: calc(66px + env(safe-area-inset-bottom, 0px));
        width: min(290px, calc(100vw - 24px));
        max-height: 72vh;
        overflow-y: auto;
        background: var(--kl-panel-bg);
        color: var(--kl-text);
        border: 1px solid var(--kl-border);
        border-radius: 16px;
        padding: 12px 14px;
        box-shadow: var(--kl-shadow);
        backdrop-filter: blur(14px);
        -webkit-backdrop-filter: blur(14px);
        pointer-events: none;
        opacity: 0;
        visibility: hidden;
        transform: translate3d(0, 8px, 0) scale(0.97);
        transition:
          opacity 0.14s ease-out,
          transform 0.14s ease-out,
          visibility 0s linear 0.14s;
        box-sizing: border-box;
        touch-action: manipulation;
      }

      .kl-float-panel.visible {
        pointer-events: auto;
        opacity: 1;
        visibility: visible;
        transform: translate3d(0, 0, 0) scale(1);
        transition:
          opacity 0.18s cubic-bezier(0.22, 1, 0.36, 1),
          transform 0.18s cubic-bezier(0.22, 1, 0.36, 1),
          visibility 0s linear 0s;
      }

      .kl-fp-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12px;
        font-weight: 700;
        color: var(--kl-violet);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        margin-bottom: 10px;
      }

      .kl-plan-tag {
        margin-left: 6px;
        padding: 2px 7px;
        border-radius: 999px;
        font-size: 10px;
        background: rgba(255, 46, 84, 0.16);
        color: var(--kl-ruby);
      }

      .kl-fp-close {
        appearance: none;
        border: 1px solid var(--kl-border);
        background: var(--kl-surface-2);
        color: var(--kl-text);
        width: 26px;
        height: 26px;
        border-radius: 999px;
        font-size: 15px;
        line-height: 1;
        cursor: pointer;
      }

      .kl-fp-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 0;
        font-size: 12.5px;
        font-weight: 600;
      }

      .kl-fp-divider {
        height: 1px;
        background: var(--kl-border);
        margin: 6px 0;
      }

      .kl-fp-sub {
        font-size: 11px;
        font-weight: 700;
        color: #eab308;
        margin-bottom: 5px;
      }

      .kl-lock {
        font-style: normal;
        font-size: 9.5px;
        font-weight: 700;
        padding: 1px 5px;
        border-radius: 999px;
        background: rgba(255, 46, 84, 0.16);
        color: var(--kl-ruby);
      }

      .kl-seg {
        display: inline-flex;
        background: var(--kl-surface-2);
        border: 1px solid var(--kl-border);
        border-radius: 8px;
        padding: 2px;
      }

      .kl-seg-full {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        width: 100%;
      }

      .kl-seg-btn {
        appearance: none;
        border: none;
        background: transparent;
        color: var(--kl-text-muted);
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 650;
        padding: 4px 8px;
        border-radius: 6px;
        cursor: pointer;
      }

      .kl-seg-btn.active {
        background: var(--kl-violet);
        color: #131318;
      }

      .kl-sw {
        position: relative;
        display: inline-block;
        width: 38px;
        height: 22px;
      }

      .kl-sw input {
        opacity: 0;
        width: 0;
        height: 0;
      }

      .kl-sl {
        position: absolute;
        inset: 0;
        background: var(--kl-surface-2);
        border: 1px solid var(--kl-border);
        border-radius: 999px;
        cursor: pointer;
        transition: background 0.15s ease;
      }

      .kl-sl::before {
        content: "";
        position: absolute;
        left: 2px;
        top: 2px;
        width: 16px;
        height: 16px;
        border-radius: 50%;
        background: #fff;
        transition: transform 0.15s ease;
      }

      .kl-sw input:checked + .kl-sl {
        background: var(--kl-ruby);
        border-color: var(--kl-ruby);
      }

      .kl-sw input:checked + .kl-sl::before {
        transform: translateX(16px);
      }

      .kl-cc-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 6px;
        margin: 6px 0 8px;
      }

      .kl-cc-grid.disabled {
        opacity: 0.4;
        pointer-events: none;
      }

      .kl-cc-grid label {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 10.5px;
        color: var(--kl-text-muted);
      }

      .kl-cc-grid input[type="color"] {
        width: 100%;
        height: 28px;
        border: 1px solid var(--kl-border);
        border-radius: 6px;
        background: transparent;
      }

      .kl-admin-box {
        margin-top: 8px;
        padding: 8px;
        border: 1px dashed #eab308;
        border-radius: 10px;
      }

      .kl-back-app-btn {
        margin-top: 8px;
        width: 100%;
        appearance: none;
        border: 1px solid var(--kl-border);
        background: var(--kl-surface-2);
        color: var(--kl-text);
        border-radius: 10px;
        padding: 8px 10px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }

      .kl-qm-shortcuts {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .kl-scan-page-title {
        font-size: 11.5px;
        color: var(--kl-text-muted);
        margin-bottom: 8px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .kl-jlpt-grid {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 4px;
        margin-bottom: 8px;
        background: var(--kl-surface-2);
        padding: 3px;
        border-radius: 9px;
      }

      .kl-ruby-btn {
        width: 100%;
        appearance: none;
        border: none;
        background: var(--kl-ruby);
        color: #fff;
        border-radius: 10px;
        padding: 9px 12px;
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
      }

      .kl-prog-track {
        height: 6px;
        border-radius: 999px;
        background: var(--kl-surface-2);
        overflow: hidden;
        margin-bottom: 6px;
      }

      .kl-prog-fill {
        height: 100%;
        background: linear-gradient(90deg, var(--kl-violet), var(--kl-ruby));
        transition: width 0.2s ease;
      }

      .kl-scan-list {
        max-height: 190px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-top: 6px;
      }

      .kl-scan-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 7px 9px;
        border-radius: 9px;
        background: var(--kl-surface-2);
        border: 1px solid var(--kl-border);
      }

      .kl-scan-info {
        min-width: 0;
        font-size: 12px;
      }

      .kl-scan-rd {
        color: var(--kl-violet);
        font-size: 11px;
      }

      .kl-scan-mn {
        color: var(--kl-pink);
        font-size: 11px;
        margin-top: 2px;
      }

      /* Fullscreen Frozen Zoomable OCR Stage (100% lockstep with moji) */
      .kl-ocr-viewer {
        position: fixed;
        z-index: 10;
        inset: 0;
        background: #0b0b0f;
        pointer-events: none;
        opacity: 0;
        visibility: hidden;
        overflow: hidden;
        touch-action: none;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: opacity 0.16s ease, visibility 0s linear 0.16s;
      }

      .kl-ocr-viewer.visible {
        pointer-events: auto;
        opacity: 1;
        visibility: visible;
        transition: opacity 0.16s ease, visibility 0s linear 0s;
      }

      .kl-ocr-top-bar {
        position: fixed;
        top: 12px;
        right: 12px;
        z-index: 10;
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .kl-ocr-stage {
        position: relative;
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        transform-origin: center center;
        will-change: transform;
      }

      .kl-ocr-canvas-wrap {
        position: relative;
        display: inline-block;
        line-height: 0;
      }

      .kl-ocr-img {
        display: block;
        max-width: 100vw;
        max-height: 100vh;
        width: auto;
        height: auto;
        pointer-events: none;
        user-select: none;
        -webkit-user-select: none;
      }

      .kl-ocr-boxes {
        position: absolute;
        inset: 0;
        pointer-events: none;
      }

      .kl-ocr-box {
        position: absolute;
        pointer-events: auto;
        border: 2px solid rgba(255, 46, 84, 0.85);
        background: rgba(202, 148, 255, 0.16);
        border-radius: 6px;
        cursor: pointer;
        padding: 0;
        margin: 0;
        box-sizing: border-box;
      }

      .kl-ocr-box.active,
      .kl-ocr-box:active {
        background: rgba(255, 46, 84, 0.30);
        border-color: #CA94FF;
      }

      .kl-ocr-card {
        left: 12px;
        right: 12px;
        width: auto;
        max-width: 520px;
        margin: 0 auto;
      }

      .kl-ocr-text {
        font-family: "Noto Sans JP", "Yu Gothic", sans-serif;
        font-size: 18px;
        line-height: 1.75;
        color: var(--kl-text);
        padding: 8px 10px;
        border-radius: 10px;
        background: var(--kl-surface-2);
      }

      .kl-ocr-ch {
        cursor: pointer;
      }

      .kl-ocr-trans {
        margin-top: 8px;
        font-size: 13px;
      }

      .kl-ocr-msg {
        font-size: 12.5px;
        color: var(--kl-text-muted);
      }

      /* In-Web Remember Deck & Fullscreen Flashcards */
      .kl-deck-mastery {
        margin-bottom: 8px;
      }

      .kl-deck-btns {
        display: flex;
        align-items: center;
        gap: 6px;
        margin-bottom: 8px;
      }

      .kl-fc-overlay {
        position: fixed;
        z-index: 30;
        inset: 0;
        background: var(--kl-panel-bg);
        color: var(--kl-text);
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        align-items: center;
        padding: 20px 16px calc(22px + env(safe-area-inset-bottom, 0px));
        pointer-events: none;
        opacity: 0;
        visibility: hidden;
        transition: opacity 0.18s ease, visibility 0s linear 0.18s;
        box-sizing: border-box;
      }

      .kl-fc-overlay.visible {
        pointer-events: auto;
        opacity: 1;
        visibility: visible;
        transition: opacity 0.18s ease, visibility 0s linear 0s;
      }

      .kl-fc-top,
      .kl-fc-actions {
        width: 100%;
        max-width: 480px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }

      .kl-fc-card {
        width: 100%;
        max-width: 480px;
        min-height: 280px;
        background: var(--kl-surface-2);
        border: 1px solid var(--kl-border);
        border-radius: 20px;
        padding: 24px 18px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 10px;
        cursor: pointer;
        box-sizing: border-box;
      }

      .kl-fc-word {
        font-family: "Noto Sans JP", sans-serif;
        font-size: 38px;
        font-weight: 700;
      }

      .kl-fc-back {
        width: 100%;
        padding-top: 12px;
        border-top: 1px solid var(--kl-border);
        flex-direction: column;
        gap: 6px;
      }

      .kl-fc-reading {
        font-size: 19px;
        font-weight: 700;
        color: var(--kl-violet);
      }

      .kl-fc-meaning {
        font-size: 16px;
        font-weight: 600;
        color: var(--kl-pink);
      }
    `;

    highlightEl = document.createElement("div");
    highlightEl.className = "kl-highlight";

    popupEl = document.createElement("div");
    popupEl.className = "kl-popup";

    selectionEl = document.createElement("div");
    selectionEl.className = "kl-sel-popup";

    shadowRoot.appendChild(style);
    shadowRoot.appendChild(highlightEl);
    shadowRoot.appendChild(popupEl);
    shadowRoot.appendChild(selectionEl);

    if (showFloatingControls) {
      buildFloatingControls();
    }

    applyTheme();
    (document.body || document.documentElement).appendChild(shadowHost);

    return popupEl;
  }

  function hidePopup() {
    clearTimeout(loadingTimer);
    lastQueryKey = "";
    lastTapContext = null;
    if (popupEl) popupEl.classList.remove("visible");
    if (highlightEl) highlightEl.classList.remove("visible");
  }

  function hideSelectionPopup() {
    if (selectionEl) selectionEl.classList.remove("visible");
  }

  function isIgnoredTarget(target, event) {
    if (shadowHost && event?.composedPath?.().includes(shadowHost)) return true;
    if (!target || typeof target.closest !== "function") return false;
    if (target.closest("[data-furi-ui]")) return true;
    if (target.closest("input, textarea, select, button, [contenteditable='true']")) {
      return true;
    }
    return false;
  }

  function getViewportBounds() {
    const vv = window.visualViewport;
    if (vv) {
      return {
        left: vv.offsetLeft || 0,
        top: vv.offsetTop || 0,
        width: vv.width || window.innerWidth,
        height: vv.height || window.innerHeight,
      };
    }
    return {
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
  }

  function getTextAtPoint(x, y) {
    let node = null;
    let offset = 0;

    if (document.caretRangeFromPoint) {
      const range = document.caretRangeFromPoint(x, y);
      if (!range) return null;
      node = range.startContainer;
      offset = range.startOffset;
    } else if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(x, y);
      if (!pos) return null;
      node = pos.offsetNode;
      offset = pos.offset;
    } else {
      return null;
    }

    if (!node || node.nodeType !== Node.TEXT_NODE) return null;
    const text = node.textContent || "";
    if (!text) return null;

    if (offset >= text.length) offset = text.length - 1;
    if (offset < 0) return null;

    let ch = text[offset];
    if (!JAPANESE_CHAR_RE.test(ch) && offset > 0 && JAPANESE_CHAR_RE.test(text[offset - 1])) {
      offset = offset - 1;
      ch = text[offset];
    }
    if (!JAPANESE_CHAR_RE.test(ch)) return null;

    const charRange = document.createRange();
    charRange.setStart(node, offset);
    charRange.setEnd(node, Math.min(offset + 1, text.length));
    const rect = charRange.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;

    const pad = 22;
    if (
      x < rect.left - pad ||
      x > rect.right + pad ||
      y < rect.top - pad ||
      y > rect.bottom + pad
    ) {
      return null;
    }

    const slice = text.slice(offset, offset + 12);
    const prevSlice =
      offset > 0 && JAPANESE_CHAR_RE.test(text[offset - 1])
        ? text.slice(offset - 1, offset + 11)
        : "";

    let start = offset;
    while (start > 0 && !/[。！？\n]/.test(text[start - 1])) {
      start--;
    }
    let end = offset;
    while (end < text.length && !/[。！？\n]/.test(text[end])) {
      end++;
    }
    if (end < text.length && /[。！？]/.test(text[end])) end++;
    const sentence = text.slice(start, end).trim() || slice;

    const anchorEl = node.parentElement?.closest?.("a[href]") || null;
    const linkHref = anchorEl ? anchorEl.href : "";

    return { node, offset, slice, prevSlice, sentence, rect, linkHref };
  }

  function getWordHighlightRect(hit, entry) {
    const text = hit.node.textContent || "";
    const startOffset = entry?.matchedFromPrev
      ? Math.max(0, hit.offset - 1)
      : hit.offset;
    const remaining = text.slice(startOffset);
    let len = entry?.word ? entry.word.length : 1;

    if (entry?.word && !remaining.startsWith(entry.word)) {
      const m = remaining.match(
        /^[\u4E00-\u9FAF\u3400-\u4DBF々〆ヶ]+[\u3040-\u309F]*/
      );
      if (m) {
        len = Math.min(m[0].length, Math.max(entry.word.length, 2));
      }
    }

    const endOffset = Math.min(startOffset + Math.max(1, len), text.length);

    // Shadow-DOM character span mode (In-Web Manga OCR card)
    if (Array.isArray(hit.charSpans) && hit.charSpans.length > 0) {
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      for (let i = startOffset; i < endOffset; i++) {
        const sp = hit.charSpans[i];
        if (!sp) continue;
        const r = sp.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          left = Math.min(left, r.left);
          top = Math.min(top, r.top);
          right = Math.max(right, r.right);
          bottom = Math.max(bottom, r.bottom);
        }
      }
      if (Number.isFinite(left) && right > left && bottom > top) {
        return { left, top, right, bottom, width: right - left, height: bottom - top };
      }
      return hit.rect;
    }

    try {
      const range = document.createRange();
      range.setStart(hit.node, startOffset);
      range.setEnd(hit.node, endOffset);
      const r = range.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) return r;
    } catch {
      // Fallback to single char rect
    }
    return hit.rect;
  }

  function positionBoxInViewport(el, anchorRect, gap = 8, preferBelow = false) {
    const vp = getViewportBounds();
    const margin = 10;

    // Measure without flashing at (0,0)
    const popRect = el.getBoundingClientRect();

    let left = anchorRect.left;
    const minLeft = vp.left + margin;
    const maxLeft = vp.left + vp.width - popRect.width - margin;
    if (left > maxLeft) left = Math.max(minLeft, maxLeft);
    if (left < minLeft) left = minLeft;

    const minTop = vp.top + margin;
    const maxTop = vp.top + vp.height - popRect.height - margin;

    let top;
    if (preferBelow) {
      top = anchorRect.bottom + gap;
      if (top > maxTop) {
        top = Math.max(minTop, anchorRect.top - popRect.height - gap);
      }
    } else {
      top = anchorRect.top - popRect.height - gap;
      if (top < minTop) {
        top = Math.min(maxTop, anchorRect.bottom + gap);
      }
    }
    if (top < minTop) top = minTop;
    if (top > maxTop) top = Math.max(minTop, maxTop);

    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.classList.add("visible");
  }

  function showHighlightRect(anchorRect) {
    ensureShadowPopup();
    if (!highlightEl) return;
    highlightEl.style.left = `${Math.round(anchorRect.left - 2)}px`;
    highlightEl.style.top = `${Math.round(anchorRect.top - 1)}px`;
    highlightEl.style.width = `${Math.round(anchorRect.width + 4)}px`;
    highlightEl.style.height = `${Math.round(anchorRect.height + 2)}px`;
    highlightEl.classList.add("visible");
  }

  function positionPopup(el, anchorRect) {
    showHighlightRect(anchorRect);
    positionBoxInViewport(el, anchorRect, 8, false);
  }

  async function saveWordToDeck(entry, contextSentence) {
    if (!storage?.get || !storage?.set) return;
    const data = await storage.get("savedWords");
    const existing = Array.isArray(data?.savedWords) ? data.savedWords : [];
    const word = entry.word || "";
    const prev = existing.find((item) => item.word === word);
    const filtered = existing.filter((item) => item.word !== word);
    const now = Date.now();

    const record = {
      word,
      reading: entry.reading || "",
      romaji: entry.romaji || "",
      meaning: entry.meaning || "",
      jlpt: entry.jlpt || "",
      sentence: contextSentence || prev?.sentence || word,
      sourceUrl: globalThis.location?.href || "",
      savedAt: prev?.savedAt || now,
      lastClickedAt: now,
      clickCount: (prev?.clickCount || 0) + 1,
      manualMastered: false,
    };

    await storage.set({ savedWords: [record, ...filtered] });
  }

  function renderPopup(entry, hit) {
    clearTimeout(loadingTimer);
    const el = ensureShadowPopup();
    applyCustomColors();
    el.replaceChildren();

    let pitchEl = null;
    const togglePitch = (message) => {
      if (pitchEl) {
        pitchEl.remove();
        pitchEl = null;
        return;
      }
      pitchEl = document.createElement("div");
      pitchEl.className = "kl-pitch";
      pitchEl.textContent = message;
      el.appendChild(pitchEl);
    };

    if (userPlan === "free") {
      const tradLocked = document.createElement("div");
      tradLocked.className = "kl-trad-locked";
      tradLocked.textContent = "Unlock translation · Pro";
      tradLocked.addEventListener("click", (e) => {
        e.stopPropagation();
        if (typeof onOpenPlans === "function") {
          hidePopup();
          onOpenPlans();
        } else {
          togglePitch(
            isPlayStore
              ? "Pro tier: instant word translation + Remember list. Activate your key in Plans."
              : "Pro (€9 lifetime): instant word translation + Remember list."
          );
        }
      });
      el.appendChild(tradLocked);
    } else if (settings.showTranslation && entry.meaning) {
      const tradPink = document.createElement("div");
      tradPink.className = "kl-trad-pink";
      tradPink.textContent = entry.meaning;
      el.appendChild(tradPink);
    }

    const bottomRow = document.createElement("div");
    bottomRow.className = "kl-bottom-row";

    const displayReading =
      settings.readingMode === "romaji" ? entry.romaji : entry.reading;
    const furiSpan = document.createElement("span");
    furiSpan.className = "kl-furi-violet";
    furiSpan.textContent = displayReading || entry.word;
    bottomRow.appendChild(furiSpan);

    const pills = document.createElement("div");
    pills.className = "kl-pills";

    if (userPlan !== "free" && entry.jlpt) {
      const jlptTag = document.createElement("span");
      jlptTag.className = "kl-jlpt-tag";
      jlptTag.textContent = entry.jlpt;
      pills.appendChild(jlptTag);
    }

    if (userPlan !== "free") {
      const rememberBtn = document.createElement("button");
      rememberBtn.type = "button";
      rememberBtn.className = "kl-pill";
      rememberBtn.textContent = "+Remember";
      rememberBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await saveWordToDeck(entry, hit.sentence);
        rememberBtn.textContent = "Saved ✓";
        setTimeout(() => {
          rememberBtn.textContent = "+Remember";
        }, 1400);
      });
      pills.appendChild(rememberBtn);
    }

    if (hit.linkHref) {
      const linkBtn = document.createElement("button");
      linkBtn.type = "button";
      linkBtn.className = "kl-pill kl-pill-link";
      linkBtn.textContent = "↗";
      linkBtn.title = "Open link";
      linkBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const url = hit.linkHref;
        hidePopup();
        if (typeof onOpenLink === "function") {
          onOpenLink(url);
        } else {
          window.open(url, "_blank", "noopener,noreferrer");
        }
      });
      pills.appendChild(linkBtn);
    }

    if (pills.childNodes.length > 0) {
      bottomRow.appendChild(pills);
    }

    el.appendChild(bottomRow);

    const anchorRect = getWordHighlightRect(hit, entry);
    positionPopup(el, anchorRect);
  }

  async function performLookup(hit) {
    if (typeof lookupWord !== "function") return;
    closeFloatingPanels();

    const ccKey = JSON.stringify(settings.customColors || {});
    const queryKey = `${hit.offset}|${hit.slice}|${settings.readingMode}|${settings.showTranslation}|${settings.theme}|${ccKey}|${userPlan}|${hit.linkHref}`;
    if (queryKey === lastQueryKey && popupEl?.classList.contains("visible")) {
      return;
    }
    lastQueryKey = queryKey;
    lastTapContext = hit;

    const cacheKey = `${hit.slice}|${hit.prevSlice}`;
    if (localWordCache.has(cacheKey)) {
      renderPopup(localWordCache.get(cacheKey), hit);
      return;
    }

    // Instant <16ms visual tap feedback on the touched character
    const seq = ++lookupSeq;
    showHighlightRect(hit.rect);
    clearTimeout(loadingTimer);
    loadingTimer = setTimeout(() => {
      if (seq !== lookupSeq) return;
      const el = ensureShadowPopup();
      el.replaceChildren();
      const dots = document.createElement("div");
      dots.className = "kl-loading-dots";
      dots.textContent = "···";
      el.appendChild(dots);
      positionBoxInViewport(el, hit.rect, 8, false);
    }, 55);

    try {
      const entry = await lookupWord(hit.slice, hit.prevSlice);
      clearTimeout(loadingTimer);
      if (seq !== lookupSeq) return;
      if (!entry) {
        hidePopup();
        return;
      }
      setLocalCache(cacheKey, entry);
      if (
        lastTapContext?.offset !== hit.offset ||
        lastTapContext?.slice !== hit.slice
      ) {
        return;
      }
      renderPopup(entry, hit);
    } catch {
      clearTimeout(loadingTimer);
      if (seq === lookupSeq) hidePopup();
    }
  }

  async function translateAndRenderSelection(selectedText, rect) {
    if (typeof translateSentence !== "function") return;
    const reqId = ++selectionRequestId;

    selectionEl.replaceChildren();
    const loading = document.createElement("div");
    loading.className = "kl-sel-result";
    loading.textContent = "Translating...";
    selectionEl.appendChild(loading);
    positionBoxInViewport(selectionEl, rect, 14, true);

    try {
      const res = await translateSentence(selectedText);
      if (reqId !== selectionRequestId) return;
      selectionEl.replaceChildren();
      const out = document.createElement("div");
      out.className = "kl-sel-result";
      if (res?.translation) {
        const tradDiv = document.createElement("div");
        tradDiv.className = "kl-sel-trad";
        tradDiv.textContent = res.translation;
        out.appendChild(tradDiv);
      }
      if (res?.romaji) {
        const romajiDiv = document.createElement("div");
        romajiDiv.className = "kl-sel-romaji";
        romajiDiv.textContent = res.romaji;
        out.appendChild(romajiDiv);
      }
      if (!res?.translation && !res?.romaji) {
        out.textContent = "No translation returned.";
      }
      selectionEl.appendChild(out);
      positionBoxInViewport(selectionEl, rect, 14, true);
    } catch {
      if (reqId !== selectionRequestId) return;
      selectionEl.replaceChildren();
      const err = document.createElement("div");
      err.className = "kl-sel-result";
      err.textContent = "Translation unavailable offline.";
      selectionEl.appendChild(err);
      positionBoxInViewport(selectionEl, rect, 14, true);
    }
  }

  function showSelectionPill(selectedText, rect) {
    ensureShadowPopup();
    applyCustomColors();
    hidePopup();
    closeFloatingPanels();

    if (userPlan === "pro") {
      translateAndRenderSelection(selectedText, rect);
      return;
    }

    selectionEl.replaceChildren();
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "kl-sel-trigger";
    trigger.textContent = "✨ Translate with Furi Super";
    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      if (typeof onOpenPlans === "function") {
        hideSelectionPopup();
        onOpenPlans();
        return;
      }
      selectionEl.replaceChildren();
      const msg = document.createElement("div");
      msg.className = "kl-sel-result";
      msg.textContent = isPlayStore
        ? "Full-text translation is available with an active Super key."
        : "Unlock full-text translation with Super (€4.99/mo).";
      selectionEl.appendChild(msg);
      positionBoxInViewport(selectionEl, rect, 14, true);
    });

    selectionEl.appendChild(trigger);
    positionBoxInViewport(selectionEl, rect, 14, true);
  }

  function handleTouchStart(e) {
    if (e.touches.length !== 1) {
      touchStart = null;
      return;
    }
    if (isIgnoredTarget(e.target, e)) {
      touchStart = null;
      return;
    }
    closeFloatingPanels();
    if (!settings.enabled) return;

    const t = e.touches[0];
    touchStart = {
      x: t.clientX,
      y: t.clientY,
      time: Date.now(),
    };
  }

  function handleTouchEnd(e) {
    if (!settings.enabled || !touchStart) return;
    const t = e.changedTouches?.[0];
    const start = touchStart;
    touchStart = null;
    if (!t) return;

    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    const elapsed = Date.now() - start.time;

    if (Math.hypot(dx, dy) >= 10 || elapsed >= 300) {
      return;
    }

    lastTouchEndAt = Date.now();
    const sel = window.getSelection()?.toString().trim();
    if (sel) return;
    hideSelectionPopup();

    const hit = getTextAtPoint(t.clientX, t.clientY);
    if (hit) {
      if (hit.linkHref) {
        e.preventDefault();
        suppressNextLinkClickUntil = Date.now() + 500;
      }
      performLookup(hit);
    } else if (popupEl?.classList.contains("visible")) {
      hidePopup();
    }
  }

  function handleClick(e) {
    if (isIgnoredTarget(e.target, e)) return;
    closeFloatingPanels();
    if (!settings.enabled) return;

    if (Date.now() < suppressNextLinkClickUntil && e.target?.closest?.("a[href]")) {
      e.preventDefault();
      return;
    }
    if (Date.now() - lastTouchEndAt < 450) return;

    const sel = window.getSelection()?.toString().trim();
    if (sel) return;
    hideSelectionPopup();

    const hit = getTextAtPoint(e.clientX, e.clientY);
    if (hit) {
      if (hit.linkHref) {
        e.preventDefault();
      }
      performLookup(hit);
    } else if (popupEl?.classList.contains("visible")) {
      hidePopup();
    }
  }

  function handleSelectionChange() {
    if (!settings.enabled) return;
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => {
      const sel = window.getSelection();
      const selText = sel?.toString().trim() || "";
      if (
        selText.length >= 2 &&
        JAPANESE_CHAR_RE.test(selText) &&
        sel.rangeCount > 0
      ) {
        const range = sel.getRangeAt(0);
        if (
          container !== document &&
          container instanceof Element &&
          !container.contains(range.commonAncestorContainer)
        ) {
          hideSelectionPopup();
          return;
        }
        const rect = range.getBoundingClientRect();
        if (rect && (rect.width > 0 || rect.height > 0)) {
          showSelectionPill(selText, rect);
          return;
        }
      }
      hideSelectionPopup();
    }, 150);
  }

  function handleScrollOrResize(e) {
    if (shadowHost && e?.composedPath?.().includes(shadowHost)) return;
    if (popupEl?.classList.contains("visible")) hidePopup();
    if (selectionEl?.classList.contains("visible")) hideSelectionPopup();
    closeFloatingPanels();
  }

  function handleKeyDown(e) {
    if (e.key === "Escape") {
      hidePopup();
      hideSelectionPopup();
      closeFloatingPanels();
    }
  }

  async function syncFromStorage() {
    if (!storage?.get) return;
    const data = await storage.get(["hoverSettings", "userPlan"]);
    if (data?.hoverSettings) mergeSettings(data.hoverSettings);
    if (
      data?.userPlan === "free" ||
      data?.userPlan === "reader" ||
      data?.userPlan === "pro"
    ) {
      userPlan = data.userPlan;
    }
    applyTheme();
  }

  function mount() {
    if (mounted) return;
    mounted = true;

    if (showFloatingControls) {
      ensureShadowPopup();
    }

    syncFromStorage().catch(() => {});

    if (typeof storage?.onChanged === "function") {
      unsubStorage = storage.onChanged((changes, areaName) => {
        if (areaName && areaName !== "local") return;
        if (changes.hoverSettings?.newValue) {
          mergeSettings(changes.hoverSettings.newValue);
          applyTheme();
          if (!settings.enabled) {
            hidePopup();
            hideSelectionPopup();
          }
        }
        if (changes.userPlan?.newValue) {
          userPlan = changes.userPlan.newValue;
          applyTheme();
        }
      });
    }

    container.addEventListener("touchstart", handleTouchStart, { passive: true });
    container.addEventListener("touchend", handleTouchEnd, { passive: false });
    container.addEventListener("click", handleClick);
    document.addEventListener("selectionchange", handleSelectionChange);
    document.addEventListener("scroll", handleScrollOrResize, {
      passive: true,
      capture: true,
    });
    window.addEventListener("resize", handleScrollOrResize, { passive: true });
    window.visualViewport?.addEventListener("resize", handleScrollOrResize);
    document.addEventListener("keydown", handleKeyDown);
  }

  function destroy() {
    if (!mounted) return;
    mounted = false;

    clearTimeout(selectionTimer);
    clearTimeout(loadingTimer);
    if (typeof unsubStorage === "function") {
      unsubStorage();
      unsubStorage = null;
    }

    container.removeEventListener("touchstart", handleTouchStart);
    container.removeEventListener("touchend", handleTouchEnd);
    container.removeEventListener("click", handleClick);
    document.removeEventListener("selectionchange", handleSelectionChange);
    document.removeEventListener("scroll", handleScrollOrResize, {
      capture: true,
    });
    window.removeEventListener("resize", handleScrollOrResize);
    window.visualViewport?.removeEventListener("resize", handleScrollOrResize);
    document.removeEventListener("keydown", handleKeyDown);

    hidePopup();
    hideSelectionPopup();
    clearOcrOverlay();
    if (shadowHost) {
      shadowHost.remove();
      shadowHost = null;
      shadowRoot = null;
      highlightEl = null;
      popupEl = null;
      selectionEl = null;
      dockEl = null;
      quickPanelEl = null;
      settingsPanelEl = null;
      dockRefs = null;
    }
  }

  return {
    mount,
    destroy,
    hidePopup,
    hideSelectionPopup,
    getSettings: () => ({
      ...settings,
      customColors: { ...settings.customColors },
    }),
    setEnabled(enabled) {
      settings.enabled = Boolean(enabled);
      syncFloatingControlsUI();
      if (!settings.enabled) {
        hidePopup();
        hideSelectionPopup();
      }
    },
    setSettings(partial) {
      mergeSettings(partial);
      applyTheme();
      if (!settings.enabled) {
        hidePopup();
        hideSelectionPopup();
      }
    },
    setPlan(plan) {
      if (plan === "free" || plan === "reader" || plan === "pro") {
        userPlan = plan;
        applyTheme();
      }
    },
    extractWords(rootEl) {
      return extractPageWords(
        rootEl || (container instanceof Element ? container : document.body)
      );
    },
  };
}
