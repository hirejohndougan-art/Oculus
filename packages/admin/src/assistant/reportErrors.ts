/**
 * Sends the admin's own errors to Oculus's Problems list (T-107d, D-212):
 * only the screen's path (the server turns IDs into `:id`), the error's
 * class name and the code locations from the admin's own files. Never the
 * error's message, which can hold what someone typed. At most one report a
 * kind, and 10 a page load, so a loop can't flood the server.
 */
import { api } from "../api";

const sent = new Set<string>();
let count = 0;

function framesOf(stack: unknown): string[] {
  if (typeof stack !== "string") return [];
  return stack
    .split("\n")
    .map((line) => /\/assets\/[A-Za-z0-9_.-]+\.js:\d+:\d+/.exec(line)?.[0])
    .filter((f): f is string => f !== undefined)
    .slice(0, 8);
}

export function reportError(kind: "js_error" | "unhandled_rejection", error: unknown): void {
  const name =
    error instanceof Error && /^[A-Za-z0-9_.-]{1,80}$/.test(error.name) ? error.name : undefined;
  const frames = error instanceof Error ? framesOf(error.stack) : [];
  const key = `${kind}:${name ?? ""}:${frames[0] ?? ""}`;
  if (sent.has(key) || count >= 10) return;
  sent.add(key);
  count += 1;
  void api("/api/problems/report", {
    method: "POST",
    body: {
      kind,
      place: window.location.pathname,
      ...(name === undefined ? {} : { name }),
      frames,
    },
  }).catch(() => undefined);
}

export function watchErrors(): void {
  window.addEventListener("error", (event) => {
    // The browser's own note that a size was measured again on the next frame:
    // nothing failed, and it carries no error (S-3373).
    if (event.error == null && /^ResizeObserver loop\b/.test(event.message)) return;
    reportError("js_error", event.error);
  });
  window.addEventListener("unhandledrejection", (event) => {
    reportError("unhandled_rejection", event.reason);
  });
}
