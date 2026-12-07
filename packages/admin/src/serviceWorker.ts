/**
 * The admin installed as an app (T-145a, D-300): registers `/sw.js` (the
 * service worker in `public/`, which keeps only the built admin's own files,
 * never data) and, at sign-out, empties what it kept. Neither can fail the
 * admin: a browser without service workers, a private window or a refused
 * registration just goes on without the app.
 */

/** The message `sw.js` empties its caches on. */
export const CLEAR_MESSAGE = "oculus-clear";

/**
 * Registers the service worker once the page has loaded, over HTTPS only:
 * never on `localhost` or `127.0.0.1` (the desktop version and development
 * servers), where a worker would outlive Oculus on a port another program
 * may use later.
 */
export function registerServiceWorker(nav: Navigator = navigator, win: Window = window): void {
  if (!("serviceWorker" in nav) || !win.isSecureContext || win.location.protocol !== "https:") {
    return;
  }
  const register = (): void => {
    nav.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => undefined);
  };
  if (win.document.readyState === "complete") register();
  else win.addEventListener("load", register, { once: true });
}

/**
 * Empties everything the app kept (sign-out, the end of a session): through
 * the worker, and from the page too, so it is done even before the worker runs.
 */
export function clearAppCaches(nav: Navigator = navigator, store?: CacheStorage): void {
  try {
    if ("serviceWorker" in nav) nav.serviceWorker.controller?.postMessage(CLEAR_MESSAGE);
  } catch {
    // Nothing kept can be cleared from here; the page's own clear below still runs.
  }
  const caches =
    store ?? (typeof globalThis.caches === "undefined" ? undefined : globalThis.caches);
  if (caches === undefined) return;
  void caches
    .keys()
    .then((names) => Promise.all(names.map((n) => caches.delete(n))))
    .catch(() => undefined);
}
