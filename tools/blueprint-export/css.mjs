/**
 * Writes packages/core/src/blueprint/base-css.ts: Blueprint's public
 * stylesheet for the widgets Oculus offers (T-199c, D-634), with Oculus's
 * widths and theme colours, and its patterns as files. A rule for a class
 * Oculus never draws is left out.
 *
 *   node tools/blueprint-export/css.mjs ../blueprint
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { stillSelector } from "../../packages/core/src/blueprint/golden.fixtures.ts";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(process.argv[2] ?? "", "src/css/frontend");
const target = join(here, "../../packages/core/src/blueprint");
const FILES = [
  "base",
  "widgets/basic",
  "widgets/button-group",
  "widgets/icon-list",
  "widgets/search-form",
  "widgets/text-editor",
  "widgets/divider",
  "widgets/icon-box",
  "widgets/image-box",
  "widgets/blockquote",
  "widgets/testimonial",
  "widgets/team-member",
  "widgets/process-steps",
  "widgets/price-list",
  "widgets/dual-heading",
  "widgets/rating",
  "widgets/social-icons",
  "widgets/price-table",
  "widgets/call-to-action",
  "widgets/hover-card",
  "widgets/review-box",
  "widgets/comparison-table",
  "widgets/how-to",
  "widgets/copyright",
  "widgets/image-swap",
  "widgets/accordion",
  "widgets/toggle",
  "widgets/alert",
  "widgets/progress-bar",
  "widgets/progress-ring",
  "widgets/counter",
  "widgets/stats-grid",
  "widgets/tabs",
  "widgets/flip-box",
  "widgets/tooltip",
  "widgets/business-hours",
  "widgets/data-table",
  "widgets/progress-tracker",
  "widgets/notification-bar",
  "widgets/timeline",
  "widgets/content-toggle",
  "widgets/content-reveal",
  "widgets/image-accordion",
  "widgets/before-after",
  "widgets/hotspot",
  "widgets/gallery",
  "widgets/carousel",
  "widgets/image-carousel",
  "widgets/testimonial-carousel",
  "widgets/logo-carousel",
  "widgets/slides",
  "widgets/table-of-contents",
  "widgets/share-buttons",
  "widgets/device-mockup",
  "widgets/scrolling-image",
  "widgets/site-title",
  "widgets/breadcrumbs",
  "widgets/sitemap",
  "widgets/chart",
  "widgets/text-path",
  "widgets/back-to-top",
];

/** The classes the drawing files can write: whole, or the start of a family. */
const drawn = [
  "draw.ts",
  "draw-parts.ts",
  "draw-content.ts",
  "draw-promotion.ts",
  "draw-tables.ts",
  "draw-still.ts",
  "draw-pressed.ts",
  "draw-chosen.ts",
  "draw-scroll.ts",
  "draw-shown.ts",
  "draw-site.ts",
  "draw-chart.ts",
  "draw-paths.ts",
]
  .map((f) => readFileSync(join(target, f), "utf8"))
  .join("\n");
const whole = new Set(drawn.match(/bpb-[a-zA-Z0-9_-]+/g));
const families = [...whole].filter((c) => c.endsWith("-"));
const HOVERS = ["grow", "shrink", "float", "sink"];
const NEVER =
  /^(bpb-canvas|bpb-is-canvas|bpb-con--video|bpb-sticky-|bpb-button-wrap|bpb-search-overlay|bpb-search--live|bpb-search__(result|live))/;
