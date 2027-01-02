/**
 * Draws a page built with Blueprint's editor (T-199e, D-634): each element's
 * markup as Blueprint's PHP writes it, for the public site and the editor's
 * canvas alike. Every typed word is escaped; there is no HTML in what is
 * stored, no inline style and no script here. draw.test.ts compares it with
 * Blueprint's own answers.
 */
import { SHAPES } from "./art.js";
import { drawsNothing, withoutBlanks } from "./empty.js";
import { colorCss, text } from "./css.js";
import { CHOSEN_DRAWS } from "./draw-chosen.js";
import { CARD_DRAWS } from "./draw-cards.js";
import { CREDIT_DRAWS } from "./draw-credits.js";
import { SOURCE_DRAWS, pageSources } from "./draw-sources.js";
import { CONTENT_DRAWS } from "./draw-content.js";
import { PROMOTION_DRAWS } from "./draw-promotion.js";
import { PRESSED_DRAWS } from "./draw-pressed.js";
import { SCROLL_DRAWS, headingId, pageHeadings } from "./draw-scroll.js";
import { SHOWN_DRAWS } from "./draw-shown.js";
import { CHART_DRAWS } from "./draw-chart.js";
import { PATH_DRAWS } from "./draw-paths.js";
import { SITE_DRAWS } from "./draw-site.js";
import { STILL_DRAWS } from "./draw-still.js";
import { TABLE_DRAWS } from "./draw-tables.js";
import {
  attributes,
  escapeText,
  iconSvg,
  linkAttributes,
  linked,
  newTab,
  oneOf,
  sourceLine,
  yes,
  type Attributes,
  type Draw,
  type DrawSite,
} from "./draw-parts.js";
import { filled, widgetNameOf } from "./settings.js";
import type { PageElement, PictureValue, Settings, TextValue, WidgetElement } from "./types.js";

export { escapeText, iconSvg, type DrawnPicture, type DrawSite } from "./draw-parts.js";

const TRANSFORMS = ["rotate", "scale", "x", "y", "skew_x", "skew_y"].flatMap((k) =>
  ["_tr_", "_tr_hover_"].flatMap((p) => ["", "_tablet", "_mobile"].map((d) => `${p}${k}${d}`)),
);

function sharedClasses(s: Settings): readonly string[] {
  const out: string[] = [];
  if (text(s._badge).trim())
    out.push(
      `bpb-badge--${text(s._badge_style) || "pill"}`,
      `bpb-badge--${text(s._badge_pos) || "top-right"}`,
    );
  for (const device of ["desktop", "tablet", "mobile"])
    if (yes(s, `_hide_${device}`)) out.push(`bpb-hidden-${device}`);
  if (s._animation === "fadeIn") {
    out.push("bpb-fade");
    if (text(s._animation_duration)) out.push(`bpb-fade--${text(s._animation_duration)}`);
  }
  const moved = TRANSFORMS.some(
    (k) => typeof (s[k] as { size?: unknown } | undefined)?.size === "number",
  );
  const flipped = ["_tr_flip_h", "_tr_flip_v", "_tr_hover_flip_h", "_tr_hover_flip_v"];
  if (moved || flipped.some((k) => yes(s, k))) out.push("bpb-has-transform");
  return out;
}

function hasOverlay(s: Settings): boolean {
  return ["overlay", "overlay_hover"].some((key) => {
    const o = s[key] as Settings | undefined;
    return o !== undefined && (colorCss(o.color) !== "" || !!o.image || o.type === "gradient");
  });
}

