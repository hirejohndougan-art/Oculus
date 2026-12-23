/**
 * The edit bar on the public sites (T-087a, D-166): a signed-in editor who
 * opens a site from the admin sees a bar at the top of its public pages,
 * with Edit page (on the site's own pages) and a way back to the site's
 * Design; everyone else sees the pages as they are.
 *
 * - **The admin's session never reaches a public host** (D-052: the admin
 *   has its own hostname). The public host learns of an editor only
 *   through an **editor pass**: `POST /api/sites/:id/editor-pass` (staff
 *   API, for those who may change the site's design) makes one, and the
 *   admin opens `<public origin>/site/editor?pass=…`. A pass names its
 *   site, lasts `EDITOR_PASS_TTL_MS` and works once.
 * - The public host then sets `__Host-oculus_editor`, a host-only cookie
 *   that ends with the browser session and names the site and the time it
 *   runs out (`EDITOR_BAR_TTL_MS`), signed. Pages show the bar while it is
 *   valid for the host's own site; "Hide this bar" clears it.
 * - **The bar is a convenience, not an authority.** Its links lead into
 *   the admin (Edit page to the page's edit mode there, T-087b), which checks the session and permissions itself; the bar
 *   shows nothing that isn't already public and names no person. The
 *   admin server signs with a key derived from `OCULUS_SECRET_KEY`
 *   (`sealKeyFor`, S-177), so a pass made by one request opens in the next
 *   even in one-request mode; used passes are remembered per process only,
 *   so there a pass could be taken twice within `EDITOR_PASS_TTL_MS`, which
 *   gives nothing more than the bar. It may outlive a sign-out by up to
 *   `EDITOR_BAR_TTL_MS`.
 * - Every page is `Cache-Control: no-store` (pages.ts), so a page drawn
 *   with the bar is never kept by a cache and shown to someone else.
 * - Tokens are compared in constant time; passes are refused when
 *   expired, for another site, already used, or malformed, all alike.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { html, type SafeHtml } from "./pages.js";
import { pt } from "./public-words.js";

/** How long a pass made by the admin may wait before the public host takes it. */
export const EDITOR_PASS_TTL_MS = 2 * 60 * 1000;
/** How long the bar shows after the editor opened the site from the admin. */
export const EDITOR_BAR_TTL_MS = 8 * 60 * 60 * 1000;
/** The most passes remembered as used at once (each only until it would have run out). */
export const MAX_USED_PASSES = 10_000;
/** The longest landing path a pass may carry. */
export const MAX_LANDING_PATH = 512;

const PASS = 0x70; // "p"
const BAR = 0x62; // "b"
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAC_BYTES = 32;
const NONCE_BYTES = 16;
const PASS_BYTES = 1 + 16 + 6 + NONCE_BYTES + MAC_BYTES;
const BAR_BYTES = 1 + 16 + 6 + MAC_BYTES;

function siteBytes(siteId: string): Buffer | undefined {
  return UUID.test(siteId) ? Buffer.from(siteId.replaceAll("-", ""), "hex") : undefined;
}

function timeBytes(ms: number): Buffer {
  const out = Buffer.alloc(6);
  out.writeUIntBE(Math.max(0, Math.min(Math.floor(ms), 2 ** 48 - 1)), 0, 6);
  return out;
}

/**
 * Makes and checks editor passes and the bar's cookie values (D-166). The
 * key is given (the install's, S-177) or this process's own (tests).
 */
export class EditorPasses {
  readonly #key: Buffer;
  readonly #clock: () => number;
  /** Used passes' nonces, each with the time it would have run out. */
  readonly #used = new Map<string, number>();

