/**
 * Exhibits' cards on a public page (S-1320; John, 2026-12-26): the Exhibit
 * Card element shows one exhibit, some, or every one on view, each as the
 * card its Card tab made (core's exhibit-card.ts). Published exhibits only,
 * and only what a visitor may see of them: a photo of a record that isn't
 * public here is left out. The words are always on a plain colour of the
 * theme, a pair the contrast check holds, never over the photo.
 *
 * Several fade from one to the next with a script of their own
 * (exhibit-cards-script.ts); without it they are a row to scroll. Loaded
 * the first time a page has the element, never at start-up.
 */
import type { SitePageBlock } from "@oculus/core";
import type { WidgetElement } from "@oculus/core/blueprint";
import type { ExhibitCard, ExhibitWords } from "@oculus/core/site-checks";
import { CARDS_SCRIPT } from "./exhibit-cards-script.js";
import { html, scriptAsset, type SafeHtml } from "./pages.js";
import { fontFaces, fontStack } from "./public-fonts.js";
import type { Look, PageImage, PageMedia } from "./public-pages.js";
import { pt } from "./public-words.js";
import { assetVersion } from "./static-cache.js";

export const CARDS_ASSET = scriptAsset(CARDS_SCRIPT);
const CARDS_VERSION = assetVersion(CARDS_SCRIPT);

/** Core's EXHIBIT_CARDS (blueprint/oculus-widgets.ts; a test compares them). */
export const CARD_LIMITS = Object.freeze({ most: 12, usual: 7, shortest: 4, longest: 30 });
/** How many of the main page's pictures are tried for an exhibit with none chosen. */
const FIRST_PICTURES = 4;

export interface Photo {
  readonly src: string;
  readonly alt: string;
  readonly focus: "top" | "middle" | "bottom";
}

export interface Shown {
  readonly id: string;
  readonly address: string;
  readonly name: string;
  readonly text?: string;
  readonly button?: string;
  readonly style: "top" | "side" | "label";
  readonly tone: "dark" | "light";
  readonly photos: readonly Photo[];
  /** The exhibit's own colours and fonts over the site's, when it has them and its card uses them. */
  readonly look?: Look;
}

/** What one element shows. */
export interface ExhibitCards {
  readonly cards: readonly Shown[];
  readonly seconds: number;
  /** The site's look, for the version of its stylesheet. */
  readonly look: Look;
}

type Records = ReadonlySet<string>;

/** A published exhibit as a card needs it. */
export interface ExhibitFound {
  readonly exhibit: ExhibitWords;
  readonly address: string;
  /** Which records it names are public on the site. */
  readonly publicRecords: Records;
  /** Its main page's blocks, for a first picture, and which of their records may be shown. */
  readonly first?: { readonly blocks: readonly SitePageBlock[]; readonly records: Records };
}

/** How the public pages read what a card shows. */
export interface CardReads {
  readonly addressOf: (pageId: string) => string | undefined;
  /** Where each exhibit on view now is, in the site's order. */
  readonly onView: () => Promise<readonly string[]>;
  readonly exhibitAt: (address: string) => Promise<ExhibitFound | undefined>;
  readonly pictures: (
    blocks: readonly SitePageBlock[],
    records: Records,
  ) => Promise<{
    readonly images: ReadonlyMap<string, PageImage>;
    readonly media: ReadonlyMap<string, PageMedia>;
  }>;
  readonly src: (records: Records, image: PageImage) => string;
  /** An exhibit's own look over the site's; undefined when it changes nothing. */
  readonly lookOf: (own: ExhibitWords["look"]) => Look | undefined;
  readonly look: Look;
  readonly failed: (error: unknown) => void;
}

type PictureBlock = Extract<SitePageBlock, { readonly type: "image" | "featured" | "media" }>;
const isPicture = (b: SitePageBlock): b is PictureBlock =>
  b.type === "image" || b.type === "featured" || b.type === "media";

