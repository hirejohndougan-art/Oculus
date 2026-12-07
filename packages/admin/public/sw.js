// The admin installed as an app (T-145a, D-300): its service worker.
//
// It keeps only the built admin's own files, which are the same for
// everyone: the hashed scripts, styles and fonts under /assets/ and /fonts/,
// the icons and the manifest, and the app's start page (index.html, which
// holds no data). It never keeps, and never answers, anything else: no
// /api/ reply, no /health, nothing from another origin, nothing but GET.
// Every screen's data still comes from the server, signed in, each time.
//
// Pages: the network first; offline, the start page kept from the last
// visit, so the app opens and says it can't reach the server. Built files:
// the copy kept, else the network (their names change with their content).
// A message "oculus-clear" (sent at sign-out) empties everything kept.
/* global self, caches, fetch, Response, URL */
"use strict";

const CACHE = "oculus-admin-v1";
/** The most files kept: old builds' files are dropped, oldest first. */
const MAX_ENTRIES = 300;
const SHELL = "/";
const STATIC = /^\/(?:assets|fonts)\/[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const ICONS = new Set([
  "/favicon.ico",
  "/oculus-icon.svg",
  "/apple-touch-icon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/manifest.webmanifest",
  "/react-aria.css",
]);

/** What a request is to this worker: "page", "static", or null (left to the browser). */
function kindOf(request) {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return null;
  if (url.search !== "") return null;
  const path = url.pathname;
  if (path === "/api" || path.startsWith("/api/") || path === "/health") return null;
  if (path === "/sw.js") return null;
  if (STATIC.test(path) || ICONS.has(path)) return "static";
  const last = path.slice(path.lastIndexOf("/") + 1);
  if (request.mode === "navigate" && !last.includes(".")) return "page";
  return null;
}

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_ENTRIES; i += 1) await cache.delete(keys[i]);
}

/** Only a whole, plain, same-origin reply is kept. */
function keepable(response) {
  return (
    response !== undefined &&
    response.ok &&
    response.status === 200 &&
    response.type === "basic" &&
    !response.redirected
  );
}

const OFFLINE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy": "default-src 'none'; base-uri 'none'; form-action 'none'",
  "x-content-type-options": "nosniff",
  "cache-control": "no-store",
};

const OFFLINE_PAGE =
  '<!doctype html><html lang="en"><meta charset="utf-8"><title>Oculus</title>' +
  "<p>Oculus can't reach the server. Check your connection and try again.</p></html>";

async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (keepable(response)) await cache.put(SHELL, response.clone());
    return response;
  } catch {
    const kept = await cache.match(SHELL);
    return kept ?? new Response(OFFLINE_PAGE, { status: 503, headers: OFFLINE_HEADERS });
  }
}

async function file(request) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match(request);
  if (kept !== undefined) return kept;
  const response = await fetch(request);
  if (keepable(response)) {
    await cache.put(request, response.clone());
    await trim(cache);
  }
  return response;
}

self.addEventListener("install", () => {
  void self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name !== CACHE) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const kind = kindOf(event.request);
  if (kind === "page") event.respondWith(page(event.request));
  else if (kind === "static") event.respondWith(file(event.request));
});

self.addEventListener("message", (event) => {
  if (event.origin !== "" && event.origin !== self.location.origin) return;
  if (event.data !== "oculus-clear") return;
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) await caches.delete(name);
    })(),
  );
});
