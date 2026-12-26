/**
 * Items from the organization's other sites in an exhibit (T-207j, D-1070;
 * John, 2026-12-25: "An exhibit can use public items from the organization's
 * other site").
 *
 * An exhibit's page names a record by its ID wherever the record lives. One
 * that isn't public on the exhibit's own site is shown when, at this visit,
 * it is public on its own home site, by that site's own rules: the database
 * says it is public there (1080's `public_site_borrowed_records`), that
 * site is served here and open to everyone (never behind a password or
 * restricted), and its public output reads as its own page there reads it,
 * as a visitor who hasn't signed in. Anything else is left out, unnamed, as
 * a record not public on the site always was.
 *
 * What is shown says which site it came from and links to its page there;
 * its picture is served by this host, after the same checks again.
 */
import { isRecordId, isSitePageAddress, type OrganizationId } from "@oculus/core";
import {
  readPublicAccess,
  readRecordExhibits,
  searchShownOnSite,
  sql,
  type Database,
} from "@oculus/db";
import { html, type SafeHtml } from "./pages.js";
import type { PublicSite } from "./public-sites.js";
import { pt } from "./public-words.js";

/** An item shown from another site of the organization. */
export interface FromSite {
  /** The site it lives on, where its page is. */
  readonly site: PublicSite;
  readonly siteName: string;
  /** Its public title there. */
  readonly title: string;
}

/** The most items from other sites one page shows. */
export const MAX_ELSEWHERE = 24;

/**
 * The records a page may show: those public on the site (the set itself, so
 * everything that asks `has` stays as strict as before), and in an exhibit
 * those from the organization's other sites, which only what knows of them
 * draws.
 */
export class PageRecords extends Set<string> {
  readonly elsewhere: ReadonlyMap<string, FromSite>;
  constructor(here: Iterable<string>, elsewhere: ReadonlyMap<string, FromSite> = new Map()) {
    super(here);
    this.elsewhere = elsewhere;
  }
}

/** The site the record is shown from, when it isn't this one's. */
export function fromSite(records: ReadonlySet<string>, id: string): FromSite | undefined {
  return records.has(id) || !(records instanceof PageRecords)
    ? undefined
    : records.elsewhere.get(id);
}

/** Whether the page may show the record at all: its own site's, or one from another. */
export const isShown = (records: ReadonlySet<string>, id: string): boolean =>
  records.has(id) || fromSite(records, id) !== undefined;

/** Where the record's own page is; undefined when it may not be shown. */
export function recordHref(records: ReadonlySet<string>, id: string): string | undefined {
  if (records.has(id)) return `/records/${id}`;
  const from = fromSite(records, id);
  return from === undefined ? undefined : `${from.site.origin}/records/${id}`;
}

/**
 * The address of a record's picture on this host. One from another site
 * names it, so the page builder knows where to ask for it; the server never
 * reads that part.
 */
export function pictureSrc(
  records: ReadonlySet<string>,
  recordId: string,
  fileId: string,
  card = false,
): string {
  const from = fromSite(records, recordId);
  const asked = [
    ...(card ? ["size=card"] : []),
    ...(from === undefined ? [] : [`from=${from.site.siteId}`]),
  ];
  return `/site/images/${recordId}/${fileId}${asked.length === 0 ? "" : `?${asked.join("&")}`}`;
}

/** "From Invented Library", beside a card. */
export function fromSiteHtml(
  records: ReadonlySet<string>,
  id: string,
  language: string | undefined,
): SafeHtml | "" {
  const from = fromSite(records, id);
  return from === undefined
    ? ""
    : html`<span class="from-site muted"
        >${pt(language, "public.elsewhere.from", { site: from.siteName })}</span
      >`;
}

