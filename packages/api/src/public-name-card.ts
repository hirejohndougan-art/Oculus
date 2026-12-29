/**
 * The public page of a person, family, organization or place as a card
 * (S-2910; John, 2026-12-27): its main picture in a photo-print frame, or the
 * same frame empty ("a person with no photo should have the exact same
 * card"; a place's has a drawing, S-3140), its name as it is said, its years, its story and what is known of
 * it; then the records that name it, the people beside it and its places and
 * subjects. Drawn without a script; every value is escaped (D-147). Loaded
 * on first use.
 *
 * A record names it when its public output links to it or has its exact
 * public title as a subject (for a place, as a place too). Which those are
 * comes from the search index (public-lists.ts in the database package) and,
 * for records newer than it, from the public reader; each one drawn is read
 * again and must still say so. A link only staff see counts for nothing.
 */
import type { PublicOutput } from "@oculus/core";
import { isRecordId } from "@oculus/core";
import {
  readPublicRelationLabels,
  type Database,
  type PublicNaming,
  type PublicRelationLabels,
} from "@oculus/db";
import {
  headOf,
  publicRecordsWithName,
  type NameList,
  type RecordsNaming,
} from "@oculus/db/public-lists";
import { html, type SafeHtml } from "./pages.js";
import type { PublicItemView } from "./public-api.js";
import {
  nameLines,
  spotClass,
  type NameLine,
  type NamePicture,
  type NamesDeps,
} from "./public-name-lists.js";
import { nameWords, saidName, yearsWords } from "./public-name-words.js";
import { pageNumbers, type HomeCard } from "./public-pages.js";
import type { PublicSite } from "./public-sites.js";
import { subjectHref } from "./public-subject-pages.js";
import { placeIconFor } from "./public-place-icon.js";
import { pt } from "./public-words.js";

/** How many of its records the card's page shows before "See all". */
export const NAME_RECORDS_FIRST = 8;
/** How many a page of all of them shows. */
export const NAME_RECORDS_ON_A_PAGE = 24;
/** How many people, and how many places and subjects, are named beside it. */
const BESIDE = 8;
/** How many places and subjects are shown with a picture. */
const PICTURED = 4;
/** The most records newer than the search index looked at. */
const MAX_NEWER = 48;

export type NameNoun = "person" | "family" | "organization" | "place";

/** The parts of a name's page that differ from an item's, drawn. */
export interface NamePieces {
  readonly noun: NameNoun;
  /** Its name as it is said, for the browser's tab. */
  readonly said: string;
  readonly back: SafeHtml;
  readonly frame: SafeHtml;
  readonly title: SafeHtml;
  readonly facts: SafeHtml | "";
  readonly records: SafeHtml | "";
  readonly beside: SafeHtml | "";
  /** "Do you know more about James?", on a site that takes messages. */
  readonly tell: SafeHtml;
}

export interface NameCardDeps extends NamesDeps {
  readonly db: Database;
  readonly listDb: Database | undefined;
  readonly drawCards: (cards: readonly HomeCard[], language?: string) => SafeHtml;
}

const LISTS: Readonly<Record<NameNoun, NameList>> = {
  person: "people",
  family: "families",
  organization: "organizations",
  place: "places",
};

/** Whether a record's public output names it: by a link, or by its exact title. */
function names(output: PublicOutput, url: string, heading: string, place: boolean): boolean {
  const dc = output.dublinCore as Readonly<Record<string, readonly string[] | undefined>>;
  const typed = [
    ...(dc.subject ?? []),
    ...(place ? [...(dc.spatial ?? []), ...(dc.coverage ?? [])] : []),
  ];
  if (typed.some((value) => value.trim() === heading)) return true;
  return JSON.stringify([output.dublinCore, output.jsonLd]).includes(
    JSON.stringify(url).slice(1, -1),
  );
}

const isName = (output: PublicOutput): boolean =>
  [output.jsonLd["@type"]]
    .flat()
    .some((type) => type === "dcterms:Agent" || type === "dcterms:Location");

