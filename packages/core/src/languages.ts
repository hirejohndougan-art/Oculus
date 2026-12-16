/**
 * Which language to show (roadmap T-139a, D-387). Staff choose theirs in
 * the admin (kept with their account); a public site's visitor gets the one
 * they chose with the site's switcher (a `lang` link or a small functional
 * cookie, as T-088g2 allows), else their browser's first language the site
 * offers (`Accept-Language`), else the site's own. Only languages Oculus
 * has a catalog for, and that the site offers, are ever chosen.
 *
 * Right-to-left: a page in a right-to-left language says so with
 * `dir="rtl"`, and the layouts use logical CSS properties (start and end,
 * not left and right) so they mirror without their own style sheets.
 */

/** A language tag as Oculus keeps it: lowercase, a primary subtag and an optional region. */
const TAG = /^[a-z]{2,3}(-[a-z0-9]{2,8}){0,2}$/;

/** The languages Oculus has a catalog for. English is complete; others are added by T-139b to T-139d. */
export const CATALOG_LANGUAGES: readonly string[] = Object.freeze(["en"]);

/** Languages written right to left, by primary subtag. */
const RIGHT_TO_LEFT: ReadonlySet<string> = new Set([
  "ar",
  "arc",
  "ckb",
  "dv",
  "fa",
  "he",
  "khw",
  "ks",
  "ps",
  "sd",
  "syr",
  "ug",
  "ur",
  "yi",
]);

/** Scripts written right to left, as a tag's script subtag names them (`az-arab`). */
const RIGHT_TO_LEFT_SCRIPTS: ReadonlySet<string> = new Set([
  "arab",
  "hebr",
  "syrc",
  "thaa",
  "nkoo",
]);

/** A tag tidied to Oculus's form (`es-MX` → `es-mx`), or undefined when it isn't one. */
export function languageTag(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 20) return undefined;
  const tag = value.trim().toLowerCase().replace(/_/g, "-");
  return TAG.test(tag) ? tag : undefined;
}

/** Whether a language is written right to left. */
export function isRightToLeft(language: string): boolean {
  const [primary = "", ...rest] = language.toLowerCase().split("-");
  const script = rest.find((s) => s.length === 4);
  if (script !== undefined) return RIGHT_TO_LEFT_SCRIPTS.has(script);
  return RIGHT_TO_LEFT.has(primary);
}

/** The page direction for a language: `rtl` or `ltr`. */
export function directionOf(language: string): "rtl" | "ltr" {
  return isRightToLeft(language) ? "rtl" : "ltr";
}

/**
 * The languages an `Accept-Language` header asks for, best first (by
 * `q`, then order). Malformed entries are skipped; at most 20 are read.
 */
export function acceptedLanguages(header: unknown): readonly string[] {
  if (typeof header !== "string" || header.length > 1_000) return [];
  const asked: { tag: string; q: number; n: number }[] = [];
  header
    .split(",")
    .slice(0, 20)
    .forEach((entry, n) => {
      const [range, ...params] = entry.split(";");
      const tag = languageTag(range);
      if (tag === undefined) return;
      let q = 1;
      for (const p of params) {
        if (!/^\s*q\s*=/i.test(p)) continue;
        const m = /^\s*q\s*=\s*(0(\.\d{0,3})?|1(\.0{0,3})?)\s*$/i.exec(p);
        // A weight that isn't one leaves the entry out.
        q = m === null ? 0 : Number(m[1]);
      }
      if (q > 0) asked.push({ tag, q, n });
    });
  asked.sort((a, b) => b.q - a.q || a.n - b.n);
  return asked.map((a) => a.tag);
}

/**
 * The best of `offered` for someone asking for `asked` (best first): an
 * exact match, else the same primary language (`es-mx` asked, `es`
 * offered, or the reverse), else undefined.
 */
export function bestLanguage(
  asked: readonly string[],
  offered: readonly string[],
): string | undefined {
  for (const want of asked) {
    if (offered.includes(want)) return want;
    const primary = want.split("-")[0] ?? "";
    const near = offered.find((o) => o === primary || o.split("-")[0] === primary);
    if (near !== undefined) return near;
  }
  return undefined;
}

/**
 * The language for a public page: the visitor's own choice (`chosen`, from
 * the switcher's link or cookie) when the site offers it, else their
 * browser's best the site offers, else the site's default. `offered` is the
 * site's languages; only those in `available` (the reviewed catalogs,
 * `CATALOG_LANGUAGES`, unless a caller names others) are ever chosen.
 */
export function visitorLanguage(options: {
  readonly chosen?: unknown;
  readonly acceptLanguage?: unknown;
  readonly offered: readonly string[];
  readonly siteDefault: string;
  readonly available?: readonly string[];
}): string {
  const available = options.available ?? CATALOG_LANGUAGES;
  const offered = options.offered.filter((l) => available.includes(l));
  const fallback = offered.includes(options.siteDefault)
    ? options.siteDefault
    : (offered[0] ?? "en");
  const chosen = languageTag(options.chosen);
  if (chosen !== undefined) {
    const own = bestLanguage([chosen], offered);
    if (own !== undefined) return own;
  }
  return bestLanguage(acceptedLanguages(options.acceptLanguage), offered) ?? fallback;
}
