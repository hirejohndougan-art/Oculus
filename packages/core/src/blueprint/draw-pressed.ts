/**
 * Blueprint's tabs, turning boxes, tooltips, opening hours, tables and bars
 * (T-200c), with no script: a tab is a choice, a tooltip opens as the
 * browser's own popover, and the page's scrolling moves the progress bar.
 */
import { text } from "./css.js";
import { TITLE_TAGS, entries, iconMark } from "./draw-content.js";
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
  type Draw,
  type DrawSite,
} from "./draw-parts.js";
import { buttonHtml } from "./draw-promotion.js";
import type { Settings, TextValue } from "./types.js";

export const richText = (value: unknown, site: DrawSite): string =>
  site.richText((Array.isArray(value) ? value : []) as TextValue);

function tabLabel(item: Settings, title: string, after: boolean): string {
  const label = `<span class="bpb-tabs__label">${escapeText(title)}</span>`;
  const usual = iconSvg(text(item.icon));
  const chosen = iconSvg(text(item.icon_active));
  const icons =
    (usual
      ? `<span class="bpb-tabs__icon${chosen ? " bpb-tabs__icon--normal" : ""}">${usual}</span>`
      : "") +
    (chosen ? `<span class="bpb-tabs__icon bpb-tabs__icon--active">${chosen}</span>` : "");
  return after ? label + icons : icons + label;
}

/** Cells typed with | between them. */
const piped = (line: string): readonly string[] => line.split("|").map((c) => c.trim());

/** Rows of comma-separated values, as a spreadsheet writes them: quoted cells may hold anything. */
export function csvRows(csv: string, delimiter: string): readonly (readonly string[])[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.length > 1 || row[0] !== "") rows.push(row);
    row = [];
    cell = "";
  };
  const all = csv.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < all.length; i += 1) {
    const c = all.charAt(i);
    if (quoted) {
      if (c !== '"') cell += c;
      else if (all[i + 1] === '"') {
        cell += c;
        i += 1;
      } else quoted = false;
    } else if (c === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (c === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (c === "\n") endRow();
    else cell += c;
  }
  endRow();
  return rows;
}

interface Table {
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly footer: readonly string[];
}

function tableOf(s: Settings): Table {
  let rows: (readonly string[])[];
  let header: readonly string[] = [];
  if (s.source === "text" || s.source === "csv") {
    const between = text(s.delimiter) === "tab" ? "\t" : oneOf(s.delimiter, [",", ";", "|"], ",");
    rows =
      s.source === "csv"
        ? [...csvRows(text(s.csv_text), between)]
        : text(s.rows_text)
            .split(/\r\n|\r|\n/)
            .filter((l) => l.trim() !== "")
            .map(piped);
    if (yes(s, "first_row_header")) header = rows.shift() ?? [];
  } else {
    if (text(s.header).trim()) header = piped(text(s.header).trim());
    rows = entries(s.rows).flatMap((r) => (text(r.cells).trim() ? [piped(text(r.cells))] : []));
  }
  const footer = yes(s, "footer_row") && rows.length > 1 ? (rows.pop() ?? []) : [];
  return { header, rows, footer };
}

/** Figures, with their currency, percent or thousands: a column of them lines up on the right. */
const FIGURE = /^[\s(]*[-+−]?[$€£¥₹]?\s?[-+−]?\d[\d,.\s\u00A0\u202F]*(?:%|[kKmMbB])?\)?\s*$/u;
const ADDRESS = /(https?:\/\/[^\s<>"]+|www\.[^\s<>"]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/;

/** An address without the punctuation after it; a bracket it opened itself is its own: …/Bay_(Texas). */
function addressIn(part: string): string {
  let address = part;
  for (;;) {
    const last = address.at(-1) ?? "";
    const own =
      (last === ")" && address.split("(").length >= address.split(")").length) ||
      (last === "]" && address.split("[").length >= address.split("]").length);
    if (own || !/[.,;:!?)\]]/.test(last)) return address;
    address = address.slice(0, -1);
  }
}

