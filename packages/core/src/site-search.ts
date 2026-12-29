/**
 * A site's search and sharing settings (T-088c1, D-169): whether search
 * engines are asked not to index the site, and the description its pages
 * give when they are shared or listed by a search engine. Pure: the service
 * stores it (migration 0234) and the public host reads it (T-088c2:
 * `robots.txt`, the robots and description tags, Open Graph).
 *
 * The document is `{ indexing: "allow" | "ask_not", description }`, with
 * optional keys below (the websites that may embed the site, T-167, D-493).
 *
 * - **Asking, not hiding.** `ask_not` asks well-behaved search engines not
 *   to index the site (`robots.txt` and a `noindex` tag); it doesn't hide
 *   anything from anyone who has the address. A site that must not be seen
 *   uses its public access setting (T-080f, D-152).
 * - **One line of plain text.** The description is at most
 *   `MAX_SITE_DESCRIPTION` characters (search engines show about 155;
 *   Open Graph readers more), trimmed, with no line breaks or control
 *   characters; empty means "none" (the public host then gives no
 *   description tag). It is never markup: the public host escapes it.
 * - **Strict.** Both keys are required; anything else is refused.
 */
import { isArtifactIconId } from "./artifact-icons.js";
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { isRecordId } from "./record-id.js";

/** The longest description a site may give. */
export const MAX_SITE_DESCRIPTION = 300;

export const SITE_INDEXING = ["allow", "ask_not"] as const;
export type SiteIndexing = (typeof SITE_INDEXING)[number];

export interface SiteSearchSettings {
  readonly indexing: SiteIndexing;
  /** Plain text, one line, trimmed; "" for none. */
  readonly description: string;
  /**
   * The artifact icon the site shows for each browse category (T-124i): a
   * record type's key to an icon's ID. Absent or without a category, the
   * name-based guess stays the icon.
   */
  readonly categoryIcons?: Readonly<Record<string, string>>;
  /**
   * Whether a published object's public page lists the exhibitions it was
   * in (S-274): their titles and dates only. Left out, it doesn't.
   */
  readonly exhibitionHistory?: true;
  /** The picture people see when they share a page with none of its own (S-2860): one of the site's images. */
  readonly shareImage?: string;
  /**
   * The site's own icon (S-161, D-499): the ID of one of the site's media
   * (a square PNG, JPEG or WebP). Absent: the Oculus icon.
   */
  readonly favicon?: string;
  /**
   * The other websites allowed to show this site's embed pages in a frame
   * (T-167, D-493): https origins, lower case, no path, at most
   * `MAX_EMBED_ORIGINS`, each once. Absent or empty: embedding is off and
   * the embed pages answer 404.
   */
  readonly embedOrigins?: readonly string[];
}

/** The most websites one site may let embed it (T-167). */
export const MAX_EMBED_ORIGINS = 20;

const EMBED_ORIGIN =
  /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?$/;

/**
 * The origin a website's address gives (T-167, D-493), as an embed origin:
 * `https://host[:port]`, lower case, no path, a dotted host name (no IP
 * literals' brackets, no user name); `undefined` for anything else. A
 * trailing `/` is dropped, so "https://example.org/" is accepted.
 */
export function embedOriginOf(text: unknown): string | undefined {
  if (typeof text !== "string") return undefined;
  const given = text.trim().toLowerCase().replace(/\/$/, "");
  if (!EMBED_ORIGIN.test(given)) return undefined;
  const port = /:([0-9]{1,5})$/.exec(given)?.[1];
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65_535)) return undefined;
  // The default port is never written, so one website is one origin.
  return given.endsWith(":443") ? given.slice(0, -4) : given;
}

/** The smallest and largest side, and the heaviest file, of a site's own icon (S-161). */
export const FAVICON_MIN_SIDE = 32;
export const FAVICON_MAX_SIDE = 512;
export const FAVICON_MAX_BYTES = 256 * 1024;

/**
 * Whether an image can be the site's icon: square, 32 to 512 pixels a
 * side and at most 256 KiB, so every page's head names something a browser
 * takes at once (a page of the site loads it on every visit).
 */
export function faviconProblem(image: {
  readonly width: number;
  readonly height: number;
  readonly size: number;
}): string | undefined {
  if (image.width !== image.height) {
    return `An icon is a square image; this one is ${String(image.width)} by ${String(image.height)} pixels.`;
  }
  if (image.width < FAVICON_MIN_SIDE || image.width > FAVICON_MAX_SIDE) {
    return `An icon is ${String(FAVICON_MIN_SIDE)} to ${String(FAVICON_MAX_SIDE)} pixels on a side; this one is ${String(image.width)}.`;
  }
  if (image.size > FAVICON_MAX_BYTES) {
    return `An icon is at most ${String(FAVICON_MAX_BYTES / 1024)} KB; this one is bigger.`;
  }
  return undefined;
}

/** The most categories a site may give an icon. */
export const MAX_CATEGORY_ICONS = 100;
const CATEGORY_KEY = /^[a-z][a-z0-9_-]{0,63}$/;

/** What a site has before it saves any: indexed, no description. */
export const DEFAULT_SITE_SEARCH: SiteSearchSettings = Object.freeze({
  indexing: "allow",
  description: "",
});

