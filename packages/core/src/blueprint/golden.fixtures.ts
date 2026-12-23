/**
 * For comparing Oculus's page drawing with Blueprint's own (T-199e): both
 * sides' answers in one form, whatever the order of classes and attributes.
 * Used by golden.test.ts and tools/blueprint-export/golden.mjs.
 */

/** Blueprint's widths on WordPress, as Oculus's (D-247). */
const QUERIES: readonly (readonly [string, string])[] = [
  ["(min-width: 768px) and (max-width: 1024px)", "(min-width:48rem) and (max-width:63.99rem)"],
  ["(min-width: 768px)", "(min-width:48rem)"],
  ["(max-width: 1024px)", "(max-width:63.99rem)"],
  ["(max-width: 767px)", "(max-width:47.99rem)"],
];

/** Drawn in a form of Oculus's own, as Blueprint's needs a script: only their styles are compared. */
export const OWN_FORMS: readonly string[] = ["tabs", "tooltip", "progress-tracker"];

/** A stylesheet as `query|selector{…}` lines, in order. A mask is a file here and written into the CSS there. */
export function cssRules(css: string): string[] {
  const out: string[] = [];
  let query = "";
  for (const part of css.match(/@media[^{]+\{|[^{}]+\{[^}]*\}|\}/g) ?? []) {
    if (part.startsWith("@media")) {
      const own = part.slice(7, -1).trim();
      query = QUERIES.find(([theirs]) => theirs === own)?.[1] ?? own;
    } else if (part === "}") query = "";
    // A call to action's picture is in the page's stylesheet here, in the markup there.
    else if (!part.includes(".bpb-cta__bg{background-image: url("))
      out.push(
        `${query}|${part
          .replace(/\[aria-selected="true"\]/g, ":has(:checked)")
          .replace(/\[aria-expanded="true"\]/g, ":popover-open")
          .replace(/url\("(data:image|\/mask-)[^"]*"\)/g, "url(mask)")}`,
      );
  }
  return out;
}

/** Markup with each tag's attributes and classes in alphabetical order, less what only one side writes. */
export function tidyHtml(html: string): string {
  return (
    html
      .replace(/<br ?\/?>\n?/g, "<br>")
      // Facts for search engines, in a script: the public pages run none.
      .replace(/<script type="application\/ld\+json">.*?<\/script>/gs, "")
      // A rating's share of its stars is a class here: the public pages take no inline style.
      .replace(
        / (?:style="(?:width: |--bpb-fill:)[\d.]+%"|bpb-stars__row--w\d+|bpb-rating__icon--f\d+|style="background-image: url\([^)]*\);"|bpb-dheading--animate)/g,
        "",
      )
      // Said by a word of the site's own, which the tests leave empty.
      .replace(/ \(opens in a new tab\)"/g, '"')
      // Shares of a whole and a table's columns are classes here too.
      .replace(/ style="(?:width:[\d.]+%|--bpb-review-p: [\d.]+;|--bpb-cmp-cols: \d+;)"/g, "")
      .replace(/ (?:bpb-p--\d+|bpb-cmp--cols-\d+)/g, "")
      // What tells Blueprint's scripts how to move, close or count; here nothing does.
      .replace(
        / (?:data-(?:label|weekday|offset|tz|badge-pos|days|dtable|to|from|decimals|duration|animate|stagger|thousands|point|single)="[^"]*"|aria-live="off"|bpb-alert--dismissible|bpb-ring--animate)/g,
        "",
      )
      .replace(/ style="(?:--bpb-progress: [\d.]+%|--bpb-ring-pct: [\d.]+;)"/g, "")
      .replace(/<button type="button" class="bpb-alert__dismiss".*?<\/button>/gs, "")
      .replace(/ href="[^"]*" rel="home"/g, ' rel="home"')
      .replace(/(\d+ (?:hr|min))s\b/g, "$1")
      .replace(/="Open link"/g, '="Link"')
      // Oculus calls it by its own name everywhere.
      .replace(/="RSS feed"/g, '="RSS"')
      .replace(/&#039;/g, "&#39;")
      .replace(/&amp;/g, "&")
      .replace(
        /<([a-z0-9]+)((?:\s+[a-zA-Z:-]+(?:="[^"]*")?)+)\s*(\/?)>/g,
        (_all, tag: string, list: string, end: string) => {
          const attributes = [...list.matchAll(/\s+([a-zA-Z:-]+)(?:="([^"]*)")?/g)]
            .filter(([, name = ""]) => !/^data-(id|type|widget|inner)$/.test(name))
            .map(([, name = "", value]) =>
              value === undefined
                ? name
                : `${name}="${name === "class" ? value.split(/\s+/).sort().join(" ") : value}"`,
            )
            .sort();
          return `<${[tag, ...attributes].join(" ")}${end}>`;
        },
      )
      .replace(/>\s+</g, "><")
      .trim()
  );
}
