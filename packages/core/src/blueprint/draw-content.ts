/**
 * Blueprint's widgets of words, pictures and links that need no script
 * (T-200, group 1), drawn as its PHP draws them.
 */
import { ICONS } from "./art.js";
import { text } from "./css.js";
import {
  attributes,
  escapeText,
  iconSvg,
  lines,
  linkAttributes,
  linked,
  newTab,
  oneOf,
  pictureTag,
  yes,
  type Attributes,
  type Draw,
  type DrawSite,
} from "./draw-parts.js";
import type { Settings } from "./types.js";

export const TITLE_TAGS = ["h2", "h3", "h4", "h5", "h6", "div", "span", "p"];
export const entries = (value: unknown): readonly Settings[] =>
  Array.isArray(value) ? (value as readonly Settings[]) : [];

/** A picture's link beside the same link in words: left out for keyboards and screen readers. */
const AGAIN = { tabindex: "-1", "aria-hidden": "true" } as const;

export function iconMark(s: Settings, label = ""): string {
  const view = oneOf(s.view, ["default", "stacked", "framed"], "default");
  const shape = oneOf(s.shape, ["circle", "rounded", "square"], "circle");
  const hover = text(s.hover_animation);
  const classes = [
    "bpb-icon-wrap",
    `bpb-icon-wrap--${view}`,
    ...(view === "default" ? [] : [`bpb-icon-wrap--${shape}`]),
    ...(hover ? [`bpb-hover-${hover}`] : []),
  ];
  const drawing = iconSvg(text(s.icon));
  return `<span class="${classes.join(" ")}">${
    label
      ? drawing.replace(
          'aria-hidden="true" focusable="false"',
          () => `role="img" aria-label="${escapeText(label)}"`,
        )
      : drawing
  }</span>`;
}

const firstWords = (value: string, most: number): string => {
  const all = value.trim().split(/\s+/);
  return all.length > most ? `${all.slice(0, most).join(" ")}…` : all.join(" ");
};

const ICON_BOX = {
  box: "bpb-icon-box",
  media: "bpb-icon-box__media",
  content: "bpb-icon-box__content",
  title: "bpb-icon-box__title",
  desc: "bpb-icon-box__desc",
};
const IMAGE_BOX = {
  box: "bpb-image-box",
  media: "bpb-image-box__media",
  content: "bpb-image-box__content",
  title: "bpb-image-box__title",
  desc: "bpb-image-box__desc",
};

/** An icon or picture with a title and a few words: the icon box and the image box. */
function boxHtml(
  s: Settings,
  site: DrawSite,
  parts: typeof ICON_BOX,
  picture: string,
  extra: readonly string[] = [],
): string {
  const title = text(s.title);
  const desc = text(s.description);
  const tag = oneOf(s.title_tag, TITLE_TAGS, "h3");
  const link = linkAttributes(s.link, site);
  const whole = s.link_scope === "box";
  const classes = [...extra, parts.box, "bpb-box"];
  if (text(s.box_hover_effect)) classes.push(`bpb-box--hover-${text(s.box_hover_effect)}`);

  let titleHtml = "";
  if (title) {
    const words = link
      ? `<a${attributes({ ...link, class: whole ? "bpb-box__stretched" : "" })}>${escapeText(title)}${newTab(link, site)}</a>`
      : escapeText(title);
    titleHtml = `<${tag} class="${parts.title}">${words}</${tag}>`;
  }
  let media = picture;
  if (media && link && !whole)
    media = title
      ? `<a${attributes({ ...link, ...AGAIN })}>${media}</a>`
      : `<a${attributes({ ...link, "aria-label": desc ? firstWords(desc, 8) : site.words.link })}>${media}${newTab(link, site)}</a>`;
  const inner = titleHtml + (desc ? `<p class="${parts.desc}">${lines(desc)}</p>` : "");
  const html =
    (media ? `<div class="${parts.media}">${media}</div>` : "") +
    (inner ? `<div class="${parts.content}">${inner}</div>` : "");
  if (whole && link) {
    classes.push("bpb-box--linked");
    if (!title)
      return `<a${attributes({ ...link, class: classes.join(" "), "aria-label": desc ? firstWords(desc, 8) : site.words.link })}>${html}${newTab(link, site)}</a>`;
  }
  return `<div class="${classes.join(" ")}">${html}</div>`;
}

