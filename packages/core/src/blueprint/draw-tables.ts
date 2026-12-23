/**
 * Blueprint's reviews, comparisons, instructions, copyright line and swapped
 * pictures (T-200, group 3), drawn as its PHP draws them, with no script.
 */
import { text } from "./css.js";
import { TITLE_TAGS, entries } from "./draw-content.js";
import {
  attributes,
  escapeText,
  iconSvg,
  linkAttributes,
  newTab,
  oneOf,
  pictureTag,
  yes,
  type Draw,
  type DrawSite,
} from "./draw-parts.js";
import type { Settings, TextValue } from "./types.js";

/** A list typed one to a line. */
const typedLines = (value: unknown): readonly string[] =>
  text(value)
    .split(/\r\n|\r|\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "");

/** The class that says how much of a whole something is, to the nearest hundredth. */
export const share = (part: number): string =>
  `bpb-p--${String(Math.round(Math.max(0, Math.min(1, part)) * 100))}`;

const hoverClass = (s: Settings): string =>
  text(s.btn_hover_animation) ? ` bpb-hover-${text(s.btn_hover_animation)}` : "";

function scoreHtml(total: number, scale: number, style: string, site: DrawSite): string {
  const shown = total.toFixed(scale === 100 ? 0 : 1);
  const number = (words: string) =>
    `<span class="bpb-review__score-num" aria-hidden="true">${words}</span>`;
  const part = share(total / scale);
  const inner = {
    ring:
      '<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><circle class="bpb-review__ring-track" cx="24" cy="24" r="21"></circle><circle class="bpb-review__ring-bar" cx="24" cy="24" r="21" pathLength="100"></circle></svg>' +
      number(scale === 100 ? `${shown}%` : shown),
    box: number(scale === 100 ? `${shown}%` : shown),
    stars: `${number(shown)}<span class="bpb-review__stars" aria-hidden="true"><span class="bpb-review__stars-on ${part}">★★★★★</span>★★★★★</span>`,
  }[style];
  return `<div class="bpb-review__score bpb-review__score--${style} ${part}" role="img" aria-label="${escapeText(site.words.outOf(shown, String(scale)))}">${inner ?? ""}</div>`;
}

const YES = ["yes", "y", "true", "✓", "✔", "included"];
const NO = ["no", "n", "false", "-", "–", "—", "✗", "✕", ""];

function cellHtml(value: string, s: Settings, site: DrawSite): string {
  const words = value.trim();
  if (YES.includes(words.toLowerCase()))
    return `<span class="bpb-cmp__yes">${iconSvg(text(s.yes_icon)) || iconSvg("check")}</span><span class="screen-reader-text">${escapeText(site.words.included)}</span>`;
  if (NO.includes(words.toLowerCase()))
    return `<span class="bpb-cmp__no">${iconSvg(text(s.no_icon)) || iconSvg("minus")}</span><span class="screen-reader-text">${escapeText(site.words.leftOut)}</span>`;
  return `<span class="bpb-cmp__value">${escapeText(words)}</span>`;
}

function planButton(plan: Settings, hover: string, site: DrawSite): string {
  const words = text(plan.button_text).trim();
  const link = linkAttributes(plan.link, site);
  // Nowhere to go: the visitor isn't shown a button that does nothing.
  if (!words || (!link && !site.editor)) return "";
  if (!link) return `<span class="bpb-cmp__btn${hover}">${escapeText(words)}</span>`;
  const label = `${words}: ${text(plan.title)}${link.target ? ` ${site.words.newTab}` : ""}`;
  return `<a${attributes({ class: `bpb-cmp__btn${hover}`, "aria-label": label.trimEnd(), ...link })}>${escapeText(words)}</a>`;
}

const badgeHtml = (plan: Settings): string =>
  text(plan.badge).trim()
    ? `<span class="bpb-cmp__badge">${escapeText(text(plan.badge))}</span>`
    : "";
const featured = (plan: Settings): string => (yes(plan, "featured") ? " is-featured" : "");

function howToFacts(s: Settings, site: DrawSite): string {
  const minutes = typeof s.time === "number" ? Math.max(0, Math.trunc(s.time)) : 0;
  const cost = text(s.cost).trim();
  const fact = (icon: string, label: string, words: string) =>
    `<li class="bpb-howto__meta-item">${iconSvg(icon)}<span><span class="bpb-howto__meta-label">${escapeText(label)}</span> ${escapeText(words)}</span></li>`;
  const hours = Math.trunc(minutes / 60);
  const rest = minutes % 60;
  const time = [
    ...(hours > 0 ? [site.words.hours(String(hours))] : []),
    ...(rest > 0 ? [site.words.minutes(String(rest))] : []),
  ].join(" ");
  const price = /^\d+(?:\.\d+)?$/.test(cost)
    ? `${Number(cost).toFixed(2)} ${text(s.currency) || "USD"}`
    : cost;
  const facts =
    (time ? fact("clock", site.words.time, time) : "") +
    (cost ? fact("tag", site.words.cost, price) : "");
  return facts ? `<ul class="bpb-howto__meta">${facts}</ul>` : "";
}