const kept = (name) => {
  if (
    [
      "screen-reader-text",
      "bpb",
      "is-done",
      "is-current",
      "is-upcoming",
      "is-empty",
      "is-full",
      "is-partial",
      "is-featured",
      "is-odd",
      "is-even",
    ].includes(name)
  )
    return true;
  if (NEVER.test(name) || !name.startsWith("bpb-")) return false;
  if (name.startsWith("bpb-hover-")) return HOVERS.includes(name.slice(10));
  return whole.has(name) || families.some((f) => f !== "bpb-" && name.startsWith(f));
};
const wanted = (selector) => {
  // Oculus puts what a tooltip says beside it in its own way (site-css.ts).
  if (
    /bpb-tooltip--(top|bottom|left|right|arrow)|\.is-stacked|bpb-hotspot__(spot--|tip::)|mobile-list .bpb-hotspot__tip|__arrow[^,]* svg|is-in-view/.test(
      selector,
    )
  )
    return false;
  const classes = stillSelector(selector).match(/\.[a-zA-Z_][\w-]*/g) ?? [];
  if (/^html|leaflet|\[class\*=/.test(selector)) return /^\[class\*="bpb-hover-"/.test(selector);
  // A rule for "has a menu in it" only matters once a menu of Blueprint's own is drawn.
  return (
    !/:has\(|:not\(\.bpb-con--video\)/.test(selector) && classes.every((c) => kept(c.slice(1)))
  );
};

function* blocks(css) {
  let at = 0;
  while (at < css.length) {
    const open = css.indexOf("{", at);
    if (open < 0) return;
    let depth = 1;
    let end = open + 1;
    while (depth > 0) {
      if (css[end] === "{") depth += 1;
      else if (css[end] === "}") depth -= 1;
      end += 1;
    }
    yield [css.slice(at, open).trim(), css.slice(open + 1, end - 1).trim()];
    at = end;
  }
}
const squash = (text) => text.replace(/\s+/g, " ").trim();

const assets = {};
function patterns(body, selector) {
  return body.replace(/url\("(data:image\/svg\+xml[^"]*)"\)/g, (_all, uri) => {
    const name = `divider-${/--p-([a-z-]+)/.exec(selector)?.[1] ?? "line"}`;
    assets[name] = decodeURIComponent(uri.slice(uri.indexOf(",") + 1)).replace(/%23/g, "#");
    return `url("{{ASSETS}}${name}.svg")`;
  });
}

/** A list of selectors, cut at its commas but not at those inside brackets. */
function splitList(head) {
  const parts = [""];
  let depth = 0;
  for (const c of head) {
    if (c === "(") depth += 1;
    else if (c === ")") depth -= 1;
    if (c === "," && depth === 0) parts.push("");
    else parts[parts.length - 1] += c;
  }
  return parts;
}

function rules(css) {
  const out = [];
  for (const [head, body] of blocks(css)) {
    if (head.startsWith("@media")) {
      const inner = rules(body);
      const query = head
        .replace("(max-width: 767px)", "(max-width:47.99rem)")
        .replace("(max-width: 1024px)", "(max-width:63.99rem)");
      if (inner.length > 0) out.push(`${squash(query)}{${inner.join("")}}`);
    } else if (!head.startsWith("@")) {
      const selectors = splitList(head).map(squash);
      const own = selectors.filter(wanted).map(stillSelector);
      if (own.length > 0) out.push(`${own.join(",")}{${squash(patterns(body, head))}}`);
    }
  }
  return out;
}

const list = FILES.flatMap((f) =>
  rules(
    readFileSync(join(source, `${f}.css`), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      // The theme's accent, and the colour the theme pairs with it.
      .replace(/var\(--bpb-c-primary, ?#[0-9a-f]+\)/gi, "var(--bpb-c-accent)")
      .replace(
        /(\.bpb-button:hover,\s*\.bpb-button:focus-visible \{\s*color: )#fff/,
        "$1var(--bpb-c-onAccent)",
      )
      .replace(
        /(var\(--bpb-dc-box, var\(--bpb-c-accent\)\); color: )#fff/,
        "$1var(--bpb-c-onAccent)",
      )
      .replace(/(var\(--bpb-c-accent\) \d+%, )#fff/g, "$1var(--bpb-c-page)")
      .replace(/--bpb-search-bg: #fff/, "--bpb-search-bg: var(--bpb-c-inputBackground)")
      .replace(
        /(background-color: var\(--bpb-c-accent\);[^}]*?\bcolor: )#fff/g,
        "$1var(--bpb-c-onAccent)",
      )
      .replace(
        /(\bcolor: )#fff(;\s*background-color: var\(--bpb-c-accent\))/g,
        "$1var(--bpb-c-onAccent)$2",
      ),
  ),
);
writeFileSync(
  join(target, "base-css.ts"),
  `/**
 * Blueprint's public stylesheet for the widgets Oculus offers (T-199c, D-634).
 * Written by tools/blueprint-export/css.mjs from Blueprint (MIT, Copyright
 * (c) 2026 John Dougan): change the tool, never this file.
 */
export const BASE_RULES: readonly string[] = [
${list.map((r) => `  ${JSON.stringify(r)},`).join("\n")}
];

/** The divider patterns' pictures, by file name. */
export const PATTERNS: Readonly<Record<string, string>> = {
${Object.entries(assets)
  .map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
  .join("\n")}
};
`,
);
process.stdout.write(
  `${String(list.length)} rules, ${String(Object.keys(assets).length)} patterns.\n`,
);