/** The pictures of a card: those chosen for it that may be shown, else the first on its main page. */
async function photosOf(found: ExhibitFound, reads: CardReads): Promise<readonly Photo[]> {
  const chosen = found.exhibit.card?.photos ?? [];
  const drawn = async (
    blocks: readonly PictureBlock[],
    records: Records,
    focus: (n: number) => Photo["focus"],
  ): Promise<Photo[]> => {
    if (blocks.length === 0) return [];
    const { images, media } = await reads.pictures(blocks, records);
    return blocks.flatMap((b, n): Photo[] => {
      const alt = b.description;
      if (b.type === "media") {
        const shown = media.get(b.mediaId);
        return shown === undefined
          ? []
          : [
              {
                src: `/site/media/${shown.mediaId}?v=${String(shown.version)}`,
                alt,
                focus: focus(n),
              },
            ];
      }
      const image = images.get(b.recordId);
      return image === undefined ? [] : [{ src: reads.src(records, image), alt, focus: focus(n) }];
    });
  };
  const own = await drawn(
    chosen.flatMap((p): PictureBlock[] => {
      const description = p.description ?? "";
      if (p.mediaId !== undefined) return [{ type: "media", mediaId: p.mediaId, description }];
      return p.recordId === undefined ? [] : [{ type: "image", recordId: p.recordId, description }];
    }),
    found.publicRecords,
    (n) => chosen[n]?.focus ?? "middle",
  );
  if (own.length > 0 || found.first === undefined) return own;
  const { blocks, records } = found.first;
  const first = blocks.filter(isPicture).slice(0, FIRST_PICTURES);
  return (await drawn(first, records, () => "middle")).slice(0, 1);
}

async function cardOf(found: ExhibitFound, reads: CardReads): Promise<Shown> {
  const { exhibit, address } = found;
  const card: ExhibitCard = exhibit.card ?? {};
  const text = card.text ?? exhibit.summary;
  const look = card.colors === "site" ? undefined : reads.lookOf(exhibit.look);
  return {
    id: exhibit.id,
    address,
    name: card.name ?? exhibit.title,
    ...(text === undefined ? {} : { text }),
    ...(card.button === undefined ? {} : { button: card.button }),
    style: card.style ?? "top",
    tone: card.tone ?? "dark",
    photos: await photosOf(found, reads),
    ...(look === undefined ? {} : { look }),
  };
}

/** The pages an element's chosen exhibits are named by, once each. */
function chosenPages(settings: WidgetElement["settings"]): readonly string[] {
  const list = settings.exhibits;
  const ids = (Array.isArray(list) ? (list as readonly unknown[]) : []).flatMap((entry) => {
    const { exhibit } = (entry ?? {}) as { readonly exhibit?: { readonly link?: unknown } };
    const link = (exhibit?.link ?? {}) as { readonly type?: unknown; readonly pageId?: unknown };
    return link.type === "page" && typeof link.pageId === "string" ? [link.pageId] : [];
  });
  return [...new Set(ids)];
}

/** Reads the card of the exhibit at an address: once each, however many elements show it. */
export function cardReader(reads: CardReads): (address: string) => Promise<Shown | undefined> {
  const read = new Map<string, Promise<Shown | undefined>>();
  return (address) => {
    const known = read.get(address);
    if (known !== undefined) return known;
    const asked = (async () => {
      try {
        const found = await reads.exhibitAt(address);
        return found === undefined ? undefined : await cardOf(found, reads);
      } catch (error) {
        reads.failed(error);
        return undefined;
      }
    })();
    read.set(address, asked);
    return asked;
  };
}

