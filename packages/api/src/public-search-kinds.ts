/**
 * One public search for people, places, dates and events (T-218): what the
 * words of a search name, by kind, above the records found, each with links
 * to what it is found with. A year, a decade or a span of years typed among
 * the words is read as a date too. Drawn without a script; every value is
 * escaped (D-147). Loaded on first use.
 *
 * What there is comes from public output of records public now, on both
 * sides of every link (public-lists.ts in the database package), and each
 * one drawn is read again through the public reader: one it refuses is not
 * named, linked or drawn.
 */
import { MAX_PUBLIC_SEARCH_QUERY, type Database } from "@oculus/db";
import {
  publicFoundByKind,
  type FoundByKind,
  type FoundOfKind,
  type ListedName,
} from "@oculus/db/public-lists";
import { html, type SafeHtml } from "./pages.js";
import { nameLines, type NameLine, type RecordReads } from "./public-name-lists.js";
import { nameWords, yearsWords } from "./public-name-words.js";
import type { PublicSite } from "./public-sites.js";
import { dateWords, pt } from "./public-words.js";

/** How many of each kind the results start with. */
export const KIND_FIRST = 4;
/** The most of one kind on its own page. */
export const KIND_ALL = 100;
/** How many decades are offered. */
const DECADES = 8;

export const FOUND_KINDS = ["people", "places", "events", "collections"] as const;
export type FoundKind = (typeof FOUND_KINDS)[number];

export const isFoundKind = (value: unknown): value is FoundKind =>
  (FOUND_KINDS as readonly unknown[]).includes(value);

export interface AskedYears {
  readonly from: number;
  readonly to: number;
  /** The words left without the date. */
  readonly rest: string;
}

const YEAR = String.raw`(?:1[5-9]\d\d|20\d\d)`;
const DATES: readonly (readonly [RegExp, (m: RegExpExecArray) => readonly [number, number]])[] = [
  [
    new RegExp(
      String.raw`(?<![\p{L}\p{N}])(${YEAR})\s*(?:-|–|to)\s*(${YEAR})(?![\p{L}\p{N}])`,
      "iu",
    ),
    (m) => [Number(m[1]), Number(m[2])],
  ],
  [
    new RegExp(String.raw`(?<![\p{L}\p{N}])((?:1[5-9]|20)\d0)'?s(?![\p{L}\p{N}])`, "iu"),
    (m) => [Number(m[1]), Number(m[1]) + 9],
  ],
  [
    new RegExp(String.raw`(?<![\p{L}\p{N}])(${YEAR})(?![\p{L}\p{N}])`, "u"),
    (m) => [Number(m[1]), Number(m[1])],
  ],
];

/** The years a search asks for in its words ("depot 1950s"), and the words left. */
export function askedYears(q: string): AskedYears | undefined {
  // Words in quotation marks are looked for as they are.
  if (q.includes('"')) return undefined;
  for (const [pattern, years] of DATES) {
    const m = pattern.exec(q);
    if (m === null) continue;
    const [from, to] = years(m);
    if (from > to) continue;
    const rest = `${q.slice(0, m.index)} ${q.slice(m.index + m[0].length)}`
      .replace(/\s+/g, " ")
      .trim();
    return { from, to, rest };
  }
  return undefined;
}

/** One thing found, and what it is found with. */
interface FoundLine {
  readonly href: string;
  readonly name: string;
  readonly more: string;
  readonly links: readonly { readonly href: string; readonly name: string }[];
}

export interface FoundGroups {
  readonly people: readonly FoundLine[];
  readonly places: readonly FoundLine[];
  readonly events: readonly FoundLine[];
  readonly collections: readonly FoundLine[];
  readonly beside: readonly FoundLine[];
  readonly found: FoundByKind;
  readonly years?: AskedYears;
}