/** C0 and C1 controls, line and paragraph separators, and other characters a line of text never needs. */
// eslint-disable-next-line no-control-regex
const NOT_TEXT = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufeff\ufff9-\ufffb]/;
/** Half of a surrogate pair on its own (not text in any encoding). */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** How many characters (code points) a text holds. */
function codePoints(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    // The first half of a pair counts; the second doesn't.
    if (unit < 0xdc00 || unit > 0xdfff) n++;
  }
  return n;
}

/**
 * Checks a site's search and sharing settings (untrusted) and returns a
 * frozen copy with the description trimmed, or every problem. Never throws.
 */
export function validateSiteSearchSettings(input: unknown): Validated<SiteSearchSettings> {
  if (!isPlainObject(input)) {
    return {
      ok: false,
      issues: [
        issue([], "not_an_object", "A site's search settings are { indexing, description }."),
      ],
    };
  }
  const issues: Issue[] = [];
  for (const key of Object.keys(input)) {
    if (
      key !== "indexing" &&
      key !== "description" &&
      key !== "categoryIcons" &&
      key !== "favicon" &&
      key !== "exhibitionHistory" &&
      key !== "embedOrigins" &&
      key !== "shareImage"
    ) {
      issues.push(issue([key], "unknown_key", `"${key}" isn't part of a site's search settings.`));
    }
  }
  const indexing = input.indexing;
  if (typeof indexing !== "string" || !(SITE_INDEXING as readonly string[]).includes(indexing)) {
    issues.push(
      issue(
        ["indexing"],
        "invalid_indexing",
        'Search engines are either allowed ("allow") or asked not to index the site ("ask_not").',
      ),
    );
  }
  const given = input.description;
  let description = "";
  if (typeof given !== "string") {
    issues.push(issue(["description"], "not_text", "The description is text (empty for none)."));
  } else {
    description = given.trim();
    if (NOT_TEXT.test(description) || LONE_SURROGATE.test(description)) {
      issues.push(
        issue(
          ["description"],
          "not_one_line",
          "The description is one line of plain text, with no line breaks.",
        ),
      );
    } else if (codePoints(description) > MAX_SITE_DESCRIPTION) {
      issues.push(
        issue(
          ["description"],
          "too_long",
          `The description is at most ${String(MAX_SITE_DESCRIPTION)} characters.`,
        ),
      );
    }
  }
  const icons: Record<string, string> = {};
  const givenIcons = input.categoryIcons;
  if (givenIcons !== undefined) {
    if (!isPlainObject(givenIcons) || Object.keys(givenIcons).length > MAX_CATEGORY_ICONS) {
      issues.push(
        issue(
          ["categoryIcons"],
          "invalid_category_icons",
          `Category icons are record type keys with an icon each, at most ${String(MAX_CATEGORY_ICONS)}.`,
        ),
      );
    } else {
      for (const [key, id] of Object.entries(givenIcons)) {
        if (!CATEGORY_KEY.test(key)) {
          issues.push(
            issue(["categoryIcons", key], "invalid_category", "That isn't a record type's key."),
          );
        } else if (typeof id !== "string" || !isArtifactIconId(id)) {
          issues.push(
            issue(["categoryIcons", key], "unknown_icon", "That isn't one of the artifact icons."),
          );
        } else {
          icons[key] = id;
        }
      }
    }
  }
  const favicon = input.favicon;
  if (favicon !== undefined && (typeof favicon !== "string" || !isRecordId(favicon))) {
    issues.push(
      issue(["favicon"], "invalid_favicon", "The icon is one of the site's images (its ID)."),
    );
  }
  const shareImage = input.shareImage;
  if (shareImage !== undefined && !isRecordId(shareImage)) {
    issues.push(
      issue(
        ["shareImage"],
        "invalid_share_image",
        "The picture people see is one of the site's own (its ID).",
      ),
    );
  }
  const history = input.exhibitionHistory;
  if (history !== undefined && typeof history !== "boolean") {
    issues.push(
      issue(["exhibitionHistory"], "not_a_choice", "Showing exhibition history is true or false."),
    );
  }
  const origins: string[] = [];
  const givenOrigins = input.embedOrigins;
  if (givenOrigins !== undefined) {
    if (!Array.isArray(givenOrigins) || givenOrigins.length > MAX_EMBED_ORIGINS) {
      issues.push(
        issue(
          ["embedOrigins"],
          "invalid_embed_origins",
          `The websites that may embed the site are a list of at most ${String(MAX_EMBED_ORIGINS)} addresses.`,
        ),
      );
    } else {
      for (const [i, text] of (givenOrigins as unknown[]).entries()) {
        const origin = embedOriginOf(text);
        if (origin === undefined) {
          issues.push(
            issue(
              ["embedOrigins", i],
              "invalid_embed_origin",
              "A website that may embed the site is an https address with no path, such as https://example.org.",
            ),
          );
        } else if (!origins.includes(origin)) {
          origins.push(origin);
        }
      }
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      indexing: indexing as SiteIndexing,
      description,
      ...(typeof favicon === "string" ? { favicon } : {}),
      ...(isRecordId(shareImage) ? { shareImage } : {}),
      ...(Object.keys(icons).length === 0 ? {} : { categoryIcons: Object.freeze(icons) }),
      ...(history === true ? { exhibitionHistory: true as const } : {}),
      ...(origins.length === 0 ? {} : { embedOrigins: Object.freeze(origins.sort()) }),
    }),
  };
}
