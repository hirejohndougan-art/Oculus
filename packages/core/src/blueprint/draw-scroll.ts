/**
 * Blueprint's galleries, carousels and table of contents (T-200c), with no
 * script: a carousel is a row people scroll, with the browser's own arrows
 * and dots where it has them, and a table of contents is written with the page.
 */
import { text } from "./css.js";
import { TITLE_TAGS, entries, starsHtml } from "./draw-content.js";
import {
  attributes,
  escapeText,
  iconSvg,
  lines,
  linkAttributes,
  newTab,
  oneOf,
  pictureTag,
  yes,
  type Attributes,
  type Draw,
  type DrawSite,
  type PageHeading,
} from "./draw-parts.js";
import { buttonHtml } from "./draw-promotion.js";
import { filled } from "./settings.js";
import type { PageElement, PictureValue, Settings } from "./types.js";

export const headingId = (id: string): string => `bpb-h-${id}`;

/** The page's headings in order, when it has a table of contents to list them; otherwise none. */
export function pageHeadings(elements: readonly PageElement[]): readonly PageHeading[] {
  const found: PageHeading[] = [];
  const lists = new Set<string>();
  const visit = (list: readonly PageElement[]) => {
    for (const element of list) {
      if (element.elType !== "widget") {
        if (element.settings._draft !== "yes") visit(element.elements);
        continue;
      }
      if (element.settings._draft === "yes") continue;
      if (element.widgetType === "table-of-contents") lists.add(element.id);
      if (element.widgetType !== "heading") continue;
      const s = filled(element);
      const words = text(s.title).replace(/\s+/g, " ").trim();
      const level = Number(/^h([2-6])$/.exec(text(s.tag) || "h2")?.[1] ?? 0);
      if (words && level) found.push({ id: element.id, level, words });
    }
  };
  visit(elements);
  return lists.size > 0 ? found : [];
}

/** A line of a table of contents: where it leads (nowhere: words alone), and how deep it is. */
interface ContentsLine {
  readonly level: number;
  readonly words: string;
  readonly link?: Attributes;
}

/** The headings a table of contents lists: of the levels chosen, without those left out by name (S-2220). */
function listedHeadings(all: readonly PageHeading[], s: Settings): readonly ContentsLine[] {
  if (s.source === "own") return [];
  const plain = (words: string) => words.replace(/\s+/g, " ").trim().toLowerCase();
  const out = new Set(text(s.leave_out).split("\n").map(plain).filter(Boolean));
  return all
    .filter((h) => yes(s, `include_h${String(h.level)}`) && !out.has(plain(h.words)))
    .map((h) => ({ level: h.level, words: h.words, link: { href: `#${headingId(h.id)}` } }));
}

/**
 * The lines a person added (S-2220). One with a link that goes nowhere
 * visitors may see (a hidden page) is left out, as it is from a menu.
 */
function ownLines(s: Settings, site: DrawSite): readonly ContentsLine[] {
  return entries(s.entries).flatMap((e) => {
    const link = linkAttributes(e.link, site);
    const words = text(e.text).trim();
    if (!words || (e.link && !link && !site.editor)) return [];
    // Below every heading's own top level, so "under" is one step down.
    return [{ level: yes(e, "under") ? 3 : 2, words, ...(link ? { link } : {}) }];
  });
}

function contentsList(all: readonly ContentsLine[], s: Settings, site: DrawSite): string {
  const tag = s.marker === "numbers" ? "ol" : "ul";
  const mark =
    s.marker === "icon" ? iconSvg(text(s.marker_icon), "bpb-icon bpb-toc__marker-icon") : "";
  const nested = yes(s, "hierarchical");
  const list = (from: readonly ContentsLine[]): string => {
    let html = "";
    let i = 0;
    while (i < from.length) {
      const h = from[i];
      if (!h) break;
      let end = i + 1;
      // What comes under it, down to the next heading of its own level or above.
      while (nested && (from[end]?.level ?? 0) > h.level) end += 1;
      const inside = `${mark}<span class="bpb-toc__text">${escapeText(h.words)}</span>`;
      const line = h.link
        ? `<a${attributes({ class: "bpb-toc__link", ...h.link })}>${inside}${newTab(h.link, site)}</a>`
        : `<span class="bpb-toc__link">${inside}</span>`;
      html += `<li class="bpb-toc__item">${line}${end > i + 1 ? list(from.slice(i + 1, end)) : ""}</li>`;
      i = end;
    }
    return `<${tag} class="bpb-toc__list">${html}</${tag}>`;
  };
  return list(all);
}