/** What each of a page's Exhibit Card elements shows, by its ID. */
export async function readExhibitCards(
  elements: readonly WidgetElement[],
  reads: CardReads,
): Promise<ReadonlyMap<string, ExhibitCards>> {
  const out = new Map<string, ExhibitCards>();
  const shownAt = cardReader(reads);
  let onView: readonly string[] | undefined;
  for (const { id, settings } of elements) {
    let addresses: readonly string[];
    if (settings.which === "chosen") {
      addresses = chosenPages(settings).flatMap((page) => reads.addressOf(page) ?? []);
    } else {
      try {
        onView ??= await reads.onView();
      } catch (error) {
        reads.failed(error);
        onView = [];
      }
      addresses = onView;
    }
    const cards: Shown[] = [];
    for (const address of addresses.slice(0, CARD_LIMITS.most)) {
      const card = await shownAt(address);
      if (card !== undefined && !cards.some((c) => c.id === card.id)) cards.push(card);
    }
    const asked = typeof settings.seconds === "number" ? Math.round(settings.seconds) : 0;
    const seconds =
      asked >= CARD_LIMITS.shortest && asked <= CARD_LIMITS.longest ? asked : CARD_LIMITS.usual;
    if (cards.length > 0) out.set(id, { cards, seconds, look: reads.look });
  }
  return out;
}

const HEX = /^#[0-9a-f]{6}$/;
const color = (value: string): string => {
  // Checked by core already; checked again here, since this goes into CSS.
  if (!HEX.test(value)) throw new Error("not a colour");
  return value;
};

/** The colours and fonts of the three grounds a card's words stand on, under `at`. */
function grounds(look: Look, at: string): string {
  const c = look.colors;
  // A plain header's words are checked on the page's colour only (S-117): its
  // dark ground is then the headings' colour, with the page's on it.
  const dark =
    look.header.style === "plain"
      ? { ground: c.heading, words: c.page }
      : { ground: c.headerBackground, words: c.headerText };
  const vars = (ground: string, words: string, name: string, go: string) =>
    `--xc-ground:${color(ground)};--xc-words:${color(words)};--xc-name:${color(name)};--xc-go:${color(go)}`;
  const weight = look.text.headingWeight;
  return (
    `${at}{--xc-heading:${fontStack(look.fonts.heading)};--xc-body:${fontStack(look.fonts.body)};--xc-weight:${String(weight)};--xc-edge:${color(c.border)};--xc-focus:${color(c.accent)}}` +
    `${at}.xcard-dark{${vars(dark.ground, dark.words, dark.words, dark.words)}}` +
    `${at}.xcard-light{${vars(c.surface, c.text, c.heading, c.link)}}` +
    `${at}.xcard-label{${vars(c.page, c.text, c.heading, c.link)}}`
  );
}

