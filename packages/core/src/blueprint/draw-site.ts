/**
 * Blueprint's widgets that say what the site is and what it holds (T-200d2):
 * its name, where a page is in it, and a list of its pages. A page is under
 * another when its address starts with the other's: /visit/hours is under
 * /visit.
 */
import { isNum, text } from "./css.js";
import { entries } from "./draw-content.js";
import { escapeText, iconSvg, linkAttributes, oneOf, yes, type Draw } from "./draw-parts.js";
import type { PageName } from "./draw-parts.js";
import type { Settings } from "./types.js";

const HOME = "/";

/** The pages above an address, the top one first; the home page isn't one. */
function above(address: string, pages: readonly PageName[]): readonly PageName[] {
  const parts = address.split("/").slice(1, -1);
  return parts.flatMap((_part, i) => {
    const at = `/${parts.slice(0, i + 1).join("/")}`;
    return pages.find((p) => p.address === at) ?? [];
  });
}

const link = (className: string, address: string, inner: string): string =>
  `<a class="${className}" href="${escapeText(address)}">${inner}</a>`;

/** Words cut to a length, by whole characters. */
const cut = (words: string, most: number): string => {
  const all = Array.from(words);
  return most > 0 && all.length > most ? `${all.slice(0, most).join("").trimEnd()}…` : words;
};

const whole = (value: unknown, otherwise: number): number =>
  isNum(value) ? Math.max(0, Math.trunc(value)) : otherwise;

export const SITE_DRAWS: Readonly<Record<string, Draw>> = {
  "site-title"(s, site) {
    const name = site.name.trim() || (site.editor ? site.words.siteName : "");
    if (!name) return "";
    const tag = oneOf(s.tag, ["div", "span", "p"], "p");
    const fill = s.gradient_text as Settings | undefined;
    const filled = fill && (fill.type === "gradient" || fill.image) ? " bpb-heading--fill" : "";
    const words = yes(s, "link_home")
      ? `<a href="${HOME}" rel="home">${escapeText(name)}</a>`
      : escapeText(name);
    return `<div class="bpb-site-title bpb-site-title--stacked"><${tag} class="bpb-site-title__name${filled}">${words}</${tag}></div>`;
  },

  breadcrumbs(s, site) {
    const pages = site.pages ?? [];
    const here =
      site.here ?? (site.editor ? { title: site.words.thisPage, address: "" } : undefined);
    if (!here) return "";
    // On the home page the trail is that page alone: nothing to follow.
    const home = here.address === HOME;
    if (home && !site.editor) return "";
    const current = yes(s, "show_current");
    const display = oneOf(s.home_display, ["text", "icon", "icon_text"], "text");
    const items: string[] = [];
    if (yes(s, "show_home") && !home) {
      const label = `<span${display === "icon" ? ' class="screen-reader-text"' : ""}>${escapeText(text(s.home_label).trim() || site.words.home)}</span>`;
      const icon =
        display === "text" ? "" : iconSvg(text(s.home_icon), "bpb-icon bpb-breadcrumbs__home-icon");
      items.push(link("bpb-breadcrumbs__link", HOME, icon + label));
    }
    for (const page of above(here.address, pages))
      items.push(link("bpb-breadcrumbs__link", page.address, escapeText(page.title)));
    if (current)
      items.push(
        `<span class="bpb-breadcrumbs__current" aria-current="page">${escapeText(cut(here.title, whole(s.current_length, 0)))}</span>`,
      );
    if (items.length === 0) return "";
    const mark =
      s.separator_type === "text"
        ? escapeText(text(s.separator_text).trim() || "/")
        : iconSvg(text(s.separator_icon)) || iconSvg("chevron-right");
    const separator = `<span class="bpb-breadcrumbs__sep" aria-hidden="true">${mark}</span>`;
    return `<nav class="bpb-breadcrumbs" aria-label="${escapeText(site.words.breadcrumbs)}"><ol class="bpb-breadcrumbs__list">${items
      .map((item, i) => `<li class="bpb-breadcrumbs__item">${i === 0 ? "" : separator}${item}</li>`)
      .join("")}</ol></nav>`;
  },

  sitemap(s, site, element) {
    const all = site.pages ?? [];
    const tag = oneOf(s.title_tag, ["h2", "h3", "h4", "h5", "h6", "div", "span", "p"], "h3");
    const marker = oneOf(s.marker, ["dash", "disc", "icon", "none"], "dash");
    const svg = marker === "icon" ? iconSvg(text(s.marker_icon)) : "";
    const icon = svg ? `<span class="bpb-sitemap__icon">${svg}</span>` : "";
    const sections = entries(s.sections)
      .map((entry) => {
        const under =
          entry.under === undefined ? "" : (linkAttributes(entry.under, site)?.href ?? undefined);
        if (under === undefined) return ""; // The page it lists from isn't there.
        const within = under === "" || under === HOME ? "/" : `${String(under)}/`;
        const chosen = all.filter((p) => p.address.startsWith(within));
        const sorted =
          entry.orderby === "menu_order"
            ? chosen
            : [...chosen].sort((a, b) => a.title.localeCompare(b.title));
        const pages = sorted.slice(0, Math.max(1, whole(entry.limit, 100)));
        const nested = yes(entry, "hierarchical");
        const deepest = nested ? whole(entry.depth, 0) : 1;
        // A page goes under the nearest page above it that is listed too.
        const parents = new Map(
          pages.map((p) => [p, nested ? above(p.address, pages).at(-1) : undefined]),
        );
        const list = (parent: PageName | undefined, depth: number): string => {
          const items = pages.filter((p) => parents.get(p) === parent);
          if (items.length === 0 || (deepest > 0 && depth > deepest)) return "";
          return `<ul class="bpb-sitemap__list${depth > 1 ? " bpb-sitemap__list--sub" : ""}">${items
            .map(
              (p) =>
                `<li class="bpb-sitemap__item">${icon}<span class="bpb-sitemap__entry">${link("bpb-sitemap__link", p.address, escapeText(p.title))}</span>${list(p, depth + 1)}</li>`,
            )
            .join("")}</ul>`;
        };
        const items = list(undefined, 1);
        if (!items) return "";
        const id = text(entry._id);
        const title = text(entry.title).trim();
        const named = `bpb-sitemap-${element.id}-${id}`;
        return title
          ? `<section class="bpb-sitemap__section bpb-item-${id}" aria-labelledby="${named}"><${tag} class="bpb-sitemap__title" id="${named}">${escapeText(title)}</${tag}>${items}</section>`
          : `<section class="bpb-sitemap__section bpb-item-${id}">${items}</section>`;
      })
      .join("");
    if (!sections)
      return site.editor
        ? `<div class="bpb-sitemap__empty">${escapeText(site.words.noPages)}</div>`
        : "";
    return `<div class="bpb-sitemap bpb-sitemap--${marker}">${sections}</div>`;
  },
};