/** The word a sentence calls someone by: "James" for "Parke, James Morton", else the whole name. */
function calledBy(name: string, noun: NameNoun): string {
  const first = noun === "person" ? (name.split(",")[1] ?? "").trim().split(/\s+/)[0] : undefined;
  return first !== undefined && /^\p{Lu}[\p{L}'’-]{2,}$/u.test(first) ? first : saidOf(name, noun);
}
const saidOf = (name: string, noun: NameNoun): string =>
  noun === "person" ? saidName(name) : name;

/**
 * The frame with its picture. Without one: a person's, family's or group's is
 * empty, with no words, icon or outline in it (John, 2026-12-27); a place's
 * has the drawing that fits it and "No photo yet" (S-3140, John, 2026-12-29).
 */
export function frameHtml(
  picture: NamePicture | undefined,
  place?: { readonly title: string; readonly language?: string | undefined },
): SafeHtml {
  if (picture === undefined && place !== undefined) {
    return html`<div class="name-frame name-frame-place">
      <img
        src="/site/artifact-icons/${placeIconFor(place.title)}.svg"
        alt=""
        width="64"
        height="64"
      /><span>${pt(place.language, "public.place.no_photo")}</span>
    </div>`;
  }
  if (picture === undefined) return html`<div class="name-frame"></div>`;
  const { part, src, alt, href } = picture;
  // The part staff chose has the frame's shape (S-2880), so the picture as a
  // square of one, stretched to the frame, is as it was; no inline style is needed.
  const k = (n: number) => String(Math.round(n * 10_000));
  const image =
    part === undefined
      ? html`<img class="${spotClass(picture)}" src="${src}" alt="${alt}" />`
      : html`<svg
          viewBox="${k(part.x)} ${k(part.y)} ${k(part.w)} ${k(part.h)}"
          preserveAspectRatio="none"
          role="img"
          aria-label="${alt}"
        >
          <image href="${src}" width="10000" height="10000" preserveAspectRatio="none" />
        </svg>`;
  return html`<div class="name-frame"><a href="${href}">${image}</a></div>`;
}

/** What is known of it, a few words each; nothing that isn't known. */
function factsHtml(
  view: Pick<PublicItemView, "dublinCore">,
  noun: NameNoun,
  language: string | undefined,
): SafeHtml | "" {
  if (noun === "place") return "";
  const dc = view.dublinCore as Readonly<Record<string, readonly string[] | undefined>>;
  const { years } = nameWords(dc.title?.[0] ?? "");
  const work = (dc.subject ?? []).filter((value) => !/^https?:\/\//i.test(value)).slice(0, 4);
  const also = (dc.alternative ?? []).slice(0, 4);
  const person = noun === "person";
  const rows = [
    [person ? "born" : "began", years?.from ?? ""],
    [person ? "died" : "ended", years?.to ?? ""],
    ["work", work.join(", ")],
    ["also", also.join("; ")],
  ].filter(([, value]) => value !== "");
  return rows.length === 0
    ? ""
    : html`<dl class="item-facts name-facts">
        ${rows.map(
          ([key, value]) =>
            html`<div>
              <dt>${pt(language, `public.names.fact.${key ?? ""}`)}</dt>
              <dd>${value}</dd>
            </div>`,
        )}
      </dl>`;
}

/** What answers "who is beside it": a name, and how it is related. */
interface Beside {
  readonly line: NameLine;
  readonly relation?: string;
}

function besideHtml(
  people: readonly Beside[],
  pictured: readonly { href: string; title: string; more: string; card: HomeCard }[],
  others: readonly { href: string; title: string; more: string }[],
  noun: NameNoun,
  language: string | undefined,
): SafeHtml | "" {
  if (people.length + pictured.length + others.length === 0) return "";
  const say = (key: string) => pt(language, key);
  return html`<div class="beside-lists">
    ${
      people.length === 0
        ? ""
        : html`<section aria-labelledby="name-people">
            <h2 id="name-people">
              ${say(noun === "person" || noun === "family" ? "public.names.family" : "public.names.groups")}
            </h2>
            <ul class="name-list">
              ${people.map(({ line, relation }) => {
                const { name, years } = nameWords(line.title);
                const more = [relation ?? "", yearsWords(years, language)].filter((w) => w !== "");
                return html`<li>
                  <a href="/records/${line.id}">${line.list === "people" ? saidName(name) : name}</a
                  >${more.length === 0 ? "" : html`<small>${more.join(", ")}</small>`}
                </li>`;
              })}
            </ul>
          </section>`
    }
    ${
      pictured.length + others.length === 0
        ? ""
        : html`<section aria-labelledby="name-topics">
            <h2 id="name-topics">${say("public.names.topics")}</h2>
            ${
              pictured.length === 0
                ? ""
                : html`<ul class="picture-cards picture-pairs">
                    ${pictured.map(
                      (p) =>
                        html`<li>
                          <a href="${p.href}"
                            ><img
                              src="/site/images/${p.card.pictureOf ?? p.card.id}/${p.card.fileId ?? ""}?size=card"
                              alt=""
                              loading="lazy"
                            /><span><b>${p.title}</b><small>${p.more}</small></span></a
                          >
                        </li>`,
                    )}
                  </ul>`
            }
            ${
              others.length === 0
                ? ""
                : html`<ul class="name-list">
                    ${others.map(
                      (o) =>
                        html`<li><a href="${o.href}">${o.title}</a><small>${o.more}</small></li>`,
                    )}
                  </ul>`
            }
          </section>`
    }
  </div>`;
}

export function nameCards(deps: NameCardDeps) {
  const limits = deps.timeLimitMs === undefined ? {} : { timeLimitMs: deps.timeLimitMs };

  /** The records the index says name it, or undefined when it can't say now. */
  const indexed = async (site: PublicSite, id: string): Promise<RecordsNaming | undefined> => {
    if (deps.listDb === undefined) return undefined;
    return publicRecordsWithName(deps.listDb, site.organizationId, site.siteId, id, limits).catch(
      () => undefined,
    );
  };

  /**
   * What a name's page shows that an item's doesn't, or undefined for a
   * record that is no public person, group or place.
   */
  const pieces = async (
    site: PublicSite,
    view: PublicItemView,
    /** What it is, and the records that link to it, staff-only links among them. */
    live: PublicNaming,
    how: {
      readonly messages: boolean;
      /** The site's own heading for the records that name it (T-205f). */
      readonly related?: string | undefined;
      /** Records already on the page, as a place's photos and people are (T-212). */
      readonly shown?: ReadonlySet<string>;
    },
    language: string | undefined,
  ): Promise<NamePieces | undefined> => {
    const say = (key: string, values?: Readonly<Record<string, string | number>>) =>
      pt(language, key, values);
    const id = view.recordId;
    if (!isRecordId(id)) return undefined;
    const { organizationId } = site;
    const noun: NameNoun =
      live.kind === "place"
        ? "place"
        : live.agentType === "family" || live.agentType === "organization"
          ? live.agentType
          : "person";
    const url = `${site.origin}/records/${id}`;
    const heading = (view.dublinCore.title?.[0] ?? "").trim();
    const { name, years } =
      noun === "place" ? { name: heading, years: undefined } : nameWords(heading);
    const said = saidOf(name, noun);

    const found = await indexed(site, id);
    const known = new Set([...(found?.ids ?? []), ...(found?.linked ?? []).map((l) => l.id)]);
    // Newer than the index, or linked where only staff see: read, and kept when public says so.
    const newer = await deps.read(
      site,
      live.records.filter((other) => !known.has(other)).slice(0, MAX_NEWER),
    );
    const extra = [...newer].filter(([, output]) => names(output, url, heading, noun === "place"));
    const records = [
      ...(found?.ids ?? []),
      ...extra.filter(([, output]) => !isName(output)).map(([other]) => other),
    ];

    const page = view.contentsPage ?? 1;
    const all = view.contentsView === "list" || page > 1;
    const size = all ? NAME_RECORDS_ON_A_PAGE : NAME_RECORDS_FIRST;
    // A place's photos are above, in the order of their years: only the rest here.
    const rest = all ? records : records.filter((other) => how.shown?.has(other) !== true);
    const above = rest.length < records.length;
    const shown = rest.slice((page - 1) * size, page * size);
    const read = await deps.read(site, shown);
    const now = shown.filter((other) => {
      const output = read.get(other);
      return output !== undefined && names(output, url, heading, noun === "place");
    });

    // What its records and its relations call one another (T-155b3b).
    const people = [
      ...(found?.linked ?? []).map((l) => l.id),
      ...extra.filter(([, output]) => isName(output)).map(([other]) => other),
    ];
    const theirs = await deps.read(
      site,
      people.filter((other) => !newer.has(other)).slice(0, BESIDE * 2),
    );
    const relationsOf = (output: PublicOutput | undefined, to: string) =>
      (output?.relations ?? []).filter((r) => r.url === to).map((r) => r.relation);
    const own = (await deps.read(site, [id])).get(id);
    const keys = [
      ...now.flatMap((other) => relationsOf(read.get(other), url)),
      ...people.flatMap((other) => [
        ...relationsOf(newer.get(other) ?? theirs.get(other), url),
        ...relationsOf(own, `${site.origin}/records/${other}`),
      ]),
    ];
    const labels =
      keys.length === 0
        ? new Map<string, PublicRelationLabels>()
        : await readPublicRelationLabels(deps.db, organizationId, [...new Set(keys)], limits).catch(
            () => new Map<string, PublicRelationLabels>(),
          );
    const inverse = (list: readonly string[]) =>
      [...new Set(list.flatMap((key) => labels.get(key)?.inverseLabel ?? []))].join(", ");

    const cards = (
      await deps.cards(
        site,
        now.flatMap((other) => {
          const output = read.get(other);
          return output === undefined ? [] : [deps.entry(site, other, output)];
        }),
      )
    ).map((card) => {
      const relation = inverse(relationsOf(read.get(card.id), url));
      return relation === "" ? card : { ...card, away: relation };
    });
    const total = records.length;
    const listHref = (n: number) => `/records/${id}?view=list${n > 1 ? `&page=${String(n)}` : ""}`;
    const recordsHtml =
      cards.length === 0 && page === 1
        ? ""
        : html`<section class="home-section name-records" aria-labelledby="item-naming">
            <div class="home-section-head">
              <h2 id="item-naming">
                ${how.related ?? say(above ? "public.names.collection_more" : "public.names.collection", { count: rest.length })}
              </h2>
              ${
                all
                  ? html`<a href="/records/${id}">${say("public.names.fewer")}</a>`
                  : rest.length > NAME_RECORDS_FIRST
                    ? html`<a href="${listHref(1)}"
                        >${say("public.names.see_all", { count: total })}</a
                      >`
                    : ""
              }
            </div>
            ${
              cards.length === 0
                ? html`<p class="muted">${say("public.naming.none_more")}</p>`
                : deps.drawCards(cards, language)
            }
            ${
              all
                ? pageNumbers(
                    page,
                    Math.max(1, Math.ceil(total / NAME_RECORDS_ON_A_PAGE)),
                    listHref,
                    language,
                    say("public.naming.pages"),
                  )
                : ""
            }
          </section>`;

    let beside: SafeHtml | "" = "";
    if (!all) {
      const related = new Map<string, Beside>();
      const inTitle = new Map((found?.linked ?? []).map((l) => [l.id, l.list] as const));
      const listed = (list: NameList, other: string) => ({ id: other, list, records: 0 });
      const direct = await nameLines(
        deps,
        site,
        people
          .slice(0, BESIDE * 2)
          .map((other) =>
            listed(
              inTitle.get(other) ??
                ([newer.get(other)?.jsonLd["@type"]].flat().includes("dcterms:Location")
                  ? "places"
                  : "people"),
              other,
            ),
          ),
        language,
      );
      for (const line of direct) {
        const output = newer.get(line.id) ?? theirs.get(line.id);
        const theirLink = relationsOf(output, url).flatMap((key) => labels.get(key)?.label ?? []);
        const ownLink = relationsOf(own, `${site.origin}/records/${line.id}`).flatMap(
          (key) => labels.get(key)?.inverseLabel ?? [],
        );
        // Theirs says what they are to this one; this one's says the same the other way round.
        const relation = [...new Set([...theirLink, ...ownLink])].join(", ");
        related.set(line.id, { line, ...(relation === "" ? {} : { relation }) });
      }
      const co = (found?.names ?? []).filter((n) => how.shown?.has(n.id) !== true);
      const coPeople = await nameLines(
        deps,
        site,
        co.filter((n) => n.list !== "places" && !related.has(n.id)).slice(0, BESIDE),
        language,
      );
      for (const line of coPeople) {
        if (related.size >= BESIDE) break;
        related.set(line.id, {
          line,
          relation: say("public.names.together", { count: line.records }),
        });
      }
      const count = (n: number) => say("public.subjects.records", { count: n });
      const coPlaces = await nameLines(
        deps,
        site,
        co.filter((n) => n.list === "places").slice(0, BESIDE),
        language,
      );
      const heads = new Map<string, { records: number; pictures: string[] }>();
      for (const { value, records: n, pictures } of found?.subjects ?? []) {
        const head = headOf(value);
        const at = heads.get(head);
        if (at === undefined) heads.set(head, { records: n, pictures: [...pictures] });
        else {
          at.records = Math.max(at.records, n);
          at.pictures.push(...pictures);
        }
      }
      const picturesOf = new Map(co.map((n) => [n.id, n.pictures]));
      const topics = [
        ...coPlaces.map((line) => ({
          href: `/records/${line.id}`,
          title: line.title,
          more: line.when ?? count(line.records),
          pictures: picturesOf.get(line.id) ?? [],
          place: true,
        })),
        ...[...heads].slice(0, BESIDE).map(([head, at]) => ({
          href: subjectHref(head),
          title: head,
          more: count(at.records),
          pictures: at.pictures,
          place: false,
        })),
      ];
      // Two places at most among those with a picture, each picture once.
      const wanted = [
        ...topics.filter((t) => t.place && t.pictures.length > 0).slice(0, 2),
        ...topics.filter((t) => !t.place && t.pictures.length > 0),
      ].slice(0, PICTURED);
      const lent = await deps.read(site, [...new Set(wanted.flatMap((t) => t.pictures))]);
      const lentCards = new Map(
        (
          await deps.cards(
            site,
            [...lent].map(([other, output]) => deps.entry(site, other, output)),
          )
        ).map((card) => [card.id, card]),
      );
      const used = new Set<string>();
      const pictured = wanted.flatMap((t) => {
        const card = t.pictures
          .map((other) => lentCards.get(other))
          .find((c) => c?.fileId !== undefined && !used.has(c.fileId));
        if (card?.fileId === undefined) return [];
        used.add(card.fileId);
        return [{ ...t, card }];
      });
      const withPicture = new Set(pictured.map((t) => t.href));
      beside = besideHtml(
        [...related.values()].slice(0, BESIDE),
        pictured,
        topics.filter((t) => !withPicture.has(t.href)).slice(0, BESIDE),
        noun,
        language,
      );
    }

    const list = LISTS[noun];
    return {
      noun,
      said,
      back: html`<p class="back-link">
        <a
          href="${noun === "place" ? "/places" : list === "people" ? "/people" : `/people?list=${list}`}"
          >${say("public.names.back")}</a
        >
      </p>`,
      frame: frameHtml(
        await deps.picture(site, id).catch(() => undefined),
        noun === "place" ? { title: name, language } : undefined,
      ),
      title: html`<h1>${said}</h1>
        ${years === undefined ? "" : html`<p class="name-years">${yearsWords(years, language)}</p>`}`,
      facts: factsHtml(view, noun, language),
      records: recordsHtml,
      beside,
      tell: how.messages
        ? html`<section class="name-tell" aria-labelledby="name-tell">
            <div>
              <h2 id="name-tell">
                ${say("public.names.know_more", { name: calledBy(name, noun) })}
              </h2>
              <p>${say("public.names.know_more_words")}</p>
            </div>
            <a class="button" href="/site/messages/${id}">${say("public.names.tell_more")}</a>
            <a href="/site/messages/${id}">${say("public.message.link_problem")}</a>
          </section>`
        : html``,
    };
  };

  return { pieces };
}