/** Slides in a row that scrolls. */
function carousel(
  slides: readonly { readonly html: string; readonly className?: string }[],
  s: Settings,
  className: string,
  site: DrawSite,
): string {
  if (slides.length === 0) return "";
  const arrows = yes(s, "arrows");
  const dots = yes(s, "dots");
  const total = String(slides.length);
  // Turned by /site/slides.js (S-2510); without it they are slides to scroll.
  const every = Number((s.turn_every as { readonly size?: unknown } | undefined)?.size ?? 7);
  const turns =
    yes(s, "turn") && slides.length > 1 && Number.isFinite(every)
      ? String(Math.min(30, Math.max(4, every)))
      : undefined;
  const drawn = slides
    .map(
      (slide, i) =>
        `<div${attributes({ class: `bpb-carousel__slide${slide.className ? ` ${slide.className}` : ""}`, "data-name": dots ? site.words.slideOf(String(i + 1), total) : undefined })}>${slide.html}</div>`,
    )
    .join("");
  return (
    `<div class="bpb-carousel ${className}${arrows ? " bpb-carousel--arrows" : ""}${arrows && s.arrows_position === "outside" ? " bpb-carousel--arrows-outside" : ""}${dots ? " bpb-carousel--dots" : ""}${dots && s.dots_position === "inside" ? " bpb-carousel--dots-inside" : ""}"${attributes({ "data-turns": turns })}>` +
    (turns === undefined
      ? ""
      : `<button${attributes({ type: "button", class: "bpb-carousel__pause", hidden: "", "data-pause": site.words.pause, "data-play": site.words.play })}>${escapeText(site.words.pause)}</button>`) +
    `<div${attributes({
      class: "bpb-carousel__viewport",
      role: "region",
      // Reached with the keyboard, so the arrow keys scroll it.
      tabindex: "0",
      "aria-label": text(s.carousel_label).trim() || site.words.slides,
      "data-previous": arrows ? site.words.previous : undefined,
      "data-next": arrows ? site.words.next : undefined,
    })}><div class="bpb-carousel__track">${drawn}</div></div></div>`
  );
}

const withClass = (picture: string, className: string): string =>
  picture.replace("<img", `<img class="${className}"`);

/** A link round a picture: what it says is the picture's words or the caption, or it says it's a link. */
function pictureLink(
  html: string,
  value: unknown,
  className: string,
  named: boolean,
  site: DrawSite,
): string {
  const link = linkAttributes(value, site);
  if (!link) return html;
  const own: Attributes = {
    class: className,
    "aria-label": named
      ? undefined
      : `${site.words.link}${link.target ? ` ${site.words.newTab}` : ""}`,
  };
  return `<a${attributes({ ...own, ...link })}>${html}${named ? newTab(link, site) : ""}</a>`;
}

/** The shape of a picture, by tenths, from 0.2 to 5. */
function shapeClass(value: unknown, site: DrawSite): string {
  const shown = value ? site.picture(value as PictureValue) : undefined;
  const shape = shown?.width && shown.height ? shown.width / shown.height : 1.5;
  return ` bpb-r--${String(Math.round(Math.max(0.2, Math.min(5, shape)) * 10))}`;
}

const initials = (name: string): string => {
  const words = name.trim().split(/\s+/);
  const letter = (word: string | undefined) =>
    String.fromCodePoint(...(word ? [word.codePointAt(0) ?? 32] : []));
  return (letter(words[0]) + (words.length > 1 ? letter(words.at(-1)) : "")).toUpperCase();
};

function quoteCard(item: Settings, s: Settings, site: DrawSite): string {
  const name = text(item.name);
  const place = oneOf(s.image_position, ["top", "inline", "left"], "inline");
  const photo = pictureTag(item.image, site, "");
  const face = photo
    ? withClass(photo, "bpb-tc__avatar")
    : name.trim() && yes(s, "show_initials")
      ? `<span class="bpb-tc__avatar bpb-tc__avatar--initials" aria-hidden="true">${escapeText(initials(name))}</span>`
      : "";
  const after = s.rating_position === "after";
  const stars =
    yes(s, "show_rating") && typeof item.rating === "number"
      ? `<div class="bpb-tc__rating${after ? " bpb-tc__rating--after" : ""}">${starsHtml(item.rating, site)}</div>`
      : "";
  const quote = text(item.quote).trim()
    ? `<blockquote class="bpb-tc__quote"><p>${lines(text(item.quote))}</p></blockquote>`
    : "";
  const link = linkAttributes(item.link, site);
  const details =
    (name
      ? link
        ? `<a${attributes({ class: "bpb-tc__name", ...link })}>${escapeText(name)}${newTab(link, site)}</a>`
        : `<span class="bpb-tc__name">${escapeText(name)}</span>`
      : "") +
    (text(item.title) ? `<span class="bpb-tc__job">${escapeText(text(item.title))}</span>` : "");
  // A caption has to be the figure's own child, which beside a photo it isn't.
  const tag = place === "left" ? "div" : "figcaption";
  const meta =
    details || (face && place === "inline")
      ? `<${tag} class="bpb-tc__meta">${place === "inline" ? face : ""}${details ? `<span class="bpb-tc__details">${details}</span>` : ""}</${tag}>`
      : "";
  const mark = yes(s, "show_quote_icon")
    ? `<span class="bpb-tc__mark" aria-hidden="true">${iconSvg("quote")}</span>`
    : "";
  const words = mark + (after ? quote + stars : stars + quote);
  const top = place === "top" ? face : "";
  const body =
    top + (s.skin === "bubble" ? `<div class="bpb-tc__bubble">${words}</div>` : words) + meta;
  return `<figure class="bpb-tc__card${face ? "" : " bpb-tc__card--no-image"} bpb-item-${text(item._id)}">${place === "left" ? `${face}<div class="bpb-tc__body">${body}</div>` : body}</figure>`;
}