/** Every item the page has from other sites, each with its site and a link to its page there. */
export function elsewhereHtml(
  records: ReadonlySet<string>,
  language: string | undefined,
): SafeHtml | "" {
  const items = records instanceof PageRecords ? [...records.elsewhere] : [];
  if (items.length === 0) return "";
  return html`<section class="from-sites">
    <h2>${pt(language, "public.elsewhere.heading")}</h2>
    <ul class="page-links">
      ${items.map(
        ([id, from]) =>
          html`<li>
            <a href="${from.site.origin}/records/${id}">${from.title}</a>
            ${fromSiteHtml(records, id, language)}
          </li>`,
      )}
    </ul>
  </section>`;
}

/** An item the page builder offers from another site. */
export interface OfferedItem {
  readonly recordId: string;
  readonly title: string;
  readonly siteId: string;
  readonly siteName: string;
}

/** A published exhibit a record is seen in (T-207k). */
export interface SeenIn {
  readonly title: string;
  readonly href: string;
  /** The site it is on, when it isn't this one. */
  readonly siteName?: string;
}

/** "Seen in" on a record's page: the published exhibits that use it, or nothing. */
export function seenInHtml(
  exhibits: readonly SeenIn[],
  language: string | undefined,
  heading?: string,
): SafeHtml | "" {
  if (exhibits.length === 0) return "";
  return html`<section class="item-seen" aria-labelledby="item-seen">
    <h2 id="item-seen">${heading ?? pt(language, "public.item.seen_in")}</h2>
    <ul class="page-links">
      ${exhibits.map(
        (e) =>
          html`<li>
            <a href="${e.href}">${e.title}</a>
            ${
              e.siteName === undefined
                ? ""
                : html`<span class="from-site muted"
                    >${pt(language, "public.item.seen_on", { site: e.siteName })}</span
                  >`
            }
          </li>`,
      )}
    </ul>
  </section>`;
}

interface Deps {
  /** The public reader. */
  readonly db: Database;
  readonly sites: readonly PublicSite[];
  /** The staff connection, for who is open and the search index; none where it isn't had. */
  readonly accessDb: Database | undefined;
  readonly listDb: Database | undefined;
  readonly timeLimitMs?: number;
  /** The record's public title on the site, read as someone not signed in; undefined when it isn't public there. */
  readonly titleOn: (site: PublicSite, recordId: string) => Promise<string | undefined>;
}

/** The most matches the page builder is offered. */
const MAX_OFFERED = 10;

