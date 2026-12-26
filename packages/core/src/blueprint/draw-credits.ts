/**
 * The credits element (T-207o; John, 2026-12-25): who curated, paid for or
 * lent to an exhibit, each with a logo and a link if they have one. A list
 * of roles and names, so a screen reader says whose role is whose; those
 * next to each other with the same role are under one. Every logo has a
 * text description: its own, or none when the name beside it says it all.
 */
import { text } from "./css.js";
import { entries } from "./draw-content.js";
import {
  attributes,
  escapeText,
  linkAttributes,
  newTab,
  pictureTag,
  type Draw,
  type DrawSite,
} from "./draw-parts.js";
import { UNNAMED } from "./oculus-widgets.js";
import type { PictureValue, Settings } from "./types.js";

/** One of them, from its class on: `<dd` or `<li` goes before it. "" for one with nothing to show. */
function creditHtml(item: Settings, site: DrawSite): string {
  const written = text(item.name).trim();
  // One nobody filled in yet is for the editor alone.
  const name = written === UNNAMED && !site.editor ? "" : written;
  const typed = text(item.alt).trim();
  const own = (item.logo as PictureValue | undefined)?.alt?.trim() ?? "";
  // With no name beside it, a logo is never left unsaid: its role is what is known of it.
  const said = typed || own || (name ? undefined : text(item.role).trim() || site.words.picture);
  const logo = pictureTag(item.logo, site, said);
  if (!logo && !name) return "";
  const inside =
    (logo ? logo.replace("<img", '<img class="bpb-credits__logo"') : "") +
    (name ? `<span class="bpb-credits__name">${escapeText(name)}</span>` : "");
  const link = linkAttributes(item.link, site);
  const drawn = link
    ? `<a${attributes({ ...link, class: "bpb-credits__link" })}>${inside}${newTab(link, site)}</a>`
    : `<span class="bpb-credits__who">${inside}</span>`;
  return ` class="bpb-credits__item bpb-item-${text(item._id)}">${drawn}`;
}

export const CREDIT_DRAWS: Readonly<Record<string, Draw>> = {
  credits(s, site) {
    const groups: { readonly role: string; readonly items: string[] }[] = [];
    // One with no role is nobody's term: those are a list of their own, last.
    const others: string[] = [];
    for (const item of entries(s.credits)) {
      const html = creditHtml(item, site);
      if (html === "") continue;
      const role = text(item.role).trim();
      const last = groups[groups.length - 1];
      if (role === "") others.push(`<li${html}</li>`);
      else if (last?.role === role) last.items.push(`<dd${html}</dd>`);
      else groups.push({ role, items: [`<dd${html}</dd>`] });
    }
    if (groups.length + others.length === 0) return "";
    const heading = text(s.heading).trim();
    const title = heading ? `<h2 class="bpb-credits__title">${escapeText(heading)}</h2>` : "";
    const roles = groups
      .map(
        ({ role, items }) =>
          `<div class="bpb-credits__group"><dt class="bpb-credits__role">${escapeText(role)}</dt>${items.join("")}</div>`,
      )
      .join("");
    const rest = others.join("");
    return `<div class="bpb-credits">${title}${roles && `<dl class="bpb-credits__list">${roles}</dl>`}${rest && `<ul class="bpb-credits__list" role="list">${rest}</ul>`}</div>`;
  },
};