export const SCROLL_DRAWS: Readonly<Record<string, Draw>> = {
  gallery(s, site) {
    const layout = oneOf(s.layout, ["grid", "masonry", "justified"], "grid");
    const hover = oneOf(s.hover, ["zoom", "overlay", "both"], "");
    const place = oneOf(s.caption_position, ["below", "overlay", "hover"], "below");
    const captions = s.caption === "caption";
    const items = entries(s.gallery)
      .map((item) => {
        const picture = pictureTag(item.image, site);
        if (!picture) return "";
        const caption = captions ? text(item.caption).trim() : "";
        const said = caption
          ? (tag: string) => `<${tag} class="bpb-gallery__caption">${escapeText(caption)}</${tag}>`
          : () => "";
        const link = linkAttributes(item.link, site);
        const over =
          hover === "overlay" || hover === "both"
            ? `<span class="bpb-gallery__overlay" aria-hidden="true">${link ? iconSvg(text(s.overlay_icon)) : ""}</span>`
            : "";
        const inside = `<span class="bpb-gallery__media">${picture}${over}${place === "below" ? "" : said("span")}</span>`;
        const named = !picture.includes(' alt=""') || (caption !== "" && place !== "below");
        const below = caption !== "" && place === "below";
        const tag = below ? "figure" : "div";
        return `<li class="bpb-gallery__item${layout === "justified" ? shapeClass(item.image, site) : ""}"><${tag} class="bpb-gallery__fig">${pictureLink(inside, item.link, "bpb-gallery__link", named, site)}${below ? said("figcaption") : ""}</${tag}></li>`;
      })
      .join("");
    if (!items) return "";
    return `<ul class="bpb-gallery bpb-gallery--${layout}${hover ? ` bpb-gallery--hover-${hover}` : ""}${captions ? ` bpb-gallery--caption-${place}` : ""}${layout === "grid" && !text(s.ratio) ? " bpb-gallery--original" : ""}" role="list">${items}</ul>`;
  },

  "image-carousel"(s, site) {
    const over = s.caption_position === "overlay";
    const captions = s.caption === "caption";
    const slides = entries(s.gallery).flatMap((item) => {
      const picture = pictureTag(item.image, site);
      if (!picture) return [];
      const caption = captions ? text(item.caption).trim() : "";
      const inside = `<span class="bpb-ic__media">${withClass(picture, "bpb-ic__img")}${caption && over ? `<span class="bpb-ic__caption">${escapeText(caption)}</span>` : ""}</span>`;
      const named = !picture.includes(' alt=""') || (caption !== "" && over);
      const below = caption !== "" && !over;
      const tag = below ? "figure" : "div";
      return [
        {
          html: `<${tag} class="bpb-ic__item">${pictureLink(inside, item.link, "bpb-ic__link", named, site)}${below ? `<figcaption class="bpb-ic__caption">${escapeText(caption)}</figcaption>` : ""}</${tag}>`,
        },
      ];
    });
    const className = `bpb-ic${yes(s, "hover_zoom") ? " bpb-ic--zoom" : ""}${captions ? ` ${over ? "bpb-ic--caption-overlay" : "bpb-ic--caption-below"}` : ""}${text(s.ratio) ? "" : " bpb-ic--original"}`;
    return carousel(slides, s, className, site);
  },

  "testimonial-carousel"(s, site) {
    return carousel(
      entries(s.items).map((item) => ({ html: quoteCard(item, s, site) })),
      s,
      `bpb-tc bpb-tc--${s.skin === "bubble" ? "bubble" : "default"} bpb-tc--img-${oneOf(s.image_position, ["top", "inline", "left"], "inline")}`,
      site,
    );
  },

  "logo-carousel"(s, site) {
    const logos = entries(s.logos).flatMap((item) => {
      const name = text(item.name).trim();
      const picture = pictureTag(item.image, site, name);
      if (!picture && !name) return [];
      const logo = picture
        ? withClass(picture, "bpb-logos__logo")
        : `<span class="bpb-logos__logo bpb-logos__wordmark">${escapeText(name)}</span>`;
      const inside = `<span class="bpb-logos__box">${logo}</span>${yes(s, "show_names") && name && picture ? `<span class="bpb-logos__name" aria-hidden="true">${escapeText(name)}</span>` : ""}`;
      return [
        {
          html: pictureLink(inside, item.link, "bpb-logos__link", name !== "", site),
          item: `bpb-logos__item bpb-item-${text(item._id)}`,
        },
      ];
    });
    if (logos.length === 0) return "";
    const more = `${yes(s, "grayscale") ? " bpb-logos--grayscale" : ""}${yes(s, "boxes") ? " bpb-logos--boxes" : ""}`;
    if (s.layout === "carousel")
      return carousel(
        logos.map((l) => ({ html: `<div class="${l.item}">${l.html}</div>` })),
        s,
        `bpb-logos bpb-logos--carousel${more}`,
        site,
      );
    return `<ul class="bpb-logos bpb-logos--grid${more}" role="list">${logos.map((l) => `<li class="${l.item}">${l.html}</li>`).join("")}</ul>`;
  },

  slides(s, site) {
    const tag = oneOf(s.title_tag, TITLE_TAGS, "h2");
    const wordsTag = oneOf(s.desc_tag, ["p", "div", "span"], "p");
    const size = oneOf(s.button_size, ["xs", "sm", "md", "lg", "xl"], "md");
    const hover = text(s.btn_hover_animation);
    const slides = entries(s.slides).map((slide) => {
      const title = text(slide.title);
      const words = text(slide.description);
      const press = text(slide.button_text);
      const link = linkAttributes(slide.link, site);
      const whole = link !== undefined && yes(slide, "link_whole");
      const button = !press
        ? ""
        : whole
          ? `<span class="bpb-button bpb-button--${size}${hover ? ` bpb-hover-${hover}` : ""}"><span class="bpb-button__text">${escapeText(press)}</span></span>`
          : buttonHtml(
              press,
              { link: slide.link, button_size: size, btn_hover_animation: hover },
              site,
              "",
            );
      const inside =
        (title ? `<${tag} class="bpb-slides__title">${escapeText(title)}</${tag}>` : "") +
        (words.trim()
          ? `<${wordsTag} class="bpb-slides__desc">${lines(words)}</${wordsTag}>`
          : "") +
        (button ? `<span class="bpb-slides__button">${button}</span>` : "");
      const picture = pictureTag(slide.image, site, "");
      const label = title || press || site.words.link;
      return {
        className: `bpb-slides__slide bpb-item-${text(slide._id)}${picture ? " bpb-slides__slide--image" : ""}`,
        html:
          `<div class="bpb-slides__bg" aria-hidden="true">${withClass(picture, "bpb-slides__img")}</div><div class="bpb-slides__overlay" aria-hidden="true"></div>` +
          `<div class="bpb-slides__inner">${inside ? `<div class="bpb-slides__content">${inside}</div>` : ""}</div>` +
          (whole
            ? `<a${attributes({ class: "bpb-slides__link", "aria-label": `${label}${link.target ? ` ${site.words.newTab}` : ""}`, ...link })}></a>`
            : ""),
      };
    });
    return carousel(slides, s, "bpb-slides", site);
  },

  "table-of-contents"(s, site, element) {
    const all = [...listedHeadings(site.headings ?? [], s), ...ownLines(s, site)];
    if (all.length === 0)
      return site.editor
        ? `<div class="bpb-empty-widget">${escapeText(site.words.noContents)}</div>`
        : "";
    const id = `bpb-toc-${element.id}-title`;
    const tag = oneOf(s.title_tag, TITLE_TAGS, "div");
    const title = `<${tag} class="bpb-toc__title" id="${id}">${escapeText(text(s.title).trim() || site.words.contents)}</${tag}>`;
    const body = `<div class="bpb-toc__body">${contentsList(all, s, site)}</div>`;
    const inside = yes(s, "minimize")
      ? `<details open><summary class="bpb-toc__header">${title}<span class="bpb-toc__toggle" aria-hidden="true">${iconSvg(text(s.toggle_icon)) || iconSvg("chevron-down")}</span></summary>${body}</details>`
      : `<div class="bpb-toc__header">${title}</div>${body}`;
    return `<nav class="bpb-toc bpb-toc--${oneOf(s.marker, ["numbers", "bullets", "icon", "none"], "numbers")}${yes(s, "hierarchical") ? " bpb-toc--nested" : ""}${yes(s, "ellipsis") ? " bpb-toc--ellipsis" : ""}" aria-labelledby="${id}">${inside}</nav>`;
  },
};