/** What the public pages and the page builder ask of the organization's other sites. */
export function otherSites(deps: Deps) {
  /** The site as visitors reach it, when it is served here and open to everyone. */
  const openSite = async (
    organizationId: OrganizationId,
    siteId: string,
  ): Promise<{ readonly site: PublicSite; readonly name: string } | undefined> => {
    const site = deps.sites.find((s) => s.siteId === siteId && s.organizationId === organizationId);
    if (site === undefined) return undefined;
    if (deps.accessDb !== undefined) {
      const access = await readPublicAccess(deps.accessDb, organizationId, site.siteId);
      if (access?.effective !== "open") return undefined;
    }
    return { site, name: site.siteName ?? "" };
  };

  /** Of these records and the sites they live on, those shown there now, in the order given. */
  const shownFrom = async (
    here: PublicSite,
    homes: Readonly<Record<string, string>>,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, FromSite>> => {
    const out = new Map<string, FromSite>();
    const opened = new Map<string, Awaited<ReturnType<typeof openSite>>>();
    for (const id of ids) {
      if (out.size >= MAX_ELSEWHERE) break;
      const siteId = homes[id];
      if (siteId === undefined || siteId === here.siteId) continue;
      if (!opened.has(siteId)) opened.set(siteId, await openSite(here.organizationId, siteId));
      const home = opened.get(siteId);
      if (home === undefined) continue;
      const title = await deps.titleOn(home.site, id);
      if (title !== undefined) out.set(id, { site: home.site, siteName: home.name, title });
    }
    return out;
  };

  /** Where these records live, for the page builder: a draft may name one no published exhibit does yet. */
  const homesOf = async (
    here: PublicSite,
    ids: readonly string[],
  ): Promise<Readonly<Record<string, string>>> => {
    if (deps.listDb === undefined || ids.length === 0) return {};
    const rows = await deps.listDb.rows<{ id: string; site: string }>(sql`
      SELECT id::text AS id, site_id::text AS site FROM public.records
      WHERE organization_id = ${here.organizationId}::uuid AND site_id IS NOT NULL
        AND site_id <> ${here.siteId}::uuid AND id = ANY (${[...ids]}::uuid[])`);
    return Object.fromEntries(rows.map((r) => [r.id, r.site]));
  };

  /** Up to ten items public on the organization's other sites that match the words. */
  const find = async (siteId: string, words: string): Promise<readonly OfferedItem[]> => {
    const here = deps.sites.find((s) => s.siteId === siteId);
    if (here === undefined || deps.listDb === undefined || words.trim() === "") return [];
    const out: OfferedItem[] = [];
    const others = new Set(
      deps.sites
        .filter((s) => s.organizationId === here.organizationId && s.siteId !== siteId)
        .map((s) => s.siteId),
    );
    for (const other of others) {
      if (out.length >= MAX_OFFERED) break;
      const home = await openSite(here.organizationId, other);
      if (home === undefined) continue;
      const ids = await searchShownOnSite(
        deps.listDb,
        home.site.organizationId,
        other,
        words.trim().slice(0, 200),
        {
          limit: MAX_OFFERED,
          offset: 0,
          ...(deps.timeLimitMs === undefined ? {} : { timeLimitMs: deps.timeLimitMs }),
        },
      );
      // Only its own: one another site only shows is offered from its home.
      const homes = await homesOf(here, ids);
      for (const id of ids) {
        if (out.length >= MAX_OFFERED || homes[id] !== other) continue;
        const title = await deps.titleOn(home.site, id);
        if (title !== undefined)
          out.push({ recordId: id, title, siteId: other, siteName: home.name });
      }
    }
    return out;
  };

  /** One such item by its ID; undefined when it isn't public on another site now. */
  const one = async (
    siteId: string,
    recordId: string,
  ): Promise<(OfferedItem & { readonly from: FromSite }) | undefined> => {
    const here = deps.sites.find((s) => s.siteId === siteId);
    if (here === undefined || !isRecordId(recordId)) return undefined;
    const from = (await shownFrom(here, await homesOf(here, [recordId]), [recordId])).get(recordId);
    return from === undefined
      ? undefined
      : {
          recordId,
          title: from.title,
          siteId: from.site.siteId,
          siteName: from.siteName,
          from,
        };
  };

  /**
   * The published exhibits that use a record this site shows (T-207k), each
   * with where its main page is: another site's only while that site is
   * open to everyone.
   */
  const exhibitsOf = async (here: PublicSite, recordId: string): Promise<readonly SeenIn[]> => {
    const out: SeenIn[] = [];
    const opened = new Map<string, Awaited<ReturnType<typeof openSite>>>();
    for (const e of await readRecordExhibits(
      deps.db,
      here.organizationId,
      here.siteId,
      recordId,
      deps.timeLimitMs === undefined ? {} : { timeLimitMs: deps.timeLimitMs },
    )) {
      if (!isSitePageAddress(e.address)) continue;
      if (e.siteId === here.siteId) {
        out.push({ title: e.title, href: e.address });
        continue;
      }
      if (!opened.has(e.siteId))
        opened.set(e.siteId, await openSite(here.organizationId, e.siteId));
      const home = opened.get(e.siteId);
      if (home !== undefined)
        out.push({ title: e.title, href: `${home.site.origin}${e.address}`, siteName: home.name });
    }
    return out;
  };

  return { shownFrom, homesOf, find, one, exhibitsOf };
}
