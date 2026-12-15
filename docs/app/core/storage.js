/**
 * Unified storage adapter for Furi For All (Chrome Extension, PWA/Web, Capacitor Android).
 *
 * Backend priority:
 * 1. Chrome Extension (`chrome.storage.local` + `chrome.storage.session`)
 * 2. Capacitor Native (`Capacitor.Plugins.Preferences`, when available)
 * 3. Browser Web Storage (`localStorage` / `sessionStorage`, prefixed `furi_`)
 * 4. In-memory fallback (e.g., Node.js tests or restricted storage environments)
 */

const LOCAL_PREFIX = "furi_";
const SESSION_PREFIX = "furi_session_";

const memoryLocal = new Map();
const memorySession = new Map();
const emitter = typeof EventTarget !== "undefined" ? new EventTarget() : null;

function hasChromeLocal() {
  return Boolean(globalThis.chrome?.storage?.local);
}

function hasChromeSession() {
  return Boolean(globalThis.chrome?.storage?.session);
}

function getCapacitorPreferences() {
  return globalThis.Capacitor?.Plugins?.Preferences || null;
}

function getWebStorage(type) {
  try {
    const store = type === "session" ? globalThis.sessionStorage : globalThis.localStorage;
    if (!store) return null;
    const probeKey = `${LOCAL_PREFIX}__probe__`;
    store.setItem(probeKey, "1");
    store.removeItem(probeKey);
    return store;
  } catch {
    return null;
  }
}

export function getStorageBackend() {
  if (hasChromeLocal()) return "chrome";
  if (getCapacitorPreferences()) return "capacitor";
  if (getWebStorage("local")) return "localStorage";
  return "memory";
}

function parseJsonSafe(raw) {
  if (raw === null || raw === undefined) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function emitLocalChanges(changes, areaName = "local") {
  if (!emitter || !changes || Object.keys(changes).length === 0) return;
  emitter.dispatchEvent(
    new CustomEvent("storage-change", {
      detail: { changes, areaName },
    })
  );
}

async function readSingleKey(key) {
  const capPrefs = getCapacitorPreferences();
  if (capPrefs) {
    const { value } = await capPrefs.get({ key: LOCAL_PREFIX + key });
    return parseJsonSafe(value);
  }

  const ls = getWebStorage("local");
  if (ls) {
    const raw = ls.getItem(LOCAL_PREFIX + key);
    return parseJsonSafe(raw);
  }

  return memoryLocal.has(key) ? memoryLocal.get(key) : undefined;
}

async function listAllKeys() {
  const capPrefs = getCapacitorPreferences();
  if (capPrefs) {
    const { keys } = await capPrefs.keys();
    return (keys || [])
      .filter((k) => k.startsWith(LOCAL_PREFIX))
      .map((k) => k.slice(LOCAL_PREFIX.length));
  }

  const ls = getWebStorage("local");
  if (ls) {
    const out = [];
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k && k.startsWith(LOCAL_PREFIX)) {
        out.push(k.slice(LOCAL_PREFIX.length));
      }
    }
    return out;
  }

  return Array.from(memoryLocal.keys());
}

/**
 * Reads one or more keys from persistent storage, matching `chrome.storage.local.get` semantics.
 *
 * @param {string | string[] | Record<string, any> | null} [keys=null]
 * @returns {Promise<Record<string, any>>}
 */
export async function get(keys = null) {
  if (hasChromeLocal()) {
    return chrome.storage.local.get(keys);
  }

  if (keys === null || keys === undefined) {
    const allKeys = await listAllKeys();
    const result = {};
    for (const k of allKeys) {
      const val = await readSingleKey(k);
      if (val !== undefined) result[k] = val;
    }
    return result;
  }

  if (typeof keys === "string") {
    const val = await readSingleKey(keys);
    return val !== undefined ? { [keys]: val } : {};
  }

  if (Array.isArray(keys)) {
    const result = {};
    for (const k of keys) {
      const val = await readSingleKey(k);
      if (val !== undefined) result[k] = val;
    }
    return result;
  }

  if (typeof keys === "object") {
    const result = {};
    for (const [k, defaultValue] of Object.entries(keys)) {
      const val = await readSingleKey(k);
      result[k] = val !== undefined ? val : defaultValue;
    }
    return result;
  }

  return {};
}

/**
 * Writes one or more key/value pairs to persistent storage.
 *
 * @param {Record<string, any>} items
 * @returns {Promise<void>}
 */