function shapesHtml(s: Settings): string {
  return ["top", "bottom"]
    .map((side) => {
      const name = text(s[`shape_${side}`]);
      const layers = Object.hasOwn(SHAPES, name) ? SHAPES[name] : undefined;
      if (!layers) return "";
      const invert = yes(s, `shape_${side}_invert`);
      const paths = layers
        .map(([solid, d]) => {
          const opacity = solid < 1 ? ` opacity="${String(solid)}"` : "";
          return invert
            ? `<path fill="currentColor"${opacity} fill-rule="evenodd" d="M0 0H1000V100H0Z${d}"/>`
            : `<path fill="currentColor"${opacity} d="${d}"/>`;
        })
        .join("");
      const drawing = invert ? `<g transform="matrix(1 0 0 -1 0 100)">${paths}</g>` : paths;
      const flip = yes(s, `shape_${side}_flip`) ? " bpb-shape--flip" : "";
      return `<div class="bpb-shape bpb-shape-${side}${flip}${invert ? " bpb-shape--invert" : ""}" aria-hidden="true"><svg viewBox="0 0 1000 100" preserveAspectRatio="none">${drawing}</svg></div>`;
    })
    .join("");
}

/** The wrapper's attributes; the canvas finds an element by its ID here. */
function wrapper(
  element: PageElement,
  s: Settings,
  classes: readonly string[],
  site: DrawSite,
): Attributes {
  return {
    class: ["bpb-el", ...classes, `bpb-el-${element.id}`, ...sharedClasses(s)].join(" "),
    "data-bpb-badge": text(s._badge).trim(),
    ...(site.editor
      ? {
          "data-id": element.id,
          "data-type": element.elType,
          "data-widget": element.elType === "widget" ? element.widgetType : undefined,
          "data-inner": element.elType === "section" && element.isInner ? "1" : undefined,
          "data-bpb-draft": yes(s, "_draft") ? "1" : undefined,
        }
      : {}),
  };
}

const TAGS = ["section", "div", "article", "aside"];

function drawElement(element: PageElement, site: DrawSite): string {
  const s = filled(element);
  if (!site.editor && yes(s, "_draft")) return "";
  if (element.elType === "widget") return drawWidget(element, s, site);
  const children = drawBlueprint(element.elements, site);
  if (!site.editor && drawsNothing(element, children)) return "";
  if (element.elType === "section") {
    const tag = oneOf(s.html_tag, TAGS, element.isInner ? "div" : "section");
    const classes = [
      "bpb-section",
      element.isInner ? "bpb-inner-section" : "bpb-top-section",
      `bpb-section--${s.content_width === "full" ? "full" : "boxed"}`,
      `bpb-gap--${text(s.gap) || "default"}`,
      ...(text(s.height) ? [`bpb-section--height-${text(s.height)}`] : []),
      ...(!element.isInner && yes(s, "stretch") ? ["bpb-section--stretched"] : []),
      ...["tablet", "mobile"]
        .filter((d) => yes(s, `reverse_${d}`))
        .map((d) => `bpb-section--reverse-${d}`),
      ...(text(s.sticky) ? ["bpb-sticky"] : []),
      ...(site.boxed?.has(element.id) === true ? ["bpb-boxed"] : []),
    ];
    const overlay = hasOverlay(s) ? '<div class="bpb-overlay" aria-hidden="true"></div>' : "";
    return `<${tag}${attributes(wrapper(element, s, classes, site))}>${overlay}${shapesHtml(s)}<div class="bpb-container">${children}</div></${tag}>`;
  }
  if (element.elType === "column") {
    const tag = oneOf(s.html_tag, TAGS, "div");
    const overlay = hasOverlay(s) ? '<div class="bpb-overlay" aria-hidden="true"></div>' : "";
    return `<${tag}${attributes(wrapper(element, s, ["bpb-column"], site))}><div class="bpb-column__wrap">${overlay}${children}</div></${tag}>`;
  }
  const grid = s.display === "grid";
  // A link round another link, or round anything else that is pressed or played,
  // isn't a page a browser can make sense of.
  const link = /<(?:a|button|input|select|textarea|summary|iframe|audio|video)\b/.test(children)
    ? undefined
    : linkAttributes(s.link, site);
  const tag = link ? "a" : oneOf(s.html_tag, TAGS, "div");
  const classes = [
    "bpb-con",
    `bpb-con--${s.content_width === "boxed" ? "boxed" : "full"}`,
    `bpb-con--${grid ? "grid" : "flex"}`,
    ...(!grid && text(s.flex_direction).startsWith("row") ? ["bpb-con--row"] : []),
    ...(element.elements.length === 0 ? ["bpb-con--empty"] : []),
  ];
  const overlay = hasOverlay(s) ? '<span class="bpb-overlay" aria-hidden="true"></span>' : "";
  return `<${tag}${attributes({ ...wrapper(element, s, classes, site), ...link })}>${overlay}${shapesHtml(s)}<div class="bpb-con__inner">${children}${link ? newTab(link, site) : ""}</div></${tag}>`;
}

