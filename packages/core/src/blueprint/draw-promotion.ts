/**
 * Blueprint's panels, prices, ratings and network links that need no script
 * (T-200, group 2), drawn as its PHP draws them.
 */
import { ICONS } from "./art.js";
import { text } from "./css.js";
import { NETWORKS, TITLE_TAGS, entries, iconMark, networkName } from "./draw-content.js";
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
import type { PictureValue, Settings } from "./types.js";

/** One button; with nowhere to go it is drawn only in the editor. */
export function buttonHtml(
  words: string,
  s: Settings,
  site: DrawSite,
  icon: string,
  label?: string,
): string {
  const link = linkAttributes(s.link, site);
  if (!link && !site.editor) return "";
  const hover = text(s.btn_hover_animation);
  const all: Attributes = {
    class: `bpb-button bpb-button--${oneOf(s.button_size, ["xs", "sm", "md", "lg", "xl"], "md")}${hover ? ` bpb-hover-${hover}` : ""}`,
    "aria-label": label && link?.target ? `${label} ${site.words.newTab}`.trim() : label,
  };
  const inner = `<span class="bpb-button__text">${escapeText(words)}</span>${iconSvg(icon, "bpb-icon bpb-button__icon")}`;
  return link
    ? `<a${attributes({ ...all, ...link })}>${inner}${label ? "" : newTab(link, site)}</a>`
    : `<span${attributes({ ...all, role: "link", "aria-disabled": "true" })}>${inner}</span>`;
}

function ribbonHtml(s: Settings): string {
  const words = text(s.ribbon_text);
  if (!yes(s, "ribbon_show") || !words.trim()) return "";
  const side = s.ribbon_position === "left" ? "left" : "right";
  return `<div class="bpb-ribbon bpb-ribbon--${side}"><span class="bpb-ribbon__inner">${escapeText(words)}</span></div>`;
}

const SYMBOLS: Readonly<Record<string, string>> = {
  dollar: "$",
  euro: "€",
  pound: "£",
  yen: "¥",
  rupee: "₹",
  won: "₩",
  real: "R$",
  franc: "CHF",
  krona: "kr",
  peso: "₱",
  shekel: "₪",
  lira: "₺",
  baht: "฿",
  ruble: "₽",
};

/**
 * A price in its parts: the symbol, the whole number and, small, what comes
 * after the point. Three figures after it are thousands, not cents: 1,200.
 */
function priceHtml(price: string, symbol: string, after: boolean, raised: boolean): string {
  const [, whole = price, part = ""] =
    (raised ? /^(.*\d)[.,](\d{1,2})$/u.exec(price) : undefined) ?? [];
  const sign = symbol ? `<span class="bpb-price-table__currency">${escapeText(symbol)}</span>` : "";
  const number =
    `<span class="bpb-price-table__integer">${escapeText(whole)}</span>` +
    (part ? `<span class="bpb-price-table__fraction">${escapeText(part)}</span>` : "");
  return after ? number + sign : sign + number;
}

function pricingHtml(s: Settings, site: DrawSite): string {
  const price = text(s.price).trim();
  if (!price) return "";
  const symbol =
    s.currency === "custom" ? text(s.currency_custom) : (SYMBOLS[text(s.currency)] ?? "");
  const after = s.currency_position === "after";
  const whole = (value: string) => (after ? value + symbol : symbol + value);
  const before = text(s.original_price).trim();
  const sale = yes(s, "sale") && before !== "";
  const period = text(s.period);
  const said = `${sale ? `${site.words.salePrice} ` : ""}${whole(price)}${period ? ` ${period}` : ""}`;
  return (
    `<div class="bpb-price-table__pricing bpb-price-table__pricing--period-${s.period_position === "below" ? "below" : "beside"}${sale ? " bpb-price-table__pricing--sale" : ""}">` +
    (sale
      ? `<del class="bpb-price-table__original"><span class="screen-reader-text">${escapeText(site.words.originalPrice)} </span>${escapeText(whole(before))}</del>`
      : "") +
    `<span class="bpb-price-table__amount"><span class="screen-reader-text">${escapeText(said)}</span><span class="bpb-price-table__price" aria-hidden="true">${priceHtml(price, symbol, after, s.price_format !== "plain")}</span></span>` +
    (period
      ? `<span class="bpb-price-table__period" aria-hidden="true">${escapeText(period)}</span>`
      : "") +
    "</div>"
  );
}