  constructor(options: { readonly clock?: () => number; readonly key?: Uint8Array } = {}) {
    this.#clock = options.clock ?? Date.now;
    this.#key = Buffer.from(options.key ?? randomBytes(32));
    if (this.#key.length < 32) throw new Error("an editor pass key is at least 32 bytes");
  }

  #mac(body: Buffer): Buffer {
    return createHmac("sha256", this.#key).update(body).digest();
  }

  /** The body's signature matches, in constant time. */
  #signed(token: Buffer, bodyLength: number): boolean {
    const body = token.subarray(0, bodyLength);
    const mac = token.subarray(bodyLength);
    return mac.length === MAC_BYTES && timingSafeEqual(mac, this.#mac(body));
  }

  /** A new single-use pass for the site; throws for a site ID that isn't one. */
  issuePass(siteId: string): string {
    const site = siteBytes(siteId);
    if (site === undefined) throw new Error("not a site ID");
    const body = Buffer.concat([
      Buffer.from([PASS]),
      site,
      timeBytes(this.#clock() + EDITOR_PASS_TTL_MS),
      randomBytes(NONCE_BYTES),
    ]);
    return Buffer.concat([body, this.#mac(body)]).toString("base64url");
  }

  /**
   * Takes a pass for the site: true once for a pass made for it that hasn't
   * run out; false for anything else, a second use included.
   */
  takePass(token: unknown, siteId: string): boolean {
    const site = siteBytes(siteId);
    if (site === undefined || typeof token !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(token)) {
      return false;
    }
    const bytes = Buffer.from(token, "base64url");
    if (bytes.length !== PASS_BYTES || bytes[0] !== PASS) return false;
    if (!this.#signed(bytes, PASS_BYTES - MAC_BYTES)) return false;
    if (!bytes.subarray(1, 17).equals(site)) return false;
    const now = this.#clock();
    const expires = bytes.readUIntBE(17, 6);
    if (expires <= now) return false;
    this.#forgetExpired(now);
    const nonce = bytes.subarray(23, 23 + NONCE_BYTES).toString("hex");
    if (this.#used.has(nonce)) return false;
    // Full of unexpired passes (only staff can make them): refuse rather than forget one.
    if (this.#used.size >= MAX_USED_PASSES) return false;
    this.#used.set(nonce, expires);
    return true;
  }

  #forgetExpired(now: number): void {
    for (const [nonce, expires] of this.#used) {
      if (expires <= now) this.#used.delete(nonce);
    }
  }

  /** The bar cookie's value for the site, running out `EDITOR_BAR_TTL_MS` from now. */
  barCookie(siteId: string): string {
    const site = siteBytes(siteId);
    if (site === undefined) throw new Error("not a site ID");
    const body = Buffer.concat([
      Buffer.from([BAR]),
      site,
      timeBytes(this.#clock() + EDITOR_BAR_TTL_MS),
    ]);
    return Buffer.concat([body, this.#mac(body)]).toString("base64url");
  }

  /** Whether a bar cookie's value is one made for the site and still running. */
  barShown(value: string | undefined, siteId: string): boolean {
    const site = siteBytes(siteId);
    if (site === undefined || value === undefined || !/^[A-Za-z0-9_-]{1,200}$/.test(value)) {
      return false;
    }
    const bytes = Buffer.from(value, "base64url");
    if (bytes.length !== BAR_BYTES || bytes[0] !== BAR) return false;
    if (!this.#signed(bytes, BAR_BYTES - MAC_BYTES)) return false;
    if (!bytes.subarray(1, 17).equals(site)) return false;
    return bytes.readUIntBE(17, 6) > this.#clock();
  }
}

/**
 * The path on the public host to land on after taking a pass, or `undefined`
 * when `path` can't be one: a single leading slash and then only letters,
 * digits and `/ _ . ~ -` (no `//` or `/\` start, no query, no
 * percent-escapes, no scheme), at most `MAX_LANDING_PATH` characters.
 */
export function landingPath(path: unknown): string | undefined {
  if (typeof path !== "string" || path.length === 0 || path.length > MAX_LANDING_PATH) {
    return undefined;
  }
  if (!/^\/[A-Za-z0-9/_.~-]*$/.test(path) || path.startsWith("//")) return undefined;
  // No dot segments: the landing page is the path as written.
  if (path.split("/").some((segment) => segment === "." || segment === "..")) return undefined;
  return path;
}

/** What the bar links to: the admin, and the page being looked at when it is one of the site's own. */
export interface EditorBarLinks {
  readonly adminOrigin: string;
  readonly siteId: string;
  /** The site page's ID, when the page is one of the site's own pages (D-161). */
  readonly pageId?: string;
  /** The page is built in the page builder: Edit page opens the builder (T-131q). */
  readonly builder?: boolean;
}

/**
 * The bar drawn at the top of a public page for an editor (D-166): a
 * labelled region, Edit page on the site's own pages, the site's Design,
 * and a form that hides it. Every value is escaped; IDs are checked again.
 */
export function editorBar(links: EditorBarLinks, language?: string): SafeHtml {
  if (!UUID.test(links.siteId)) throw new Error("not a site ID");
  const design = `${links.adminOrigin}/sites/${links.siteId}/design`;
  const edit =
    links.pageId !== undefined && UUID.test(links.pageId)
      ? html`<a href="${design}/pages/${links.pageId}${links.builder === true ? "/builder" : ""}"
          >${pt(language, "public.editor_bar.edit")}</a
        >`
      : "";
  return html`<div
    class="editor-bar"
    role="region"
    aria-label="${pt(language, "public.editor_bar.label")}"
  >
    <p>${pt(language, "public.editor_bar.lead")}</p>
    ${edit}
    <a href="${design}">${pt(language, "public.editor_bar.design")}</a>
    <form method="post" action="/site/editor/leave">
      <button type="submit">${pt(language, "public.editor_bar.hide")}</button>
    </form>
  </div>`;
}