/** Stars out of five. How many are filled is a class: the pages take no inline style. */
export function starsHtml(rating: number, site: DrawSite): string {
  const given = Math.min(5, Math.max(0, rating));
  const row = iconSvg("star", "bpb-icon bpb-stars__star").repeat(5);
  const share = Math.round(given * 2) * 10;
  return (
    `<span class="bpb-stars" role="img" aria-label="${escapeText(site.words.rated(String(Math.round(given * 10) / 10), "5"))}">` +
    `<span class="bpb-stars__row bpb-stars__row--off" aria-hidden="true">${row}</span>` +
    `<span class="bpb-stars__row bpb-stars__row--on bpb-stars__row--w${String(share)}" aria-hidden="true">${row}</span></span>`
  );
}

/** The networks' own names, the same in every language. */
export const NETWORKS: Readonly<Record<string, string>> = {
  facebook: "Facebook",
  instagram: "Instagram",
  "x-social": "X",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  tiktok: "TikTok",
  pinterest: "Pinterest",
  whatsapp: "WhatsApp",
  threads: "Threads",
  rss: "RSS",
};

export function networkName(icon: string, site: DrawSite): string {
  if (icon === "mail") return site.words.email;
  if (icon === "phone") return site.words.phone;
  if (icon === "globe" || icon === "link") return site.words.website;
  return (
    NETWORKS[icon] ??
    icon.replace(/(^|-)([a-z])/g, (_all, _dash, c: string) => ` ${c.toUpperCase()}`).trim()
  );
}

function socialHtml(s: Settings, site: DrawSite): string {
  const who = text(s.name);
  const items = entries(s.social)
    .map((item) => {
      const icon = text(item.icon);
      const link = linkAttributes(item.url, site);
      if (!Object.hasOwn(ICONS, icon) || !link) return "";
      const network = networkName(icon, site);
      const label = text(item.label).trim() || (who ? site.words.onNetwork(who, network) : network);
      const all: Attributes = {
        ...link,
        class: "bpb-team__social-link",
        "aria-label": link.target ? `${label} ${site.words.newTab}`.trim() : label,
      };
      return `<li class="bpb-item-${text(item._id)}"><a${attributes(all)}>${iconSvg(icon)}</a></li>`;
    })
    .join("");
  return items ? `<ul class="bpb-team__social">${items}</ul>` : "";
}

