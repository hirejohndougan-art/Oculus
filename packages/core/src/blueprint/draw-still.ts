/**
 * Blueprint's widgets that move with a script there (T-200c), in forms that
 * need none: what opens is a <details>, a number is already at its end, and
 * a bar or ring is already filled.
 */
import { text } from "./css.js";
import { TITLE_TAGS, entries } from "./draw-content.js";
import { attributes, escapeText, iconSvg, lines, oneOf, yes, type Draw } from "./draw-parts.js";
import { share } from "./draw-tables.js";
import type { TextValue } from "./types.js";

const num = (value: unknown, otherwise: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : otherwise;
const between = (value: number, least: number, most: number): number =>
  Math.max(least, Math.min(most, value));
const sizeOf = (value: unknown): number | undefined => {
  const size = (value as { size?: unknown } | undefined)?.size;
  return typeof size === "number" && Number.isFinite(size) ? size : undefined;
};

/** What goes between thousands, and before the decimals. */
const SEPARATORS: Readonly<Record<string, readonly [string, string]>> = {
  comma: [",", "."],
  dot: [".", ","],
  space: ["\u202F", ","],
  none: ["", "."],
  apostrophe: ["'", "."],
  underscore: ["_", "."],
};

/** A number as it's read: rounded, with its thousands apart. */
export function figure(value: number, decimals: number, separator = "comma"): string {
  const [thousands, point] = SEPARATORS[separator] ?? [",", "."];
  // Rounded as it's written (1.005 is 1.01), which toFixed alone doesn't do.
  const moved = Math.round(Number(`${String(Math.abs(value))}e${String(decimals)}`));
  const near = Number(`${String(moved)}e-${String(decimals)}`);
  const [whole = "0", rest] = (Number.isFinite(near) ? near : Math.abs(value))
    .toFixed(decimals)
    .split(".");
  const sign = value < 0 && near !== 0 ? "-" : "";
  return (
    sign +
    whole.replace(/\B(?=(\d{3})+$)/g, () => thousands) +
    (rest === undefined ? "" : point + rest)
  );
}

const decimalsOf = (value: unknown, most: number): number =>
  between(Math.trunc(num(value, 0)), 0, most);
const affix = (name: string, words: unknown): string =>
  text(words) ? `<span class="${name}">${escapeText(text(words))}</span>` : "";

const accordion: Draw = (s, site, element) => {
  const items = entries(s.items);
  if (items.length === 0) return "";
  const group = `bpb-acc-${element.id}`;
  const tag = oneOf(s.title_tag, TITLE_TAGS, "div");
  const left = s.icon_align === "left";
  const closed = iconSvg(text(s.icon), "bpb-icon bpb-accordion__icon-closed");
  const opened = closed && iconSvg(text(s.icon_active), "bpb-icon bpb-accordion__icon-opened");
  const icons = closed
    ? `<span class="bpb-accordion__icon${opened ? "" : " bpb-accordion__icon--rotate"}" aria-hidden="true">${closed}${opened}</span>`
    : "";
  const drawn = items
    .map((item, i) => {
      const title = text(item.title) || site.words.item(String(i + 1));
      const content = (Array.isArray(item.content) ? item.content : []) as TextValue;
      const own = attributes({
        class: `bpb-accordion__item bpb-item-${text(item._id)}`,
        id: `${group}-${String(i + 1)}`,
        // The browser itself keeps one open at a time in a group with a name.
        name: s.behavior === "multiple" ? undefined : group,
      });
      return (
        `<details${own}${yes(s, "first_open") && i === 0 ? " open" : ""}>` +
        `<summary class="bpb-accordion__summary">${left ? icons : ""}<${tag} class="bpb-accordion__title">${escapeText(title)}</${tag}>${left ? "" : icons}</summary>` +
        `<div class="bpb-accordion__content"><div class="bpb-accordion__body">${site.richText(content)}</div></div></details>`
      );
    })
    .join("");
  return `<div class="bpb-accordion bpb-accordion--icon-${left ? "left" : "right"}">${drawn}</div>`;
};

/** The kinds of message and of bar, with each kind's usual icon. */
const KINDS: Readonly<Record<string, string>> = {
  info: "info",
  success: "check-circle",
  warning: "alert",
  danger: "alert",
};

export const STILL_DRAWS: Readonly<Record<string, Draw>> = {
  accordion,
  // An accordion with other settings to begin with, and its own look.
  toggle: accordion,

  alert(s, _site, element) {
    const title = text(s.title);
    const words = text(s.description);
    if (!title.trim() && !words.trim()) return "";
    const kind = oneOf(s.type, Object.keys(KINDS), "info");
    const id = `bpb-alert-${element.id}`;
    const tag = oneOf(s.title_tag, TITLE_TAGS, "div");
    const icon = yes(s, "show_icon")
      ? `<span class="bpb-alert__icon">${iconSvg(text(s.icon)) || iconSvg(KINDS[kind] ?? "info")}</span>`
      : "";
    return (
      `<div${attributes({
        class: `bpb-alert bpb-alert--${kind} bpb-alert--side-${oneOf(s.side_position, ["left", "top", "none"], "left")}`,
        id,
        role: oneOf(s.aria_role, ["status", "alert"], title.trim() ? "region" : ""),
        "aria-labelledby": title.trim() ? `${id}-title` : undefined,
      })}>${icon}<div class="bpb-alert__content">` +
      (title.trim()
        ? `<${tag} class="bpb-alert__title" id="${id}-title">${escapeText(title)}</${tag}>`
        : "") +
      (words.trim() ? `<div class="bpb-alert__desc">${lines(words)}</div>` : "") +
      "</div></div>"
    );
  },

  "progress-bar"(s, site, element) {
    const percent = between(sizeOf(s.percent) ?? 0, 0, 100);
    const label = `${String(Number(percent.toFixed(1)))}%`;
    const id = `bpb-progress-${element.id}-label`;
    const title = text(s.title);
    const tag = oneOf(s.title_tag, TITLE_TAGS, "span");
    const said = `<span class="bpb-progress__percent" aria-hidden="true">${label}</span>`;
    const shown = yes(s, "show_percent");
    const beside = shown && s.percent_position === "title";
    const inner = text(s.inner_text);
    const head =
      title || beside
        ? `<div class="bpb-progress__head">${title ? `<${tag} class="bpb-progress__title" id="${id}">${escapeText(title)}</${tag}>` : ""}${beside ? said : ""}</div>`
        : "";
    const kind = oneOf(s.type, Object.keys(KINDS), "");
    return (
      `<div class="bpb-progress ${share(percent / 100)}${kind ? ` bpb-progress--${kind}` : ""}${yes(s, "striped") ? " bpb-progress--striped" : ""}">${head}` +
      `<div${attributes({
        class: "bpb-progress__track",
        role: "progressbar",
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": percent,
        "aria-valuetext": inner ? `${label} (${inner})` : label,
        "aria-labelledby": title ? id : undefined,
        "aria-label": title ? undefined : text(s.label) || site.words.progress,
      })}><div class="bpb-progress__bar">` +
      (inner
        ? `<span class="bpb-progress__text" aria-hidden="true">${escapeText(inner)}</span>`
        : "") +
      `${shown && !beside ? said : ""}</div></div></div>`
    );
  },

  "progress-ring"(s, site) {
    const most = num(s.max, 0) > 0 ? num(s.max, 100) : 100;
    const value = num(s.value, 0);
    const percent = between((value / most) * 100, 0, 100);
    const decimals = decimalsOf(s.decimals, 3);
    const given = sizeOf(s.thickness);
    const thick = between(given === undefined || given === 0 ? 10 : given, 1, 40);
    const track = between(sizeOf(s.track_thickness) ?? thick, 0, 40);
    const middle = oneOf(s.center, ["percent", "value", "number", "icon", "text", ""], "percent");
    const number = (n: number) =>
      `<span class="bpb-ring__num">${escapeText(figure(n, decimals))}</span>`;
    const before = text(s.prefix);
    const after = text(s.suffix);
    const typed =
      affix("bpb-ring__affix", before) + number(value) + affix("bpb-ring__affix", after);
    const inside =
      {
        percent: `${number(percent)}<span class="bpb-ring__affix">%</span>`,
        value: `${typed}<span class="bpb-ring__affix bpb-ring__of">${escapeText(site.words.ofMost(before + figure(most, decimals) + after))}</span>`,
        number: typed,
        icon: iconSvg(text(s.center_icon)),
        text: escapeText(text(s.center_text)),
      }[middle] ?? "";
    const under = text(s.sublabel).trim();
    const title = text(s.title).trim();
    const words = text(s.description).trim();
    const tag = oneOf(s.title_tag, TITLE_TAGS, "h3");
    const circle = (part: string, more: string) =>
      `<circle class="${part}" cx="60" cy="60" r="${String(60 - Math.max(thick, track) / 2)}"${more}/>`;
    return (
      `<div class="bpb-ring-wrap"><div${attributes({
        class: `bpb-ring ${share(percent / 100)}${yes(s, "reverse") ? " bpb-ring--reverse" : ""}`,
        role: "progressbar",
        "aria-valuemin": 0,
        "aria-valuemax": most,
        "aria-valuenow": value,
        "aria-valuetext": site.words.valueOf(
          figure(value, decimals),
          figure(most, decimals),
          figure(percent, 0),
        ),
        "aria-label": title || site.words.progress,
      })}><svg class="bpb-ring__svg" viewBox="0 0 120 120" aria-hidden="true" focusable="false">` +
      circle("bpb-ring__fill", "") +
      (track > 0 ? circle("bpb-ring__track", ` stroke-width="${String(track)}"`) : "") +
      circle(
        "bpb-ring__bar",
        ` stroke-width="${String(thick)}" pathLength="100"${percent > 0 ? "" : ' visibility="hidden"'}`,
      ) +
      "</svg>" +
      (inside || under
        ? `<div class="bpb-ring__center" aria-hidden="true">${inside ? `<span class="bpb-ring__value">${inside}</span>` : ""}${affix("bpb-ring__sub", under)}</div>`
        : "") +
      "</div>" +
      (title ? `<${tag} class="bpb-ring__title">${escapeText(title)}</${tag}>` : "") +
      (words ? `<p class="bpb-ring__desc">${lines(words)}</p>` : "") +
      "</div>"
    );
  },

  counter(s) {
    const place = oneOf(s.title_position, ["below", "above", "start", "end"], "below");
    const tag = oneOf(s.title_tag, TITLE_TAGS, "div");
    const number = `<span class="bpb-counter__number-wrap">${affix("bpb-counter__prefix", s.prefix)}<span class="bpb-counter__number">${escapeText(figure(num(s.end, 0), decimalsOf(s.decimals, 4), text(s.separator)))}</span>${affix("bpb-counter__suffix", s.suffix)}</span>`;
    const title = text(s.title)
      ? `<${tag} class="bpb-counter__title">${escapeText(text(s.title))}</${tag}>`
      : "";
    const first = place === "above" || place === "start";
    return `<div class="bpb-counter bpb-counter--title-${place}">${first ? title + number : number + title}</div>`;
  },

  "stats-grid"(s) {
    const items = entries(s.items);
    if (items.length === 0) return "";
    const tag = oneOf(s.label_tag, TITLE_TAGS, "div");
    const drawn = items
      .map((item) => {
        const icon = iconSvg(text(item.icon));
        const words = text(item.description).trim();
        return (
          `<div class="bpb-stats__item bpb-item-${text(item._id)}">` +
          (icon ? `<span class="bpb-stats__icon" aria-hidden="true">${icon}</span>` : "") +
          `<div class="bpb-stats__text"><div class="bpb-stats__number">${affix("bpb-stats__affix", item.prefix)}<span class="bpb-stats__value">${escapeText(figure(num(item.number, 0), decimalsOf(s.decimals, 4), text(s.separator)))}</span>${affix("bpb-stats__affix", item.suffix)}</div>` +
          (text(item.label)
            ? `<${tag} class="bpb-stats__label">${escapeText(text(item.label))}</${tag}>`
            : "") +
          (words ? `<p class="bpb-stats__desc">${lines(words)}</p>` : "") +
          "</div></div>"
        );
      })
      .join("");
    return `<div class="bpb-stats bpb-stats--icon-${s.icon_position === "left" ? "left" : "top"}${yes(s, "dividers") ? " bpb-stats--dividers" : ""}${yes(s, "label_first") ? " bpb-stats--label-first" : ""}">${drawn}</div>`;
  },
};
