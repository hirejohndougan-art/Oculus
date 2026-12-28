/**
 * The edit bar on the public sites (T-087a, D-166): a signed-in editor who
 * opens a site from the admin sees a bar at the top of its public pages,
 * with Edit page (on the site's own pages), Edit item (on a record's page,
 * S-907) and a way back to the site's Design; everyone else sees the pages
 * as they are.
 *
 * - **The admin's session never reaches a public host** (D-052: the admin
 *   has its own hostname). The public host learns of an editor only
 *   through an **editor pass**: `POST /api/sites/:id/editor-pass` (staff
 *   API, for those who may change the site's design or edit its records)
 *   makes one, and the admin opens `<public origin>/site/editor?pass=…`. A pass names its
 *   site and which of the two its holder may do (`EditorMay`, S-907b), lasts
 *   `EDITOR_PASS_TTL_MS` and works once.
 * - The public host then sets `__Host-oculus_editor`, a host-only cookie
 *   that ends with the browser session and names the site, the same two
 *   rights (the bar shows only the links they are for) and the time it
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
 * - **A site at a path on the admin's own host** (D-230) needs no pass: the
 *   staff session comes with the request, so the bar shows on every page for
 *   as long as someone who may edit the site is signed in, and goes when
 *   they sign out (S-998, D-981). It has no "Hide this bar" there.
 * - Every page is `Cache-Control: no-store` (pages.ts), so a page drawn
 *   with the bar is never kept by a cache and shown to someone else.
 * - Tokens are compared in constant time; passes are refused when
 *   expired, for another site, already used, or malformed, all alike.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { html, type EditRecord, type SafeHtml } from "./pages.js";
import { pt } from "./public-words.js";

/** How long a pass made by the admin may wait before the public host takes it. */
export const EDITOR_PASS_TTL_MS = 2 * 60 * 1000;
/** How long the bar shows after the editor opened the site from the admin. */
export const EDITOR_BAR_TTL_MS = 8 * 60 * 60 * 1000;
/** How long a theme is tried on (S-2830). */
export const LOOK_TTL_MS = 60 * 60 * 1000;
/** The most passes remembered as used at once (each only until it would have run out). */
export const MAX_USED_PASSES = 10_000;
/** A pass's or a bar cookie's characters: base64url, at most 200. */
export const EDITOR_TOKEN = /^[A-Za-z0-9_-]{1,200}$/;
/** The longest landing path a pass may carry. */
export const MAX_LANDING_PATH = 512;

const PASS = 0x70; // "p"
const BAR = 0x62; // "b"
const LOOK = 0x6c; // "l"
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAC_BYTES = 32;
const NONCE_BYTES = 16;
// What it is, what its holder may do, the site, when it runs out.
const HEAD_BYTES = 1 + 1 + 16 + 6;
// What it is, the site, when it runs out; then the theme's key.
const LOOK_HEAD_BYTES = 1 + 16 + 6;
const LOOK_TOKEN = /^[A-Za-z0-9_-]{1,400}$/;
const PASS_BYTES = HEAD_BYTES + NONCE_BYTES + MAC_BYTES;
const BAR_BYTES = HEAD_BYTES + MAC_BYTES;

/** What the person who asked for a pass may do on the site: which links the bar shows (S-907b). */
export interface EditorMay {
  /** Change the site's design: Edit page and Site design. */
  readonly design: boolean;
  /** Edit the site's records: Edit item. */
  readonly records: boolean;
}

const MAY_DESIGN = 1;
const MAY_RECORDS = 2;

function mayByte(may: EditorMay): number {
  const byte = (may.design ? MAY_DESIGN : 0) | (may.records ? MAY_RECORDS : 0);
  if (byte === 0) throw new Error("a pass is for someone who may edit something");
  return byte;
}

