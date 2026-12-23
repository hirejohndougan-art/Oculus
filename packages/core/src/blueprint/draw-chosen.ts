/**
 * Blueprint's timeline, choices between panels and pictures, words that open
 * and marks on a picture (T-200c), with no script: what shows is a choice or
 * a tick the browser keeps, or its own popover.
 */
import { text } from "./css.js";
import { TITLE_TAGS, entries } from "./draw-content.js";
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
  type Draw,
  type DrawSite,
} from "./draw-parts.js";
import { richText } from "./draw-pressed.js";
import { buttonHtml } from "./draw-promotion.js";
import type { Settings } from "./types.js";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** When something typed as a date was, to sort by: "1912", "May 1912", "May 4, 1912", "1912-05-04". */
export function dateKey(typed: string): string | undefined {
  const raw = typed.trim();
  const key = (year: string, month: number, day: number) =>
    `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const [, y, m, d] = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw) ?? [];
  if (y !== undefined) {
    const month = Math.min(12, Number(m));
    return key(y, month, month ? Math.min(31, Number(d)) : 0);
  }
  const year = /(?<![\d.,])(\d{4})(?![\d.,]\d)/.exec(raw)?.[1];
  if (year === undefined) return undefined;
  const month = new RegExp(String.raw`\b(${MONTHS.join("|")})[a-z]*\.?`, "i").exec(raw)?.[1];
  if (month === undefined) return key(year, 0, 0);
  const day = Number(/(?<!\d)(\d{1,2})(?!\d)/.exec(raw.replaceAll(year, ""))?.[1] ?? 0);
  return key(year, MONTHS.indexOf(month.toLowerCase()) + 1, day <= 31 ? day : 0);
}

/** The events in the order asked for; those with no date to go by come last, or are left out. */
function arranged(s: Settings): readonly Settings[] {
  const items = entries(s.items);
  const keyOf = (item: Settings) => dateKey(text(item.date));
  const hide = s.undated === "hide";
  if (s.sort !== "asc" && s.sort !== "desc")
    return hide ? items.filter((i) => keyOf(i) !== undefined) : items;
  const turn = s.sort === "desc" ? -1 : 1;
  const dated = items
    .flatMap((item) => {
      const key = keyOf(item);
      return key === undefined ? [] : [{ item, key }];
    })
    .sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? -turn : turn))
    .map(({ item }) => item);
  return hide ? dated : [...dated, ...items.filter((i) => keyOf(i) === undefined)];
}

function eventHtml(item: Settings, index: number, s: Settings, site: DrawSite): string {
  const tag = oneOf(s.title_tag, TITLE_TAGS, "h3");
  const mark =
    s.marker === "icon"
      ? iconSvg(text(item.icon)) || iconSvg(text(s.default_icon))
      : s.marker === "number"
        ? `<span>${String(index + 1)}</span>`
        : "";
  const typed = text(item.date).trim();
  const date = typed ? `<div class="bpb-timeline__date">${escapeText(typed)}</div>` : "";
  const inside = s.date_position === "inside";
  const picture = pictureTag(item.image, site);
  const title = text(item.title).trim();
  const words = richText(item.content, site);
  const press = text(item.button_text).trim();
  const button =
    press && item.link
      ? buttonHtml(
          press,
          { link: item.link, button_size: "sm", btn_hover_animation: s.btn_hover_animation },
          site,
          "",
        )
      : "";
  return (
    `<li class="bpb-timeline__item bpb-item-${text(item._id)} ${index % 2 ? "is-even" : "is-odd"}"><div class="bpb-timeline__marker" aria-hidden="true">${mark}</div>${inside ? "" : date}<div class="bpb-timeline__card">` +
    (picture ? `<div class="bpb-timeline__image">${picture}</div>` : "") +
    (inside ? date : "") +
    (title
      ? `<${tag} class="bpb-timeline__title">${press ? escapeText(title) : linked(escapeText(title), item.link, site)}</${tag}>`
      : "") +
    (words ? `<div class="bpb-timeline__content">${words}</div>` : "") +
    (button ? `<div class="bpb-timeline__button">${button}</div>` : "") +
    "</div></li>"
  );
}

/** A choice the browser keeps: one of a group, inside the label that names it. */
const choice = (group: string, chosen: boolean, id?: string): string =>
  `<input${attributes({ type: "radio", class: "screen-reader-text", id, name: group })}${chosen ? " checked" : ""}>`;

export const CHOSEN_DRAWS: Readonly<Record<string, Draw>> = {
  timeline(s, site) {
    const items = arranged(s);
    if (items.length === 0) return "";
    const layout = oneOf(s.layout, ["alternate", "left", "horizontal"], "alternate");
    const label = escapeText(text(s.aria_label).trim() || site.words.timeline);
    const stacks = layout === "horizontal" && yes(s, "stack_mobile_h");
    const list = `<ol class="bpb-timeline bpb-timeline--${layout} bpb-timeline--marker-${oneOf(s.marker, ["dot", "icon", "number"], "dot")}${layout === "alternate" && yes(s, "one_side_mobile") ? " bpb-timeline--stack-mobile" : ""}${stacks ? " bpb-timeline--h-stack" : ""}${s.date_position === "inside" ? " bpb-timeline--date-inside" : ""}${yes(s, "card_arrow") ? " bpb-timeline--arrow" : ""}"${layout === "horizontal" ? "" : ` aria-label="${label}"`}>${items.map((item, i) => eventHtml(item, i, s, site)).join("")}</ol>`;
    return layout === "horizontal"
      ? `<div class="bpb-timeline-scroll${stacks ? " bpb-timeline-scroll--h-stack" : ""}" role="region" tabindex="0" aria-label="${label}">${list}</div>`
      : list;
  },

  "content-toggle"(s, site, element) {
    const buttons = s.toggle_style === "buttons";
    const priced = s.mode !== "content";
    const second = String(s.default_panel) === "2";
    const group = `bpb-ct-${element.id}`;
    const name = (key: string, place: number) =>
      escapeText(text(s[key]) || site.words.item(String(place)));
    const badge = text(s.badge)
      ? ` <span class="bpb-ctoggle__badge">${escapeText(text(s.badge))}</span>`
      : "";
    const label = (place: 1 | 2, words: string) =>
      `<label class="${buttons ? "bpb-ctoggle__button" : "bpb-ctoggle__label"}">${choice(group, second === (place === 2), `${group}-${String(place)}`)}${words}</label>`;
    // Pressing the switch makes the other choice; it says nothing the two names don't.
    const turn = (place: 1 | 2) =>
      `<label class="bpb-ctoggle__switch${place === 1 ? " bpb-ctoggle__switch--on" : ""}" for="${group}-${String(place)}" aria-hidden="true"><span class="bpb-ctoggle__knob"></span></label>`;
    const panel = (k: "a" | "b") => {
      if (!priced)
        return `<div class="bpb-ctoggle__content">${richText(s[`content_${k}`], site)}</div>`;
      const part = (key: string) => text(s[`${key}_${k}`]);
      const span = (className: string, words: string) =>
        words ? `<span class="${className}">${escapeText(words)}</span>` : "";
      return (
        (part("price") || part("period")
          ? `<div class="bpb-ctoggle__pricing">${span("bpb-ctoggle__price", part("price"))}${span("bpb-ctoggle__period", part("period"))}</div>`
          : "") +
        (part("note") ? `<p class="bpb-ctoggle__note">${escapeText(part("note"))}</p>` : "")
      );
    };
    return (
      `<div class="bpb-ctoggle bpb-ctoggle--${buttons ? "buttons" : "switch"}${priced ? " bpb-ctoggle--pricing" : ""}">` +
      `<div class="bpb-ctoggle__controls" role="radiogroup" aria-label="${escapeText(site.words.choose)}">${label(1, name("label_a", 1))}${buttons ? "" : turn(2) + turn(1)}${label(2, name("label_b", 2) + badge)}</div>` +
      `<div class="bpb-ctoggle__panels"><div class="bpb-ctoggle__panel bpb-ctoggle__panel--1">${panel("a")}</div><div class="bpb-ctoggle__panel bpb-ctoggle__panel--2">${panel("b")}</div></div></div>`
    );
  },

  "content-reveal"(s, site) {
    const words = richText(s.content, site);
    if (!words) return "";
    const icon = (name: string, which: string) =>
      iconSvg(text(s[name]), `bpb-icon bpb-reveal__icon ${which}`);
    const icons =
      icon("more_icon", "bpb-reveal__icon--more") + icon("less_icon", "bpb-reveal__icon--less");
    const label =
      `<span class="bpb-reveal__label bpb-reveal__label--more">${escapeText(text(s.more_text).trim() || site.words.readMore)}</span>` +
      `<span class="bpb-reveal__label bpb-reveal__label--less">${escapeText(text(s.less_text).trim() || site.words.readLess)}</span>`;
    const look =
      s.button_style === "button"
        ? "bpb-button bpb-button--sm bpb-reveal__button--button"
        : "bpb-reveal__button--link";
    const hover = text(s.btn_hover_animation);
    return (
      `<div class="bpb-reveal ${s.collapse_by === "height" ? "bpb-reveal--height" : "bpb-reveal--lines"}${yes(s, "fade") ? " bpb-reveal--fade" : ""}"><div class="bpb-reveal__content">${words}</div>` +
      `<div class="bpb-reveal__actions"><label class="bpb-reveal__button ${look}${hover ? ` bpb-hover-${hover}` : ""}"><input type="checkbox" class="screen-reader-text">${s.icon_position === "before" ? icons + label : label + icons}</label></div></div>`
    );
  },

  "image-accordion"(s, site, element) {
    const items = entries(s.items);
    if (items.length === 0) return "";
    const tag = oneOf(s.title_tag, TITLE_TAGS, "h3");
    const open = typeof s.active_item === "number" ? s.active_item : 1;
    const drawn = items
      .map((item, i) => {
        const title = text(item.title);
        const words = text(item.description);
        const press = text(item.button_text);
        const button =
          press && item.link
            ? buttonHtml(
                press,
                { link: item.link, button_size: "sm", btn_hover_animation: s.btn_hover_animation },
                site,
                "",
                title ? `${press}: ${title}` : undefined,
              )
            : "";
        const picture = item.image && pictureTag(item.image, site);
        return (
          `<div class="bpb-iacc__item bpb-item-${text(item._id)}${picture ? "" : " bpb-iacc__item--no-image"}"><div class="bpb-iacc__bg"></div><div class="bpb-iacc__overlay"></div>` +
          `<label class="bpb-iacc__toggle">${choice(`bpb-iacc-${element.id}`, i + 1 === open)}<span class="bpb-iacc__label">${escapeText(title || site.words.item(String(i + 1)))}</span></label>` +
          '<div class="bpb-iacc__content"><div class="bpb-iacc__content-inner">' +
          (title ? `<${tag} class="bpb-iacc__title">${escapeText(title)}</${tag}>` : "") +
          (words ? `<p class="bpb-iacc__desc">${lines(words)}</p>` : "") +
          (button ? `<div class="bpb-iacc__button-wrap">${button}</div>` : "") +
          "</div></div></div>"
        );
      })
      .join("");
    return `<div class="bpb-iacc bpb-iacc--click${yes(s, "collapsed_title") ? "" : " bpb-iacc--no-labels"}" role="radiogroup" aria-label="${escapeText(site.words.choose)}">${drawn}</div>`;
  },

  "before-after"(s, site, element) {
    const picture = (value: unknown) =>
      pictureTag(value, site).replace("<img", '<img class="bpb-ba__img" draggable="false"');
    const before = picture(s.before_image);
    const after = picture(s.after_image);
    if (!before || !after) return "";
    const size = (s.start as { size?: unknown } | undefined)?.size;
    const start = Math.round(Math.max(0, Math.min(100, typeof size === "number" ? size : 50)) / 10);
    const label = (which: string, words: unknown) =>
      s.labels !== "" && text(words).trim()
        ? `<span class="bpb-ba__label ${which}" aria-hidden="true">${escapeText(text(words).trim())}</span>`
        : "";
    const stops = Array.from(
      { length: 11 },
      (_, i) =>
        `<input${attributes({ type: "radio", class: "bpb-ba__stop", name: `bpb-ba-${element.id}`, "aria-label": site.words.beforeShown(String(i * 10)) })}${i === start ? " checked" : ""}>`,
    ).join("");
    return (
      `<div class="bpb-ba ${s.orientation === "vertical" ? "bpb-ba--vertical" : "bpb-ba--horizontal"} bpb-ba--labels-${oneOf(s.label_cross, ["start", "center", "end"], "center")}${s.labels === "hover" ? " bpb-ba--labels-hover" : ""}">` +
      `<div class="bpb-ba__after">${after}</div><div class="bpb-ba__before">${before}</div>` +
      label("bpb-ba__label--before", s.before_label) +
      label("bpb-ba__label--after", s.after_label) +
      `<div class="bpb-ba__stops" role="radiogroup" aria-label="${escapeText(text(s.aria_label).trim() || site.words.compare)}">${stops}</div>` +
      '<div class="bpb-ba__handle" aria-hidden="true"><span class="bpb-ba__knob"><svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M9 6.5 3.5 12 9 17.5zM15 6.5l5.5 5.5-5.5 5.5z"/></svg></span></div></div>'
    );
  },

  hotspot(s, site, element) {
    const picture = pictureTag(s.image, site, text(s.alt) || undefined);
    if (!picture) return "";
    const places = ["top", "bottom", "left", "right"];
    const usual = oneOf(s.tip_position, places, "top");
    const pins = entries(s.pins).map((pin, i) => {
      const number = String(i + 1);
      const title = text(pin.title).trim();
      const words = richText(pin.content, site);
      const link = linkAttributes(pin.link, site);
      const typed = text(pin.label).trim();
      const kind =
        pin.marker === "number" ? "number" : pin.marker === "text" && typed ? "text" : "icon";
      const face =
        kind === "number"
          ? number
          : kind === "text"
            ? escapeText(typed)
            : iconSvg(text(pin.icon)) || iconSvg("plus");
      const inside = `<span class="bpb-hotspot__face" aria-hidden="true">${face}</span><span class="bpb-hotspot__num" aria-hidden="true">${number}</span>`;
      const name = title || site.words.item(number);
      const linkHtml = (more: string) =>
        link && text(pin.link_text).trim()
          ? `<a${attributes({ class: `bpb-hotspot__tip-link${more}`, ...link })}>${escapeText(text(pin.link_text))}${newTab(link, site)}</a>`
          : "";
      const className = `bpb-hotspot__pin bpb-hotspot__pin--${kind}`;
      const says = title !== "" || words !== "";
      const id = `bpb-hs-${element.id}-${text(pin._id)}`;
      const mark = says
        ? `<button${attributes({ type: "button", class: className, popovertarget: id, "aria-label": name })}>${inside}</button>` +
          `<div${attributes({ class: "bpb-hotspot__tip", id, popover: "auto", role: "group", "aria-label": name })}>${title ? `<p class="bpb-hotspot__tip-title">${escapeText(title)}</p>` : ""}${words ? `<div class="bpb-hotspot__tip-text">${words}</div>` : ""}${linkHtml("")}</div>`
        : link
          ? `<a${attributes({ class: className, "aria-label": link.target ? `${name} ${site.words.newTab}`.trim() : name, ...link })}>${inside}</a>`
          : site.editor
            ? `<span class="${className}">${inside}</span>`
            : "";
      return {
        mark: mark
          ? `<div class="bpb-hotspot__spot bpb-item-${text(pin._id)} bpb-hotspot__spot--${oneOf(pin.position, places, usual)}">${mark}</div>`
          : "",
        row: says
          ? `<li class="bpb-hotspot__list-item"><span class="bpb-hotspot__list-num" aria-hidden="true">${number}</span><div class="bpb-hotspot__list-body">${title ? `<p class="bpb-hotspot__list-title">${escapeText(title)}</p>` : ""}${words ? `<div class="bpb-hotspot__list-text">${words}</div>` : ""}${linkHtml(" bpb-hotspot__list-link")}</div></li>`
          : "",
      };
    });
    const list = s.mobile === "list" && pins.length > 0;
    return (
      `<div class="bpb-hotspot bpb-hotspot--click${yes(s, "pulse") ? " bpb-hotspot--pulse" : ""}${yes(s, "pin_rotate_open") ? " bpb-hotspot--rotate" : ""}${list ? " bpb-hotspot--mobile-list" : ""}">` +
      `<div class="bpb-hotspot__stage">${picture.replace("<img", '<img class="bpb-hotspot__img"')}${pins.map((p) => p.mark).join("")}</div>` +
      (list ? `<ol class="bpb-hotspot__list">${pins.map((p) => p.row).join("")}</ol>` : "") +
      "</div>"
    );
  },
};
