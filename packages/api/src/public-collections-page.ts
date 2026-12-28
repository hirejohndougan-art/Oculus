/**
 * The site's Collections page (S-2930; John, 2026-12-27: "collections is its
 * own page you can browse"): every collection it shows, with its picture,
 * words and how many items are in it, a search, and cards or a list. A site
 * with its own live Collections page keeps that one, and `/collections`
 * leads there. Drawn without a script; every value is escaped (D-147).
 * Loaded on first use.
 */
import { MAX_FACET_VALUE, MAX_SHOWN_OFFSET, type Database } from "@oculus/db";
import { publicCollections } from "@oculus/db/public-lists";
import { Refusal } from "./errors.js";
import { html, pageReply, type PageReply } from "./pages.js";
import type { RecordReads } from "./public-name-lists.js";
import {
  COLLECTION_CARD_DESCRIPTION_LENGTH,
  collectionCardsHtml,
  descriptionText,
  layout,
  pageNumbers,
  type CollectionCard,
  type Look,
} from "./public-pages.js";
import type { PublicSite } from "./public-sites.js";
import { pt } from "./public-words.js";

/** How many collections one page lists: a multiple of 2, 3 and 4. */
export const COLLECTIONS_ON_A_PAGE = 48;

export interface CollectionsAsked {
  readonly typed: string;
  readonly view: "cards" | "list";
  readonly page: number;
}

/** What an address asks for: "bad" for one no page of ours makes. */
export function askedCollections(
  query: Readonly<Record<string, unknown>>,
): CollectionsAsked | "bad" {
  const { q = "", view = "cards", page = "1" } = query;
  if (typeof q !== "string" || typeof page !== "string") return "bad";
  if (view !== "cards" && view !== "list") return "bad";
  const typed = q.normalize("NFC").trim();
  // eslint-disable-next-line no-control-regex
  if (typed.length > MAX_FACET_VALUE || /[\u0000-\u001f\u007f]/.test(typed)) return "bad";
  if (!/^[1-9][0-9]{0,3}$/.test(page)) return "bad";
  return { typed, view, page: Number(page) };
}

const collectionsHref = ({ typed, view, page }: CollectionsAsked): string => {
  const parts = [
    ...(typed === "" ? [] : [`q=${encodeURIComponent(typed)}`]),
    ...(view === "cards" ? [] : [`view=${view}`]),
    ...(page > 1 ? [`page=${String(page)}`] : []),
  ];
  return parts.length === 0 ? "/collections" : `/collections?${parts.join("&")}`;
};

