/**
 * Opens a public page of a site in a new tab, with the edit bar for those
 * who may have it (T-087a, D-166; S-907b): the server makes a single-use
 * pass (`POST /api/sites/:id/editor-pass`) and the tab goes to its link.
 *
 * The tab is opened at the press (so the browser allows it) and sent on once
 * the server answers; it has no way back to this window (`opener` is
 * cleared). Someone who may not edit the site, or any trouble making the
 * pass, gets the plain public page, exactly as a visitor reaches it.
 */
import { api } from "../api";

/** How long the pass may take before the plain page is opened instead. */
export const PASS_WAIT_MS = 10_000;

/**
 * The pass link, when it is one the server would make: its `/site/editor`,
 * under the site's name for a site at a path (`/archives/site/editor`,
 * D-230), on an http(s) origin; otherwise `undefined`.
 */
export function passLink(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined;
  if (parsed.username !== "" || parsed.password !== "") return undefined;
  if (!/^(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*\/site\/editor$/.test(parsed.pathname)) return undefined;
  return parsed.toString();
}

/** A new tab, opened now, while the press still counts as the person's own; `undefined` if blocked. */
export function newTab(): Window | undefined {
  const tab = window.open("", "_blank") as Window | null | undefined;
  if (tab === null || tab === undefined) return undefined;
  tab.opener = null;
  return tab;
}

/** The address to open: the pass's link to `path` on the site, or `plain` when there is no pass. */
export async function withEditBar(siteId: string, plain: string, path?: string): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const reply = await Promise.race([
      api<{ url?: unknown }>(`/api/sites/${encodeURIComponent(siteId)}/editor-pass`, {
        method: "POST",
        body: path === undefined ? {} : { path },
      }),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => {
          resolve(undefined);
        }, PASS_WAIT_MS);
      }),
    ]);
    return passLink(reply?.url) ?? plain;
  } catch {
    return plain;
  } finally {
    clearTimeout(timer);
  }
}
