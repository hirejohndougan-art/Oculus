/**
 * The weekly check for broken links (T-209c, D-1101; 1110): finding every
 * link a site has published, which web addresses are due to be asked, what
 * they answered, and the list of those that are broken. Only what is live is
 * read, a batch at a time. Asking the addresses is the caller's
 * (link-checker.ts in packages/api, through the guarded fetch).
 */
import { createHash } from "node:crypto";
import type { OrganizationId, SiteId } from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { partBatches } from "./site-page-parts.js";
import { sql, type Sql } from "./sql.js";

/** A site is read, and each address asked, once in this many days. */
export const LINK_CHECK_DAYS = 7;
/** Pages, global blocks and exhibits read in one go. */
export const LINK_SWEEP_PARTS = 100;
/** And the most the database keeps of them together (S-1457): the job's memory is small. */
export const LINK_SWEEP_BYTES = 1024 * 1024;
/** Checks in a row that must fail before a link is told of. */
export const LINK_FAILURES_TOLD = 2;
/** The most broken links one list holds. */
export const MAX_BROKEN_LINKS = 200;

export type LinkProblem = "not_found" | "server_error" | "no_answer" | "certificate" | "redirects";

/** Where a link goes: a web address, or the ID of the record or page. */
export interface FoundLink {
  readonly kind: "url" | "record" | "page";
  readonly target: string;
  readonly label: string;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const words = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== ""
    ? Array.from(value.trim()).slice(0, 200).join("")
    : undefined;

/**
 * Every link in a stored document, each target once, with the words it is
 * shown by. All of core's links have the same shape wherever they are kept
 * (`{ type: "url", url }`, `{ type: "record", recordId }`, `{ type: "page",
 * pageId }`), so a menu, a page of any builder and a header are read alike.
 */
export function linksIn(document: unknown): readonly FoundLink[] {
  const found = new Map<string, FoundLink>();
  const add = (kind: FoundLink["kind"], target: string, label: string) => {
    const key = `${kind} ${target}`;
    if (!found.has(key)) found.set(key, { kind, target, label });
  };
  const visit = (value: unknown, label: string): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item, label);
      return;
    }
    if (typeof value !== "object" || value === null) return;
    const node = value as Readonly<Record<string, unknown>>;
    if (node.type === "url" && typeof node.url === "string") {
      if (/^https?:\/\//i.test(node.url) && node.url.length <= 2000) add("url", node.url, label);
      return;
    }
    if (node.type === "record" && typeof node.recordId === "string" && ID.test(node.recordId)) {
      add("record", node.recordId, label);
      return;
    }
    if (node.type === "page" && typeof node.pageId === "string" && ID.test(node.pageId)) {
      add("page", node.pageId, label);
      return;
    }
    const own =
      words(node.label) ?? words(node.text) ?? words(node.title) ?? words(node.name) ?? label;
    for (const item of Object.values(node)) visit(item, own);
  };
  visit(document, "");
  return [...found.values()];
}

/** The places in a site's menus and header and footer, each with its own part of the document. */
export function framePlaces(
  menus: unknown,
  headerFooter: unknown,
): readonly { readonly place: string; readonly document: unknown }[] {
  const entries = (value: unknown): [string, unknown][] =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? Object.entries(value).filter(([key]) => /^[A-Za-z0-9_-]{1,80}$/.test(key))
      : [];
  return [
    ...entries(menus).map(([key, document]) => ({ place: `menu/${key}`, document })),
    ...entries(headerFooter).flatMap(([key, document]) =>
      key === "pageParts"
        ? entries(document).map(([page, list]) => ({ place: `arranged/${page}`, document: list }))
        : key === "header" || key === "footer"
          ? [{ place: key, document }]
          : [],
    ),
  ];
}

/**
 * A part's place as `site_links` keeps it. An exhibit's own header and menus
 * are kept as a page's place is (S-1458): no two parts have the same ID, and
 * the reading back says which it is.
 */
const storedPlace = (part: { readonly kind: string; readonly id: string }): string =>
  `${part.kind === "global" ? "global" : "page"}/${part.id}`;

const hashOf = (link: Pick<FoundLink, "kind" | "target">): string =>
  createHash("sha256").update(`${link.kind} ${link.target}`).digest("hex");

