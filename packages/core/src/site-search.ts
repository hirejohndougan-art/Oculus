/**
 * A site's search and sharing settings (T-088c1, D-169): whether search
 * engines are asked not to index the site, and the description its pages
 * give when they are shared or listed by a search engine. Pure: the service
 * stores it (migration 0106) and the public host reads it (T-088c2:
 * `robots.txt`, the robots and description tags, Open Graph).
 *
 * The document is `{ indexing: "allow" | "ask_not", description }`.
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
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";

/** The longest description a site may give. */
export const MAX_SITE_DESCRIPTION = 300;

export const SITE_INDEXING = ["allow", "ask_not"] as const;
export type SiteIndexing = (typeof SITE_INDEXING)[number];

export interface SiteSearchSettings {
  readonly indexing: SiteIndexing;
  /** Plain text, one line, trimmed; "" for none. */
  readonly description: string;
}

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
    if (key !== "indexing" && key !== "description") {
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
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({ indexing: indexing as SiteIndexing, description }),
  };
}