function mayOf(byte: number | undefined): EditorMay | undefined {
  if (byte === undefined || byte < 1 || byte > (MAY_DESIGN | MAY_RECORDS)) return undefined;
  return { design: (byte & MAY_DESIGN) !== 0, records: (byte & MAY_RECORDS) !== 0 };
}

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

  /** A new single-use pass for the site; throws for a site ID that isn't one, or no right at all. */
  issuePass(siteId: string, may: EditorMay): string {
    const site = siteBytes(siteId);
    if (site === undefined) throw new Error("not a site ID");
    const body = Buffer.concat([
      Buffer.from([PASS, mayByte(may)]),
      site,
      timeBytes(this.#clock() + EDITOR_PASS_TTL_MS),
      randomBytes(NONCE_BYTES),
    ]);
    return Buffer.concat([body, this.#mac(body)]).toString("base64url");
  }

  /**
   * Takes a pass for the site: what its holder may do, once, for a pass made
   * for it that hasn't run out; `undefined` for anything else, a second use
   * included.
   */
  takePass(token: unknown, siteId: string): EditorMay | undefined {
    const site = siteBytes(siteId);
    if (site === undefined || typeof token !== "string" || !EDITOR_TOKEN.test(token)) {
      return undefined;
    }
    const bytes = Buffer.from(token, "base64url");
    if (bytes.length !== PASS_BYTES || bytes[0] !== PASS) return undefined;
    // Written one way only: no spare characters after it.
    if (bytes.toString("base64url") !== token) return undefined;
    if (!this.#signed(bytes, PASS_BYTES - MAC_BYTES)) return undefined;
    const may = mayOf(bytes[1]);
    if (may === undefined || !bytes.subarray(2, 18).equals(site)) return undefined;
    const now = this.#clock();
    const expires = bytes.readUIntBE(18, 6);
    if (expires <= now) return undefined;
    this.#forgetExpired(now);
    const nonce = bytes.subarray(HEAD_BYTES, HEAD_BYTES + NONCE_BYTES).toString("hex");
    if (this.#used.has(nonce)) return undefined;
    // Full of unexpired passes (only staff can make them): refuse rather than forget one.
    if (this.#used.size >= MAX_USED_PASSES) return undefined;
    this.#used.set(nonce, expires);
    return may;
  }

  #forgetExpired(now: number): void {
    for (const [nonce, expires] of this.#used) {
      if (expires <= now) this.#used.delete(nonce);
    }
  }

  /** The bar cookie's value for the site, running out `EDITOR_BAR_TTL_MS` from now. */
  barCookie(siteId: string, may: EditorMay): string {
    const site = siteBytes(siteId);
    if (site === undefined) throw new Error("not a site ID");
    const body = Buffer.concat([
      Buffer.from([BAR, mayByte(may)]),
      site,
      timeBytes(this.#clock() + EDITOR_BAR_TTL_MS),
    ]);
    return Buffer.concat([body, this.#mac(body)]).toString("base64url");
  }

  /**
   * The theme tried on at the site (S-2830), as its cookie's value: made by
   * the admin for someone who may change the site's design, so whoever has
   * it sees that theme there and nothing else.
   */
  lookCookie(siteId: string, themeKey: string): string {
    const site = siteBytes(siteId);
    if (site === undefined) throw new Error("not a site ID");
    const body = Buffer.concat([
      Buffer.from([LOOK]),
      site,
      timeBytes(this.#clock() + LOOK_TTL_MS),
      Buffer.from(themeKey, "utf8"),
    ]);
    return Buffer.concat([body, this.#mac(body)]).toString("base64url");
  }

  /** The key of the theme tried on at the site, while its cookie's value is good. */
  lookTried(value: unknown, siteId: string): string | undefined {
    const site = siteBytes(siteId);
    if (site === undefined || typeof value !== "string" || !LOOK_TOKEN.test(value))
      return undefined;
    const bytes = Buffer.from(value, "base64url");
    const end = bytes.length - MAC_BYTES;
    if (end <= LOOK_HEAD_BYTES || bytes[0] !== LOOK) return undefined;
    if (bytes.toString("base64url") !== value || !this.#signed(bytes, end)) return undefined;
    if (!bytes.subarray(1, 17).equals(site)) return undefined;
    if (bytes.readUIntBE(17, 6) <= this.#clock()) return undefined;
    return bytes.subarray(LOOK_HEAD_BYTES, end).toString("utf8");
  }

  /**
   * What the bar is for, when a bar cookie's value is one made for the site
   * and still running; otherwise `undefined`, and no bar.
   */
  barShown(value: string | undefined, siteId: string): EditorMay | undefined {
    const site = siteBytes(siteId);
    if (site === undefined || value === undefined || !EDITOR_TOKEN.test(value)) return undefined;
    const bytes = Buffer.from(value, "base64url");
    if (bytes.length !== BAR_BYTES || bytes[0] !== BAR) return undefined;
    if (bytes.toString("base64url") !== value) return undefined;
    if (!this.#signed(bytes, BAR_BYTES - MAC_BYTES)) return undefined;
    const may = mayOf(bytes[1]);
    if (may === undefined || !bytes.subarray(2, 18).equals(site)) return undefined;
    return bytes.readUIntBE(18, 6) > this.#clock() ? may : undefined;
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
  /** The record the page is about (S-907a). */
  readonly record?: EditRecord;
  /** What the person may do (S-907b): only those links are drawn. */
  readonly may: EditorMay;
  /** The name of the theme being tried on (S-2830): said, with the way out of it. */
  readonly trying?: string;
  /** Shown because of the staff session itself (S-998): there is nothing to hide it with. */
  readonly signedIn?: boolean;
}

/** The words on the bar's link to a record, by what the public page shows it to be (S-907a). */
const EDIT_RECORD_WORDS = {
  item: "public.editor_bar.edit_item",
  scan: "public.editor_bar.edit_scan",
  file: "public.editor_bar.edit_file",
  collection: "public.editor_bar.edit_collection",
  series: "public.editor_bar.edit_series",
  folder: "public.editor_bar.edit_folder",
  person: "public.editor_bar.edit_person",
  group: "public.editor_bar.edit_group",
  place: "public.editor_bar.edit_place",
} as const satisfies Record<EditRecord["as"], string>;

/**
 * The bar drawn at the top of a public page for an editor (D-166): a
 * labelled region, Edit page on the site's own pages, Edit item on a
 * record's (named for what it opens; a scan's also links its item, S-907a),
 * the site's Design, and a form that hides it; only the links the person may
 * use. Every value is escaped; IDs are checked again.
 */
export function editorBar(links: EditorBarLinks, language?: string): SafeHtml {
  if (!UUID.test(links.siteId)) throw new Error("not a site ID");
  const design = `${links.adminOrigin}/sites/${links.siteId}/design`;
  const edit =
    links.may.design && links.pageId !== undefined && UUID.test(links.pageId)
      ? html`<a href="${design}/pages/${links.pageId}${links.builder === true ? "/builder" : ""}"
          >${pt(language, "public.editor_bar.edit")}</a
        >`
      : "";
  const record = links.may.records ? links.record : undefined;
  const recordLink = (id: string, words: Parameters<typeof pt>[1]): SafeHtml | "" =>
    UUID.test(id)
      ? html`<a href="${links.adminOrigin}/sites/${links.siteId}/records/${id}"
          >${pt(language, words)}</a
        >`
      : "";
  return html`<div
    class="editor-bar"
    role="region"
    aria-label="${pt(language, "public.editor_bar.label")}"
  >
    <p>
      ${
        links.trying === undefined
          ? pt(
              language,
              links.may.design ? "public.editor_bar.lead" : "public.editor_bar.lead_records",
            )
          : pt(language, "public.editor_bar.trying", { theme: links.trying })
      }
    </p>
    ${
      links.trying === undefined
        ? ""
        : html`<a href="${design}/themes">${pt(language, "public.editor_bar.choose_look")}</a>
            <form method="post" action="/site/editor/look/leave">
              <button type="submit">${pt(language, "public.editor_bar.stop_trying")}</button>
            </form>`
    }
    ${edit}${record === undefined ? "" : recordLink(record.id, EDIT_RECORD_WORDS[record.as])}
    ${record?.itemId === undefined ? "" : recordLink(record.itemId, "public.editor_bar.edit_its_item")}
    ${
      links.may.design
        ? html`<a href="${design}">${pt(language, "public.editor_bar.design")}</a>`
        : ""
    }
    ${
      links.signedIn === true
        ? ""
        : html`<form method="post" action="/site/editor/leave">
            <button type="submit">${pt(language, "public.editor_bar.hide")}</button>
          </form>`
    }
  </div>`;
}