/** Words with their web and email addresses made links. */
function withLinks(words: string): string {
  return words
    .split(ADDRESS)
    .map((part, i) => {
      if (i % 2 === 0) return escapeText(part);
      const address = addressIn(part);
      const start = /^https?:/.test(address)
        ? ""
        : address.startsWith("www.")
          ? "https://"
          : "mailto:";
      return `<a href="${escapeText(start + address)}">${escapeText(address)}</a>${escapeText(part.slice(address.length))}`;
    })
    .join("");
}

export const PRESSED_DRAWS: Readonly<Record<string, Draw>> = {
  tabs(s, site, element) {
    const items = entries(s.tabs);
    if (items.length === 0) return "";
    const direction = s.direction === "vertical" ? "vertical" : "horizontal";
    const icon = oneOf(s.icon_position, ["before", "above", "after"], "before");
    const own = (item: Settings) => ` bpb-item-${text(item._id)}`;
    const nav = items
      .map((item, i) => {
        const title = text(item.title) || site.words.item(String(i + 1));
        return `<label class="bpb-tabs__tab${own(item)}"><input type="radio" class="screen-reader-text" name="bpb-tabs-${element.id}"${i === 0 ? " checked" : ""}>${tabLabel(item, title, icon === "after")}</label>`;
      })
      .join("");
    const panels = items
      .map(
        (item) => `<div class="bpb-tabs__panel${own(item)}">${richText(item.content, site)}</div>`,
      )
      .join("");
    return (
      `<div class="bpb-tabs bpb-tabs--${direction} bpb-tabs--align-${oneOf(s.tabs_align, ["start", "center", "end", "stretch"], "start")} bpb-tabs--icon-${icon}${s.nav_position === "after" ? " bpb-tabs--nav-after" : ""}">` +
      `<div class="bpb-tabs__nav" role="radiogroup" aria-label="${escapeText(site.words.tabs)}">${nav}</div><div class="bpb-tabs__panels">${panels}</div></div>`
    );
  },

  "flip-box"(s, site) {
    const tag = oneOf(s.title_tag, TITLE_TAGS, "h3");
    const link = linkAttributes(s.link, site);
    const whole = s.link_scope === "box" && link !== undefined;
    const picture = s.graphic === "image" ? pictureTag(s.graphic_image, site) : "";
    const mark = s.graphic === "icon" && iconSvg(text(s.icon)) ? iconMark(s) : picture;
    const side = (title: string, words: string) =>
      (title ? `<${tag} class="bpb-flip-box__title">${escapeText(title)}</${tag}>` : "") +
      (words ? `<p class="bpb-flip-box__desc">${lines(words)}</p>` : "");
    const front =
      (mark ? `<div class="bpb-flip-box__graphic">${mark}</div>` : "") +
      side(text(s.front_title), text(s.front_desc));
    const words = text(s.button_text);
    const about = text(s.back_title);
    const hover = text(s.btn_hover_animation);
    const button = !words
      ? ""
      : whole
        ? `<span class="bpb-button bpb-button--${oneOf(s.button_size, ["xs", "sm", "md", "lg", "xl"], "sm")}${hover ? ` bpb-hover-${hover}` : ""}"><span class="bpb-button__text">${escapeText(words)}</span></span>`
        : buttonHtml(words, s, site, "", about ? `${words}: ${about}` : undefined);
    const back =
      side(about, text(s.back_desc)) +
      (button ? `<div class="bpb-flip-box__button-wrap">${button}</div>` : "");
    if (!front && !back) return "";
    const effect = oneOf(
      s.effect,
      ["flip", "slide", "push", "zoom-in", "zoom-out", "fade"],
      "flip",
    );
    const className = `bpb-flip-box bpb-flip-box--${effect} bpb-flip-box--dir-${oneOf(s.direction, ["left", "right", "up", "down"], "left")}${effect === "flip" && yes(s, "depth") ? " bpb-flip-box--3d" : ""}`;
    const layer = (name: string, inside: string) =>
      `<div class="bpb-flip-box__layer ${name}"><div class="bpb-flip-box__overlay"></div><div class="bpb-flip-box__inner">${inside}</div></div>`;
    const both = layer("bpb-flip-box__front", front) + layer("bpb-flip-box__back", back);
    if (whole)
      return `<a${attributes({ class: className, ...link })}>${both}${newTab(link, site)}</a>`;
    // With no button to reach on its back, the box itself is reached with the keyboard, and turns.
    return `<div class="${className}"${button && link ? "" : ' tabindex="0"'}>${both}</div>`;
  },

  tooltip(s, site, element) {
    const kind = oneOf(s.trigger_type, ["text", "icon", "button"], "text");
    const words = text(s.text);
    if (kind !== "icon" && !words.trim()) return "";
    const says = richText(s.content, site);
    const id = `bpb-tip-${element.id}`;
    const icon =
      kind === "text" ? "" : iconSvg(text(s.icon)) || (kind === "icon" ? iconSvg("info") : "");
    const trigger = `<button${attributes({
      type: "button",
      class: `bpb-tooltip__trigger${kind === "button" ? " bpb-button bpb-button--sm" : ""}`,
      popovertarget: id,
      "aria-label":
        kind === "icon" ? text(s.icon_label).trim() || site.words.moreInformation : undefined,
    })}>${icon}${kind === "icon" ? "" : `<span class="bpb-tooltip__text">${escapeText(words)}</span>`}</button>`;
    const place = oneOf(
      s.placement,
      ["top", "bottom", "left", "right"].flatMap((p) => [p, `${p}-start`, `${p}-end`]),
      "top",
    );
    const before = kind === "text" ? text(s.before).trim() : "";
    const after = kind === "text" ? text(s.after).trim() : "";
    return `<div class="bpb-tooltip-wrap">${before ? `${escapeText(before)} ` : ""}<span class="bpb-tooltip bpb-tooltip--${kind} bpb-tooltip--${place}">${trigger}<span class="bpb-tooltip__bubble" id="${id}" popover="auto">${says}</span></span>${after ? ` ${escapeText(after)}` : ""}</div>`;
  },

  "business-hours"(s) {
    const rows = entries(s.rows);
    if (rows.length === 0) return "";
    const title = text(s.title).trim();
    const tag = oneOf(s.title_tag, TITLE_TAGS, "h3");
    const drawn = rows
      .map((row) => {
        const closed = yes(row, "closed");
        return `<div class="bpb-hours__row bpb-item-${text(row._id)}${closed ? " is-closed" : ""}"><dt class="bpb-hours__day">${escapeText(text(row.day))}</dt><dd class="bpb-hours__time">${escapeText(text(closed ? s.closed_text : row.hours))}</dd></div>`;
      })
      .join("");
    return (
      `<div class="bpb-hours${yes(s, "striped") ? " bpb-hours--striped" : ""}${yes(s, "leader") ? " bpb-hours--leader" : ""}${s.time_align === "left" ? " bpb-hours--inline" : ""}">` +
      (title
        ? `<div class="bpb-hours__header"><${tag} class="bpb-hours__title">${escapeText(title)}</${tag}></div>`
        : "") +
      `<dl class="bpb-hours__list">${drawn}</dl></div>`
    );
  },

  "data-table"(s, site, element) {
    const { header, rows, footer } = tableOf(s);
    if (header.length === 0 && rows.length === 0) return "";
    const width = Math.max(header.length, footer.length, ...rows.map((r) => r.length));
    const columns = Array.from({ length: width }, (_, c) => c);
    const figures = columns.map((c) => {
      const filled = rows.map((r) => r[c] ?? "").filter((v) => v !== "");
      return yes(s, "numbers_right") && filled.length > 0 && filled.every((v) => FIGURE.test(v));
    });
    const cell = (c: number, words: string, scope: string, links: boolean) =>
      `<${scope ? "th" : "td"}${attributes({ scope, class: figures[c] ? "bpb-dtable__num" : "" })}>${links ? withLinks(words) : escapeText(words)}</${scope ? "th" : "td"}>`;
    const row = (cells: readonly string[]) =>
      `<tr>${columns.map((c) => cell(c, cells[c] ?? "", c === 0 && yes(s, "row_headers") ? "row" : "", yes(s, "autolink"))).join("")}</tr>`;
    const id = `bpb-dtable-${element.id}`;
    const caption = text(s.caption).trim();
    return (
      `<div class="bpb-dtable${yes(s, "striped") ? " bpb-dtable--striped" : ""}${yes(s, "hover_rows") ? " bpb-dtable--hover" : ""}">` +
      `<div${attributes({
        class: "bpb-dtable__scroll",
        role: "region",
        tabindex: "0",
        "aria-labelledby": caption ? `${id}-caption` : undefined,
        "aria-label": caption ? undefined : site.words.table,
      })}><table class="bpb-dtable__table" id="${id}">` +
      (caption
        ? `<caption class="bpb-dtable__caption${yes(s, "caption_visible") ? "" : " screen-reader-text"}" id="${id}-caption">${escapeText(caption)}</caption>`
        : "") +
      (header.length > 0
        ? `<thead><tr>${columns.map((c) => cell(c, header[c] ?? "", "col", false)).join("")}</tr></thead>`
        : "") +
      `<tbody>${rows.map(row).join("")}</tbody>` +
      (footer.length > 0 ? `<tfoot>${row(footer)}</tfoot>` : "") +
      "</table></div></div>"
    );
  },

  "progress-tracker"(s, site) {
    const ring = s.type === "ring";
    const place = ring
      ? oneOf(
          s.ring_position,
          ["bottom-right", "bottom-left", "top-right", "top-left", "inline"],
          "bottom-right",
        )
      : oneOf(s.position, ["top", "bottom", "inline"], "top");
    const kept = site.editor
      ? " bpb-ptrack--editor bpb-p--45"
      : place === "inline"
        ? ""
        : " bpb-ptrack--fixed";
    // It only repeats what the scroll bar says, so it isn't read out.
    return `<div class="bpb-ptrack bpb-ptrack--${ring ? "ring" : "bar"} bpb-ptrack--${place}${kept}${!ring && s.direction === "rtl" ? " bpb-ptrack--rtl" : ""}" aria-hidden="true">${
      ring
        ? '<span class="bpb-ptrack__ring"><svg viewBox="0 0 48 48" focusable="false"><circle class="bpb-ptrack__ring-track" cx="24" cy="24" r="20"/><circle class="bpb-ptrack__bar" cx="24" cy="24" r="20" pathLength="100"/></svg></span>'
        : '<span class="bpb-ptrack__track"><span class="bpb-ptrack__fill"></span></span>'
    }</div>`;
  },

  "notification-bar"(s, site) {
    const words = text(s.text).trim();
    const button = text(s.button_text).trim();
    const link = linkAttributes(s.link, site);
    // A button that leads nowhere visitors may go isn't drawn, and alone it leaves no empty bar.
    if (!words && !(button && (link || site.editor))) return "";
    const icon = iconSvg(text(s.icon));
    const look =
      s.button_style === "link"
        ? "bpb-nbar__button--link"
        : "bpb-button bpb-button--sm bpb-nbar__button--button";
    const hover = text(s.btn_hover_animation);
    return (
      `<div class="bpb-nbar bpb-nbar--inline" role="region" aria-label="${escapeText(site.words.announcement)}"><div class="bpb-nbar__inner">` +
      (icon ? `<span class="bpb-nbar__icon" aria-hidden="true">${icon}</span>` : "") +
      (words ? `<p class="bpb-nbar__text">${lines(words)}</p>` : "") +
      (button && link
        ? `<a${attributes({ class: `bpb-nbar__button ${look}${hover ? ` bpb-hover-${hover}` : ""}`, ...link })}>${escapeText(button)}${newTab(link, site)}</a>`
        : "") +
      "</div></div>"
    );
  },
};