function drawWidget(element: WidgetElement, s: Settings, site: DrawSite): string {
  const draw = Object.hasOwn(DRAWS, element.widgetType) ? DRAWS[element.widgetType] : undefined;
  let inner = (draw ? draw(s, site, element) : site.own(element, s)) ?? "";
  if (inner === "") {
    if (!site.editor) return "";
    inner = `<div class="bpb-empty-widget">${escapeText(site.words.widget(widgetNameOf(element)))}</div>`;
  }
  const classes = ["bpb-widget", `bpb-widget-${element.widgetType}`];
  return `<div${attributes(wrapper(element, s, classes, site))}><div class="bpb-widget__inner">${inner}</div></div>`;
}

const DRAWS: Readonly<Record<string, Draw>> = {
  ...CONTENT_DRAWS,
  ...PROMOTION_DRAWS,
  ...TABLE_DRAWS,
  ...STILL_DRAWS,
  ...PRESSED_DRAWS,
  ...CHOSEN_DRAWS,
  ...SCROLL_DRAWS,
  ...SHOWN_DRAWS,
  ...SITE_DRAWS,
  ...CHART_DRAWS,
  ...PATH_DRAWS,
  ...CREDIT_DRAWS,
  ...CARD_DRAWS,
  ...SOURCE_DRAWS,

  heading(s, site, element) {
    const title = text(s.title);
    if (!title.trim()) return "";
    const tag = oneOf(s.tag, ["h2", "h3", "h4", "h5", "h6", "div", "span", "p"], "h2");
    const fill = s.gradient_text as Settings | undefined;
    const filledIn = fill && (fill.type === "gradient" || fill.image);
    const words = escapeText(title).replace(/\n/g, "<br>");
    // A table of contents on the page links to it.
    const id = site.headings?.some((h) => h.id === element.id)
      ? ` id="${headingId(element.id)}"`
      : "";
    return `<${tag}${id} class="bpb-heading${filledIn ? " bpb-heading--fill" : ""}">${linked(words, s.link, site)}</${tag}>`;
  },

  "text-editor"(s, site) {
    const content = Array.isArray(s.editor) ? (s.editor as TextValue) : [];
    if (content.length === 0) return "";
    const cap = yes(s, "drop_cap");
    const view = oneOf(s.drop_cap_view, ["stacked", "framed"], "");
    return `<div class="bpb-text${cap ? " bpb-text--drop-cap" : ""}${cap && view ? ` bpb-text--dc-${view}` : ""}">${site.richText(content)}</div>`;
  },

  "button-group"(s, site) {
    const size = oneOf(s.size, ["xs", "sm", "md", "lg", "xl"], "md");
    const hover = text(s.btn_hover_animation);
    const buttons = (Array.isArray(s.buttons) ? (s.buttons as readonly Settings[]) : [])
      .map((b) => {
        const words = text(b.text);
        const icon = iconSvg(text(b.icon), "bpb-icon bpb-button__icon");
        if (!words.trim() && !icon) return "";
        const link = linkAttributes(b.link, site);
        // Nowhere to go: the visitor isn't shown a button that does nothing.
        if (!link && !site.editor) return "";
        const label = words ? `<span class="bpb-button__text">${escapeText(words)}</span>` : "";
        const inner = b.icon_position === "before" ? icon + label : label + icon;
        const all: Attributes = {
          class: [
            "bpb-button",
            `bpb-button--${size}`,
            "bpb-bgroup__btn",
            `bpb-bgroup__btn--${oneOf(b.variant, ["primary", "secondary", "outline", "text"], "primary")}`,
            `bpb-item-${text(b._id)}`,
            ...(hover ? [`bpb-hover-${hover}`] : []),
          ].join(" "),
          ...link,
          "aria-label": text(b.aria).trim() || (words ? undefined : text(b.icon)),
        };
        return link
          ? `<a${attributes(all)}>${inner}${newTab(link, site)}</a>`
          : `<span${attributes({ ...all, role: "link", "aria-disabled": "true" })}>${inner}</span>`;
      })
      .join("");
    if (!buttons)
      return site.editor
        ? `<div class="bpb-empty-widget">${escapeText(site.words.addButtons)}</div>`
        : "";
    const label = text(s.label).trim();
    const classes = `bpb-bgroup${yes(s, "stack_mobile") ? " bpb-bgroup--stack" : ""}${yes(s, "equal") ? " bpb-bgroup--equal" : ""}`;
    return `<div${attributes({ class: classes, role: label && "group", "aria-label": label })}>${buttons}</div>`;
  },

  "icon-list"(s, site) {
    const items = (Array.isArray(s.items) ? (s.items as readonly Settings[]) : [])
      .map((item) => {
        const words = text(item.text);
        const icon = iconSvg(text(item.icon));
        if (!words && !icon) return "";
        const inner =
          (icon ? `<span class="bpb-icon-list__icon">${icon}</span>` : "") +
          (words ? `<span class="bpb-icon-list__text">${escapeText(words)}</span>` : "");
        const link = linkAttributes(item.link, site);
        const drawn = link
          ? `<a${attributes({ ...link, class: "bpb-icon-list__link", "aria-label": words ? "" : site.words.link })}>${inner}${newTab(link, site)}</a>`
          : `<span class="bpb-icon-list__link">${inner}</span>`;
        return `<li class="bpb-icon-list__item bpb-item-${text(item._id)}">${drawn}</li>`;
      })
      .join("");
    if (!items) return "";
    const line = oneOf(s.link_underline, ["always", "never"], "");
    return `<ul class="bpb-icon-list bpb-icon-list--${s.layout === "inline" ? "inline" : "stacked"}${yes(s, "divider") ? " bpb-icon-list--divider" : ""}${line ? ` bpb-icon-list--underline-${line}` : ""}" role="list">${items}</ul>`;
  },

  "search-form"(s, site, element) {
    const id = `bpb-search-${element.id}`;
    const label = text(s.label).trim() || site.words.search;
    const button = oneOf(s.button, ["icon", "text", "icon_text", "none"], "icon");
    const layout =
      button === "none" ? "inline" : oneOf(s.layout, ["inline", "joined", "stacked"], "inline");
    const icon = iconSvg(text(s.button_icon)) || iconSvg("search");
    const words = escapeText(text(s.button_text).trim() || site.words.search);
    const shown = {
      none: "",
      icon: `${icon}<span class="screen-reader-text">${words}</span>`,
      text: `<span class="bpb-search__button-text">${words}</span>`,
      icon_text: `${icon}<span class="bpb-search__button-text">${words}</span>`,
    }[button];
    const press = shown ? `<button type="submit" class="bpb-search__button">${shown}</button>` : "";
    const fieldIcon =
      yes(s, "input_icon") && (button === "text" || button === "none")
        ? `<span class="bpb-search__field-icon">${iconSvg("search")}</span>`
        : "";
    const input = `<input${attributes({
      type: "search",
      id,
      class: "bpb-search__input",
      name: site.search.name,
      value: yes(s, "prefill") && !site.editor ? site.search.value : "",
      placeholder: text(s.placeholder),
      autocomplete: "off",
    })}>`;
    const box = `<div class="bpb-search__box">${fieldIcon}${input}`;
    return (
      `<div class="bpb-search-wrap"><form${attributes({ role: "search", method: "get", class: `bpb-search bpb-search--${layout} bpb-search--btn-${button}`, action: site.search.action })}>` +
      `<label for="${id}" class="bpb-search__label${yes(s, "show_label") ? "" : " screen-reader-text"}">${escapeText(label)}</label>` +
      `<div class="bpb-search__row">${layout === "inline" ? `${box}${press}</div>` : `${box}</div>${press}`}</div></form></div>`
    );
  },

  image(s, site) {
    const chosen = s.image as PictureValue | undefined;
    const picture = chosen && site.picture(chosen);
    if (!chosen || !picture) return "";
    const alt = yes(s, "decorative") ? "" : text(s.alt) || (chosen.alt ?? picture.alt ?? "");
    const hover = text(s.hover_animation);
    let html = `<img${attributes({
      class: hover && `bpb-hover-${hover}`,
      src: picture.src,
      srcset: picture.srcset,
      sizes: picture.sizes,
      width: picture.width,
      height: picture.height,
      alt,
      loading: "lazy",
    })}>`;
    // A link needs a name: a picture with an empty description gives it none.
    if (s.link_to === "custom")
      html = linked(html, s.link, site, {
        "aria-label": alt ? "" : (picture.title ?? site.words.link),
      });
    const caption = s.caption_source === "custom" ? text(s.caption) : "";
    const source = sourceLine(chosen, picture, site);
    if (source) {
      const said = caption && `<span class="bpb-caption">${escapeText(caption)}</span>`;
      return `<figure class="bpb-image">${html}<figcaption>${said}${source}</figcaption></figure>`;
    }
    return caption
      ? `<figure class="bpb-image">${html}<figcaption>${escapeText(caption)}</figcaption></figure>`
      : `<div class="bpb-image">${html}</div>`;
  },

  spacer: () => '<div class="bpb-spacer" aria-hidden="true"></div>',

  divider(s) {
    const style = text(s.style) || "solid";
    const pattern = ["solid", "dotted", "dashed"].includes(style)
      ? ""
      : ` bpb-divider--pattern bpb-divider--p-${style}`;
    let middle = "";
    if (s.element === "text" && text(s.text))
      middle = `<span class="bpb-divider__element">${escapeText(text(s.text))}</span>`;
    else if (s.element === "icon" && text(s.icon)) {
      const view = oneOf(s.icon_view, ["stacked", "framed"], "");
      const icon = iconSvg(text(s.icon));
      middle = view
        ? `<span class="bpb-divider__element bpb-divider__element--${view}"><span class="bpb-divider__icon">${icon}</span></span>`
        : `<span class="bpb-divider__element">${icon}</span>`;
    }
    const line = '<span class="bpb-divider__line"></span>';
    if (!middle) return `<div class="bpb-divider${pattern}" role="separator">${line}</div>`;
    const side = oneOf(s.element_position, ["left", "right"], "");
    return `<div class="bpb-divider${pattern} bpb-divider--with-element${side ? ` bpb-divider--el-${side}` : ""}" role="separator">${line}${middle}${line}</div>`;
  },
};

/** These elements' markup, in order. */
export function drawBlueprint(elements: readonly PageElement[], site: DrawSite): string {
  const known = {
    ...site,
    headings: site.headings ?? pageHeadings(elements),
    sources: site.sources ?? pageSources(elements, site),
  };
  // A section inside has its own blanks left out by the one around it.
  const shown = site.editor || site.headings !== undefined ? elements : withoutBlanks(elements);
  return shown.map((element) => drawElement(element, known)).join("");
}