const RULES = [
  ".xcards{container-type:inline-size}",
  ".xcards-list{list-style:none;margin:0;padding:0;display:flex;overflow-x:auto;scroll-snap-type:x mandatory}",
  ".xcards-item{flex:0 0 100%;min-width:0;margin:0;scroll-snap-align:start}",
  ".xcard{display:flex;flex-direction:column;box-sizing:border-box;height:100%;overflow:hidden;border-radius:6px;background:var(--xc-ground);font-family:var(--xc-body);transition:box-shadow .2s ease}",
  // Only what the site's links change: a layout here would undo a style's own when pointed at (S-2400).
  ".xcard,.xcard:hover,.xcard:visited{color:var(--xc-words);text-decoration:none}",
  ".xcard:hover{box-shadow:0 3px 12px rgb(0 0 0/.28)}",
  ".xcard:focus-visible{outline:3px solid var(--xc-words);outline-offset:-6px}",
  ".xcard-photos{position:relative;flex:1 1 auto;aspect-ratio:3/2;max-height:26rem;overflow:hidden}",
  ".xcard-photos img{position:absolute;inset:0;width:100%;height:100%;max-width:none;object-fit:cover;object-position:50% 50%;opacity:0;transition:opacity 1.1s ease}",
  ".xcard-photos img.is-on{opacity:1}",
  ".xcard-photos .xcard-top-kept{object-position:50% 0}.xcard-photos .xcard-bottom-kept{object-position:50% 100%}",
  ".xcard-words{display:flex;flex-direction:column;gap:.5rem;padding:1.1rem 1.35rem 1.25rem;line-height:1.45}",
  ".xcard-name{color:var(--xc-name);font-family:var(--xc-heading);font-weight:var(--xc-weight);font-size:1.6rem;line-height:1.15;text-wrap:balance}",
  ".xcard-go{color:var(--xc-go);font-weight:600}.xcard-go::after{content:'\\2192';margin-left:.4em}",
  ".xcard:hover .xcard-go{text-decoration:underline}",
  ".xcard.xcard-label{border:1px solid var(--xc-edge);padding:1rem}.xcard-label .xcard-words{padding:.9rem .25rem .25rem}",
  "@container (min-width:24rem){.xcard-side{flex-direction:row}.xcard-side .xcard-photos{flex:1 1 0;aspect-ratio:auto;max-height:none;min-height:22rem}.xcard-side .xcard-words{flex:1 1 0;justify-content:center}}",
  // With the script: each in the same place, as high as the highest.
  ".xcards-fading .xcards-list{display:grid;overflow:visible}",
  ".xcards-fading .xcards-item{grid-area:1/1;opacity:0;visibility:hidden;transition:opacity 1.1s ease,visibility 1.1s}",
  ".xcards-fading .xcards-item.is-on{opacity:1;visibility:visible}",
  ".xcards-bar{display:flex;align-items:center;justify-content:space-between;gap:.75rem;margin-top:.6rem}.xcards-bar[hidden]{display:none}",
  ".xcards-dots{display:flex;flex-wrap:wrap}",
  // Drawn in the words' own colour around them, so they are seen on any ground.
  ".xcards .xcards-dot{display:grid;place-items:center;width:2.75rem;height:2.75rem;margin:0;padding:0;border:0;border-radius:4px;background:none;color:inherit;cursor:pointer}",
  ".xcards-dot::before{content:'';box-sizing:border-box;width:.75rem;height:.75rem;border:2px solid currentColor;border-radius:1rem}",
  ".xcards-dot[aria-current]::before{width:1.75rem;background:currentColor}",
  ".xcards .xcards-play{min-height:2.75rem;margin:0;padding:0 1rem;border:1px solid currentColor;border-radius:4px;background:none;color:inherit;font:inherit;font-weight:600;cursor:pointer}",
  ".xcards :is(.xcards-dot,.xcards-play):focus-visible{outline:3px solid currentColor;outline-offset:2px}",
  // Side by side on the Exhibits page (S-2480), as many as fit.
  ".xcards-grid{list-style:none;margin:1rem 0 1.5rem;padding:0;display:grid;gap:1.5rem;grid-template-columns:repeat(auto-fill,minmax(min(100%,18rem),1fr))}.xcards-grid>li{display:flex;flex-direction:column;margin:0;min-width:0}.xcards-grid .xcard{flex:1 1 auto;height:auto}.xcards-grid .xcard-photos{flex:0 0 auto}.xcards-grid .xcard-words{flex:1 1 auto}.xcards-grid .xcard-go{margin-top:auto}.xcards-grid .xcard-name{font-size:1.35rem}.xcards-grid h2,.xcards-grid h3{margin:0;font:inherit;display:flex;flex:1 1 auto}.xcards-grid .muted{margin:.4rem 0 0}",
  "@media (prefers-reduced-motion:reduce){.xcard-photos img,.xcards-fading .xcards-item{transition:none}}",
].join("");

/** The cards' stylesheet with the site's colours and fonts, `/site/exhibit-cards.css`. */
export function cardsCss(look: Look): string {
  return grounds(look, ".xcard") + RULES;
}

/** An exhibit's own colours and fonts for its card, `/site/exhibit-styles/<id>-card.css`. */
export function cardCss(exhibitId: string, look: Look): string {
  const { heading, body } = look.fonts;
  return [
    ...fontFaces([...new Set([heading, body])]),
    grounds(look, `.xcard.xcard-${exhibitId}`),
  ].join("");
}

