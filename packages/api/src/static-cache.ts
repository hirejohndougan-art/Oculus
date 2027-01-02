/**
 * Public sites' fixed files served by the web server, without starting Node
 * (S-186a, D-254). On shared hosting (deploy/siteground) every request that
 * reaches Oculus costs a Node process (or, with the always-running app, a
 * proxy hop); the public pages' stylesheet, scripts, fonts and icons are the
 * same for every visitor, so the web server can answer them from a copy.
 *
 * How it fits together:
 * - A page links its stylesheet and scripts with their content's version:
 *   `/site.css?v=<16 hex>`, `/site/zoom.js?v=<16 hex>` (`assetVersion`, the
 *   first 16 hex digits of the SHA-256 of the bytes Oculus sends, before a
 *   path site's rewriting).
 * - The front (cgi.ts and the always-running app, through `answerRequest`)
 *   marks an answer the web server may keep a copy of with the header
 *   `x-oculus-static` (`staticMarkOf`): `versioned` when the asked version
 *   is the content's own (that address can never mean other bytes, so it is
 *   kept for a year), `style` when that is the site's own page builder
 *   stylesheet (S-1290: kept with the cards, only on a site open to
 *   everyone), `fixed` for a font, an artifact icon or the Oculus
 *   icon (cleared at each update by update.sh). Only a GET's 200 with no
 *   cookie is marked; anything else (a locked site's refusal, an old
 *   version asked for) is not.
 * - index.php writes a marked answer for a path site into
 *   `public_html/oculus-cache/<name>/…` and `.htaccess` sends the next
 *   request for that address there (served by Apache with the same security
 *   headers), falling back to Oculus whenever no copy exists.
 *
 * Nothing here decides what is public: the copy is of an answer Oculus has
 * already given to an anonymous visitor (no cookie was set), for addresses
 * whose answer is the same for every visitor.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

/** The header the front sets on an answer the web server may keep a copy of. */
export const STATIC_MARK_HEADER = "x-oculus-static";

/** A fixed file's version: the first 16 hex digits of its SHA-256. */
export function assetVersion(body: string | Uint8Array): string {
  return createHash("sha256").update(body).digest("hex").slice(0, 16);
}

/** Addresses whose links carry `?v=<version>` (a site's own path, after its name). */
export const VERSIONED_STATIC_PATHS: ReadonlySet<string> = new Set([
  "/site.css",
  "/site/blueprint.css",
  "/site/zoom.js",
  "/site/search.js",
  "/site/random.js",
  "/site/lists.js",
  "/site/year-map.js",
  "/site/tour.js",
  "/site/old-map.js",
  "/site/old-map.css",
  "/site/live-map.js",
  "/site/live-map.css",
  "/site/exhibit.js",
  "/site/tags.js",
  "/site/in-person.css",
  "/site/insights.js",
  "/site/exhibit-cards.css",
  "/site/exhibit-cards.js",
  "/site/slides.js",
  "/site/cards.js",
]);

/**
 * The page builder's stylesheet (S-1290): it holds the site's own header and
 * footer, so unlike the rest a copy is kept with the cards, where locking the
 * site (as any change) takes it away, and only on a site open to everyone.
 */
const SITE_STYLE_PATH = "/site/blueprint.css";