export async function set(items) {
  if (!items || typeof items !== "object") return;

  if (hasChromeLocal()) {
    await chrome.storage.local.set(items);
    return;
  }

  const changes = {};
  const capPrefs = getCapacitorPreferences();
  const ls = capPrefs ? null : getWebStorage("local");

  for (const [key, newValue] of Object.entries(items)) {
    const oldValue = await readSingleKey(key);
    if (capPrefs) {
      await capPrefs.set({
        key: LOCAL_PREFIX + key,
        value: JSON.stringify(newValue),
      });
    } else if (ls) {
      ls.setItem(LOCAL_PREFIX + key, JSON.stringify(newValue));
    } else {
      memoryLocal.set(key, newValue);
    }
    changes[key] = { oldValue, newValue };
  }

  emitLocalChanges(changes, "local");
}

/**
 * Removes one or more keys from persistent storage.
 *
 * @param {string | string[]} keys
 * @returns {Promise<void>}
 */
export async function remove(keys) {
  const keyList = Array.isArray(keys) ? keys : [keys];
  if (keyList.length === 0) return;

  if (hasChromeLocal()) {
    await chrome.storage.local.remove(keyList);
    return;
  }

  const changes = {};
  const capPrefs = getCapacitorPreferences();
  const ls = capPrefs ? null : getWebStorage("local");

  for (const key of keyList) {
    const oldValue = await readSingleKey(key);
    if (capPrefs) {
      await capPrefs.remove({ key: LOCAL_PREFIX + key });
    } else if (ls) {
      ls.removeItem(LOCAL_PREFIX + key);
    } else {
      memoryLocal.delete(key);
    }
    if (oldValue !== undefined) {
      changes[key] = { oldValue };
    }
  }

  emitLocalChanges(changes, "local");
}

/**
 * Subscribes to storage changes. Returns an unsubscribe function.
 *
 * @param {(changes: Record<string, { oldValue?: any, newValue?: any }>, areaName: string) => void} callback
 * @returns {() => void}
 */
export function onChanged(callback) {
  if (typeof callback !== "function") return () => {};

  if (hasChromeLocal() && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener(callback);
    return () => {
      try {
        chrome.storage.onChanged.removeListener(callback);
      } catch {
        // Ignore teardown errors
      }
    };
  }

  const onInternal = (event) => {
    const detail = event?.detail;
    if (detail?.changes) {
      callback(detail.changes, detail.areaName || "local");
    }
  };

  if (emitter) {
    emitter.addEventListener("storage-change", onInternal);
  }

  const onWindowStorage = (event) => {
    if (!event?.key || !event.key.startsWith(LOCAL_PREFIX)) return;
    const key = event.key.slice(LOCAL_PREFIX.length);
    callback(
      {
        [key]: {
          oldValue: parseJsonSafe(event.oldValue),
          newValue: parseJsonSafe(event.newValue),
        },
      },
      "local"
    );
  };

  const hasWindow = typeof globalThis.addEventListener === "function" && "localStorage" in globalThis;
  if (hasWindow) {
    globalThis.addEventListener("storage", onWindowStorage);
  }

  return () => {
    if (emitter) {
      emitter.removeEventListener("storage-change", onInternal);
    }
    if (hasWindow) {
      globalThis.removeEventListener("storage", onWindowStorage);
    }
  };
}

/**
 * Ephemeral session storage adapter used for dictionary/translation caches.
 */
export const sessionStorageAdapter = {
  async get(key) {
    if (hasChromeSession()) {
      const data = await chrome.storage.session.get(key);
      return data?.[key];
    }

    const ss = getWebStorage("session");
    if (ss) {
      return parseJsonSafe(ss.getItem(SESSION_PREFIX + key));
    }

    return memorySession.has(key) ? memorySession.get(key) : undefined;
  },

  async set(key, value) {
    if (hasChromeSession()) {
      await chrome.storage.session.set({ [key]: value });
      return;
    }

    const ss = getWebStorage("session");
    if (ss) {
      try {
        ss.setItem(SESSION_PREFIX + key, JSON.stringify(value));
      } catch {
        // Ignore sessionStorage quota errors
      }
      return;
    }

    memorySession.set(key, value);
  },

  async remove(key) {
    if (hasChromeSession()) {
      await chrome.storage.session.remove(key);
      return;
    }

    const ss = getWebStorage("session");
    if (ss) {
      ss.removeItem(SESSION_PREFIX + key);
      return;
    }

    memorySession.delete(key);
  },
};

export const storage = {
  get,
  set,
  remove,
  onChanged,
  session: sessionStorageAdapter,
  getBackend: getStorageBackend,
};

export default storage;