/** What a search finds by kind, or undefined when it names nothing. */
export async function readFoundGroups(
  deps: Pick<RecordReads, "read" | "entry" | "timeLimitMs"> & { readonly listDb: Database },
  site: PublicSite,
  q: string,
  limit: number,
  language: string | undefined,
): Promise<FoundGroups | undefined> {
  const typed = q.trim();
  if (typed === "" || typed.length > MAX_PUBLIC_SEARCH_QUERY) return undefined;
  const years = askedYears(typed);
  const words = years?.rest ?? typed;
  const found = await publicFoundByKind(
    deps.listDb,
    site.organizationId,
    site.siteId,
    { words },
    {
      limit,
      ...(years === undefined ? {} : { years: { from: years.from, to: years.to } }),
      ...(deps.timeLimitMs === undefined ? {} : { timeLimitMs: deps.timeLimitMs }),
    },
  );
  const linked = new Map<string, ListedName>();
  for (const { to, list } of found.links) linked.set(to, { id: to, list, records: 0 });
  const listOf = (of: FoundOfKind, list: "people" | "places"): ListedName[] =>
    of.ids.map((id) => ({ id, list, records: 0 }));
  // Everything named on the page is read again, once.
  const names = new Map(
    (
      await nameLines(
        deps,
        site,
        [
          ...linked.values(),
          ...found.beside,
          ...listOf(found.people, "people"),
          ...listOf(found.places, "places"),
        ].filter((name, n, all) => all.findIndex((other) => other.id === name.id) === n),
        language,
      )
    ).map((line) => [line.id, line]),
  );
  const others = await deps.read(site, [...found.events.ids, ...found.collections.ids]);
  const nameOf = (line: NameLine) =>
    line.list === "places" ? line.title : nameWords(line.title).name;
  const linksOf = (id: string) =>
    found.links
      .filter((link) => link.from === id)
      .flatMap(({ to }) => {
        const line = names.get(to);
        return line === undefined ? [] : [{ href: `/records/${to}`, name: nameOf(line) }];
      });
  const named = (id: string, records = 0): FoundLine[] => {
    const line = names.get(id);
    if (line === undefined) return [];
    const years =
      line.list === "places"
        ? (line.when ?? "")
        : yearsWords(nameWords(line.title).years, language);
    const count = records === 0 ? "" : pt(language, "public.found.in", { count: records });
    return [
      {
        href: `/records/${id}`,
        name: nameOf(line),
        more: [years, count].filter((part) => part !== "").join(" · "),
        links: linksOf(id),
      },
    ];
  };
  const other = (id: string): FoundLine[] => {
    const output = others.get(id);
    if (output === undefined) return [];
    const { title, date } = deps.entry(site, id, output);
    return [
      {
        href: `/records/${id}`,
        name: title,
        more: date === undefined ? "" : dateWords(date, language),
        links: linksOf(id),
      },
    ];
  };
  return {
    people: found.people.ids.flatMap((id) => named(id)),
    places: found.places.ids.flatMap((id) => named(id)),
    events: found.events.ids.flatMap(other),
    collections: found.collections.ids.flatMap(other),
    beside: found.beside.flatMap((name) => named(name.id, name.records)),
    found,
    ...(years === undefined ? {} : { years }),
  };
}

const kindHref = (q: string, kind: FoundKind): string =>
  `/search?q=${encodeURIComponent(q)}&kind=${kind}`;

function linesHtml(lines: readonly FoundLine[], language: string | undefined): SafeHtml {
  return html`<ul>
    ${lines.map(
      (line) =>
        html`<li>
          <a href="${line.href}">${line.name}</a>${
            line.more === "" ? "" : html`<small>${line.more}</small>`
          }${
            line.links.length === 0
              ? ""
              : html`<small
                  >${pt(language, "public.found.with")}
                  ${line.links.map(
                    (link, n) =>
                      html`${n === 0 ? "" : ", "}<a href="${link.href}">${link.name}</a>`,
                  )}</small
                >`
          }
        </li>`,
    )}
  </ul>`;
}

/** "1954", "1950 to 1959". */
const spanOf = ({ from, to }: AskedYears, language?: string): string =>
  from === to
    ? String(from)
    : pt(language, "public.names.years", { from: String(from), to: String(to) });

