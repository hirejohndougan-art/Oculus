/**
 * Blueprint's words along a curve, and its link back to the top (T-200e),
 * with no script: the link shows itself, and how far down the page is, by
 * the page's own scrolling where the browser can, and is always there where
 * it can't.
 */
import { isNum, text } from "./css.js";
import {
  attributes,
  escapeText,
  iconSvg,
  linkAttributes,
  newTab,
  oneOf,
  yes,
  type Draw,
} from "./draw-parts.js";
import type { Settings } from "./types.js";

const spiral = (): string =>
  `M ${Array.from({ length: 221 }, (_v, i) => {
    const t = i / 220;
    const angle = t * 3.2 * 2 * Math.PI - Math.PI;
    const r = 115 - t * 95;
    const round = (n: number) => String(Math.round(n * 100) / 100);
    return `${round(125 + r * Math.cos(angle))} ${round(125 + r * Math.sin(angle))}`;
  }).join(" L ")}`;

/** Each curve, the box it is in, about how long it is, and its letters' size. */
const PATHS: Readonly<
  Record<string, readonly [d: string, box: string, long: number, letter: number]>
> = {
  wave: ["M 0 125 C 40 60 85 60 125 125 S 210 190 250 125", "0 50 250 135", 300, 22],
  arc: ["M 20 170 A 110 110 0 0 1 230 170", "0 30 250 150", 280, 22],
  circle: ["M 125 25 A 100 100 0 1 1 124.99 25 Z", "-10 -10 270 270", 628, 20],
  line: ["M 0 125 L 250 125", "0 85 250 60", 250, 22],
  oval: ["M 125 65 A 115 60 0 1 1 124.99 65 Z", "-10 30 270 190", 562, 20],
  spiral: [spiral(), "0 0 250 250", 1360, 14],
};

const START: Readonly<Record<string, readonly [anchor: string, at: number]>> = {
  start: ["start", 0],
  center: ["middle", 50],
  end: ["end", 100],
};

export const PATH_DRAWS: Readonly<Record<string, Draw>> = {
  "text-path"(s, site, element) {
    const words = text(s.text).trim().replace(/\s+/g, " ");
    if (!words) return "";
    const name = oneOf(s.path, ["wave", "arc", "line", "oval", "spiral"], "circle");
    const [d, box, long, letter] = PATHS[name] ?? ["", "0 0 250 250", 0, 20];
    const id = `bpb-tp-${element.id}`;
    const [anchor, from] = START[text(s.text_align)] ?? ["start", 0];
    const moved = (s.start_offset as Settings | undefined)?.size;
    const way = oneOf(s.direction, ["ltr", "rtl"], "");
    // Capitals with a little space between, as the styles have them.
    const needs = Array.from(words).length * letter * 0.78;
    const squeezed = yes(s, "fit") && needs > long;
    const along = attributes({
      href: `#${id}`,
      startOffset: squeezed ? "0%" : `${String(from + (isNum(moved) ? moved : 0))}%`,
      "text-anchor": squeezed ? "start" : anchor,
      ...(yes(s, "flip") ? { side: "right" } : {}),
      ...(squeezed ? { textLength: String(long - 4), lengthAdjust: "spacingAndGlyphs" } : {}),
    });
    const icon =
      name === "circle" || name === "oval" || name === "spiral" ? iconSvg(text(s.center_icon)) : "";
    const hover = text(s.hover_animation);
    const inner =
      `<span class="bpb-text-path__figure"><svg class="bpb-text-path__svg" viewBox="${box}" aria-hidden="true" focusable="false"><path id="${id}" class="bpb-text-path__path" d="${d}"></path><text class="bpb-text-path__text"${way ? ` direction="${way}"` : ""}><textPath${along}>${escapeText(words)}</textPath></text></svg>` +
      `${icon ? `<span class="bpb-text-path__icon" aria-hidden="true">${icon}</span>` : ""}</span><span class="screen-reader-text">${escapeText(words)}</span>`;
    const link = linkAttributes(s.link, site);
    return `<div class="bpb-text-path bpb-text-path--${name}${yes(s, "show_path") ? " bpb-text-path--show-path" : ""}${yes(s, "spin") && !site.editor ? " bpb-text-path--spin" : ""}${hover ? ` bpb-hover-${hover}` : ""}">${
      link
        ? `<a${attributes({ class: "bpb-text-path__link", ...link })}>${inner}${newTab(link, site)}</a>`
        : inner
    }</div>`;
  },

  "back-to-top"(s, site) {
    const content = oneOf(s.content, ["text", "both"], "icon");
    const label = text(s.text).trim() || site.words.backToTop;
    const ring = content === "icon" && yes(s, "progress");
    const always = s.show_after === 0;
    const hover = text(s.hover_animation);
    const own = attributes({
      class: `bpb-btt bpb-btt--${s.position === "left" ? "left" : "right"} bpb-btt--${content}${site.editor ? " bpb-btt--inline" : ""}${site.editor || always ? " is-visible" : " bpb-btt--later"}${hover ? ` bpb-hover-${hover}` : ""}`,
      href: "#top",
      "aria-label": content === "icon" ? label : undefined,
    });
    return `<a${own}>${
      ring
        ? '<svg class="bpb-btt__ring" viewBox="0 0 48 48" aria-hidden="true" focusable="false"><circle class="bpb-btt__track" cx="24" cy="24" r="22"></circle><circle class="bpb-btt__bar" cx="24" cy="24" r="22" pathLength="100"></circle></svg>'
        : ""
    }${content === "text" ? "" : `<span class="bpb-btt__icon">${iconSvg(text(s.icon)) || iconSvg("arrow-up")}</span>`}${
      content === "icon" ? "" : `<span class="bpb-btt__text">${escapeText(label)}</span>`
    }</a>`;
  },
};