/** The rules of all the cards on a page, for the page builder's canvas. */
export function allCardsCss(look: Look, byElement: ReadonlyMap<string, ExhibitCards>): string {
  const own = new Map<string, string>();
  for (const { cards } of byElement.values())
    for (const c of cards) if (c.look !== undefined) own.set(c.id, cardCss(c.id, c.look));
  return cardsCss(look) + [...own.values()].join("");
}

const KEPT = { top: " xcard-top-kept", middle: "", bottom: " xcard-bottom-kept" } as const;

/** `later`: not the first card, so its photo waits until it is near being seen. */
function cardHtml(card: Shown, later: boolean, language?: string): SafeHtml {
  const ground = card.style === "label" ? "" : ` xcard-${card.tone}`;
  const own = card.look === undefined ? "" : ` xcard-${card.id}`;
  return html`<a class="xcard xcard-${card.style}${ground}${own}" href="${card.address}">
    ${
      card.photos.length === 0
        ? ""
        : html`<span class="xcard-photos"
            >${card.photos.map(
              (p, n) =>
                html`<img
                  class="${n === 0 ? "is-on" : ""}${KEPT[p.focus]}"
                  src="${p.src}"
                  alt="${n === 0 ? p.alt : ""}"
                  ${n === 0 && !later ? "" : html`loading="lazy"`}
                />`,
            )}</span
          >`
    }
    <span class="xcard-words">
      <span class="xcard-name">${card.name}</span>
      ${card.text === undefined ? "" : html`<span class="xcard-text">${card.text}</span>`}
      <span class="xcard-go">${card.button ?? pt(language, "public.exhibit_cards.go")}</span>
    </span>
  </a>`;
}

/** The stylesheets cards need: the site's, and each exhibit's own colours and fonts. */
export function cardSheets(cards: readonly Shown[], look: Look): SafeHtml {
  const styles = new Map(
    cards.flatMap((c) => (c.look === undefined ? [] : [[c.id, cardCss(c.id, c.look)] as const])),
  );
  return html`<link
      rel="stylesheet"
      href="/site/exhibit-cards.css?v=${assetVersion(cardsCss(look))}"
    />
    ${[...styles].map(
      ([id, css]) =>
        html`<link
          rel="stylesheet"
          href="/site/exhibit-styles/${id}-card.css?v=${assetVersion(css)}"
        />`,
    )}`;
}

/** One card standing still, with its first photo only: the Exhibits page's (S-2480). */
export const stillCard = (card: Shown, later: boolean, language?: string): SafeHtml =>
  cardHtml({ ...card, style: "top", photos: card.photos.slice(0, 1) }, later, language);

/** One element's cards. */
export function exhibitCardsHtml(shown: ExhibitCards, language?: string): SafeHtml {
  const { cards, seconds, look } = shown;
  const several = cards.length > 1;
  // One card with one photo never moves, so it has nothing to pause.
  const moves = several || cards.some((c) => c.photos.length > 1);
  const pause = pt(language, "public.exhibit_cards.pause");
  return html`${cardSheets(cards, look)}
    <section
      class="xcards"
      aria-label="${pt(language, "public.exhibit_cards.label")}"
      data-xcards="${seconds}"
    >
      <ul class="xcards-list">
        ${cards.map((c, n) => html`<li class="xcards-item">${cardHtml(c, n > 0, language)}</li>`)}
      </ul>
      ${
        moves
          ? html`<div class="xcards-bar" hidden>
              <span class="xcards-dots"
                >${
                  several
                    ? cards.map(
                        (c) =>
                          html`<button
                            type="button"
                            class="xcards-dot"
                            aria-label="${pt(language, "public.exhibit_cards.show", { title: c.name })}"
                          ></button>`,
                      )
                    : ""
                }</span
              >
              <button
                type="button"
                class="xcards-play"
                data-pause="${pause}"
                data-play="${pt(language, "public.exhibit_cards.play")}"
              >
                ${pause}
              </button>
            </div>`
          : ""
      }
    </section>
    ${moves ? html`<script src="/site/exhibit-cards.js?v=${CARDS_VERSION}"></script>` : ""}`;
}
