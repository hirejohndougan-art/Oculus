/**
 * A site's pages, global blocks and exhibits, each a row of its own (T-208a,
 * D-1030; migration 1040): read, saved into the design's draft, published
 * and thrown away a few at a time, never the whole site's list. Loaded on
 * demand (`@oculus/db/on-demand`, S-188's start-up budget).
 *
 * "Next" is what a part would be with everything published: its draft, else
 * what is live. Every document is checked by the service before it is
 * written; reads return it as it is stored. Nothing here decides who may do
 * what: the service does, in the same transaction.
 *
 * `lockSitePages` comes first in every change, so two saves of one site
 * never pass each other: one that takes a page off and one that links to it
 * are checked one after the other.
 */
import {
  KEPT_PAGE_ADDRESSES,
  SITE_CHECK_VERSION,
  type Exhibit,
  type GlobalBlock,
  type OrganizationId,
  type SiteId,
  type SitePage,
  type SitePages,
  type SitePartKind,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export type PartKind = "page" | "global" | "exhibit";

/** One part as it would be with everything published, or (`live`) as it is live. */
export interface SitePart {
  readonly id: string;
  readonly kind: PartKind;
  /** The part whole, an exhibit with its cover and pages; null for one the draft takes off. */
  readonly document: unknown;
  readonly version: number;
}

/** One transaction at a time changes a site's pages: held until it ends. */
export async function lockSitePages(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<void> {
  await tx.rows(sql`
    SELECT pg_catalog.pg_advisory_xact_lock(
      hashtextextended(${organizationId} || ' ' || ${siteId}, 1040))`);
}

/** The parts with these IDs, as next or live; one that isn't there is left out. */
export async function readSiteParts(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
  live = false,
): Promise<readonly SitePart[]> {
  if (ids.length === 0) return [];
  return db.rows<{ id: string; kind: PartKind; document: unknown; version: number }>(sql`
    SELECT p.id::text AS id, p.kind, p.version,
           CASE WHEN p.kind <> 'exhibit' OR p.doc IS NULL THEN p.doc
                ELSE p.doc || jsonb_build_object('coverPageId', m.ids -> 0,
                                                 'pageIds', coalesce(m.ids - 0, '[]'::jsonb))
           END AS document
    FROM (
      SELECT s.id, s.kind, s.version,
             CASE WHEN ${live} THEN s.live WHEN s.draft_removed THEN NULL
                  ELSE coalesce(s.draft, s.live) END AS doc
      FROM public.site_page_parts s
      WHERE s.organization_id = ${organizationId}::uuid AND s.site_id = ${siteId}::uuid
        AND s.id = ANY (${[...ids]}::uuid[])
    ) p
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(e.page_id ORDER BY e.position) AS ids
      FROM public.site_exhibit_pages e
      WHERE e.organization_id = ${organizationId}::uuid AND e.site_id = ${siteId}::uuid
        AND e.live = ${live} AND e.exhibit_id = p.id AND p.kind = 'exhibit') m ON true
    WHERE p.doc IS NOT NULL OR NOT ${live}
    ORDER BY p.id`);
}

/** The most parts read whole at once, and the most the database keeps of them, together: a host's memory is small. */
const BATCH_PARTS = 100;
const BATCH_BYTES = 1024 * 1024;

/**
 * These IDs in order, in batches small enough to hold whole in memory
 * (T-208d): many small parts at once, heavy ones a few at a time. Sizes are
 * those the database stores (packed), read without unpacking anything.
 */
export async function partBatches(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
): Promise<readonly (readonly string[])[]> {
  if (ids.length === 0) return [];
  const sizes = new Map(
    (
      await db.rows<{ id: string; size: number }>(sql`
        SELECT id::text AS id,
               greatest(coalesce(pg_column_size(live), 0), coalesce(pg_column_size(draft), 0)) AS size
        FROM public.site_page_parts
        WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
          AND id = ANY (${[...ids]}::uuid[])`)
    ).map((r) => [r.id, r.size]),
  );
  const batches: string[][] = [];
  let bytes = 0;
  for (const id of ids) {
    const size = sizes.get(id) ?? 0;
    const last = batches.at(-1);
    if (last === undefined || last.length >= BATCH_PARTS || bytes + size > BATCH_BYTES) {
      batches.push([id]);
      bytes = size;
    } else {
      last.push(id);
      bytes += size;
    }
  }
  return batches;
}

/** A part's place among the others, without what it holds. */
export interface PartState {
  readonly id: string;
  readonly kind: PartKind;
  readonly version: number;
  readonly live: boolean;
  /** Drafted: changed, new or taken off in the design's draft. */
  readonly drafted: boolean;
  readonly removed: boolean;
  /** A page still marked as not ready. */
  readonly waiting: boolean;
  /** As it would be: its address (a page's) and name. */
  readonly address: string | null;
  readonly name: string | null;
}

const STATE = sql`p.id::text AS id, p.kind, p.version, p.live IS NOT NULL AS live,
  p.draft IS NOT NULL OR p.draft_removed AS drafted, p.draft_removed AS removed, p.waiting,
  p.next_address AS address, p.next_name AS name`;

/** What is stored of these IDs. */
export async function readPartStates(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
): Promise<readonly PartState[]> {
  if (ids.length === 0) return [];
  return db.rows<PartState & Record<string, unknown>>(sql`
    SELECT ${STATE} FROM public.site_page_parts p
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND p.id = ANY (${[...ids]}::uuid[])`);
}

/**
 * Whose parts (T-207b, D-1051): `null`, the site's own: its pages in no
 * exhibit, and its global blocks; an ID, that exhibit's: itself and its
 * pages. Each is drafted, published and thrown away apart from the others.
 */
export type PartScope = string | null;

/**
 * Whose a part is, by where it would be: a page is the exhibit's that leads
 * to it; one the draft takes off is still that of the exhibit it is live in.
 */
const OWNER = sql`
  CASE p.kind WHEN 'exhibit' THEN p.id
    WHEN 'page' THEN coalesce(
      (SELECT x.exhibit_id FROM public.site_exhibit_pages x
       WHERE x.organization_id = p.organization_id AND x.site_id = p.site_id AND NOT x.live
         AND x.page_id = p.id),
      CASE WHEN p.draft_removed THEN
        (SELECT x.exhibit_id FROM public.site_exhibit_pages x
         WHERE x.organization_id = p.organization_id AND x.site_id = p.site_id AND x.live
           AND x.page_id = p.id) END) END`;

/** Of these addresses, those a page of the site has, live or as it would be (T-207n). */
export async function addressesTaken(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  addresses: readonly string[],
): Promise<ReadonlySet<string>> {
  if (addresses.length === 0) return new Set();
  const wanted = [...addresses];
  const rows = await db.rows<{ address: string }>(sql`
    SELECT next_address AS address FROM public.site_page_parts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND next_address = ANY (${wanted}::text[])
    UNION
    SELECT live_address FROM public.site_page_parts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND live_address = ANY (${wanted}::text[])`);
  return new Set(rows.map((r) => r.address));
}

/** Every part the draft changes, in the site's order; `scope`: only the site's own, or one exhibit's. */
export async function draftedParts(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  scope?: PartScope,
): Promise<readonly PartState[]> {
  return db.rows<PartState & Record<string, unknown>>(sql`
    SELECT ${STATE} FROM public.site_page_parts p
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND (p.draft IS NOT NULL OR p.draft_removed)
      ${scope === undefined ? sql`` : sql`AND ${OWNER} IS NOT DISTINCT FROM ${scope}::uuid`}
    ORDER BY p.kind, p.next_position, p.id`);
}

/** Every part of one exhibit, live or drafted: itself, and the pages it leads to now or would. */
export async function exhibitParts(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  exhibitId: string,
): Promise<readonly PartState[]> {
  return db.rows<PartState & Record<string, unknown>>(sql`
    SELECT ${STATE} FROM public.site_page_parts p
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND (p.id = ${exhibitId}::uuid OR p.id IN (
        SELECT x.page_id FROM public.site_exhibit_pages x
        WHERE x.organization_id = ${organizationId}::uuid AND x.site_id = ${siteId}::uuid
          AND x.exhibit_id = ${exhibitId}::uuid))
    ORDER BY p.kind, p.next_position, p.id`);
}

/** The pages visitors see now at an address one of these would have, those of `leaving` apart. */
export async function liveInTheWay(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
  leaving: readonly string[],
): Promise<readonly { readonly address: string; readonly name: string }[]> {
  if (ids.length === 0) return [];
  return db.rows<{ address: string; name: string }>(sql`
    SELECT o.live_address AS address, coalesce(o.live_name, '') AS name
    FROM public.site_page_parts p
    JOIN public.site_page_parts o
      ON o.organization_id = p.organization_id AND o.site_id = p.site_id
     AND o.live_address = p.next_address AND o.id <> p.id
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND p.id = ANY (${[...ids]}::uuid[])
      AND NOT (o.id = ANY (${[...ids, ...leaving]}::uuid[]))
    ORDER BY 1 LIMIT 20`);
}

/** Whether publishing would change the site's order of its pages, global blocks or exhibits. */
export async function orderDrafted(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<boolean> {
  const [row] = await db.rows<{ moved: boolean }>(sql`
    SELECT EXISTS (
      SELECT 1 FROM public.site_page_parts p
      WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
        AND p.live IS NOT NULL AND p.next_position <> p.live_position) AS moved`);
  return row?.moved === true;
}

/** Of these IDs, the site's pages and global blocks, as next or live. */
export async function knownParts(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
  live = false,
): Promise<{ readonly pageIds: ReadonlySet<string>; readonly globalIds: ReadonlySet<string> }> {
  const rows =
    ids.length === 0
      ? []
      : await db.rows<{ id: string; kind: PartKind }>(sql`
          SELECT id::text AS id, kind FROM public.site_page_parts
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND id = ANY (${[...ids]}::uuid[])
            AND CASE WHEN ${live} THEN live IS NOT NULL ELSE NOT draft_removed END`);
  return {
    pageIds: new Set(rows.filter((r) => r.kind === "page").map((r) => r.id)),
    globalIds: new Set(rows.filter((r) => r.kind === "global").map((r) => r.id)),
  };
}

/** The other parts that name any of these IDs somewhere, as next or live: at most `limit`. */
export async function partsNaming(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
  options: {
    readonly live?: boolean;
    readonly except?: readonly string[];
    readonly limit?: number;
  },
): Promise<readonly string[]> {
  if (ids.length === 0) return [];
  const wanted = [...ids];
  const except = [...(options.except ?? [])];
  const limit = options.limit ?? 1000;
  // Each its own statement, so each reads through its own index.
  const rows = await db.rows<{ id: string }>(
    options.live === true
      ? sql`SELECT id::text AS id FROM public.site_page_parts
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
              AND live_refs && ${wanted}::uuid[] AND NOT (id = ANY (${wanted}::uuid[]))
              AND NOT (id = ANY (${except}::uuid[]))
            ORDER BY live_position, id LIMIT ${limit}`
      : sql`SELECT id::text AS id FROM public.site_page_parts
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
              AND next_refs && ${wanted}::uuid[] AND NOT (id = ANY (${wanted}::uuid[]))
              AND NOT (id = ANY (${except}::uuid[]))
            ORDER BY next_position, id LIMIT ${limit}`,
  );
  return rows.map((r) => r.id);
}

/** Which exhibit each of these pages is in, as next or live. */
export async function exhibitsOfPages(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  pageIds: readonly string[],
  live = false,
): Promise<ReadonlyMap<string, { readonly id: string; readonly title: string }>> {
  if (pageIds.length === 0) return new Map();
  const rows = await db.rows<{ page: string; id: string; title: string | null }>(sql`
    SELECT e.page_id::text AS page, e.exhibit_id::text AS id,
           CASE WHEN ${live} THEN x.live_name ELSE x.next_name END AS title
    FROM public.site_exhibit_pages e
    JOIN public.site_page_parts x
      ON x.organization_id = e.organization_id AND x.site_id = e.site_id AND x.id = e.exhibit_id
    WHERE e.organization_id = ${organizationId}::uuid AND e.site_id = ${siteId}::uuid
      AND e.live = ${live} AND e.page_id = ANY (${[...pageIds]}::uuid[])`);
  return new Map(rows.map((r) => [r.page, { id: r.id, title: r.title ?? "" }]));
}

/** The other pages that would be at these addresses, and the other global blocks of these names. */
export async function partsInTheWay(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  addresses: readonly string[],
  globalNames: readonly string[],
  except: readonly string[],
): Promise<{ readonly addresses: ReadonlySet<string>; readonly names: ReadonlySet<string> }> {
  const rows = await db.rows<{ address: string | null; name: string | null }>(sql`
    SELECT next_address AS address, next_global_name AS name
    FROM public.site_page_parts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND (next_address = ANY (${[...addresses]}::text[])
           OR next_global_name = ANY (
             SELECT lower(n COLLATE "C") FROM unnest(${[...globalNames]}::text[]) AS n))
      AND NOT (id = ANY (${[...except]}::uuid[]))`);
  return {
    addresses: new Set(rows.flatMap((r) => (r.address === null ? [] : [r.address]))),
    names: new Set(rows.flatMap((r) => (r.name === null ? [] : [r.name]))),
  };
}

/** One part to save: a page, a global block or an exhibit, already checked. */
export type PartToSave =
  | { readonly kind: "page"; readonly value: SitePage }
  | { readonly kind: "global"; readonly value: GlobalBlock }
  | { readonly kind: "exhibit"; readonly value: Exhibit };

/** What a part's own row holds: of an exhibit, everything but its pages, which are rows of their own. */
export function ownDocument(part: { readonly kind: PartKind; readonly value: object }): object {
  if (part.kind !== "exhibit") return part.value;
  const own: Partial<Record<keyof Exhibit, unknown>> = { ...part.value };
  delete own.coverPageId;
  delete own.pageIds;
  return own;
}

export function partsOf(pages: SitePages): readonly PartToSave[] {
  return [
    ...pages.pages.map((value): PartToSave => ({ kind: "page", value })),
    ...(pages.globals ?? []).map((value): PartToSave => ({ kind: "global", value })),
    ...(pages.exhibits ?? []).map((value): PartToSave => ({ kind: "exhibit", value })),
  ];
}

async function replaceMembers(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  live: boolean,
  exhibits: readonly { readonly id: string; readonly pages: readonly string[] }[],
): Promise<void> {
  if (exhibits.length === 0) return;
  await tx.execute(sql`
    DELETE FROM public.site_exhibit_pages
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid AND live = ${live}
      AND exhibit_id = ANY (${exhibits.map((e) => e.id)}::uuid[])`);
  const rows = exhibits.flatMap((e) => e.pages.map((page, n) => ({ e: e.id, p: page, n })));
  await tx.execute(sql`
    INSERT INTO public.site_exhibit_pages
      (organization_id, site_id, live, page_id, exhibit_id, position)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, ${live}, m.p, m.e, m.n
    FROM unnest(${rows.map((r) => r.p)}::uuid[], ${rows.map((r) => r.e)}::uuid[],
                ${rows.map((r) => r.n)}::integer[]) AS m(p, e, n)`);
}

/**
 * Puts these parts in the design's draft, and takes `remove` off in it. A
 * part that is as it would be already keeps its version; one made the same
 * as what is live again has no draft. One that was never live and is
 * removed is gone; put back, its version is one it never had (S-1938).
 * Returns each saved part's version now.
 *
 * `order`, when given, is every part of the site in order (a save of the
 * whole set); left out, a new part goes last and the rest keep their places.
 */
export async function saveParts(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  save: readonly PartToSave[],
  remove: readonly string[],
  by: UserId,
  order?: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  if (remove.length > 0) {
    const ids = [...remove];
    await tx.execute(sql`
      DELETE FROM public.site_exhibit_pages
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid AND NOT live
        AND exhibit_id = ANY (${ids}::uuid[])`);
    // One that is only a draft may still be named by a drafted exhibit saved with it below.
    await tx.execute(sql`
      DELETE FROM public.site_exhibit_pages
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid AND NOT live
        AND page_id = ANY (${ids}::uuid[])`);
    await tx.execute(sql`
      DELETE FROM public.site_page_parts
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND id = ANY (${ids}::uuid[]) AND live IS NULL`);
    await tx.execute(sql`
      UPDATE public.site_page_parts
      SET draft = NULL, draft_removed = true, draft_based_on = live_version, version = version + 1,
          changed_by = ${by}::uuid, changed_at = clock_timestamp()
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND id = ANY (${ids}::uuid[]) AND NOT draft_removed`);
  }
  const exhibits = save.flatMap((p) => (p.kind === "exhibit" ? [p.value] : []));
  const members = exhibits.map((e) => ({ id: e.id, pages: [e.coverPageId, ...e.pageIds] }));
  if (save.length > 0) {
    await tx.execute(sql`
      WITH given AS (
        SELECT g.id, g.kind, g.doc::jsonb AS doc, g.n,
               CASE WHEN g.kind = 'exhibit' THEN g.members::uuid[] END AS members
        FROM unnest(${save.map((p) => p.value.id)}::uuid[], ${save.map((p) => p.kind)}::text[],
                    ${save.map((p) => JSON.stringify(ownDocument(p)))}::text[],
                    ${save.map((p) =>
                      p.kind === "exhibit"
                        ? `{${[p.value.coverPageId, ...p.value.pageIds].join(",")}}`
                        : "{}",
                    )}::text[]) WITH ORDINALITY AS g(id, kind, doc, members, n)
      ), was AS (
        SELECT g.id,
               (SELECT array_agg(e.page_id ORDER BY e.position) FROM public.site_exhibit_pages e
                WHERE e.organization_id = ${organizationId}::uuid AND e.site_id = ${siteId}::uuid
                  AND e.live AND e.exhibit_id = g.id) AS live,
               (SELECT array_agg(e.page_id ORDER BY e.position) FROM public.site_exhibit_pages e
                WHERE e.organization_id = ${organizationId}::uuid AND e.site_id = ${siteId}::uuid
                  AND NOT e.live AND e.exhibit_id = g.id) AS next
        FROM given g WHERE g.kind = 'exhibit'
      ), last AS (
        SELECT k.kind, coalesce(max(p.next_position), 0) AS place
        FROM (VALUES ('page'), ('global'), ('exhibit')) AS k(kind)
        LEFT JOIN public.site_page_parts p
          ON p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
         AND p.kind = k.kind
        GROUP BY k.kind
      ), changed AS (
        SELECT g.*, p.id IS NOT NULL AS there,
               -- As it is live again: no draft.
               p.live IS NOT NULL AND p.live = g.doc
                 AND g.members IS NOT DISTINCT FROM was.live AS as_live
        FROM given g
        LEFT JOIN was ON was.id = g.id
        LEFT JOIN public.site_page_parts p
          ON p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
         AND p.id = g.id
        WHERE p.id IS NULL OR p.draft_removed OR coalesce(p.draft, p.live) <> g.doc
           OR (p.draft IS NULL AND g.members IS DISTINCT FROM was.live)
           OR g.members IS DISTINCT FROM was.next
      ), added AS (
        INSERT INTO public.site_page_parts
          (organization_id, site_id, id, kind, draft, next_position, version, draft_based_on,
           changed_by)
        SELECT ${organizationId}::uuid, ${siteId}::uuid, c.id, c.kind, c.doc,
               l.place + c.n::integer, 1, 0, ${by}::uuid
        FROM changed c JOIN last l ON l.kind = c.kind
        WHERE NOT c.there
      )
      UPDATE public.site_page_parts p
      SET draft = CASE WHEN c.as_live THEN NULL ELSE c.doc END, draft_removed = false,
          draft_based_on = CASE WHEN c.as_live THEN NULL ELSE p.live_version END,
          version = p.version + 1, changed_by = ${by}::uuid, changed_at = clock_timestamp()
      FROM changed c
      WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
        AND p.id = c.id`);
    await replaceMembers(tx, organizationId, siteId, false, members);
  }
  if (order !== undefined) {
    await tx.execute(sql`
      UPDATE public.site_page_parts p
      SET next_position = o.n
      FROM (SELECT o.id, (row_number() OVER (PARTITION BY s.kind ORDER BY o.n))::integer AS n
            FROM unnest(${[...order]}::uuid[]) WITH ORDINALITY AS o(id, n)
            JOIN public.site_page_parts s
              ON s.organization_id = ${organizationId}::uuid AND s.site_id = ${siteId}::uuid
             AND s.id = o.id) o
      WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
        AND p.id = o.id AND p.next_position <> o.n`);
  }
  const now = await readPartStates(
    tx,
    organizationId,
    siteId,
    save.map((p) => p.value.id),
  );
  return new Map(now.map((p) => [p.id, p.version]));
}

/** Another page that has, in the draft, the address one of these would go back to. */
export async function nextInTheWay(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
): Promise<readonly { readonly address: string; readonly name: string }[]> {
  if (ids.length === 0) return [];
  return db.rows<{ address: string; name: string }>(sql`
    SELECT o.next_address AS address, coalesce(o.next_name, '') AS name
    FROM public.site_page_parts p
    JOIN public.site_page_parts o
      ON o.organization_id = p.organization_id AND o.site_id = p.site_id
     AND o.next_address = p.live_address AND o.id <> p.id
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND p.id = ANY (${[...ids]}::uuid[]) AND NOT (o.id = ANY (${[...ids]}::uuid[]))
    ORDER BY 1 LIMIT 20`);
}

/**
 * Leaves the draft of these parts: each is again what is live, and one
 * never live is gone. `exhibit`: theirs, whose pages are again those it is
 * live with; `order`: the site's order too.
 */
export async function discardParts(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
  options: { readonly exhibit?: string; readonly order: boolean },
): Promise<void> {
  const these = [...ids];
  if (options.exhibit !== undefined) {
    await tx.execute(sql`
      DELETE FROM public.site_exhibit_pages
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid AND NOT live
        AND exhibit_id = ${options.exhibit}::uuid`);
    await tx.execute(sql`
      INSERT INTO public.site_exhibit_pages
        (organization_id, site_id, live, page_id, exhibit_id, position)
      SELECT organization_id, site_id, false, page_id, exhibit_id, position
      FROM public.site_exhibit_pages
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid AND live
        AND exhibit_id = ${options.exhibit}::uuid`);
  }
  await tx.execute(sql`
    DELETE FROM public.site_page_parts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid AND live IS NULL
      AND id = ANY (${these}::uuid[])`);
  await tx.execute(sql`
    UPDATE public.site_page_parts
    SET version = version + 1, draft = NULL, draft_removed = false, draft_based_on = NULL
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ANY (${these}::uuid[]) AND (draft IS NOT NULL OR draft_removed)`);
  if (options.order) {
    await tx.execute(sql`
      UPDATE public.site_page_parts SET next_position = live_position
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND live IS NOT NULL AND next_position <> live_position`);
  }
}

/** What a publish does with the parts the draft changes. */
export interface PartsToPublish {
  /** Go live as drafted. */
  readonly publish: readonly string[];
  /** Taken off the site. */
  readonly remove: readonly string[];
  /** Pages and exhibits that wait: no longer live, their drafts kept. */
  readonly withdraw: readonly string[];
  /** Exhibits live without some of their pages, which wait; their drafts are kept. */
  readonly partly: readonly { readonly id: string; readonly pages: readonly string[] }[];
  /** False: the site's order of its pages, global blocks and exhibits stays as it is live. */
  readonly order?: boolean;
}

/**
 * Makes the drafted parts live, together: `what` as the service worked it
 * out and checked. Their versions stay, since nothing an editor sees changed.
 */
export async function publishParts(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  what: PartsToPublish,
  by: UserId,
): Promise<void> {
  const partly = what.partly.map((e) => e.id);
  const live = [...what.publish, ...partly];
  const gone = [...what.remove, ...what.withdraw];
  // Where an exhibit's page is now, and will be: read before anything moves (T-207a).
  const moved = await tx.rows<{ was: string; now: string }>(sql`
    SELECT p.live_address AS was, p.next_address AS now FROM public.site_page_parts p
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND p.id = ANY (${[...what.publish]}::uuid[]) AND p.live_address <> p.next_address
      AND EXISTS (SELECT 1 FROM public.site_exhibit_pages x
                  WHERE x.organization_id = p.organization_id AND x.site_id = p.site_id
                    AND x.page_id = p.id)`);
  // Members first: none may name a page that goes.
  await tx.execute(sql`
    DELETE FROM public.site_exhibit_pages
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid AND live
      AND (exhibit_id = ANY (${[...live, ...gone]}::uuid[]) OR page_id = ANY (${gone}::uuid[]))`);
  await tx.execute(sql`
    DELETE FROM public.site_page_parts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ANY (${[...what.remove]}::uuid[])`);
  // One statement, so two pages can swap addresses.
  await tx.execute(sql`
    UPDATE public.site_page_parts
    SET live = CASE WHEN id = ANY (${gone}::uuid[]) THEN NULL ELSE coalesce(draft, live) END,
        live_version = live_version + 1,
        live_position = CASE WHEN id = ANY (${gone}::uuid[]) THEN NULL ELSE next_position END,
        live_changed_by = CASE WHEN id = ANY (${gone}::uuid[]) THEN NULL ELSE ${by}::uuid END,
        live_changed_at = CASE WHEN id = ANY (${gone}::uuid[]) THEN NULL ELSE clock_timestamp() END,
        draft = CASE WHEN id = ANY (${[...what.publish]}::uuid[]) THEN NULL
                     ELSE coalesce(draft, live) END,
        draft_based_on = CASE WHEN id = ANY (${[...what.publish]}::uuid[]) THEN NULL
                              ELSE live_version + 1 END,
        check_version = NULL, check_mark = NULL
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ANY (${[...live, ...what.withdraw]}::uuid[])`);
  await tx.execute(sql`
    INSERT INTO public.site_exhibit_pages
      (organization_id, site_id, live, page_id, exhibit_id, position)
    SELECT organization_id, site_id, true, page_id, exhibit_id, position
    FROM public.site_exhibit_pages
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid AND NOT live
      AND exhibit_id = ANY (${[...what.publish]}::uuid[])`);
  await replaceMembers(tx, organizationId, siteId, true, what.partly);
  // The site's order is the site's own to publish, never an exhibit's (T-207b).
  if (what.order !== false) {
    await tx.execute(sql`
      UPDATE public.site_page_parts SET live_position = next_position
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND live IS NOT NULL AND live_position <> next_position`);
  }
  await sendOldAddressesOn(tx, organizationId, siteId, moved, by);
}

/**
 * Links to where an exhibit's page was go on to where it is (T-207a,
 * D-1050), in one step each: a redirect that went there goes to the new
 * address, and none starts at an address a page has.
 */
async function sendOldAddressesOn(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  moved: readonly { readonly was: string; readonly now: string }[],
  by: UserId,
): Promise<void> {
  // The home page's own address never goes anywhere.
  const all = moved.filter((m) => m.was !== "/");
  if (all.length === 0) return;
  const was = all.map((m) => m.was);
  const now = all.map((m) => m.now);
  await tx.execute(sql`
    DELETE FROM public.site_redirects
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND from_path = ANY (${now}::text[])`);
  await tx.execute(sql`
    UPDATE public.site_redirects r
    SET to_path = m.now, changed_by = ${by}::uuid, changed_at = clock_timestamp()
    FROM unnest(${was}::text[], ${now}::text[]) AS m(was, now)
    WHERE r.organization_id = ${organizationId}::uuid AND r.site_id = ${siteId}::uuid
      AND r.to_path = m.was`);
  await tx.execute(sql`
    INSERT INTO public.site_redirects (organization_id, site_id, from_path, to_path, changed_by)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, m.was, m.now, ${by}::uuid
    FROM unnest(${was}::text[], ${now}::text[]) AS m(was, now)
    WHERE NOT EXISTS (SELECT 1 FROM public.site_page_parts p
                      WHERE p.organization_id = ${organizationId}::uuid
                        AND p.site_id = ${siteId}::uuid AND p.live_address = m.was)
    ON CONFLICT (organization_id, site_id, from_path) DO UPDATE
      SET to_path = EXCLUDED.to_path, changed_by = EXCLUDED.changed_by,
          changed_at = clock_timestamp()`);
}

/** The pages kept the way the builders before today's kept them, live or in the design's draft (S-999). */
export async function olderPages(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly string[]> {
  const rows = await db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.site_page_parts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND (live_older OR (kind = 'page' AND draft IS NOT NULL AND NOT draft ? 'blueprint'))
    ORDER BY next_position, id`);
  return rows.map((r) => r.id);
}

/** Pages rewritten in another form that shows the same (the page builder's move, S-999). */
export async function rewritePages(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  live: readonly SitePage[],
  drafts: readonly SitePage[],
  by: UserId,
): Promise<void> {
  await tx.execute(sql`
    WITH live AS (
      SELECT * FROM unnest(${live.map((p) => p.id)}::uuid[],
                           ${live.map((p) => JSON.stringify(p))}::text[]) AS l(id, doc)
    ), next AS (
      SELECT * FROM unnest(${drafts.map((p) => p.id)}::uuid[],
                           ${drafts.map((p) => JSON.stringify(p))}::text[]) AS n(id, doc)
    )
    UPDATE public.site_page_parts p
    SET live = coalesce(l.doc::jsonb, p.live), draft = coalesce(n.doc::jsonb, p.draft),
        version = p.version + 1,
        live_version = p.live_version + CASE WHEN l.id IS NULL THEN 0 ELSE 1 END,
        live_changed_by = CASE WHEN l.id IS NULL THEN p.live_changed_by ELSE ${by}::uuid END,
        live_changed_at = CASE WHEN l.id IS NULL THEN p.live_changed_at ELSE clock_timestamp() END,
        draft_based_on = CASE WHEN p.draft_based_on = p.live_version AND l.id IS NOT NULL
                              THEN p.live_version + 1 ELSE p.draft_based_on END
    FROM live l FULL JOIN next n ON n.id = l.id
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND p.id = coalesce(l.id, n.id)`);
}

/** The site's pages were published: their next version, and which standard pages they hide. */
export async function publishPagesHeader(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  document: object,
  by: UserId,
): Promise<number> {
  const [row] = await tx.rows<{ version: number }>(sql`
    INSERT INTO public.site_pages AS p (organization_id, site_id, pages, version, changed_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${JSON.stringify(document)}::jsonb, 1,
            ${by}::uuid)
    ON CONFLICT (organization_id, site_id) DO UPDATE
      SET pages = EXCLUDED.pages, version = p.version + 1, changed_by = EXCLUDED.changed_by,
          changed_at = clock_timestamp()
    RETURNING version`);
  if (row === undefined) throw new Error("A site's pages were not written.");
  return row.version;
}

/** The pages' live version, and what they hide; `lock`: FOR UPDATE. Version 0 before any. */
export async function readPagesHeader(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: { readonly lock?: boolean } = {},
): Promise<{ readonly version: number; readonly document: unknown }> {
  const [row] = await db.rows<{ version: number; document: unknown }>(
    options.lock === true
      ? sql`SELECT version, pages AS document FROM public.site_pages
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            FOR UPDATE`
      : sql`SELECT version, pages AS document FROM public.site_pages
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`,
  );
  return row ?? { version: 0, document: {} };
}

/**
 * The pages' draft moves to its next version, made if there is none, for a
 * save of some of its parts: a publish that names the draft it saw then
 * finds that it changed. Returns the draft's version.
 */
export async function touchPagesDraft(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  by: UserId,
  /** What it hides now; left out, as before (a new draft: as is live). */
  document?: object,
): Promise<{ readonly version: number; readonly basedOn: number; readonly changedAt: string }> {
  const given = document === undefined ? null : JSON.stringify(document);
  const [row] = await tx.rows<{ version: number; basedOn: number; changedAt: string }>(sql`
    INSERT INTO public.site_design_drafts AS d
      (organization_id, site_id, part, document, based_on, version, changed_by)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, 'pages',
           coalesce(${given}::jsonb, l.pages, '{}'::jsonb), coalesce(l.version, 0), 1, ${by}::uuid
    FROM (SELECT 1) one
    LEFT JOIN public.site_pages l
      ON l.organization_id = ${organizationId}::uuid AND l.site_id = ${siteId}::uuid
    ON CONFLICT (organization_id, site_id, part) DO UPDATE
      SET document = coalesce(${given}::jsonb, d.document), version = d.version + 1,
          changed_by = EXCLUDED.changed_by, changed_at = clock_timestamp()
    RETURNING version, based_on AS "basedOn",
              to_char(changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "changedAt"`);
  if (row === undefined) throw new Error("A site's pages' draft was not written.");
  return row;
}

/** Of these live pages, those another live page has the same title as: an earlier one, or one not among `checked`. */
export async function pagesWithTakenTitle(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  ids: readonly string[],
  checked: readonly string[],
): Promise<ReadonlySet<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.rows<{ id: string }>(sql`
    SELECT p.id::text AS id FROM public.site_page_parts p
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND p.id = ANY (${[...ids]}::uuid[]) AND p.kind = 'page'
      AND EXISTS (
        SELECT 1 FROM public.site_page_parts o
        WHERE o.organization_id = p.organization_id AND o.site_id = p.site_id AND o.kind = 'page'
          AND o.id <> p.id AND o.live IS NOT NULL AND lower(o.live_name) = lower(p.live_name)
          AND ((o.live_position, o.id) < (p.live_position, p.id)
               OR NOT (o.id = ANY (${[...checked]}::uuid[]))))`);
  return new Set(rows.map((r) => r.id));
}

/** The IDs of every live page and global block, in order: for a change that may touch any (a new theme). */
export async function livePartIds(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly string[]> {
  const rows = await db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.site_page_parts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND live IS NOT NULL AND kind <> 'exhibit'
    ORDER BY kind DESC, live_position, id`);
  return rows.map((r) => r.id);
}

/** Keeps the mark that a live part passed today's checks (null: it didn't, or not as stored). */
export async function writePartMarks(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  marks: readonly { readonly id: string; readonly mark: string | null }[],
): Promise<void> {
  if (marks.length === 0) return;
  await tx.execute(sql`
    UPDATE public.site_page_parts p
    SET check_version = ${SITE_CHECK_VERSION}, check_mark = m.mark
    FROM unnest(${marks.map((m) => m.id)}::uuid[], ${marks.map((m) => m.mark)}::text[]) AS m(id, mark)
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
      AND p.id = m.id AND p.live IS NOT NULL`);
}

/** The live parts of any site that today's checks haven't seen, at most `limit`. */
export async function uncheckedParts(
  db: Queryable,
  limit: number,
): Promise<
  readonly {
    readonly organizationId: OrganizationId;
    readonly siteId: SiteId;
    readonly id: string;
    readonly kind: SitePartKind & PartKind;
  }[]
> {
  return db.rows(sql`
    SELECT organization_id AS "organizationId", site_id AS "siteId", id::text AS id, kind
    FROM public.site_page_parts
    WHERE live IS NOT NULL AND check_version IS DISTINCT FROM ${SITE_CHECK_VERSION}
    ORDER BY organization_id, site_id, id
    LIMIT ${limit}`);
}

// ---------------------------------------------------------------------------
// Lists, a screenful at a time (T-208c): never what the parts hold.

export const PART_STATES = Object.freeze([
  "all",
  /** Visitors see it now. */
  "live",
  /** Marked as not ready. */
  "draft",
  /** Ready, and never published. */
  "unpublished",
  /** Something of it isn't published yet: new, changed or taken off. */
  "changed",
] as const);
export type PartStateFilter = (typeof PART_STATES)[number];
export const PART_SORTS = Object.freeze(["order", "name", "address", "changed"] as const);
export type PartSort = (typeof PART_SORTS)[number];

/** Where an exhibit is, as its staff see it (S-2940). */
export const EXHIBIT_PLACES = Object.freeze(["site", "drafts", "past", "trash"] as const);
export type ExhibitPlace = (typeof EXHIBIT_PLACES)[number];

export interface PartListing {
  readonly kind?: PartKind;
  /** Words in its name or address, ignoring case. */
  readonly find?: string;
  /** Every word of these, anywhere in its name or address, ignoring case and accents. */
  readonly words?: readonly string[];
  readonly state: PartStateFilter;
  /** Only the pages of this exhibit, in its order; `null`: only pages in none. */
  readonly exhibit?: string | null;
  /** Only pages someone added: none at a standard page's address. */
  readonly added?: boolean;
  /** Only these exhibits and their pages, whatever else is asked for (T-207f). */
  readonly within?: readonly string[];
  /** Only these, whatever else they are. */
  readonly ids?: readonly string[];
  readonly addresses?: readonly string[];
  /**
   * Only exhibits here (S-2940). Left out, an exhibit in the Trash and its
   * pages are in no list.
   */
  readonly place?: ExhibitPlace;
  readonly sort: PartSort;
  readonly offset: number;
  readonly limit: number;
}

export interface ListedPart {
  readonly id: string;
  readonly kind: PartKind;
  readonly name: string;
  readonly address?: string;
  readonly live: boolean;
  readonly drafted: boolean;
  readonly removed: boolean;
  readonly waiting: boolean;
  readonly version: number;
  readonly changedAt: string;
  /** A page's exhibit, and its place in it (0: the cover). */
  readonly exhibit?: { readonly id: string; readonly name: string; readonly at: number };
  /** How many pages an exhibit has, its cover one of them, and its days. */
  readonly pages?: number;
  /** Something of the exhibit, itself or a page of it, isn't published yet (T-207b). */
  readonly unpublished?: boolean;
  readonly opensOn?: string;
  readonly closesOn?: string;
  /** Its last day is over, by the organization's own days (T-207g). */
  readonly past?: true;
  /** It is off the site and kept (S-2940): where, since when, and when it is erased. */
  readonly away?: {
    readonly place: "past" | "trash";
    readonly at: string;
    readonly eraseAt?: string;
  };
  /** The step of the wizard it was left at (S-2950). */
  readonly setup?: number;
  /** A picture for its line in a list: its card's first, else the first on its main page. */
  readonly picture?: { readonly recordId?: string; readonly mediaId?: string };
  /** Where a global block is placed: how many pages, and the first few by name. */
  readonly placedOn?: { readonly count: number; readonly names: readonly string[] };
}

/** `%` and `_` typed into a search, matched as themselves. */
const likeText = (text: string): string => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** The first picture a page's settings hold: a record's or the site's own, and no link, which has a type. */
const PICTURE =
  '$.** ? (@.type() == "object" && (exists(@.recordId) || exists(@.mediaId)) && !exists(@.type))';

/** The parts a listing asks for, as they would be, and how many there are in all. */
export async function listParts(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  asked: PartListing,
): Promise<{ readonly total: number; readonly parts: readonly ListedPart[] }> {
  const like = asked.find === undefined ? undefined : `%${likeText(asked.find.toLowerCase())}%`;
  const inExhibit = typeof asked.exhibit === "string" ? asked.exhibit : undefined;
  const where = sql`
    p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
    ${asked.place === undefined ? sql`` : sql`AND p.kind = 'exhibit'`}
    ${
      asked.place === "site"
        ? sql`AND p.live IS NOT NULL AND a.place IS NULL`
        : asked.place === "drafts"
          ? sql`AND p.live IS NULL AND a.place IS NULL`
          : asked.place === undefined
            ? sql`AND a.place IS DISTINCT FROM 'trash'`
            : sql`AND a.place = ${asked.place}`
    }
    ${asked.kind === undefined ? sql`` : sql`AND p.kind = ${asked.kind}`}
    ${
      asked.within === undefined
        ? sql``
        : sql`AND ((p.kind = 'exhibit' AND p.id = ANY (${[...asked.within]}::uuid[]))
                   OR (p.kind = 'page' AND x.exhibit_id = ANY (${[...asked.within]}::uuid[])))`
    }
    ${asked.ids === undefined ? sql`` : sql`AND p.id = ANY (${[...asked.ids]}::uuid[])`}
    ${asked.addresses === undefined ? sql`` : sql`AND p.next_address = ANY (${[...asked.addresses]}::text[])`}
    ${
      like === undefined
        ? sql``
        : sql`AND (lower(p.next_name) LIKE ${like} OR p.next_address LIKE ${like})`
    }
    ${
      asked.words === undefined
        ? sql``
        : sql`AND NOT EXISTS (
            SELECT 1 FROM unnest(${asked.words.map((w) => `%${likeText(w)}%`)}::text[]) AS w
            WHERE lower(regexp_replace(normalize(
                    coalesce(p.next_name, '') || ' ' || coalesce(p.next_address, ''), NFD),
                    '[\u0300-\u036f]', '', 'g')) NOT LIKE w)`
    }
    ${asked.added === true ? sql`AND NOT (p.next_address = ANY (${["/", ...KEPT_PAGE_ADDRESSES]}::text[]))` : sql``}
    ${asked.state === "changed" ? sql`AND (p.draft IS NOT NULL OR p.draft_removed)` : sql`AND NOT p.draft_removed`}
    ${asked.state === "live" ? sql`AND p.live IS NOT NULL AND NOT p.waiting` : sql``}
    ${asked.state === "draft" ? sql`AND p.waiting` : sql``}
    ${asked.state === "unpublished" ? sql`AND p.live IS NULL AND NOT p.waiting` : sql``}
    ${
      asked.exhibit === null
        ? // One the draft takes off is still the exhibit's it is live in (T-207b).
          sql`AND x.exhibit_id IS NULL AND NOT (p.draft_removed AND EXISTS (
            SELECT 1 FROM public.site_exhibit_pages l
            WHERE l.organization_id = p.organization_id AND l.site_id = p.site_id AND l.live
              AND l.page_id = p.id))`
        : sql``
    }
    ${inExhibit === undefined ? sql`` : sql`AND x.exhibit_id = ${inExhibit}::uuid`}`;
  const from = sql`
    public.site_page_parts p
    LEFT JOIN public.site_exhibit_pages x
      ON x.organization_id = p.organization_id AND x.site_id = p.site_id AND NOT x.live
     AND x.page_id = p.id
    LEFT JOIN public.site_exhibits_put_away a
      ON a.organization_id = p.organization_id AND a.site_id = p.site_id
     AND a.exhibit_id = coalesce(x.exhibit_id, p.id)`;
  const order =
    inExhibit !== undefined && asked.sort === "order"
      ? sql`x.position, p.id`
      : asked.sort === "name"
        ? sql`lower(p.next_name), p.id`
        : asked.sort === "address"
          ? sql`p.next_address, p.id`
          : asked.sort === "changed"
            ? sql`coalesce(a.put_at, p.changed_at) DESC, p.id`
            : sql`p.next_position, p.id`;
  const [count] = await db.rows<{ n: number }>(
    sql`SELECT count(*)::int AS n FROM ${from} WHERE ${where}`,
  );
  const rows = await db.rows<{
    id: string;
    kind: PartKind;
    name: string | null;
    address: string | null;
    live: boolean;
    drafted: boolean;
    removed: boolean;
    waiting: boolean;
    version: number;
    changedAt: string;
    exhibitId: string | null;
    exhibitName: string | null;
    at: number | null;
    pages: number | null;
    unpublished: boolean | null;
    opensOn: string | null;
    closesOn: string | null;
    past: boolean | null;
    away: NonNullable<ListedPart["away"]> | null;
    setup: number | null;
    picture: NonNullable<ListedPart["picture"]> | null;
    placed: number | null;
    placedOn: string[] | null;
  }>(sql`
    SELECT l.id::text AS id, l.kind, l.name, l.address, l.live, l.drafted, l.removed, l.waiting,
           l.version, to_char(l.changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "changedAt",
           l.exhibit_id::text AS "exhibitId", e.next_name AS "exhibitName", l.at,
           CASE WHEN l.kind = 'exhibit' THEN (
             SELECT count(*)::int FROM public.site_exhibit_pages m
             WHERE m.organization_id = ${organizationId}::uuid AND m.site_id = ${siteId}::uuid
               AND NOT m.live AND m.exhibit_id = l.id) END AS pages,
           CASE WHEN l.kind = 'exhibit' THEN l.drafted OR EXISTS (
             SELECT 1 FROM public.site_exhibit_pages m
             JOIN public.site_page_parts q
               ON q.organization_id = m.organization_id AND q.site_id = m.site_id AND q.id = m.page_id
             WHERE m.organization_id = ${organizationId}::uuid AND m.site_id = ${siteId}::uuid
               AND NOT m.live AND m.exhibit_id = l.id AND q.draft IS NOT NULL) END AS unpublished,
           l.words ->> 'opensOn' AS "opensOn", l.words ->> 'closesOn' AS "closesOn",
           -- As public_site_exhibits has it (1070).
           l.words ->> 'closesOn' < to_char(now() AT TIME ZONE coalesce(
             (SELECT o.time_zone FROM public.organizations o
              WHERE o.id = ${organizationId}::uuid), 'UTC'), 'YYYY-MM-DD') AS past,
           l.away, (l.words ->> 'setup')::int AS setup,
           CASE WHEN l.kind = 'exhibit' THEN (
             SELECT jsonb_strip_nulls(jsonb_build_object('recordId', f.one -> 'recordId',
                                                         'mediaId', f.one -> 'mediaId'))
             FROM (SELECT coalesce(l.words #> '{card,photos,0}', (
                     SELECT jsonb_path_query_first(coalesce(c.draft, c.live), ${PICTURE}::jsonpath)
                     FROM public.site_exhibit_pages m
                     JOIN public.site_page_parts c
                       ON c.organization_id = m.organization_id AND c.site_id = m.site_id
                      AND c.id = m.page_id
                     WHERE m.organization_id = ${organizationId}::uuid
                       AND m.site_id = ${siteId}::uuid AND NOT m.live AND m.exhibit_id = l.id
                       AND m.position = 0)) AS one) f
             WHERE f.one IS NOT NULL) END AS picture,
           u.placed, u.names AS "placedOn"
    FROM (
      SELECT p.id, p.kind, p.next_name AS name, p.next_address AS address, p.live IS NOT NULL AS live,
             p.draft IS NOT NULL OR p.draft_removed AS drafted, p.draft_removed AS removed, p.waiting,
             p.version, p.changed_at, x.exhibit_id, x.position AS at,
             CASE WHEN p.kind = 'exhibit' THEN coalesce(p.draft, p.live) END AS words,
             CASE WHEN p.kind = 'exhibit' AND a.place IS NOT NULL THEN jsonb_strip_nulls(
               jsonb_build_object('place', a.place,
                 'at', to_char(a.put_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                 'eraseAt', to_char(a.erase_at AT TIME ZONE 'UTC',
                                    'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))) END AS away,
             row_number() OVER (ORDER BY ${order}) AS n
      FROM ${from}
      WHERE ${where}
      ORDER BY ${order}
      OFFSET ${asked.offset} LIMIT ${asked.limit}
    ) l
    LEFT JOIN public.site_page_parts e
      ON e.organization_id = ${organizationId}::uuid AND e.site_id = ${siteId}::uuid
     AND e.id = l.exhibit_id
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS placed,
             (array_agg(q.next_name ORDER BY q.next_position, q.id))[1:5] AS names
      FROM public.site_page_parts q
      WHERE l.kind = 'global' AND q.organization_id = ${organizationId}::uuid
        AND q.site_id = ${siteId}::uuid AND q.kind = 'page' AND q.next_refs @> ARRAY[l.id]) u
      ON l.kind = 'global'
    ORDER BY l.n`);
  return {
    total: count?.n ?? 0,
    parts: rows.map((r) =>
      Object.freeze({
        id: r.id,
        kind: r.kind,
        name: r.name ?? "",
        ...(r.address === null ? {} : { address: r.address }),
        live: r.live,
        drafted: r.drafted,
        removed: r.removed,
        waiting: r.waiting,
        version: r.version,
        changedAt: r.changedAt,
        ...(r.exhibitId === null || r.at === null
          ? {}
          : { exhibit: { id: r.exhibitId, name: r.exhibitName ?? "", at: r.at } }),
        ...(r.pages === null ? {} : { pages: r.pages }),
        ...(r.unpublished === null ? {} : { unpublished: r.unpublished }),
        ...(r.opensOn === null ? {} : { opensOn: r.opensOn }),
        ...(r.closesOn === null ? {} : { closesOn: r.closesOn }),
        ...(r.past === true ? { past: true as const } : {}),
        ...(r.away === null ? {} : { away: Object.freeze(r.away) }),
        ...(r.setup === null ? {} : { setup: r.setup }),
        ...(r.picture === null ? {} : { picture: Object.freeze(r.picture) }),
        ...(r.placed === null
          ? {}
          : { placedOn: { count: r.placed, names: Object.freeze(r.placedOn ?? []) } }),
      }),
    ),
  };
}

/** A site's pages in numbers, for the screens that show their lists. */
export interface PartCounts {
  readonly pages: number;
  /** Pages kept the way the builders before today's kept them, live or drafted. */
  readonly older: number;
  readonly globals: number;
  readonly exhibits: number;
  /** The exhibits by where they are (S-2940): `exhibits` counts all of them but the Trash's. */
  readonly places: Readonly<Record<ExhibitPlace, number>>;
}

export async function countParts(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<PartCounts> {
  const [row] = await db.rows<PartCounts & Record<string, unknown>>(sql`
    SELECT count(*) FILTER (WHERE p.kind = 'page' AND NOT p.draft_removed
                              AND NOT t.trashed)::int AS pages,
           count(*) FILTER (WHERE p.live_older
                              OR (p.kind = 'page' AND p.draft IS NOT NULL
                                  AND NOT p.draft ? 'blueprint'))::int AS older,
           count(*) FILTER (WHERE p.kind = 'global' AND NOT p.draft_removed)::int AS globals,
           count(*) FILTER (WHERE t.listed AND NOT t.trashed)::int AS exhibits,
           jsonb_build_object(
             'site', count(*) FILTER (WHERE t.listed AND a.place IS NULL AND p.live IS NOT NULL),
             'drafts', count(*) FILTER (WHERE t.listed AND a.place IS NULL AND p.live IS NULL),
             'past', count(*) FILTER (WHERE t.listed AND a.place = 'past'),
             'trash', count(*) FILTER (WHERE t.listed AND t.trashed)) AS places
    FROM public.site_page_parts p
    LEFT JOIN public.site_exhibit_pages x
      ON x.organization_id = p.organization_id AND x.site_id = p.site_id AND NOT x.live
     AND x.page_id = p.id
    LEFT JOIN public.site_exhibits_put_away a
      ON a.organization_id = p.organization_id AND a.site_id = p.site_id
     AND a.exhibit_id = coalesce(x.exhibit_id, p.id)
    CROSS JOIN LATERAL (SELECT p.kind = 'exhibit' AND NOT p.draft_removed AS listed,
                               coalesce(a.place = 'trash', false) AS trashed) t
    WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid`);
  return (
    row ?? {
      pages: 0,
      older: 0,
      globals: 0,
      exhibits: 0,
      places: { site: 0, drafts: 0, past: 0, trash: 0 },
    }
  );
}

/**
 * What the site's pages use that a privacy notice must say: a popup, a map,
 * a form. Reads what every page holds, so only for the screen that writes
 * one.
 */
export async function partFeatures(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<{ readonly popups: boolean; readonly maps: boolean; readonly forms: boolean }> {
  const holds = (pattern: ReturnType<typeof sql>) => sql`
    EXISTS (SELECT 1 FROM public.site_page_parts p
            WHERE p.organization_id = ${organizationId}::uuid AND p.site_id = ${siteId}::uuid
              AND p.kind <> 'exhibit' AND NOT p.draft_removed AND ${pattern})`;
  const [row] = await db.rows<{ popups: boolean; maps: boolean; forms: boolean }>(sql`
    SELECT ${holds(sql`coalesce(p.draft, p.live) ? 'popup'`)} AS popups,
           ${holds(sql`coalesce(p.draft, p.live)::text ~
             '"type": "(map|recordmap)"|"widgetType": "(places-map|records-map)"|"widget": "(map|recordmap)"'`)} AS maps,
           ${holds(sql`coalesce(p.draft, p.live)::text ~
             '"type": "form"|"widgetType": "site-form"|"widget": "form"'`)} AS forms`);
  return row ?? { popups: false, maps: false, forms: false };
}
