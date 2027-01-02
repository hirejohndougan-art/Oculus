/**
 * Cards (S-3800; John, 2027-01-01: "card style where it shows one card at a
 * time and you can click the sides controls of the screen to go forward and
 * backwards or swipe on mobile. it would be more like one item and story at
 * a time"): each card a photo with its date, title and story beside it.
 *
 * Drawn as a plain list, every card under the one before it: what print, a
 * browser with no scripts and the builder's canvas show. `/site/cards.js`
 * makes it a deck of one card at a time and unhides its buttons, which are
 * here so their words come in the page's language. Each card has an address
 * of its own, `#card-…`, that stays with it when the cards change order.
 */
import { text } from "./css.js";
import { entries } from "./draw-content.js";
import {
  attributes,
  escapeText,
  iconSvg,
  linked,
  pictureTag,
  sourceLine,
  type CardWords,
  type Draw,
  type DrawSite,
} from "./draw-parts.js";
import { richText } from "./draw-pressed.js";
import type { PictureValue, Settings } from "./types.js";

export const CARDS_WIDGET = "story-cards";

const USUAL: CardWords = {
  label: "Cards",
  back: "Back",
  next: "Next",
  previousCard: "Back one card",
  nextCard: "Next card",
  all: "All cards",
  close: "Close",
  again: "Start over",
};

const button = (what: string, className: string, inside: string, label?: string): string =>
  `<button${attributes({ type: "button", class: className, "aria-label": label })} data-cards-${what} hidden>${inside}</button>`;

/** The photo, whole, with its caption and where it is from under it. */
function photoHtml(card: Settings, site: DrawSite): string {
  const chosen = card.image as PictureValue | undefined;
  const picture = chosen && site.picture(chosen);
  if (!chosen || !picture)
    return site.editor
      ? `<div class="bpb-cards__photo"><div class="bpb-empty-widget">${escapeText(site.words.picture)}</div></div>`
      : "";
  const caption = text(card.caption).trim();
  const said =
    (caption && `<span class="bpb-caption">${escapeText(caption)}</span>`) +
    sourceLine(chosen, picture, site);
  const under = said && `<figcaption>${said}</figcaption>`;
  return `<div class="bpb-cards__photo"><figure class="bpb-image">${pictureTag(chosen, site, text(card.alt).trim() || undefined)}${under}</figure></div>`;
}

interface Drawn {
  readonly id: string;
  readonly title: string;
  /** A photo with nothing beside it. */
  readonly alone: boolean;
  readonly html: string;
}

/** One card; nothing for one with nothing in it, but in the builder. */
function cardHtml(card: Settings, at: number, deck: string, site: DrawSite): Drawn | undefined {
  const photo = photoHtml(card, site);
  const date = text(card.date).trim();
  const title = text(card.title).trim();
  const words =
    Array.isArray(card.content) && card.content.length > 0 ? richText(card.content, site) : "";
  if (!photo && !date && !title && !words) return undefined;
  const id = `card-${deck}-${text(card._id) || String(at + 1)}`;
  const more = text(card.link_text).trim();
  const link = more && card.link ? linked(escapeText(more), card.link, site) : "";
  const story =
    (date && `<p class="bpb-cards__date">${escapeText(date)}</p>`) +
    (title && `<h2 class="bpb-cards__title">${escapeText(title)}</h2>`) +
    (words && `<div class="bpb-cards__text">${words}</div>`) +
    // With nowhere to go its words would say nothing.
    (link.startsWith("<a") ? `<p class="bpb-cards__more">${link}</p>` : "");
  return {
    id,
    title: title || date,
    alone: story === "",
    html: `${photo}${story && `<div class="bpb-cards__story"><div>${story}</div></div>`}`,
  };
}

export const CARD_DRAWS: Readonly<Record<string, Draw>> = {
  [CARDS_WIDGET](s, site, element) {
    const words = site.words.cards ?? USUAL;
    const cards = entries(s.cards).flatMap(
      (card, at) => cardHtml(card, at, element.id, site) ?? [],
    );
    if (cards.length === 0) return "";
    const total = String(cards.length);
    const nameOf = (card: Drawn, at: number) => {
      const place = site.words.slideOf(String(at + 1), total);
      return card.title ? `${place}: ${card.title}` : place;
    };
    const list = cards
      .map(
        (card, at) =>
          `<li${attributes({ id: card.id, class: `bpb-cards__card${card.alone ? " bpb-cards__card--photo" : ""}` })}>${card.html}${button("pick", "bpb-cards__pick", "", nameOf(card, at))}</li>`,
      )
      .join("");
    const label = text(s.label).trim() || words.label;
    const track = `<ol class="bpb-cards__track" role="list">${list}</ol>`;
    // One card has nothing to go to.
    if (cards.length < 2 || site.editor)
      return `<div${attributes({ class: "bpb-cards", role: "group", "aria-label": label })}><div class="bpb-cards__stage">${track}</div></div>`;
    const side = (way: "back" | "next", icon: string, words_: string, whole: string) =>
      button(
        way,
        `bpb-cards__side bpb-cards__side--${way}`,
        `<span class="bpb-cards__arrow">${iconSvg(icon)}<span>${escapeText(words_)}</span></span>`,
        whole,
      );
    const bars = cards
      .map((card, at) => button("go", "bpb-cards__bar", "<span></span>", nameOf(card, at)))
      .join("");
    return (
      `<div${attributes({ class: "bpb-cards", role: "group", "aria-label": label })} data-cards><div class="bpb-cards__stage">${track}` +
      side("back", "chevron-left", words.back, words.previousCard) +
      side("next", "chevron-right", words.next, words.nextCard) +
      `</div><div class="bpb-cards__foot" data-cards-foot hidden><div class="bpb-cards__bars">${bars}</div><div class="bpb-cards__line">` +
      button("back", "bpb-cards__small", escapeText(words.back)) +
      `<p class="bpb-cards__count" role="status"${attributes({ "data-of": site.words.slideOf("{n}", "{total}") })}></p>` +
      `<button type="button" class="bpb-cards__small bpb-cards__small--next" data-cards-next${attributes({ "data-next": words.next, "data-again": words.again })} hidden>${escapeText(words.next)}</button>` +
      `<button type="button" class="bpb-cards__small bpb-cards__all" data-cards-all aria-pressed="false"${attributes({ "data-all": words.all, "data-close": words.close })} hidden>${escapeText(words.all)}</button>` +
      "</div></div></div>"
    );
  },
};
