/**
 * Shared Japanese word & sentence resolver for Furi For All.
 * Zero Chrome-specific dependencies — runs in Chrome MV3 Service Worker,
 * Mobile PWA, and Capacitor Android WebView.
 *
 * Resolution pipeline:
 * 1. In-memory & session cache (LRU, 600 entries)
 * 2. Embedded offline JLPT dictionary (`data/dict.json`, 0 ms)
 * 3. Jisho.org API with parallel candidate queries & in-flight deduplication
 * 4. Graceful kana/romaji fallback (works offline or when CORS blocks Jisho in PWA)
 */

import {
  kanaToRomaji,
  katakanaToHiragana,
  deconjugate,
  containsJapanese,
} from "../utils/japanese.js";
import { sessionStorageAdapter } from "./storage.js";

const JISHO_API_URL = "https://jisho.org/api/v1/search/words?keyword=";
const DEFAULT_MAX_CACHE_SIZE = 600;
const SESSION_CACHE_KEY = "jishoSessionCache";

/**
 * Fetches JSON using Capacitor native HTTP when available (zero CORS on Android/iOS),
 * falling back to standard `fetch()`.
 *
 * @param {string} url
 */
async function fetchJsonSmart(url) {
  const capHttp = globalThis.Capacitor?.isNativePlatform?.()
    ? globalThis.Capacitor?.Plugins?.CapacitorHttp
    : null;

  if (capHttp && typeof capHttp.get === "function") {
    const res = await capHttp.get({
      url,
      headers: { Accept: "application/json" },
    });
    if (!res || res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res?.status || 0}`);
    }
    if (typeof res.data === "string") {
      return JSON.parse(res.data);
    }
    return res.data;
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 2800) : null;
  try {
    const response = await fetch(url, controller ? { signal: controller.signal } : undefined);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const PARTICLES = new Set([
  "は", "が", "を", "に", "へ", "で", "と", "も", "の", "や", "か", "ね", "よ",
]);

let configuredDictUrl = "./data/dict.json";
let maxCacheSize = DEFAULT_MAX_CACHE_SIZE;

/** @type {Map<string, object|null>} */
const wordCache = new Map();
/** @type {Map<string, Promise<object|null>>} */
const inFlightQueries = new Map();

let sessionCacheHydrated = false;
let sessionHydratePromise = null;
let sessionSaveTimer = null;

/** @type {Record<string, [string, string, string]>|null} */
let localDict = null;
let localDictPromise = null;
let loadedDictUrl = null;

/**
 * Configures the resolver before use (e.g., setting `dictUrl` to
 * `chrome.runtime.getURL("data/dict.json")` on Chrome or `./data/dict.json` on Mobile).
 *
 * @param {{ dictUrl?: string, maxCacheSize?: number }} [options={}]
 */
export function configureResolver(options = {}) {
  if (typeof options.dictUrl === "string" && options.dictUrl) {
    if (options.dictUrl !== configuredDictUrl) {
      configuredDictUrl = options.dictUrl;
      if (loadedDictUrl && loadedDictUrl !== configuredDictUrl) {
        localDict = null;
        localDictPromise = null;
        loadedDictUrl = null;
      }
    }
  }
  if (typeof options.maxCacheSize === "number" && options.maxCacheSize > 0) {
    maxCacheSize = options.maxCacheSize;
  }
}

/**
 * Injects an already-loaded dictionary object directly (useful for tests or bundled data).
 *
 * @param {Record<string, [string, string, string]>} dictObj
 */
export function setLocalDict(dictObj) {
  localDict = dictObj && typeof dictObj === "object" ? dictObj : {};
  localDictPromise = Promise.resolve(localDict);
  loadedDictUrl = "__injected__";
}

/**
 * Loads `data/dict.json` into memory once from the provided or configured URL.
 *
 * @param {string} [dictUrl]
 * @returns {Promise<Record<string, [string, string, string]>>}
 */
export async function loadLocalDict(dictUrl = configuredDictUrl) {
  const targetUrl = dictUrl || configuredDictUrl;
  if (localDict && (loadedDictUrl === targetUrl || loadedDictUrl === "__injected__")) {
    return localDict;
  }
  if (localDictPromise && loadedDictUrl === targetUrl) {
    return localDictPromise;
  }

  loadedDictUrl = targetUrl;
  localDictPromise = (async () => {
    try {
      const res = await fetch(targetUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = await res.json();
      localDict = parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      localDict = {};
    }
    return localDict;
  })();

  return localDictPromise;
}

/**
 * Synchronous 0ms lookup against the loaded local JLPT dictionary.
 *
 * @param {string} keyword
 * @returns {{ word: string, reading: string, romaji: string, meaning: string, jlpt: string } | null}
 */
export function lookupLocalEntry(keyword) {
  const row =
    localDict && Object.prototype.hasOwnProperty.call(localDict, keyword)
      ? localDict[keyword]
      : null;
  if (!Array.isArray(row)) return null;
  const reading = katakanaToHiragana(row[0] || keyword);
  return {
    word: keyword,
    reading,
    romaji: kanaToRomaji(reading),
    meaning: row[1] || "",
    jlpt: row[2] || "",
  };
}

async function hydrateSessionCache() {
  if (sessionCacheHydrated) return;
  if (sessionHydratePromise) return sessionHydratePromise;

  sessionHydratePromise = (async () => {
    try {
      const saved = await sessionStorageAdapter.get(SESSION_CACHE_KEY);
      if (saved && typeof saved === "object") {
        for (const [k, v] of Object.entries(saved)) {
          if (!wordCache.has(k)) {
            if (wordCache.size >= maxCacheSize) {
              const oldestKey = wordCache.keys().next().value;
              wordCache.delete(oldestKey);
            }
            wordCache.set(k, v);
          }
        }
      }
    } catch {
      // Ignore session storage unavailability
    } finally {
      sessionCacheHydrated = true;
    }
  })();

  return sessionHydratePromise;
}

function scheduleSessionCacheSave() {
  clearTimeout(sessionSaveTimer);
  sessionSaveTimer = setTimeout(() => {
    try {
      sessionStorageAdapter
        .set(SESSION_CACHE_KEY, Object.fromEntries(wordCache))
        .catch(() => {});
    } catch {
      // Ignore session storage quota or lifecycle errors
    }
  }, 800);
}

function setCache(key, value) {
  if (wordCache.size >= maxCacheSize) {
    const oldestKey = wordCache.keys().next().value;
    wordCache.delete(oldestKey);
  }
  wordCache.set(key, value);
  scheduleSessionCacheSave();
}

/**
 * Builds an ordered list of concise search queries from the hovered/tapped Japanese slice.
 * Strictly prioritizes multi-character compounds and deconjugated verbs/adjectives
 * before falling back to a single kanji.
 *
 * @param {string} rawSlice
 * @returns {string[]}
 */
export function buildLookupCandidates(rawSlice) {
  const leadMatch = (rawSlice || "").match(
    /^[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF\u3400-\u4DBF々〆ヶー]+/
  );
  if (!leadMatch) return [];

  const run = leadMatch[0].slice(0, 10);
  const queries = [];
  const seen = new Set();

  const add = (term) => {
    if (term && !seen.has(term)) {
      seen.add(term);
      queries.push(term);
    }
  };

  // 1. Katakana run (loanwords like コンピューター)
  const kataMatch = run.match(/^[\u30A0-\u30FFー]+/);
  if (kataMatch) {
    add(kataMatch[0]);
    if (kataMatch[0].length > 3) {
      add(kataMatch[0].slice(0, -1));
    }
  }

  // 2. Kanji + okurigana / compounds
  const kanjiOnlyMatch = run.match(/^[\u4E00-\u9FAF\u3400-\u4DBF々〆ヶ]+/);
  const kanjiKanaMatch = run.match(
    /^([\u4E00-\u9FAF\u3400-\u4DBF々〆ヶ]+)([\u3040-\u309F]+)/
  );

  if (kanjiKanaMatch) {
    const kanjiPart = kanjiKanaMatch[1];
    const hiraPart = kanjiKanaMatch[2];
    const firstHira = hiraPart[0];

    if (PARTICLES.has(firstHira)) {
      if (kanjiPart.length >= 2) {
        for (let len = Math.min(kanjiPart.length, 4); len >= 2; len--) {
          add(kanjiPart.slice(0, len));
        }
      }
    } else {
      // Suru / passive / causative stems (e.g. 完成しました -> 完成する, 完成)
      if (kanjiPart.length >= 2 && /^[しさでき]/.test(hiraPart)) {
        add(kanjiPart + "する");
        add(kanjiPart);
      }
      for (let len = Math.min(hiraPart.length, 6); len >= 1; len--) {
        const token = kanjiPart + hiraPart.slice(0, len);
        for (const candidate of deconjugate(token)) {
          if (candidate.length >= 2) {
            add(candidate);
          }
        }
      }
    }
  }

  // Multi-character kanji compounds (longest to shortest, >= 2 chars)
  if (kanjiOnlyMatch && kanjiOnlyMatch[0].length >= 2) {
    const k = kanjiOnlyMatch[0];
    for (let len = Math.min(k.length, 4); len >= 2; len--) {
      add(k.slice(0, len));
    }
  }

  // 3. Pure hiragana run + deconjugations
  if (!kanjiOnlyMatch && !kataMatch) {
    for (let len = Math.min(run.length, 6); len >= 2; len--) {
      const sub = run.slice(0, len);
      for (const candidate of deconjugate(sub)) {
        add(candidate);
      }
    }
  }

  // 4. Single character fallback strictly last
  if (kanjiOnlyMatch) {
    add(kanjiOnlyMatch[0].slice(0, 1));
  } else {
    add(run.slice(0, 1));
  }

  return queries.slice(0, 12);
}

/**
 * Queries the local dictionary first, then Jisho.org API for a single keyword.
 *
 * @param {string} keyword
 * @param {boolean} [requireExact=true]
 */
export async function queryJisho(keyword, requireExact = true) {
  const localHit = lookupLocalEntry(keyword);
  if (localHit) {
    return localHit;
  }

  const cacheKey = `${requireExact ? "exact" : "fuzzy"}:${keyword}`;
  if (wordCache.has(cacheKey)) {
    return wordCache.get(cacheKey);
  }
  if (inFlightQueries.has(cacheKey)) {
    return inFlightQueries.get(cacheKey);
  }

  const requestPromise = (async () => {
    const json = await fetchJsonSmart(
      `${JISHO_API_URL}${encodeURIComponent(keyword)}`
    );
    const items = Array.isArray(json?.data) ? json.data : [];
    if (items.length === 0) {
      setCache(cacheKey, null);
      return null;
    }

    const exact = items.find((item) =>
      item.japanese?.some(
        (jp) => jp.word === keyword || jp.reading === keyword
      )
    );

    if (requireExact && !exact) {
      setCache(cacheKey, null);
      return null;
    }

    const chosen = exact || items[0];
    const primaryJp =
      chosen.japanese?.find(
        (jp) => jp.word === keyword || jp.reading === keyword
      ) ||
      chosen.japanese?.[0] ||
      {};

    const word = primaryJp.word || primaryJp.reading || keyword;

    const readingList = [];
    const romajiList = [];
    for (const jp of chosen.japanese || []) {
      if ((jp.word || jp.reading) !== word) continue;
      const r = katakanaToHiragana(jp.reading || jp.word || keyword);
      if (r && !readingList.includes(r)) {
        readingList.push(r);
        romajiList.push(kanaToRomaji(r));
      }
      if (readingList.length >= 2) break;
    }

    const fallbackReading = katakanaToHiragana(
      primaryJp.reading || primaryJp.word || keyword
    );
    const reading = readingList.join("・") || fallbackReading;
    const romaji = romajiList.join(" / ") || kanaToRomaji(fallbackReading);

    const meanings = (chosen.senses || [])
      .slice(0, 2)
      .map((s) => (s.english_definitions || []).slice(0, 3).join(", "))
      .filter(Boolean);

    const rawJlpt =
      Array.isArray(chosen.jlpt) && chosen.jlpt[0] ? chosen.jlpt[0] : "";
    const jlptMatch = rawJlpt.toUpperCase().match(/N[1-5]/);
    const jlpt = jlptMatch ? jlptMatch[0] : "";

    const entry = {
      word,
      reading,
      romaji,
      meaning: meanings.join("; "),
      jlpt,
    };

    setCache(cacheKey, entry);
    return entry;
  })().finally(() => {
    inFlightQueries.delete(cacheKey);
  });

  inFlightQueries.set(cacheKey, requestPromise);
  return requestPromise;
}

/**
 * Resolves a hovered or tapped Japanese text slice into furigana, romaji, meaning, and JLPT.
 *
 * @param {string} rawSlice
 * @param {string} [prevSlice=""]
 */
export async function lookupHoveredWord(rawSlice, prevSlice = "") {
  const clean = (rawSlice || "").trim();
  const cleanPrev = (prevSlice || "").trim();
  if (!clean || !containsJapanese(clean)) {
    return null;
  }

  await Promise.all([hydrateSessionCache(), loadLocalDict()]);

  const sliceCacheKey = `slice:${clean}|${cleanPrev}`;
  if (wordCache.has(sliceCacheKey)) {
    return wordCache.get(sliceCacheKey);
  }

  const candidates = buildLookupCandidates(clean);
  const allMultiCandidates = candidates.filter((c) => c.length >= 2);
  const singleCandidates = candidates.filter((c) => c.length === 1);
  const allPrevMultiCandidates =
    cleanPrev && containsJapanese(cleanPrev)
      ? buildLookupCandidates(cleanPrev).filter((c) => c.length >= 2)
      : [];

  // Instant 0ms local JLPT dictionary lookup across ALL multi-char candidates
  for (const candidate of allMultiCandidates) {
    const localEntry = lookupLocalEntry(candidate);
    if (localEntry) {
      const result = { ...localEntry, matchedFromPrev: false };
      setCache(sliceCacheKey, result);
      return result;
    }
  }
  for (const candidate of allPrevMultiCandidates) {
    const localEntry = lookupLocalEntry(candidate);
    if (localEntry) {
      const result = { ...localEntry, matchedFromPrev: true };
      setCache(sliceCacheKey, result);
      return result;
    }
  }

  // Cap network Jisho queries to top 3 candidates for snappy latency
  const multiCandidates = allMultiCandidates.slice(0, 3);
  const prevMultiCandidates = allPrevMultiCandidates.slice(0, 2);

  if (multiCandidates.length > 0 || prevMultiCandidates.length > 0) {
    const [multiResults, prevResults] = await Promise.all([
      Promise.allSettled(multiCandidates.map((c) => queryJisho(c, true))),
      Promise.allSettled(prevMultiCandidates.map((c) => queryJisho(c, true))),
    ]);

    for (const res of multiResults) {
      if (res.status === "fulfilled" && res.value) {
        const result = { ...res.value, matchedFromPrev: false };
        setCache(sliceCacheKey, result);
        return result;
      }
    }

    for (const res of prevResults) {
      if (res.status === "fulfilled" && res.value) {
        const result = { ...res.value, matchedFromPrev: true };
        setCache(sliceCacheKey, result);
        return result;
      }
    }
  }

  if (singleCandidates.length > 0) {
    const singleResults = await Promise.allSettled(
      singleCandidates.map((c) => queryJisho(c, true))
    );
    for (const res of singleResults) {
      if (res.status === "fulfilled" && res.value) {
        const result = { ...res.value, matchedFromPrev: false };
        setCache(sliceCacheKey, result);
        return result;
      }
    }
  }

  const kanaLead = clean.match(/^[\u3040-\u309F\u30A0-\u30FFー]+/);
  if (kanaLead) {
    const token = kanaLead[0].slice(0, 8);
    return {
      word: token,
      reading: katakanaToHiragana(token),
      romaji: kanaToRomaji(token),
      meaning: "",
      jlpt: "",
      matchedFromPrev: false,
    };
  }

  return null;
}

/**
 * Translates a full Japanese sentence to English + Romaji via Google Translate
 * (&dt=t&dt=rm).
 *
 * @param {string} rawText
 * @returns {Promise<{ translation: string, romaji: string }>}
 */
export async function translateSentenceWithGoogle(rawText) {
  const clean = (rawText || "").trim();
  if (!clean) return { translation: "", romaji: "" };

  await hydrateSessionCache();

  const cacheKey = `tr2:${clean}`;
  if (wordCache.has(cacheKey)) {
    return wordCache.get(cacheKey);
  }

  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=en&dt=t&dt=rm&q=${encodeURIComponent(
    clean
  )}`;
  const data = await fetchJsonSmart(url);
  const segments = Array.isArray(data?.[0]) ? data[0] : [];
  const translation = segments
    .map((part) =>
      Array.isArray(part) && typeof part[0] === "string" ? part[0] : ""
    )
    .join("")
    .trim();

  const romaji = segments
    .map((part) =>
      Array.isArray(part) && typeof part[3] === "string" ? part[3] : ""
    )
    .join(" ")
    .trim();

  const result = { translation, romaji };
  if (translation || romaji) {
    setCache(cacheKey, result);
  }
  return result;
}

/**
 * Resolves an array of `{ word, snippet }` candidates in batches and filters
 * them by target JLPT level (`N5`–`N1` or `ALL`).
 *
 * @param {Array<{ word: string, snippet?: string }>} extracted
 * @param {string} [jlptLevel="N3"]
 * @param {((progress: { done: number, total: number, percent: number }) => void) | null} [onProgress=null]
 * @returns {Promise<{ words: Array<object>, totalScanned: number }>}
 */
export async function scanWordsByJlpt(
  extracted,
  jlptLevel = "N3",
  onProgress = null
) {
  const list = Array.isArray(extracted) ? extracted : [];
  const total = list.length;
  if (total === 0) {
    return { words: [], totalScanned: 0 };
  }

  await loadLocalDict();

  const resolved = [];
  const seenWords = new Set();
  const BATCH_SIZE = 6;

  const emitProgress = (done) => {
    if (typeof onProgress !== "function") return;
    const percent = Math.min(100, Math.round((done / total) * 100));
    try {
      onProgress({ done, total, percent });
    } catch {
      // Ignore progress callback errors
    }
  };

  emitProgress(0);

  for (let i = 0; i < total; i += BATCH_SIZE) {
    const batch = list.slice(i, i + BATCH_SIZE);
    const entries = await Promise.all(
      batch.map(async ({ word, snippet }) => {
        try {
          const entry = await queryJisho(word, true);
          return entry ? { ...entry, sentence: snippet || "" } : null;
        } catch {
          return null;
        }
      })
    );

    for (const item of entries) {
      if (!item || seenWords.has(item.word)) continue;
      seenWords.add(item.word);
      if (jlptLevel === "ALL" || item.jlpt === jlptLevel) {
        resolved.push(item);
      }
    }

    emitProgress(Math.min(total, i + BATCH_SIZE));
  }

  return {
    words: resolved,
    totalScanned: total,
  };
}