function datesHtml(q: string, groups: FoundGroups, language: string | undefined): SafeHtml | "" {
  const { years, found } = groups;
  const decades = found.decades.slice(0, DECADES);
  const dated = years !== undefined && found.dated > 0;
  if (!dated && decades.length === 0) return "";
  const at = (words: string, more: string) =>
    `/search?${words === "" ? "" : `q=${encodeURIComponent(words)}&`}${more}`;
  const count = (n: number) => pt(language, "public.subjects.records", { count: n });
  const words = years?.rest ?? q;
  return html`<section aria-labelledby="found-dates">
    <h3 id="found-dates">${pt(language, "public.found.dates")}</h3>
    <ul class="${dated ? "" : "found-decades"}">
      ${
        dated
          ? html`<li>
                <a href="${at(words, `from=${String(years.from)}&to=${String(years.to)}`)}"
                  >${spanOf(years, language)}</a
                ><small>${count(found.dated)}</small>
              </li>
              <li>
                <a href="${`/places?view=map&year=${String(years.from)}`}"
                  >${pt(language, "public.found.map", { year: String(years.from) })}</a
                >
              </li>`
          : decades.map(
              ({ decade, records }) =>
                html`<li>
                  <a href="${at(words, `decade=${String(decade)}`)}"
                    >${pt(language, "public.recordmap.decade_name", { decade: String(decade) })}</a
                  ><small>${count(records)}</small>
                </li>`,
            )
      }
    </ul>
  </section>`;
}

/** The groups above the records found; "" when the words name nothing of any kind. */
export function foundGroupsHtml(
  q: string,
  groups: FoundGroups,
  language: string | undefined,
): SafeHtml | "" {
  const typed = q.trim();
  const group = (kind: FoundKind): SafeHtml | "" => {
    const lines = groups[kind];
    if (lines.length === 0) return "";
    const { total } = groups.found[kind];
    return html`<section aria-labelledby="found-${kind}">
      <h3 id="found-${kind}">${pt(language, `public.found.${kind}`)}</h3>
      ${linesHtml(lines, language)}
      ${
        total > lines.length
          ? html`<p>
              <a href="${kindHref(typed, kind)}"
                >${pt(language, "public.names.see_all", { count: total })}<span
                  class="visually-hidden"
                  >: ${pt(language, `public.found.${kind}`)}</span
                ></a
              >
            </p>`
          : ""
      }
    </section>`;
  };
  const named = FOUND_KINDS.map(group).filter((part) => part !== "");
  // With nobody named by the words themselves, who the records found are about.
  const beside =
    groups.people.length + groups.places.length > 0 || groups.beside.length === 0
      ? ""
      : html`<section aria-labelledby="found-beside">
          <h3 id="found-beside">${pt(language, "public.found.beside")}</h3>
          ${linesHtml(groups.beside, language)}
        </section>`;
  const dates = datesHtml(typed, groups, language);
  if (named.length === 0 && beside === "" && (dates === "" || groups.years === undefined)) {
    return "";
  }
  return html`<section class="found-kinds" aria-labelledby="found-kinds">
    <h2 id="found-kinds">${pt(language, "public.found.title")}</h2>
    <div>${named} ${beside} ${dates}</div>
  </section>`;
}

/** Everything of one kind the words find, with the way back to all of it. */
export function foundKindHtml(
  q: string,
  kind: FoundKind,
  groups: FoundGroups | undefined,
  language: string | undefined,
): SafeHtml {
  const lines = groups?.[kind] ?? [];
  const total = groups?.found[kind].total ?? 0;
  return html`<section class="found-kinds" aria-labelledby="found-kind">
      <h2 id="found-kind">
        ${pt(language, `public.found.${kind}`)}:
        ${pt(language, "public.names.found", { count: lines.length === 0 ? 0 : total, typed: q.trim() })}
      </h2>
      ${
        lines.length === 0
          ? html`<p class="muted">${pt(language, "public.found.none")}</p>`
          : linesHtml(lines, language)
      }
      ${
        total > KIND_ALL && lines.length > 0
          ? html`<p class="muted">${pt(language, "public.found.some", { count: KIND_ALL })}</p>`
          : ""
      }
    </section>
    <p>
      <a href="/search?q=${encodeURIComponent(q.trim())}">${pt(language, "public.found.all")}</a>
    </p>`;
}