/** Fixed files, the same for every site and every visitor (fonts, artifact icons, the page builder's shapes, the Oculus icon). */
const FIXED_STATIC_PATH =
  /^\/(?:site\/fonts\/[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.woff2|site\/(?:artifact-icons|blueprint)\/[a-z0-9][a-z0-9-]{0,60}\.svg|favicon\.ico|oculus-icon\.svg|apple-touch-icon\.png)$/;

const VERSION_QUERY = /^v=([0-9a-f]{16})$/;

/**
 * Whether `path` is one of the fixed files (the versioned scripts and the
 * stylesheet, fonts, artifact icons, the Oculus icon), for the locked-site
 * gate (S-398). All but `/site.css` (the site's theme, already served to a
 * locked site's page) are the same for every site and visitor.
 */
export function isSharedStaticPath(path: string): boolean {
  return VERSIONED_STATIC_PATHS.has(path) || FIXED_STATIC_PATH.test(path);
}

export type StaticMark = "versioned" | "style" | "fixed" | "card" | "media" | "sitemap" | "page";

/**
 * Set by the card picture route (S-258) on a card it may let the web server
 * keep: the cached 480-pixel JPEG of a file the site shows, on a site open
 * to everyone; on one of the site's own pictures at its version (S-996);
 * and on the page builder's stylesheet of such a site (S-1290).
 * Never sent on; the front turns it into the `card`, `media` or `style` mark.
 */
export const CARD_COPY_HEADER = "x-oculus-card-copy";

/**
 * Set by the public pages (S-1004, D-983) on a whole page the front may save
 * for the next visitors: a `PageCopyNote` as JSON. The front (index.php)
 * reads it as `PAGE_KEEP_HEADER`; neither ever reaches a browser.
 */
export const PAGE_COPY_HEADER = "x-oculus-page-copy";
export const PAGE_KEEP_HEADER = "x-oculus-page-keep";

/**
 * Set by the Claude connector (S-1425) when everything it was asked was only
 * read: its messages are all POSTs, dozens in one conversation, and each took
 * every saved page and card away though nothing had changed. The front keeps
 * the copies for such an answer and never sends this on.
 */
export const UNCHANGED_HEADER = "x-oculus-unchanged";

/**
 * Set on the answer to a counted page's message (T-203) with whose site it
 * is, a `HitNote` as JSON: the front then keeps the next ones for the
 * background job instead of starting Oculus for each (S-1428, D-1172). Told
 * only to a front that keeps them, which never sends it on.
 */
export const HIT_KEEP_HEADER = "x-oculus-hit-keep";

/** What the front is told of a site whose pages' messages it may keep (S-1428). */
export interface HitNote {
  readonly organizationId: string;
  readonly siteId: string;
  /** The site counts nobody before they accept. */
  readonly ask: boolean;
  /** The agents that are not visitors (usage-counter.ts), as a pattern PHP reads too. */
  readonly bots: string;
}

/** What the front is told about a page it may save (S-1004). */
export interface PageCopyNote {
  /** How long the copy may be shown, in seconds, however little changes. */
  readonly seconds: number;
  /** What a visit to it counts as in the site's statistics (S-626), as Oculus counts its own. */
  readonly visit?: {
    readonly organizationId: string;
    readonly siteId: string;
    readonly kind: "view" | "page";
    readonly subject: string;
  };
  /** The agents that are not visitors (usage-counter.ts), as a pattern PHP reads too. */
  readonly bots?: string;
  /**
   * The site offers its visitors more than one language (S-1422): which,
   * the one for a browser that asks for none of them, and the one this page
   * was drawn in. index.php works out a visitor's from these as Oculus does
   * (`bestLanguage`) and keeps one copy for each language, never one for each
   * way a browser may ask, which anyone could make up without end.
   */
  readonly languages?: {
    readonly offered: readonly string[];
    readonly fallback: string;
    readonly shown: string;
  };
}

/** Lists and the site's own pages: an hour, as the cards' backstop (S-258). */
export const PAGE_COPY_SECONDS = 60 * 60;
/** A record's page: six hours. Any change made through Oculus takes it away at once. */
export const RECORD_COPY_SECONDS = 6 * 60 * 60;

/** The largest page saved. */
export const MAX_PAGE_COPY_BYTES = 2 * 1024 * 1024;

const UUID4 = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
/** A card's address (a site's own path): `/site/images/<record>/<file>?size=card`. */
const CARD_PATH = new RegExp(`^/site/images/${UUID4}/${UUID4}$`);

/**
 * One of a site's own pictures (S-996), as its pages link it:
 * `/site/media/<id>?v=<version>`. Kept with the cards, so any change takes it
 * away, its removal or replacement among them, and so does an infected scan.
 */
const MEDIA_PATH = new RegExp(`^/site/media/${UUID4}$`);
const MEDIA_QUERY = /^v=[1-9][0-9]{0,8}$/;

/** The lists whose pages may be saved, by their number; every other address only without a query. */
const LIST_COPY = /^\/(?:browse|people|places|books|dictionary)(?:\?page=[1-9][0-9]{0,3})?$/;
/** What Browse can be narrowed by (S-1060), in the order its addresses name them. */
export const BROWSE_FILTERS = ["type", "decade", "subject"] as const;
/**
 * Browse with one filter (S-1060); with two or three Oculus draws it each
 * time, or a robot trying every mix would fill the folder and leave no room
 * for the pages people read. index.php's oculusIsPageUri asks the same.
 */
const FILTERED_COPY =
  /^\/browse\?(?:type|decade|subject)=((?:[A-Za-z0-9_.!~*'()-]|%[0-9A-F]{2}){1,600})(?:&page=(?:[2-9]|[1-9][0-9]{1,3}))?$/;
/** Whether an address's value is spelled as Oculus's own links spell it, so each page has one copy. */
function isOwnSpelling(value: string): boolean {
  try {
    return encodeURIComponent(decodeURIComponent(value)) === value;
  } catch {
    return false;
  }
}
const RECORD_COPY = new RegExp(`^/records/(${UUID4})$`);
/** One spelling of each address (lower case, no closing slash), so nobody can make copies without end. */
const PLAIN_COPY = /^\/(?:[a-z0-9-]{1,80}(?:\/[a-z0-9-]{1,80}){0,7})?$/;
/**
 * Never saved, whatever drew it: an unpublished exhibit's preview link
 * (T-207l), which ends by the clock and is for whoever holds it, and an
 * exhibit's touch screen (T-207q), whose visits aren't counted.
 */
const NEVER_COPY = /^\/preview(?:\/|$)|\/touch(?:\/|$)/;

/**
 * Whether the page at `url` (a site's own address) may be saved (S-1004),
 * and as what. `routed`: one of Oculus's fixed addresses answered (only the
 * lists and a record's page are ever saved); otherwise one of the site's own
 * pages did. The page itself is checked by its caller.
 */
export function pageCopyKind(
  url: string,
  routed: boolean,
):
  | { readonly kind: "list" }
  | { readonly kind: "page" }
  | { readonly kind: "record"; readonly recordId: string }
  | undefined {
  const record = RECORD_COPY.exec(url)?.[1];
  if (record !== undefined) return routed ? { kind: "record", recordId: record } : undefined;
  if (LIST_COPY.test(url)) return { kind: "list" };
  const filter = FILTERED_COPY.exec(url)?.[1];
  if (filter !== undefined) return routed && isOwnSpelling(filter) ? { kind: "list" } : undefined;
  return !routed && PLAIN_COPY.test(url) && !NEVER_COPY.test(url) ? { kind: "page" } : undefined;
}

/**
 * Visitor analytics' own cookies (T-203), with or without a path site's name:
 * the random ID, which no page is drawn by, and the answer to the notice,
 * which index.php keeps a copy of its own for (`oculusPlainVisitor`).
 */
const INSIGHTS_COOKIE =
  /^__Host-oculus_insights(?:-[a-z0-9-]+)?=|^__Host-oculus_insights_choice(?:-[a-z0-9-]+)?=(?:all|essential)$/;

/** The search view last chosen (S-1422): it draws the search page alone, which is never saved. */
const VIEW_COOKIE = /^__Host-oculus_search_view(?:-[a-z0-9-]+)?=(?:browse|research)$/;

/**
 * Whether a request is a visitor like any other: it carries no cookie of
 * Oculus's but the analytics' own and the search view's, whichever it is (a
 * sign-in, an unlock, the edit bar, a closed popup, a chosen language), so
 * its page is everyone's. index.php asks the same before it shows or saves
 * one, and there passes over another site's cookies too, which never reach
 * this one's pages (S-413).
 */
export function isPlainVisitor(cookie: unknown): boolean {
  if (cookie === undefined) return true;
  if (typeof cookie !== "string") return false;
  return cookie
    .split(";")
    .map((one) => one.trim())
    .every((one) => !/oculus_/i.test(one) || INSIGHTS_COOKIE.test(one) || VIEW_COOKIE.test(one));
}

/** A part of a big site's sitemap (S-440c): `/sitemap.xml?part=2`. */
const SITEMAP_PART = /^part=[1-9][0-9]{0,3}$/;

/** The largest card the web server keeps (index.php's limit for any copy). */
export const MAX_CARD_COPY_BYTES = 4 * 1024 * 1024;

/** The cache header for a versioned copy: its address never means other bytes. */
export const VERSIONED_CACHE_CONTROL = "public, max-age=31536000, immutable";

/** Whether `url` asks for a versioned file at the version `body` is: that address never means other bytes. */
export function isAtItsVersion(url: string, body: Uint8Array): boolean {
  const q = url.indexOf("?");
  if (q < 0 || !VERSIONED_STATIC_PATHS.has(url.slice(0, q))) return false;
  return VERSION_QUERY.exec(url.slice(q + 1))?.[1] === assetVersion(body);
}

/**
 * Whether an answer to `url` (a site's own address, after its name was
 * taken off) may be kept by the web server, and how.
 */
export function staticMarkOf(input: {
  readonly method: string;
  readonly url: string;
  readonly status: number;
  readonly headers: Readonly<Record<string, string | readonly string[]>>;
  readonly body: Uint8Array;
}): StaticMark | undefined {
  if (input.method !== "GET" || input.status !== 200 || input.body.length === 0) return undefined;
  for (const name of Object.keys(input.headers)) {
    if (name.toLowerCase() === "set-cookie") return undefined;
  }
  const q = input.url.indexOf("?");
  const path = q < 0 ? input.url : input.url.slice(0, q);
  const query = q < 0 ? "" : input.url.slice(q + 1);
  if (path.includes("#") || query.includes("#")) return undefined;
  if (VERSIONED_STATIC_PATHS.has(path)) {
    if (!isAtItsVersion(input.url, input.body)) return undefined;
    if (path !== SITE_STYLE_PATH) return "versioned";
    return Object.entries(input.headers).some(
      ([name, value]) => name.toLowerCase() === CARD_COPY_HEADER && value === "1",
    )
      ? "style"
      : undefined;
  }
  if (query === "" && FIXED_STATIC_PATH.test(path)) return "fixed";
  if (
    query === "size=card" &&
    CARD_PATH.test(path) &&
    input.body.length <= MAX_CARD_COPY_BYTES &&
    Object.entries(input.headers).some(
      ([name, value]) => name.toLowerCase() === CARD_COPY_HEADER && value === "1",
    )
  ) {
    return "card";
  }
  if (
    MEDIA_QUERY.test(query) &&
    MEDIA_PATH.test(path) &&
    Object.entries(input.headers).some(
      ([name, value]) => name.toLowerCase() === CARD_COPY_HEADER && value === "1",
    )
  ) {
    return "media";
  }
  // A public site's sitemap (S-440b; its XML one too, S-440d, and each part
  // of a big one, S-440c): kept with the
  // cards, so any change takes it away with them, and the cron run's
  // backstop within the hour.
  if (
    (query === ""
      ? path === "/sitemap.txt" || path === "/sitemap.xml"
      : path === "/sitemap.xml" && SITEMAP_PART.test(query)) &&
    input.body.length <= MAX_CARD_COPY_BYTES &&
    Object.entries(input.headers).some(
      ([name, value]) => name.toLowerCase() === CARD_COPY_HEADER && value === "1",
    )
  ) {
    return "sitemap";
  }
  // A whole page (S-1004): only one the public pages said may be saved.
  if (
    input.body.length <= MAX_PAGE_COPY_BYTES &&
    Object.keys(input.headers).some((name) => name.toLowerCase() === PAGE_COPY_HEADER) &&
    Object.entries(input.headers).some(
      ([name, value]) =>
        name.toLowerCase() === "content-type" &&
        typeof value === "string" &&
        value.toLowerCase().startsWith("text/html"),
    )
  ) {
    return "page";
  }
  return undefined;
}

/**
 * The web folder whose card copies Oculus can take away itself (S-258):
 * `OCULUS_WEB_DIR`, when this process reaches it (the always-running app
 * may run elsewhere: then no card is marked). Off with
 * `OCULUS_CARD_COPIES=off` or `OCULUS_STATIC_CACHE=off`.
 */
export function cardCopiesDir(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  if ((env.OCULUS_CARD_COPIES ?? "on").trim() === "off") return undefined;
  if ((env.OCULUS_STATIC_CACHE ?? "on").trim() === "off") return undefined;
  const web = env.OCULUS_WEB_DIR?.trim() ?? "";
  if (web === "" || !web.startsWith("/")) return undefined;
  try {
    return statSync(web).isDirectory() ? web : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Takes every site's card copies away at once (S-258), as index.php does
 * around any change: first a new generation in `oculus-cache/.cards-gen` (a
 * copy being written checks it again after putting its file in place, and
 * deletes the file if it changed), then each `oculus-cache/<name>/card`
 * folder renamed away in one step (the web server stops finding its files
 * at once; index.php deletes `.old-*` folders later). Never follows a link.
 * Best effort; returns how many folders were taken away.
 */
export function clearCardCopies(webDir: string): number {
  const root = join(webDir, "oculus-cache");
  try {
    if (!lstatSync(root).isDirectory()) return 0;
  } catch {
    return 0;
  }
  newGeneration(root);
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return 0;
  }
  let cleared = 0;
  for (const name of names) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) continue;
    const site = join(root, name);
    const card = join(site, "card");
    try {
      if (lstatSync(site).isSymbolicLink()) continue;
      const info = lstatSync(card);
      if (info.isSymbolicLink() || !info.isDirectory()) continue;
      renameSync(card, join(root, `.old-${randomBytes(8).toString("hex")}`));
      cleared++;
      // Deleted later (index.php after its answer, or the cron run), never
      // in a request: the rename is what makes the copies go at once.
    } catch {
      // None there, or gone already.
    }
  }
  return cleared;
}

/**
 * A new generation, whole or not at all: index.php shows a saved page only
 * under the one it was made in. Where it can't be written (a full disk), the
 * old one goes instead, and the copies are taken away all the same.
 */
function newGeneration(root: string): void {
  const gen = join(root, ".cards-gen");
  const made = `${gen}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    writeFileSync(made, randomBytes(8).toString("hex"), { flag: "wx" });
    renameSync(made, gen);
  } catch {
    for (const path of [made, gen]) {
      try {
        unlinkSync(path);
      } catch {
        // Not there, or nothing more to do.
      }
    }
  }
}

/** `clearCardCopies` where Oculus reaches the web folder (S-258): for commands run on the server. */
export function clearCardCopiesFromEnv(env: Readonly<Record<string, string | undefined>>): void {
  const web = cardCopiesDir(env);
  if (web !== undefined) clearCardCopies(web);
}

/**
 * A request that can change no public page, so it takes no copy away
 * (S-1004): visitor analytics' own messages (T-203), sent as each page is
 * left; anything but a change's four methods, such as a browser's or a
 * robot's OPTIONS (S-1424); and one to an address no change is ever sent to,
 * as robots try all day (`/wp-login.php`, `/`, `/archives/login`): every
 * change Oculus takes is under `/api/`, `/site/`, `/deed-of-gift/` or
 * `/shared-report/`, after a path site's name or not, which
 * stray-requests.test.ts asks of every route.
 * index.php's oculusIsStray asks the same.
 */
export function isStrayRequest(url: string, method = "POST"): boolean {
  if (!/^(?:POST|PUT|PATCH|DELETE)$/.test(method)) return true;
  if (/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)?site\/insights\/(?:hit|choice)$/.test(url)) return true;
  // Never one spelled with a %, which a route may read as another address.
  if (!/^\/[^?#%;]{0,300}(?:[?#]|$)/.test(url)) return false;
  return !/^\/(?:[^/?#]+\/)?(?:api|site|deed-of-gift|shared-report)(?:[/?#]|$)/i.test(url);
}

/** The mark that turns saved pages off (System settings › Health, S-1004). */
const pagesOff = (web: string): string => join(web, "oculus-cache", ".pages-off");

/** The front's saved pages as System settings › Health shows them (S-1004). */
export interface SavedPagesState {
  /** Off on the server itself (`OCULUS_PAGE_COPIES=off`), whatever is chosen here. */
  readonly serverOff: boolean;
  readonly on: boolean;
  /** How many are saved now, over every site. */
  readonly pages: number;
}

/** Undefined where no front saves pages (a server on a port, or a folder Oculus can't reach). */
export function savedPagesState(
  env: Readonly<Record<string, string | undefined>>,
): SavedPagesState | undefined {
  const web = cardCopiesDir(env);
  if (web === undefined) return undefined;
  const root = join(web, "oculus-cache");
  let pages = 0;
  try {
    for (const name of readdirSync(root)) {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) continue;
      try {
        pages += readdirSync(join(root, name, "card", "page")).filter((f) =>
          /^\.ht[0-9a-f]{64}\.json$/.test(f),
        ).length;
      } catch {
        // None saved for this site.
      }
    }
  } catch {
    // Nothing kept yet.
  }
  let off = false;
  try {
    off = lstatSync(pagesOff(web)).isFile();
  } catch {
    // Not turned off.
  }
  return { serverOff: (env.OCULUS_PAGE_COPIES ?? "on").trim() === "off", on: !off, pages };
}

/** Turns saved pages on or off, and takes every one away; false when it can't be written. */
export function setSavedPages(
  env: Readonly<Record<string, string | undefined>>,
  on: boolean,
): boolean {
  const web = cardCopiesDir(env);
  if (web === undefined) return false;
  try {
    mkdirSync(join(web, "oculus-cache"), { recursive: true, mode: 0o755 });
    if (on) rmSync(pagesOff(web), { force: true });
    else writeFileSync(pagesOff(web), "");
  } catch {
    return false;
  }
  clearCardCopies(web);
  return true;
}

/** A card copy older than this is deleted by the cron run (S-258's backstop). */
export const CARD_COPY_MAX_AGE_MS = 60 * 60 * 1000;

/**
 * The cron run's backstop (S-258): deletes card copies older than
 * `maxAgeMs` (a change made some way Oculus didn't see still ends within
 * the hour), the sitemaps kept with them (S-440b, S-440d) too, and folders renamed
 * away by a clear. Only plain files and
 * folders under `oculus-cache/<name>/card/<record>/`; never follows a link.
 * Returns how many copies it deleted.
 */
export function removeOldCardCopies(
  webDir: string,
  maxAgeMs: number = CARD_COPY_MAX_AGE_MS,
  now: number = Date.now(),
): number {
  const root = join(webDir, "oculus-cache");
  let removed = 0;
  const list = (dir: string): string[] => {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  };
  const realDir = (path: string): boolean => {
    try {
      const info = lstatSync(path);
      return info.isDirectory() && !info.isSymbolicLink();
    } catch {
      return false;
    }
  };
  if (!realDir(root)) return 0;
  for (const name of list(root)) {
    if (/^\.old-[0-9a-f]{16}$/.test(name)) {
      try {
        rmSync(join(root, name), { recursive: true, force: true });
      } catch {
        // index.php deletes these too; what it hasn't by the next run goes
        // then. A failure here stopped every job after it (S-1558).
      }
      continue;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || !realDir(join(root, name))) continue;
    const card = join(root, name, "card");
    if (!realDir(card)) continue;
    // The sitemap kept with the cards (S-440b): a record published since
    // reaches it within the hour, even with no other change.
    for (const kept of list(card)) {
      if (!/^sitemap(?:\.txt|(?:-[1-9][0-9]{0,3})?\.xml)$/.test(kept)) continue;
      const sitemap = join(card, kept);
      try {
        const info = lstatSync(sitemap);
        if (info.isFile() && now - info.mtimeMs > maxAgeMs) {
          unlinkSync(sitemap);
          removed++;
        }
      } catch {
        // None kept.
      }
    }
    for (const record of list(card)) {
      const folder = join(card, record);
      if (!realDir(folder)) continue;
      for (const file of list(folder)) {
        const path = join(folder, file);
        try {
          const info = lstatSync(path);
          if (
            info.isFile() &&
            now - info.mtimeMs >
              (record === "page" || record === "media" || record === "style"
                ? Math.max(maxAgeMs, RECORD_COPY_SECONDS * 1000)
                : maxAgeMs)
          ) {
            unlinkSync(path);
            removed++;
          }
        } catch {
          // Gone already.
        }
      }
    }
  }
  return removed;
}

/**
 * The header the front sets on every answer for a path site's address
 * (S-233, D-310): `<name> <owner>`, the site's path name and a stamp of
 * which site holds it now. index.php keeps copies only for the name an
 * answer gives (not the settings file's list, so names kept in Oculus,
 * D-289, get copies too), and clears a name's copies when an answer names
 * another owner for it, or none. It never reaches the browser.
 */
export const PATH_SITE_HEADER = "x-oculus-path-site";

/** Which site holds a path name: 16 hex digits of the SHA-256 of its ID. */
export function pathSiteOwner(siteId: string): string {
  return createHash("sha256").update(`oculus-path-site:${siteId}`).digest("hex").slice(0, 16);
}

/** The value of `PATH_SITE_HEADER` for a site at a path. */
export function pathSiteMark(site: { readonly name: string; readonly siteId: string }): string {
  return `${site.name} ${pathSiteOwner(site.siteId)}`;
}
