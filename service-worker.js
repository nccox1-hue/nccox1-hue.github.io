/*
 * Service worker for Vault.
 *
 * Strategy: NETWORK-FIRST, cache as fallback. This is a locked-in decision —
 * see SPEC.md "Service worker" section. Do not change to cache-first or
 * stale-while-revalidate without updating the spec and telling the user why.
 *
 * This only governs the app shell (this file's own domain: vault.html,
 * manifest.json, and any separated CSS/JS). It has nothing to do with
 * vault.json syncing — that goes through the GitHub API directly from
 * vault.html, not through this worker.
 */

// Bump this whenever the app shell files change, so old caches get evicted
// on activate. Keep it simple and human-readable, e.g. a date or version tag.
const CACHE_NAME = "vault-shell-v1";

// Files that make up the app shell. Add any separated CSS/JS files here if
// the app gets split out of a single HTML file later.
const SHELL_FILES = [
  "./vault.html",
  "./manifest.json"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_FILES))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  // Only handle GET requests for same-origin app-shell-type assets.
  // Everything else (e.g. calls to api.github.com) passes through untouched
  // — we must never intercept or cache GitHub API calls here.
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        // Network succeeded — use it, and refresh the cache in the
        // background so the next offline load has the latest shell.
        const responseClone = networkResponse.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, responseClone);
        });
        return networkResponse;
      })
      .catch(() => {
        // Network failed (offline) — fall back to whatever's cached.
        return caches.match(event.request).then((cached) => {
          if (cached) return cached;
          // Nothing cached for this request either — let it fail normally
          // rather than masking the error with something misleading.
          return new Response(
            "Offline and no cached copy of this file is available yet.",
            { status: 503, statusText: "Offline" }
          );
        });
      })
  );
});