export const CONTENT_DRAWS: Readonly<Record<string, Draw>> = {
  icon(s, site) {
    if (!Object.hasOwn(ICONS, text(s.icon))) return "";
    const label = text(s.label);
    const mark = linked(iconMark(s, label), s.link, site, {
      "aria-label": label ? "" : site.words.link,
    });
    return `<div class="bpb-icon-widget">${mark}</div>`;
  },

  "icon-box"(s, site) {
    const icon = Object.hasOwn(ICONS, text(s.icon)) ? iconMark(s) : "";
    if (!icon && !text(s.title).trim() && !text(s.description).trim()) return "";
    return boxHtml(s, site, ICON_BOX, icon);
  },

  "image-box"(s, site) {
    const picture = pictureTag(s.image, site, text(s.alt) || undefined);
    if (!picture && !text(s.title).trim() && !text(s.description).trim()) return "";
    const media = picture ? `<span class="bpb-image-box__img">${picture}</span>` : "";
    return boxHtml(s, site, IMAGE_BOX, media, yes(s, "hover_zoom") ? ["bpb-image-box--zoom"] : []);
  },

  blockquote(s, site) {
    const quote = text(s.quote).trim();
    const author = text(s.author).trim();
    if (!quote) return "";
    const skin = oneOf(s.skin, ["border", "quotation", "boxed", "clean"], "border");
    const source = linkAttributes(s.source_url, site);
    const mark =
      skin === "quotation" || skin === "boxed"
        ? `<span class="bpb-blockquote__mark" aria-hidden="true">${iconSvg("quote")}</span>`
        : "";
    const dash = yes(s, "author_dash")
      ? '<span class="bpb-blockquote__dash" aria-hidden="true">&mdash;&nbsp;</span>'
      : "";
    const footer = author
      ? `<figcaption class="bpb-blockquote__footer"><cite class="bpb-blockquote__author">${dash}${linked(escapeText(author), s.source_url, site)}</cite></figcaption>`
      : "";
    return `<figure class="bpb-blockquote bpb-blockquote--${skin}">${mark}<blockquote${attributes({ class: "bpb-blockquote__quote", cite: source?.href })}><p class="bpb-blockquote__text">${lines(quote)}</p></blockquote>${footer}</figure>`;
  },

  testimonial(s, site) {
    const quote = text(s.quote);
    const name = text(s.name);
    const job = text(s.job);
    if (!quote.trim() && !name) return "";
    const layout = oneOf(s.layout, ["aside", "stack", "top", "left"], "aside");
    const link = linkAttributes(s.link, site);
    const photo = pictureTag(s.image, site, "");
    const image = photo
      ? `<span class="bpb-testimonial__image">${link ? `<a${attributes({ ...link, ...AGAIN })}>${photo}</a>` : photo}</span>`
      : "";
    const rating = yes(s, "show_rating")
      ? `<div class="bpb-testimonial__rating">${starsHtml(typeof s.rating === "number" ? s.rating : 5, site)}</div>`
      : "";
    const mark = yes(s, "show_quote_icon")
      ? `<span class="bpb-testimonial__mark" aria-hidden="true">${iconSvg("quote")}</span>`
      : "";
    const words = quote.trim()
      ? `${mark}<blockquote class="bpb-testimonial__quote"><p>${lines(quote)}</p></blockquote>`
      : "";
    const who = !name
      ? ""
      : link
        ? linked(escapeText(name), s.link, site, { class: "bpb-testimonial__name" })
        : `<span class="bpb-testimonial__name">${escapeText(name)}</span>`;
    const details =
      who + (job ? `<span class="bpb-testimonial__job">${escapeText(job)}</span>` : "");
    const beside = layout === "aside" || layout === "stack" ? image : "";
    // A figure's caption is its own child, so the left layout's is a plain div.
    const tag = layout === "left" ? "div" : "figcaption";
    const meta =
      details || beside
        ? `<${tag} class="bpb-testimonial__meta">${beside}${details ? `<span class="bpb-testimonial__details">${details}</span>` : ""}</${tag}>`
        : "";
    const after = s.rating_position === "after";
    let body = (after ? "" : rating) + words + (after ? rating : "") + meta;
    if (layout === "top") body = image + body;
    if (layout === "left") body = `${image}<div class="bpb-testimonial__body">${body}</div>`;
    return `<figure class="bpb-testimonial bpb-testimonial--${layout}${image ? "" : " bpb-testimonial--no-image"}">${body}</figure>`;
  },

  "team-member"(s, site) {
    const name = text(s.name);
    const role = text(s.role);
    const bio = text(s.bio);
    const tag = oneOf(s.name_tag, TITLE_TAGS, "h3");
    const link = linkAttributes(s.link, site);
    const face =
      pictureTag(s.image, site, "") || `<span class="bpb-team__avatar">${iconSvg("user")}</span>`;
    const photo = link
      ? `<a${attributes(name ? { ...link, ...AGAIN } : { ...link, "aria-label": site.words.link })}>${face}</a>`
      : face;
    const social = socialHtml(s, site);
    const over = yes(s, "social_overlay") && social !== "";
    const content =
      (name
        ? `<${tag} class="bpb-team__name">${linked(escapeText(name), s.link, site)}</${tag}>`
        : "") +
      (role ? `<p class="bpb-team__role">${escapeText(role)}</p>` : "") +
      (bio ? `<p class="bpb-team__bio">${lines(bio)}</p>` : "") +
      (over ? "" : social);
    if (!content && !over) return "";
    const classes = `bpb-team${over ? " bpb-team--overlay" : ""}${yes(s, "image_zoom") ? " bpb-team--zoom" : ""}`;
    return (
      `<div class="${classes}"><div class="bpb-team__media"><div class="bpb-team__photo">${photo}</div>${over ? `<div class="bpb-team__overlay">${social}</div>` : ""}</div>` +
      `${content ? `<div class="bpb-team__content">${content}</div>` : ""}</div>`
    );
  },

  "process-steps"(s, site) {
    const steps = entries(s.steps);
    if (steps.length === 0) return "";
    const marker = oneOf(s.marker, ["number", "icon", "dot"], "number");
    const current = typeof s.current === "number" ? Math.max(0, Math.trunc(s.current)) : 0;
    const tag = oneOf(s.title_tag, TITLE_TAGS, "h3");
    const classes = [
      "bpb-steps",
      `bpb-steps--${marker}`,
      ...(current ? ["bpb-steps--tracked"] : []),
      ...(yes(s, "marker_ring") ? ["bpb-steps--ring"] : []),
      ...(s.connector === "none" ? ["bpb-steps--no-line"] : []),
    ];
    const items = steps.map((step, i) => {
      const n = i + 1;
      const state = !current
        ? ""
        : n < current
          ? "is-done"
          : n === current
            ? "is-current"
            : "is-upcoming";
      const said =
        state === "is-done"
          ? site.words.finished
          : state === "is-current"
            ? site.words.currentStep
            : "";
      const icon = marker === "icon" ? iconSvg(text(step.icon)) : "";
      const mark =
        state === "is-done" && yes(s, "check_done")
          ? iconSvg("check")
          : icon || (marker === "number" ? String(n) : "");
      const title = text(step.title);
      const words = text(step.text).trim();
      return (
        `<li${attributes({ class: `bpb-steps__item bpb-item-${text(step._id)}${state && ` ${state}`}`, "aria-current": state === "is-current" ? "step" : "" })}>` +
        `<span class="bpb-steps__marker" aria-hidden="true">${mark}</span><div class="bpb-steps__body">` +
        (title
          ? `<${tag} class="bpb-steps__title">${said ? `<span class="screen-reader-text">${escapeText(said)} </span>` : ""}${linked(escapeText(title), step.link, site)}</${tag}>`
          : "") +
        `${words ? `<p class="bpb-steps__text">${lines(words)}</p>` : ""}</div></li>`
      );
    });
    return `<ol class="${classes.join(" ")}">${items.join("")}</ol>`;
  },

  "price-list"(s, site) {
    const tag = oneOf(s.title_tag, TITLE_TAGS, "span");
    const items = entries(s.items)
      .map((item) => {
        const title = text(item.title);
        const price = text(item.price);
        const desc = text(item.description);
        if (!title && !price && !desc) return "";
        const picture = pictureTag(item.image, site, "");
        const isLinked = linkAttributes(item.link, site) !== undefined;
        const name = title
          ? `<${tag} class="bpb-price-list__title">${linked(escapeText(title), item.link, site, { class: "bpb-price-list__link" })}</${tag}>`
          : "";
        const cost = price
          ? `<span class="bpb-price-list__sep" aria-hidden="true"></span><span class="bpb-price-list__price">${escapeText(price)}</span>`
          : "";
        return (
          `<li class="bpb-price-list__item bpb-item-${text(item._id)}${isLinked ? " bpb-price-list__item--linked" : ""}">` +
          `${picture ? `<div class="bpb-price-list__image">${picture}</div>` : ""}<div class="bpb-price-list__body"><div class="bpb-price-list__header">${name}${cost}</div>` +
          `${desc ? `<p class="bpb-price-list__desc">${lines(desc)}</p>` : ""}</div></li>`
        );
      })
      .join("");
    if (!items) return "";
    const side = s.image_position === "right" ? "right" : "left";
    return `<ul class="bpb-price-list bpb-price-list--image-${side}${yes(s, "item_divider") ? " bpb-price-list--divided" : ""}">${items}</ul>`;
  },
};