/** Puts what one place links to in the table, in place of what the last sweep found there. */
async function writePlace(
  tx: Queryable,
  org: string,
  site: string,
  place: string,
  document: unknown,
): Promise<void> {
  const links = linksIn(document);
  await tx.execute(sql`
    DELETE FROM public.site_links
    WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid AND place = ${place}`);
  if (links.length === 0) return;
  await tx.execute(sql`
    INSERT INTO public.site_links
      (organization_id, site_id, place, kind, target, target_hash, label, sweep)
    SELECT w.organization_id, w.site_id, ${place}, l.kind, l.target, l.hash, l.label, w.started_at
    FROM public.site_link_sweeps w,
         unnest(${links.map((l) => l.kind)}::text[], ${links.map((l) => l.target)}::text[],
                ${links.map(hashOf)}::text[], ${links.map((l) => l.label)}::text[])
           AS l(kind, target, hash, label)
    WHERE w.organization_id = ${org}::uuid AND w.site_id = ${site}::uuid`);
}

/**
 * Reads the next batch of one site's published pages for their links: a site
 * partway through first, then one never read or read a week ago. The last
 * batch forgets what is no longer there and makes the new addresses due.
 * False when no site needs reading. Two servers never read the same site.
 */
export async function sweepSiteLinks(
  db: Database,
  {
    parts = LINK_SWEEP_PARTS,
    bytes = LINK_SWEEP_BYTES,
  }: { readonly parts?: number; readonly bytes?: number } = {},
): Promise<boolean> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      INSERT INTO public.site_link_sweeps (organization_id, site_id, started_at)
      SELECT s.organization_id, s.id, clock_timestamp()
      FROM public.sites s
      WHERE NOT EXISTS (SELECT 1 FROM public.site_link_sweeps w
                        WHERE w.organization_id = s.organization_id AND w.site_id = s.id)
      ORDER BY s.id LIMIT 1
      ON CONFLICT DO NOTHING`);
    const [due] = await tx.rows<{ org: string; site: string; after: string | null; done: boolean }>(
      sql`SELECT organization_id AS org, site_id AS site, after_part AS after,
                 finished_at IS NOT NULL AS done
          FROM public.site_link_sweeps
          WHERE finished_at IS NULL
             OR finished_at < clock_timestamp() - make_interval(days => ${LINK_CHECK_DAYS}::integer)
          ORDER BY finished_at NULLS FIRST, started_at
          LIMIT 1 FOR UPDATE SKIP LOCKED`,
    );
    if (due === undefined) return false;
    const { org, site } = due;
    if (due.done) {
      await tx.execute(sql`
        UPDATE public.site_link_sweeps
        SET started_at = clock_timestamp(), after_part = NULL, finished_at = NULL
        WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid`);
    }
    const after = due.done ? null : due.after;
    if (after === null) {
      const [frame] = await tx.rows<{ menus: unknown; hf: unknown }>(sql`
        SELECT (SELECT menus FROM public.site_menus
                WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid) AS menus,
               (SELECT document FROM public.site_header_footers
                WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid) AS hf`);
      for (const { place, document } of framePlaces(frame?.menus, frame?.hf)) {
        await writePlace(tx, org, site, place, document);
      }
    }
    // Sizes are those the database stores (packed), read without unpacking anything. The next
    // one is always read, however heavy.
    const read = await tx.rows<{ id: string; kind: string; live: unknown; more: boolean }>(sql`
      SELECT p.id, p.kind, p.live, p.of > p.n AS more
      FROM (SELECT id, kind, live, row_number() OVER w AS n, sum(pg_column_size(live)) OVER w AS size,
                   count(*) OVER () AS of
            FROM (SELECT id, kind, live FROM public.site_page_parts
                  WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid
                    AND live IS NOT NULL
                    AND (${after}::uuid IS NULL OR id > ${after}::uuid)
                  ORDER BY id LIMIT ${parts + 1}) next
            WINDOW w AS (ORDER BY id)) p
      WHERE p.n = 1 OR (p.n <= ${parts} AND p.size <= ${bytes})
      ORDER BY p.id`);
    for (const part of read) {
      await writePlace(tx, org, site, storedPlace(part), part.live);
    }
    if (read.at(-1)?.more === true) {
      await tx.execute(sql`
        UPDATE public.site_link_sweeps SET after_part = ${read.at(-1)?.id ?? null}::uuid
        WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid`);
      return true;
    }
    await tx.execute(sql`
      DELETE FROM public.site_links l USING public.site_link_sweeps w
      WHERE w.organization_id = ${org}::uuid AND w.site_id = ${site}::uuid
        AND l.organization_id = w.organization_id AND l.site_id = w.site_id
        AND l.sweep < w.started_at`);
    await tx.execute(sql`
      DELETE FROM public.site_link_checks c
      WHERE c.organization_id = ${org}::uuid AND c.site_id = ${site}::uuid
        AND NOT EXISTS (SELECT 1 FROM public.site_links l
                        WHERE l.organization_id = c.organization_id AND l.site_id = c.site_id
                          AND l.target_hash = c.target_hash)`);
    await tx.execute(sql`
      INSERT INTO public.site_link_checks (organization_id, site_id, target_hash, url, next_at)
      SELECT DISTINCT ON (target_hash) organization_id, site_id, target_hash, target, clock_timestamp()
      FROM public.site_links
      WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid AND kind = 'url'
      ON CONFLICT DO NOTHING`);
    await tx.execute(sql`
      UPDATE public.site_link_sweeps SET finished_at = clock_timestamp()
      WHERE organization_id = ${org}::uuid AND site_id = ${site}::uuid`);
    return true;
  });
}

/** One web address a run is to ask. */
export interface DueLink {
  readonly organizationId: string;
  readonly siteId: string;
  readonly hash: string;
  readonly url: string;
}

/** Takes up to `limit` addresses that are due, so no other run asks them within the hour. */
export async function claimDueLinks(db: Queryable, limit: number): Promise<readonly DueLink[]> {
  return db.rows<DueLink>(sql`
    UPDATE public.site_link_checks c
    SET next_at = clock_timestamp() + interval '1 hour'
    FROM (SELECT organization_id, site_id, target_hash FROM public.site_link_checks
          WHERE next_at <= clock_timestamp()
          ORDER BY next_at LIMIT ${limit} FOR UPDATE SKIP LOCKED) due
    WHERE c.organization_id = due.organization_id AND c.site_id = due.site_id
      AND c.target_hash = due.target_hash
    RETURNING c.organization_id AS "organizationId", c.site_id AS "siteId",
              c.target_hash AS hash, c.url`);
}

/**
 * What an address answered: `ok`; a problem, asked again a day after the
 * first and then weekly; or `unknown`, when this server couldn't tell (no
 * network of its own, say), which changes nothing and is asked again in six
 * hours.
 */
export async function recordLinkAnswer(
  db: Queryable,
  link: DueLink,
  answer: "ok" | "unknown" | LinkProblem,
): Promise<void> {
  const here = sql`organization_id = ${link.organizationId}::uuid AND site_id = ${link.siteId}::uuid
    AND target_hash = ${link.hash}`;
  if (answer === "unknown") {
    await db.execute(sql`
      UPDATE public.site_link_checks SET next_at = clock_timestamp() + interval '6 hours'
      WHERE ${here}`);
    return;
  }
  if (answer === "ok") {
    await db.execute(sql`
      UPDATE public.site_link_checks
      SET failures = 0, problem = NULL, failed_since = NULL, checked_at = clock_timestamp(),
          next_at = clock_timestamp() + make_interval(days => ${LINK_CHECK_DAYS}::integer)
      WHERE ${here}`);
    return;
  }
  await db.execute(sql`
    UPDATE public.site_link_checks
    SET failures = failures + 1, problem = ${answer},
        failed_since = coalesce(failed_since, clock_timestamp()), checked_at = clock_timestamp(),
        next_at = clock_timestamp()
          + make_interval(days => CASE WHEN failures = 0 THEN 1 ELSE ${LINK_CHECK_DAYS}::integer END)
    WHERE ${here}`);
}

export interface BrokenLink {
  /** `not_public`: a record or page visitors can't open, so its link isn't shown to them. */
  readonly problem: LinkProblem | "not_public";
  readonly kind: FoundLink["kind"];
  /** The web address, or the record's or page's ID. */
  readonly target: string;
  readonly label: string;
  /**
   * `page/<id>`, `global/<id>`, `exhibit/<id>` (its own header and menus), `menu/<name>`,
   * `header`, `footer` or `arranged/<page>`.
   */
  readonly place: string;
  /** The page's or exhibit's title or the global block's name, and the page's address. */
  readonly name?: string;
  readonly address?: string;
  readonly since: string | null;
  readonly checkedAt: string | null;
  /** Put right in the draft already (S-2860): so for visitors once that is published. */
  readonly drafted?: true;
}

export interface BrokenLinks {
  readonly links: readonly BrokenLink[];
  /** There are more than the list holds. */
  readonly more: boolean;
  /** When the site's pages were last read for links; null while they never were. */
  readonly readAt: string | null;
  /** Web addresses still to be asked, or the pages still being read. */
  readonly checking: boolean;
}

/** A time as JSON has it. */
const instant = (time: Sql): Sql =>
  sql`to_char(${time} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** A site's broken links. One mended since it was checked is left out, whatever the table says. */
export async function readBrokenLinks(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<BrokenLinks> {
  const rows = await db.rows<{
    kind: FoundLink["kind"];
    target: string;
    label: string;
    place: string;
    problem: LinkProblem | null;
    since: string | null;
    checked: string | null;
  }>(sql`
    SELECT l.kind, l.target, l.label, l.place, c.problem, ${instant(sql`c.failed_since`)} AS since,
           ${instant(sql`c.checked_at`)} AS checked
    FROM public.site_links l
    LEFT JOIN public.site_link_checks c
      ON c.organization_id = l.organization_id AND c.site_id = l.site_id
     AND c.target_hash = l.target_hash
    WHERE l.organization_id = ${organizationId}::uuid AND l.site_id = ${siteId}::uuid
      AND CASE l.kind
        WHEN 'url' THEN c.failures >= ${LINK_FAILURES_TOLD}
        WHEN 'record' THEN NOT EXISTS (
          SELECT 1 FROM public.records r
          WHERE r.organization_id = l.organization_id AND r.id = l.target::uuid
            AND public.record_public_on_site(r, l.site_id))
          -- Another site's item shows in a live exhibit while it is public there and that site is open (T-207j).
          AND NOT EXISTS (
            SELECT 1
            FROM public.records r
            JOIN public.site_exhibit_pages x
              ON x.organization_id = l.organization_id AND x.site_id = l.site_id AND x.live
            JOIN public.site_page_parts e
              ON e.organization_id = x.organization_id AND e.site_id = x.site_id
             AND e.id = x.exhibit_id AND e.live IS NOT NULL
            JOIN public.site_page_parts g
              ON g.organization_id = x.organization_id AND g.site_id = x.site_id
             AND g.id = x.page_id AND g.live IS NOT NULL
            WHERE r.organization_id = l.organization_id AND r.id = l.target::uuid
              AND r.site_id <> l.site_id AND public.record_public_on_site(r, r.site_id)
              AND coalesce((SELECT a.access FROM public.site_public_access a
                            WHERE a.organization_id = r.organization_id AND a.site_id = r.site_id),
                           'open') = 'open'
              AND (l.place = 'page/' || g.id::text
                   OR l.place IN (SELECT 'global/' || i.id::text FROM unnest(g.live_refs) AS i(id))))
        ELSE NOT EXISTS (
          SELECT 1 FROM public.site_page_parts p
          WHERE p.organization_id = l.organization_id AND p.site_id = l.site_id
            AND p.id = l.target::uuid AND p.live_address IS NOT NULL)
      END
    ORDER BY c.failed_since DESC NULLS LAST, l.place, l.target_hash
    LIMIT ${MAX_BROKEN_LINKS + 1}`);
  const [state] = await db.rows<{ read: string | null; checking: boolean }>(sql`
    SELECT ${instant(sql`w.finished_at`)} AS read,
           w.finished_at IS NULL OR EXISTS (
             SELECT 1 FROM public.site_link_checks c
             WHERE c.organization_id = w.organization_id AND c.site_id = w.site_id
               AND c.checked_at IS NULL) AS checking
    FROM (SELECT 1) one LEFT JOIN public.site_link_sweeps w
      ON w.organization_id = ${organizationId}::uuid AND w.site_id = ${siteId}::uuid`);
  const listed = rows.slice(0, MAX_BROKEN_LINKS);
  // What each place holds now: a link taken out since is mended.
  const ids = [...new Set(listed.flatMap((r) => /\/([0-9a-f-]{36})$/.exec(r.place)?.[1] ?? []))];
  const drafted = (part: string) => sql`(
    SELECT document FROM public.site_design_drafts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND part = ${part})`;
  const [frame] = await db.rows<{
    menus: unknown;
    hf: unknown;
    menusNext: unknown;
    hfNext: unknown;
  }>(
    sql`
    SELECT (SELECT menus FROM public.site_menus
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid) AS menus,
           (SELECT document FROM public.site_header_footers
            WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid) AS hf,
           ${drafted("menus")} AS "menusNext", ${drafted("header_footer")} AS "hfNext"`,
  );
  const now = new Map<
    string,
    {
      links: ReadonlySet<string>;
      /** What it links to in the draft, where there is one. */
      next?: ReadonlySet<string>;
      name?: string;
      address?: string;
      as?: string;
    }
  >();
  const targets = (document: unknown) =>
    new Set(linksIn(document).map((l) => `${l.kind} ${l.target}`));
  const next = new Map(
    framePlaces(frame?.menusNext, frame?.hfNext).map((p) => [p.place, targets(p.document)]),
  );
  for (const { place, document } of framePlaces(frame?.menus, frame?.hf)) {
    const isMenu = place.startsWith("menu/");
    const hasDraft = (isMenu ? frame?.menusNext : frame?.hfNext) != null;
    now.set(place, {
      links: targets(document),
      ...(hasDraft ? { next: next.get(place) ?? new Set<string>() } : {}),
    });
  }
  // A few at a time, and only what they link to is kept: 200 heavy pages are more than a host holds.
  for (const some of await partBatches(db, organizationId, siteId, ids)) {
    const parts = await db.rows<{
      id: string;
      kind: string;
      name: string | null;
      address: string | null;
      live: unknown;
      draft: unknown;
      removed: boolean;
    }>(sql`
      SELECT id::text AS id, kind, live_name AS name, live_address AS address, live, draft,
             draft_removed AS removed
      FROM public.site_page_parts
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND live IS NOT NULL AND id = ANY (${[...some]}::uuid[])`);
    for (const p of parts) {
      now.set(storedPlace(p), {
        links: targets(p.live),
        ...(p.removed || p.draft !== null ? { next: targets(p.removed ? null : p.draft) } : {}),
        ...(p.kind === "exhibit" ? { as: `exhibit/${p.id}` } : {}),
        ...(p.name === null ? {} : { name: p.name }),
        ...(p.address === null ? {} : { address: p.address }),
      });
    }
  }
  return Object.freeze({
    links: Object.freeze(
      listed.flatMap((r): BrokenLink[] => {
        const place = now.get(r.place);
        if (place?.links.has(`${r.kind} ${r.target}`) !== true) return [];
        return [
          Object.freeze({
            problem: r.kind === "url" ? (r.problem ?? "no_answer") : "not_public",
            kind: r.kind,
            target: r.target,
            label: r.label,
            place: place.as ?? r.place,
            ...(place.name === undefined ? {} : { name: place.name }),
            ...(place.address === undefined ? {} : { address: place.address }),
            since: r.since,
            checkedAt: r.checked,
            ...(place.next?.has(`${r.kind} ${r.target}`) === false
              ? { drafted: true as const }
              : {}),
          }),
        ];
      }),
    ),
    more: rows.length > MAX_BROKEN_LINKS,
    readAt: state?.read ?? null,
    checking: state?.checking ?? true,
  });
}

/** Makes a site's pages due to be read, and the links told of due to be asked, at the next run. */
export async function checkLinksAgain(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.site_link_sweeps (organization_id, site_id, started_at)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, clock_timestamp())
    ON CONFLICT (organization_id, site_id) DO UPDATE
      SET started_at = clock_timestamp(), after_part = NULL, finished_at = NULL`);
  await db.execute(sql`
    UPDATE public.site_link_checks SET next_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid 
      AND failures >= ${LINK_FAILURES_TOLD}`);
}

export { changeLink, type LinkTo } from "./link-fix.js";
