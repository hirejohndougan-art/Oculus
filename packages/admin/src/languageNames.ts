/**
 * Languages by name, in the admin's own language: the site's language
 * settings (T-139a4b) and fields that hold a value per language (S-468).
 */

/** A language's name in the admin's own language ("Spanish"), else its code. */
export function languageName(code: string): string {
  try {
    const shown = typeof document === "undefined" ? "en" : document.documentElement.lang || "en";
    return new Intl.DisplayNames([shown], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** The languages a field may be offered in, by tag; a template may name any other through the API. */
const OFFERED =
  "ar bg ca cs cy da de el en es et eu fa fi fr ga gl gu haw he hi hr ht hu hy id is it ja ko la lt lv mi mk ml mr ms nl no nv pa pl pt pt-br ro ru sk sl sm sq sr sv sw ta te th tl tr uk ur vi yi zh zu".split(
    " ",
  );

/** Every offered language with its name, by name; `also` is one a template already names. */
export function languageChoices(also = ""): readonly { id: string; label: string }[] {
  const tags = also === "" || OFFERED.includes(also) ? OFFERED : [...OFFERED, also];
  return tags
    .map((id) => ({ id, label: languageName(id) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** What a translated field translates, when it isn't a field: core's `RECORD_TITLE`. */
export const RECORD_TITLE = "@title";

/**
 * The fields with each translation right after what it translates, the
 * title's own first (S-468): a person types one under the other.
 */
export function withTranslations<
  F extends { readonly key: string; readonly translationOf?: { readonly field: string } },
>(fields: readonly F[]): readonly F[] {
  if (!fields.some((f) => f.translationOf !== undefined)) return fields;
  const keys = new Set(fields.map((f) => f.key));
  const of = (key: string) => fields.filter((f) => f.translationOf?.field === key);
  return [
    ...of(RECORD_TITLE),
    ...fields.flatMap((f) => {
      const original = f.translationOf?.field;
      if (original === undefined) return [f, ...of(f.key)];
      // Its original isn't on this form: it stays where the template has it.
      return original === RECORD_TITLE || keys.has(original) ? [] : [f];
    }),
  ];
}
