// The admin installed as an app (T-145a, D-300): its service worker.
//
// It keeps only the built admin's own files, which are the same for
// everyone: the hashed scripts and styles under /assets/, the fonts, icons,
// manifest and stylesheet, and the admin's start page, fetched by name
// (/index.html, which holds no data). It never keeps a page the browser
// opens (on shared hosting the public sites share this origin, D-289), any
// /api/ reply, /health, anything from another origin, or anything but GET.
// Every screen's data still comes from the server, signed in, each time.
//
// Pages: passed to the network as they are (streamed, never stored);
// only when the network fails, the start page kept, so the app opens and
// says it can't reach the server. /assets/ files: the copy kept, else the
// network (their names change with their content). Other built files: the
// network first, the copy kept when it fails. Any trouble with the cache
// falls back to the network. A message "oculus-clear" (sent when a session
// ends) empties everything kept, then fetches the start page again, with the
// scripts and styles it names: a start page without them is a blank window
// (S-2014), so it is kept, and shown, only while they are kept too.
/* global self, caches, fetch, Response, URL */
"use strict";

const CACHE = "oculus-admin-v1";
/** The most files kept: old builds' files are dropped, oldest first. */
const MAX_ENTRIES = 300;
const SHELL = "/index.html";
const HASHED = /^\/assets\/[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const FONTS = /^\/fonts\/[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const NAMED = new Set([
  "/favicon.ico",
  "/oculus-icon.svg",
  "/apple-touch-icon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/manifest.webmanifest",
]);
/** The one built file asked for with a query: its version (vite.config.ts). */
const VERSIONED = "/react-aria.css";

/** What a request is to this worker: "page", "hashed", "named", or null (left to the browser). */
function kindOf(request) {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return null;
  const path = url.pathname;
  if (path === "/api" || path.startsWith("/api/") || path === "/health") return null;
  if (request.mode === "navigate") return "page";
  if (url.search !== "" && path !== VERSIONED) return null;
  if (HASHED.test(path)) return "hashed";
  if (FONTS.test(path) || NAMED.has(path) || path === VERSIONED) return "named";
  return null;
}

/** The built scripts and styles a start page names. */
function filesOf(html) {
  const named = html.matchAll(/\s(?:src|href)="(\/assets\/[^"]+)"/g);
  return [...new Set([...named].map((m) => m[1]))].filter((path) => HASHED.test(path));
}

/** Drops the oldest files past the most kept, but never the start page or its own files. */
async function trim(cache) {
  const keys = await cache.keys();
  let over = keys.length - MAX_ENTRIES;
  if (over <= 0) return;
  const shell = await cache.match(SHELL);
  const own = new Set(shell === undefined ? [] : [SHELL, ...filesOf(await shell.text())]);
  for (const key of keys) {
    if (over <= 0) return;
    if (own.has(new URL(key.url).pathname)) continue;
    await cache.delete(key);
    over -= 1;
  }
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

/** Keeps a reply without holding up the one being answered; a cache failure changes nothing. */
function keep(request, response) {
  if (!keepable(response)) return undefined;
  const copy = response.clone();
  return (async () => {
    try {
      const cache = await caches.open(CACHE);
      await cache.put(request, copy);
      await trim(cache);
    } catch {
      // Not kept: the network still answered.
    }
  })();
}

async function kept(request) {
  try {
    const cache = await caches.open(CACHE);
    return await cache.match(request);
  } catch {
    return undefined;
  }
}

/** Fetches the start page by name and keeps it, once the files it names are kept. */
async function keepShell() {
  try {
    const response = await fetch(SHELL, { credentials: "omit", cache: "no-store" });
    if (!keepable(response)) return;
    const files = filesOf(await response.clone().text());
    const cache = await caches.open(CACHE);
    for (const path of files) {
      if ((await cache.match(path)) !== undefined) continue;
      // Their names change with their content, so the browser's own copy will do.
      const file = await fetch(path, { credentials: "omit" });
      if (!keepable(file)) return;
      await cache.put(path, file);
    }
    await cache.put(SHELL, response);
  } catch {
    // Offline or no room: the next install or session end tries again.
  }
}

const OFFLINE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "content-security-policy":
    "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "cache-control": "no-store",
};

const OFFLINE_PAGE =
  '<!doctype html><html lang="en"><meta charset="utf-8"><title>Oculus</title>' +
  "<p>Oculus can't reach the server. Check your connection and try again.</p></html>";

/** The start page kept, if every file it names is too. */
async function wholeShell() {
  const shell = await kept(SHELL);
  if (shell === undefined) return undefined;
  for (const path of filesOf(await shell.clone().text())) {
    if ((await kept(path)) === undefined) return undefined;
  }
  return shell;
}

async function page(request) {
  try {
    return await fetch(request);
  } catch {
    const shell = await wholeShell();
    return shell ?? new Response(OFFLINE_PAGE, { status: 503, headers: OFFLINE_HEADERS });
  }
}

async function hashed(event) {
  const copy = await kept(event.request);
  if (copy !== undefined) return copy;
  const response = await fetch(event.request);
  const keeping = keep(event.request, response);
  if (keeping !== undefined) event.waitUntil(keeping);
  return response;
}

async function named(event) {
  try {
    const response = await fetch(event.request);
    const keeping = keep(event.request, response);
    if (keeping !== undefined) event.waitUntil(keeping);
    return response;
  } catch (error) {
    const copy = await kept(event.request);
    if (copy !== undefined) return copy;
    throw error;
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(keepShell());
  void self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        for (const name of await caches.keys()) {
          if (name !== CACHE) await caches.delete(name);
        }
      } catch {
        // Old caches stay until the next version: they hold built files only.
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const kind = kindOf(event.request);
  if (kind === "page") event.respondWith(page(event.request));
  else if (kind === "hashed") event.respondWith(hashed(event));
  else if (kind === "named") event.respondWith(named(event));
});

self.addEventListener("message", (event) => {
  if (event.origin !== "" && event.origin !== self.location.origin) return;
  if (event.data !== "oculus-clear") return;
  event.waitUntil(
    (async () => {
      try {
        for (const name of await caches.keys()) await caches.delete(name);
      } catch {
        // Nothing more can be done from here.
      }
      await keepShell();
    })(),
  );
});