export const TABLE_DRAWS: Readonly<Record<string, Draw>> = {
  "review-box"(s, site) {
    const scale = Number(oneOf(s.scale, ["5", "10", "100"], "10"));
    const kept = (v: number) => Math.max(0, Math.min(scale, v));
    const criteria = entries(s.criteria).flatMap((c) =>
      text(c.label).trim() && typeof c.score === "number"
        ? [{ id: text(c._id), label: text(c.label), score: kept(c.score) }]
        : [],
    );
    const total =
      s.total_mode === "manual" && typeof s.total === "number"
        ? kept(s.total)
        : criteria.length > 0
          ? criteria.reduce((sum, c) => sum + c.score, 0) / criteria.length
          : 0;
    const style = oneOf(s.score_style, ["ring", "box", "stars"], "ring");
    const tag = oneOf(s.title_tag, TITLE_TAGS, "h3");
    const picture = pictureTag(s.image, site, "");
    const label = text(s.total_label).trim();
    const words = (name: string, value: unknown) =>
      text(value).trim() ? `<p class="${name}">${escapeText(text(value))}</p>` : "";
    const head =
      '<div class="bpb-review__head">' +
      (picture ? `<div class="bpb-review__image">${picture}</div>` : "") +
      '<div class="bpb-review__intro">' +
      (text(s.title).trim()
        ? `<${tag} class="bpb-review__title">${escapeText(text(s.title))}</${tag}>`
        : "") +
      words("bpb-review__item", s.item_name) +
      words("bpb-review__summary", s.summary) +
      `</div><div class="bpb-review__total">${scoreHtml(total, scale, style, site)}${label ? `<span class="bpb-review__score-label">${escapeText(label)}</span>` : ""}</div></div>`;
    const list = criteria
      .map((c) => {
        const score = c.score.toFixed(scale === 100 ? 0 : 1);
        const shown = yes(s, "show_numbers")
          ? `<span class="bpb-review__crit-num">${score}<span class="screen-reader-text"> / ${String(scale)}</span></span>`
          : `<span class="screen-reader-text">${score} / ${String(scale)}</span>`;
        return `<li class="bpb-review__crit bpb-item-${c.id}"><span class="bpb-review__crit-label"><span>${escapeText(c.label)}</span>${shown}</span><span class="bpb-review__bar" aria-hidden="true"><span class="bpb-review__bar-fill ${share(c.score / scale)}"></span></span></li>`;
      })
      .join("");
    const sides = (
      [
        ["bpb-review__pros", "plus", s.pros_title, typedLines(s.pros)],
        ["bpb-review__cons", "minus", s.cons_title, typedLines(s.cons)],
      ] as const
    )
      .map(([name, icon, heading, all]) =>
        all.length === 0
          ? ""
          : `<div class="bpb-review__pc ${name}"><p class="bpb-review__pc-title">${escapeText(text(heading))}</p><ul>${all.map((l) => `<li>${iconSvg(icon, "bpb-icon bpb-review__pc-icon")}<span>${escapeText(l)}</span></li>`).join("")}</ul></div>`,
      )
      .join("");
    const verdict = text(s.verdict).trim();
    const link = linkAttributes(s.link, site);
    const button = text(s.button_text).trim();
    const press =
      button && (link || site.editor)
        ? link
          ? `<a${attributes({ class: `bpb-review__btn${hoverClass(s)}`, ...link })}>${escapeText(button)}${newTab(link, site)}</a>`
          : `<span class="bpb-review__btn">${escapeText(button)}</span>`
        : "";
    const footer =
      verdict || press
        ? `<div class="bpb-review__footer">${verdict ? `<p class="bpb-review__verdict">${escapeText(verdict)}</p>` : ""}${press}</div>`
        : "";
    return `<div class="bpb-review">${head}${list ? `<ul class="bpb-review__criteria">${list}</ul>` : ""}${sides ? `<div class="bpb-review__pcs">${sides}</div>` : ""}${footer}</div>`;
  },

  "comparison-table"(s, site) {
    const plans = entries(s.plans);
    const rows = entries(s.rows);
    if (plans.length === 0) return "";
    const hover = hoverClass(s);
    const cards = s.mobile === "cards";
    const caption = text(s.caption);
    const values = rows.map((r) => {
      const typed = text(r.values).trim() ? text(r.values).split("|") : [];
      return plans.map((_, i) => typed[i] ?? "");
    });
    const heads = plans
      .map((p) => {
        const period = text(p.period).trim()
          ? ` <span class="bpb-cmp__period">${escapeText(text(p.period))}</span>`
          : "";
        return (
          `<th scope="col" class="bpb-cmp__plan bpb-item-${text(p._id)}${featured(p)}">${badgeHtml(p)}<span class="bpb-cmp__name">${escapeText(text(p.title))}</span>` +
          (text(p.price).trim()
            ? `<span class="bpb-cmp__price">${escapeText(text(p.price))}${period}</span>`
            : "") +
          (text(p.description).trim()
            ? `<span class="bpb-cmp__desc">${escapeText(text(p.description))}</span>`
            : "") +
          (yes(s, "buttons_top")
            ? `<span class="bpb-cmp__btn-wrap">${planButton(p, hover, site)}</span>`
            : "") +
          "</th>"
        );
      })
      .join("");
    const body = rows
      .map((r, i) => {
        if (yes(r, "heading"))
          return `<tr class="bpb-cmp__group"><th scope="colgroup" colspan="${String(plans.length + 1)}">${escapeText(text(r.label))}</th></tr>`;
        const note = text(r.note).trim()
          ? `<span class="bpb-cmp__note">${escapeText(text(r.note))}</span>`
          : "";
        const cells = plans
          .map(
            (p, j) =>
              `<td${featured(p) ? ' class="is-featured"' : ""}>${cellHtml(values[i]?.[j] ?? "", s, site)}</td>`,
          )
          .join("");
        return `<tr><th scope="row" class="bpb-cmp__feature">${escapeText(text(r.label))}${note}</th>${cells}</tr>`;
      })
      .join("");
    const foot = plans
      .map((p) => `<td class="bpb-cmp__foot${featured(p)}">${planButton(p, hover, site)}</td>`)
      .join("");
    const table =
      `<div class="bpb-cmp__scroll" tabindex="0" role="region" aria-label="${escapeText(caption || site.words.comparison)}"><table class="bpb-cmp__table">` +
      (caption.trim()
        ? `<caption class="screen-reader-text">${escapeText(caption)}</caption>`
        : "") +
      `<thead><tr><td class="bpb-cmp__corner">${escapeText(text(s.corner_text))}</td>${heads}</tr></thead><tbody>${body}</tbody><tfoot><tr><td class="bpb-cmp__corner"></td>${foot}</tr></tfoot></table></div>`;
    // On phones, if chosen, a card for each plan in place of the table.
    const each = !cards
      ? ""
      : `<div class="bpb-cmp__cards">${plans
          .map((p, j) => {
            const list = rows
              .map((r, i) =>
                yes(r, "heading")
                  ? `<li class="bpb-cmp__list-group">${escapeText(text(r.label))}</li>`
                  : `<li><span class="bpb-cmp__feature">${escapeText(text(r.label))}</span>${cellHtml(values[i]?.[j] ?? "", s, site)}</li>`,
              )
              .join("");
            const price = text(p.price).trim()
              ? `<span class="bpb-cmp__price">${escapeText(text(p.price))} <span class="bpb-cmp__period">${escapeText(text(p.period))}</span></span>`
              : "";
            return `<section class="bpb-cmp__card bpb-cmp__plan${featured(p)}" aria-label="${escapeText(text(p.title))}">${badgeHtml(p)}<span class="bpb-cmp__name">${escapeText(text(p.title))}</span>${price}<ul class="bpb-cmp__list">${list}</ul>${planButton(p, hover, site)}</section>`;
          })
          .join("")}</div>`;
    const columns = `bpb-cmp--cols-${String(Math.min(12, plans.length))}`;
    return `<div class="bpb-cmp bpb-cmp--mobile-${cards ? "cards" : "scroll"}${yes(s, "stripes") ? " bpb-cmp--stripes" : ""} ${columns}">${table}${each}</div>`;
  },

  "how-to"(s, site, element) {
    const steps = entries(s.steps);
    const title = text(s.title).trim();
    if (steps.length === 0 && !title) return "";
    const tag = oneOf(s.title_tag, TITLE_TAGS, "h2");
    const picture = pictureTag(s.image, site, "");
    const word = text(s.step_label).trim();
    const needs = (
      [
        [s.supplies_title, typedLines(s.supplies)],
        [s.tools_title, typedLines(s.tools)],
      ] as const
    )
      .map(([heading, all]) =>
        all.length === 0
          ? ""
          : `<div class="bpb-howto__list"><p class="bpb-howto__list-title">${escapeText(text(heading))}</p><ul>${all.map((l) => `<li>${escapeText(l)}</li>`).join("")}</ul></div>`,
      )
      .join("");
    const list = steps
      .map((step, i) => {
        const content = (Array.isArray(step.text) ? step.text : []) as TextValue;
        const image = pictureTag(step.image, site, "");
        return (
          `<li class="bpb-howto__step bpb-item-${text(step._id)}" id="bpb-howto-${element.id}-${String(i + 1)}">` +
          `<span class="bpb-howto__num" aria-hidden="true">${word ? `<span class="bpb-howto__num-word">${escapeText(word)}</span>` : ""}${String(i + 1)}</span><div class="bpb-howto__step-body">` +
          (text(step.title).trim()
            ? `<p class="bpb-howto__step-title">${escapeText(text(step.title))}</p>`
            : "") +
          (content.length > 0
            ? `<div class="bpb-howto__step-text">${site.richText(content)}</div>`
            : "") +
          `${image ? `<div class="bpb-howto__step-img">${image}</div>` : ""}</div></li>`
        );
      })
      .join("");
    return (
      '<div class="bpb-howto">' +
      (picture ? `<div class="bpb-howto__image">${picture}</div>` : "") +
      (title ? `<${tag} class="bpb-howto__title">${escapeText(title)}</${tag}>` : "") +
      (text(s.description).trim()
        ? `<p class="bpb-howto__desc">${escapeText(text(s.description))}</p>`
        : "") +
      howToFacts(s, site) +
      (needs ? `<div class="bpb-howto__needs">${needs}</div>` : "") +
      `${list ? `<ol class="bpb-howto__steps">${list}</ol>` : ""}</div>`
    );
  },

  copyright(s, site) {
    const typed = text(s.text).trim();
    if (!typed) return "";
    const tag = oneOf(s.tag, ["p", "div", "span", "small"], "p");
    const start = typeof s.start_year === "number" ? Math.trunc(s.start_year) : 0;
    const year = String(site.year);
    const years = start > 1900 && start < site.year ? `${String(start)}–${year}` : year;
    const home = yes(s, "link_site") ? site.link({ type: "home" }) : undefined;
    const name = escapeText(site.name);
    const said: Readonly<Record<string, string>> = {
      year: years,
      copy: "&copy;",
      site: home === undefined ? name : `<a${attributes({ href: home, rel: "home" })}>${name}</a>`,
    };
    const words = escapeText(typed)
      .replace(/\{(year|copy|site)\}/g, (all, key: string) => said[key] ?? all)
      .replace(/\r?\n/g, "<br>");
    return `<${tag} class="bpb-copyright">${words}</${tag}>`;
  },

  "image-swap"(s, site) {
    const front = pictureTag(s.image, site).replace(
      "<img",
      '<img class="bpb-iswap__img bpb-iswap__img--front"',
    );
    if (!front) return "";
    const back = pictureTag(s.hover_image, site, "").replace(
      "<img",
      '<img class="bpb-iswap__img bpb-iswap__img--back" aria-hidden="true"',
    );
    const effect = oneOf(
      s.effect,
      ["fade", "slide-up", "slide-down", "slide-left", "slide-right", "zoom"],
      "fade",
    );
    const caption = text(s.caption).trim();
    const over = s.caption_position === "overlay";
    const push = yes(s, "push") && effect.startsWith("slide");
    const link = linkAttributes(s.link, site);
    const both = `<span class="bpb-iswap__box">${front}${back}</span>`;
    const name = / alt="[^"]+"/.test(front) ? "" : caption || site.words.link;
    const box = link
      ? `<a${attributes({ class: "bpb-iswap__link", "aria-label": name && link.target ? `${name} ${site.words.newTab}`.trim() : name, ...link })}>${both}${name ? "" : newTab(link, site)}</a>`
      : both;
    const words = caption
      ? `<figcaption class="bpb-iswap__caption${over ? " bpb-iswap__caption--overlay" : ""}">${escapeText(caption)}</figcaption>`
      : "";
    return `<div class="bpb-iswap bpb-iswap--${effect}${push ? " bpb-iswap--push" : ""}${back ? "" : " bpb-iswap--single"}"><figure class="bpb-iswap__figure">${box}${words}</figure></div>`;
  },
};