const CIRCLE =
  "M330 14C230 0 90 6 36 40C-8 68 20 128 160 140C300 152 470 132 490 82C506 40 420 10 290 12C230 13 170 18 120 30";

export const PROMOTION_DRAWS: Readonly<Record<string, Draw>> = {
  "dual-heading"(s, site) {
    const [before = "", highlight = "", after = ""] = [s.before, s.highlight, s.after].map((v) =>
      text(v).trim(),
    );
    if (!before && !highlight && !after) return "";
    const style = oneOf(
      s.hl_style,
      ["color", "background", "underline", "marker", "circle", "box"],
      "marker",
    );
    const stacked = s.layout === "stacked";
    const tag = oneOf(s.tag, TITLE_TAGS, "h2");
    const ring =
      style === "circle"
        ? `<svg class="bpb-dheading__svg" viewBox="0 0 500 150" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path d="${CIRCLE}" pathLength="1"/></svg>`
        : "";
    const parts = [
      before &&
        `<span class="bpb-dheading__part bpb-dheading__before">${escapeText(before)}</span>`,
      highlight &&
        `<span class="bpb-dheading__part bpb-dheading__hl"><span class="bpb-dheading__hl-text">${escapeText(highlight)}</span>${ring}</span>`,
      after && `<span class="bpb-dheading__part bpb-dheading__after">${escapeText(after)}</span>`,
    ].filter(Boolean);
    const inner = linked(parts.join(stacked ? "" : " "), s.link, site, {
      class: "bpb-dheading__link",
    });
    return `<${tag} class="bpb-dheading bpb-dheading--${style} bpb-dheading--${stacked ? "stacked" : "inline"}${yes(s, "hl_front") ? " bpb-dheading--front" : ""}">${inner}</${tag}>`;
  },

  rating(s, site) {
    const number = (v: unknown, otherwise: number) => (typeof v === "number" ? v : otherwise);
    const scale = Math.max(1, Math.min(10, Math.trunc(number(s.scale, 5))));
    let value = Math.max(0, Math.min(scale, number(s.value, 0)));
    if (s.rounding === "half") value = Math.round(value * 2) / 2;
    else if (s.rounding === "whole") value = Math.round(value);
    const icon = iconSvg(text(s.icon)) || iconSvg("star");
    const shown = String(Math.round(value * 100) / 100);
    const title = text(s.title).trim();
    const marks = Array.from({ length: scale }, (_, i) => {
      const full = Math.max(0, Math.min(1, value - i));
      const state = full === 0 ? "is-empty" : full === 1 ? "is-full" : "is-partial";
      return `<span class="bpb-rating__icon ${state} bpb-rating__icon--f${String(Math.round(full * 10) * 10)}"><span class="bpb-rating__off">${icon}</span>${full > 0 ? `<span class="bpb-rating__on">${icon}</span>` : ""}</span>`;
    }).join("");
    return (
      `<div class="bpb-rating-wrap${s.title_position === "above" ? " bpb-rating-wrap--stacked" : ""}">` +
      (title ? `<div class="bpb-rating__title">${escapeText(title)}</div>` : "") +
      `<div${attributes({ class: `bpb-rating${s.unmarked_style === "outline" ? " bpb-rating--outline" : ""}`, role: "img", "aria-label": text(s.label).trim() || site.words.rated(shown, String(scale)) })}>${marks}</div>` +
      (yes(s, "show_value")
        ? `<span class="bpb-rating__value" aria-hidden="true">${escapeText(`${shown}/${String(scale)}`)}</span>`
        : "") +
      "</div>"
    );
  },

  "social-icons"(s, site) {
    const hover = text(s.hover_animation);
    const items = entries(s.items)
      .map((item) => {
        const network = text(item.network) || "facebook";
        const own = item.icon_source === "library" ? iconSvg(text(item.icon)) : "";
        const icon = own || (network === "custom" ? "" : iconSvg(network));
        const link = linkAttributes(item.link, site);
        // An icon that leads nowhere says nothing to a visitor.
        if (!icon || (!link && !site.editor)) return "";
        const label =
          text(item.label).trim() ||
          (network === "custom"
            ? site.words.link
            : (NETWORKS[network] ?? networkName(network, site)));
        const classes = `bpb-social__link bpb-social__link--${network} bpb-item-${text(item._id)}${hover ? ` bpb-hover-${hover}` : ""}`;
        const drawn = link
          ? `<a${attributes({ ...link, class: classes, "aria-label": link.target ? `${label} ${site.words.newTab}`.trim() : label })}>${icon}</a>`
          : `<span${attributes({ class: classes, role: "img", "aria-label": label })}>${icon}</span>`;
        return `<li class="bpb-social__item">${drawn}</li>`;
      })
      .join("");
    if (!items) return "";
    const shape = oneOf(s.shape, ["circle", "rounded", "square"], "circle");
    const view = oneOf(s.view, ["stacked", "framed", "minimal"], "stacked");
    const mode = s.color_mode === "custom" ? "custom" : "official";
    return `<ul class="bpb-social bpb-social--${shape} bpb-social--${view} bpb-social--${mode}" role="list">${items}</ul>`;
  },

  "price-table"(s, site) {
    const title = text(s.title);
    const desc = text(s.description);
    const tag = oneOf(s.title_tag, TITLE_TAGS, "h3");
    const header =
      title || desc
        ? `<div class="bpb-price-table__header">${title ? `<${tag} class="bpb-price-table__title">${escapeText(title)}</${tag}>` : ""}${desc ? `<p class="bpb-price-table__desc">${escapeText(desc)}</p>` : ""}</div>`
        : "";
    const features = entries(s.features)
      .map((item) => {
        const words = text(item.text);
        if (!words) return "";
        const out = item.excluded === "yes";
        const icon = iconSvg(text(item.icon));
        return (
          `<li class="bpb-price-table__feature${out ? " bpb-price-table__feature--excluded" : ""} bpb-item-${text(item._id)}">` +
          (icon ? `<span class="bpb-price-table__feature-icon">${icon}</span>` : "") +
          `<span class="bpb-price-table__feature-text">${escapeText(words)}${out ? `<span class="screen-reader-text"> ${escapeText(site.words.notIncluded)}</span>` : ""}</span></li>`
        );
      })
      .join("");
    const words = text(s.button_text);
    const button =
      words &&
      buttonHtml(words, s, site, text(s.button_icon), title ? `${words}: ${title}` : undefined);
    const info = text(s.footer_info);
    const body =
      header +
      pricingHtml(s, site) +
      (features
        ? `<div class="bpb-price-table__features${yes(s, "divider") ? " bpb-price-table__features--divided" : ""}"><ul class="bpb-price-table__list">${features}</ul></div>`
        : "") +
      (button || info
        ? `<div class="bpb-price-table__footer">${button ? `<div class="bpb-price-table__button-wrap">${button}</div>` : ""}${info ? `<p class="bpb-price-table__info">${escapeText(info)}</p>` : ""}</div>`
        : "");
    if (!body) return "";
    const excluded = oneOf(s.excluded_style, ["muted", "strike", "both"], "both");
    return `<div class="bpb-price-table${yes(s, "featured") ? " bpb-price-table--featured" : ""}${yes(s, "box_lift") ? " bpb-price-table--lift" : ""} bpb-price-table--excluded-${excluded}">${ribbonHtml(s)}${body}</div>`;
  },

  "call-to-action"(s, site) {
    const skin = s.skin === "classic" ? "classic" : "cover";
    const title = text(s.title);
    const desc = text(s.description);
    const words = text(s.button_text);
    const tag = oneOf(s.title_tag, TITLE_TAGS, "h2");
    const link = linkAttributes(s.link, site);
    const whole = s.link_scope === "box" && link !== undefined;
    const chosen = s.bg_image as PictureValue | undefined;
    const hasPicture = chosen !== undefined && site.picture(chosen) !== undefined;
    const alt = hasPicture ? text(chosen.alt) : "";
    // The picture itself is in the page's stylesheet (css.ts): there is no inline style.
    const back =
      hasPicture || skin === "cover"
        ? `<div class="bpb-cta__bg-wrap"><div${attributes({ class: "bpb-cta__bg", role: alt && "img", "aria-label": alt })}></div><div class="bpb-cta__overlay"></div></div>`
        : "";
    let graphic = "";
    if (s.graphic === "image") {
      const picture = pictureTag(s.graphic_image, site);
      if (picture)
        graphic = `<div class="bpb-cta__graphic bpb-cta__graphic--image">${picture}</div>`;
    } else if (s.graphic === "icon" && Object.hasOwn(ICONS, text(s.icon)))
      graphic = `<div class="bpb-cta__graphic bpb-cta__graphic--icon">${iconMark(s)}</div>`;
    const icon = text(s.button_icon);
    const hover = text(s.btn_hover_animation);
    const button = !words
      ? ""
      : whole
        ? `<span class="bpb-button bpb-button--${oneOf(s.button_size, ["xs", "sm", "md", "lg", "xl"], "md")}${hover ? ` bpb-hover-${hover}` : ""}"><span class="bpb-button__text">${escapeText(words)}</span>${iconSvg(icon, "bpb-icon bpb-button__icon")}</span>`
        : buttonHtml(words, s, site, icon);
    const content =
      graphic +
      (title ? `<${tag} class="bpb-cta__title">${escapeText(title)}</${tag}>` : "") +
      (desc ? `<p class="bpb-cta__desc">${lines(desc)}</p>` : "") +
      (button ? `<div class="bpb-cta__button-wrap">${button}</div>` : "");
    if (!content && !hasPicture) return "";
    const moves = oneOf(s.content_animation, ["up", "down", "zoom-in", "zoom-out"], "");
    const picture = oneOf(
      s.bg_animation,
      ["zoom-in", "zoom-out", "move-left", "move-right", "move-up", "move-down"],
      "",
    );
    const classes = [
      "bpb-cta",
      `bpb-cta--${skin}`,
      hasPicture ? "bpb-cta--has-image" : "bpb-cta--no-image",
      ...(moves ? [`bpb-cta--content-${moves}`] : []),
      ...(picture ? [`bpb-cta--bg-${picture}`] : []),
      ...(whole ? ["bpb-cta--linked"] : []),
    ].join(" ");
    const html = `${back}<div class="bpb-cta__content"><div class="bpb-cta__content-inner">${content}</div></div>${ribbonHtml(s)}`;
    return whole
      ? `<a${attributes({ ...link, class: classes, "aria-label": title || desc || words ? "" : alt || site.words.link })}>${html}${newTab(link, site)}</a>`
      : `<div class="${classes}">${html}</div>`;
  },

  "hover-card"(s, site) {
    const effect = oneOf(
      s.effect,
      ["fade", "slide-up", "slide-down", "slide-left", "push", "zoom", "curtain", "peek"],
      "slide-up",
    );
    const title = text(s.title).trim();
    const label = text(s.tag);
    const words = text(s.text);
    const more = text(s.link_text).trim();
    const tag = oneOf(s.title_tag, TITLE_TAGS, "h3");
    const link = linkAttributes(s.link, site);
    const picture = pictureTag(s.image, site, "").replace("<img", '<img class="bpb-hcard__img"');
    const hover = text(s.btn_hover_animation);
    const change = text(s.image_effect);
    const classes = [
      "bpb-hcard",
      `bpb-hcard--${effect}`,
      ...(change ? [`bpb-hcard--img-${change}`] : []),
      ...(yes(s, "always_title") && effect !== "peek" ? ["bpb-hcard--title-visible"] : []),
    ];
    const inner =
      `<div class="bpb-hcard__media">${picture || '<span class="bpb-hcard__img bpb-hcard__img--empty" aria-hidden="true"></span>'}</div>` +
      '<div class="bpb-hcard__caption"><div class="bpb-hcard__content">' +
      (label.trim() ? `<span class="bpb-hcard__tag">${escapeText(label)}</span>` : "") +
      (title ? `<${tag} class="bpb-hcard__title">${escapeText(title)}</${tag}>` : "") +
      '<div class="bpb-hcard__more-wrap">' +
      (words.trim() ? `<p class="bpb-hcard__text">${escapeText(words)}</p>` : "") +
      (link && more
        ? `<span class="bpb-hcard__more${hover ? ` bpb-hover-${hover}` : ""}">${escapeText(more)}${iconSvg("arrow-right")}</span>`
        : "") +
      "</div></div></div>";
    if (link)
      return `<a${attributes({ ...link, class: `${classes.join(" ")} bpb-hcard--link`, "aria-label": label.trim() || title || words.trim() || more ? "" : site.words.link })}>${inner}${newTab(link, site)}</a>`;
    // Reached by keyboard too, so the caption can be read without a mouse.
    return `<div${attributes({ class: classes.join(" "), tabindex: "0", role: "group", "aria-label": title })}>${inner}</div>`;
  },
};
