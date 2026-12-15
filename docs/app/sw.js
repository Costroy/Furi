/**
 * Furi For All — Offline Service Worker (PWA)
 * Pre-caches the mobile UI, linguistic utilities, touch engine, and embedded
 * 7,695-entry JLPT dictionary (`data/dict.json`) for 100% offline reading & flashcards.
 */

const CACHE_NAME = "furi-for-all-pwa-v10";

const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./samples.js",
  "./config.js",
  "./manifest.webmanifest",
  "./core/storage.js",
  "./core/resolver.js",
  "./utils/japanese.js",
  "./utils/license.js",
  "./src/touch-reader.js",
  "./data/dict.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/logo.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Never intercept external API calls (Jisho, Google Translate, Polar.sh, Google Fonts)
  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((response) => {
        if (response && response.ok && response.type === "basic") {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return response;
      });
    })
  );
});