/** The page as drawn from the collections on it. */
export function collectionsPage(
  look: Look,
  asked: CollectionsAsked,
  cards: readonly CollectionCard[],
  total: number,
): PageReply {
  const { language } = look;
  const say = (key: string, values?: Readonly<Record<string, string | number>>) =>
    pt(language, key, values);
  const { typed, view, page } = asked;
  const title = say("public.collections.title");
  const views = (["cards", "list"] as const).map(
    (one) =>
      html`<li>
        <a
          href="${collectionsHref({ typed, view: one, page })}"
          ${one === view ? html`aria-current="true"` : ""}
          >${say(`public.list_tools.${one}`)}</a
        >
      </li>`,
  );
  return pageReply(
    200,
    layout(look, {
      title: `${title}${typed === "" ? "" : ` · ${typed}`}${
        page === 1 ? "" : say("public.search.page_suffix", { page })
      }`,
      main: html`<h1>${title}</h1>
        <p class="muted">${say("public.collections.lead")}</p>
        <form class="name-search" role="search" action="/collections" method="get">
          <label for="collections-q">${say("public.list_tools.collections")}</label>
          <span
            ><input
              id="collections-q"
              name="q"
              type="search"
              maxlength="${MAX_FACET_VALUE}"
              autocomplete="off"
              value="${typed}"
            /><button type="submit">${say("public.search.submit")}</button></span
          >${view === "list" ? html`<input type="hidden" name="view" value="list" />` : ""}
        </form>
        <nav aria-label="${say("public.list_tools.view")}">
          <ul class="list-tabs">
            ${views}
          </ul>
        </nav>
        ${
          cards.length === 0
            ? html`<p class="muted">
                ${say(typed === "" ? "public.collections.none" : "public.collections.nothing")}
              </p>`
            : view === "cards"
              ? collectionCardsHtml(
                  typed === ""
                    ? say("public.collections.all")
                    : say("public.names.found", { count: total, typed }),
                  cards,
                  language,
                  false,
                )
              : html`<ul class="name-list">
                  ${cards.map(
                    (c) =>
                      html`<li>
                        <a href="/records/${c.id}">${c.title}</a
                        ><small>${say("public.collections.items", { count: c.items ?? 0 })}</small>
                      </li>`,
                  )}
                </ul>`
        }
        ${typed === "" ? "" : html`<p><a href="${collectionsHref({ typed: "", view, page: 1 })}">${say("public.collections.all")}</a></p>`}
        ${pageNumbers(
          page,
          Math.max(1, Math.ceil(total / COLLECTIONS_ON_A_PAGE)),
          (n) => collectionsHref({ typed, view, page: n }),
          language,
        )}
        <ul class="browse-others">
          <li><a href="/browse">${say("public.home.browse_everything")}</a></li>
          <li><a href="/people">${say("public.names.title")}</a></li>
        </ul>`,
    }),
  );
}

/** Answers `/collections`, with a read slot already taken. */
export async function answerCollections(
  deps: RecordReads & { readonly listDb: Database },
  site: PublicSite,
  look: Look,
  asked: CollectionsAsked,
): Promise<PageReply> {
  const { typed, page } = asked;
  const offset = (page - 1) * COLLECTIONS_ON_A_PAGE;
  if (offset > MAX_SHOWN_OFFSET) throw new Refusal(404, "not_found");
  const { total, collections } = await publicCollections(
    deps.listDb,
    site.organizationId,
    site.siteId,
    {
      typed,
      offset,
      limit: COLLECTIONS_ON_A_PAGE,
      ...(deps.timeLimitMs === undefined ? {} : { timeLimitMs: deps.timeLimitMs }),
    },
  );
  if (page > Math.max(1, Math.ceil(total / COLLECTIONS_ON_A_PAGE))) {
    throw new Refusal(404, "not_found");
  }
  const read = await deps.read(
    site,
    collections.map((c) => c.id),
  );
  const own = new Map(
    (
      await deps.cards(
        site,
        [...read].map(([id, output]) => deps.entry(site, id, output)),
      )
    ).map((card) => [card.id, card]),
  );
  // One with no picture of its own shows an item's from it.
  const lent = await deps.read(
    site,
    collections.flatMap((c) =>
      c.pictureOf === undefined || own.get(c.id)?.fileId !== undefined ? [] : [c.pictureOf],
    ),
  );
  const theirs = new Map(
    (
      await deps.cards(
        site,
        [...lent].map(([id, output]) => deps.entry(site, id, output)),
      )
    ).map((card) => [card.id, card]),
  );
  const cards = collections.flatMap((c): CollectionCard[] => {
    const output = read.get(c.id);
    const card = own.get(c.id);
    if (output === undefined || card === undefined) return [];
    const picture = card.fileId === undefined ? theirs.get(c.pictureOf ?? "") : card;
    const words = output.dublinCore.description?.[0]?.trim() ?? "";
    return [
      {
        id: c.id,
        title: card.title,
        items: c.items,
        ...(words === ""
          ? {}
          : { description: descriptionText(words, COLLECTION_CARD_DESCRIPTION_LENGTH) }),
        ...(picture?.fileId === undefined
          ? {}
          : { fileId: picture.fileId, pictureOf: picture.pictureOf ?? picture.id }),
      },
    ];
  });
  return collectionsPage(look, asked, cards, total);
}
