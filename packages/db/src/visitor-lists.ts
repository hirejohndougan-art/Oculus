/**
 * Visitors' favourites and saved lists in storage (T-172e, D-667; migration
 * 0675). A signed-in visitor's own lists of a site's records, by ID only.
 *
 * - **No one else's.** Every function takes the visitor as
 *   `readSignedInVisitor` gave them for this request, and every statement
 *   names them: another visitor's list is as one that doesn't exist. No
 *   staff route or service operation reads these tables.
 * - **Nothing of a record is kept or answered here** but its ID. The page
 *   reads each through the public reader as that visitor before it shows
 *   anything (visitor-list-pages.ts), so one hidden from them drops out of
 *   what their lists show, and comes back if they may see it again.
 */
import { randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { sql, type Sql } from "./sql.js";

/** The most named lists a visitor keeps on a site. */
export const MAX_VISITOR_LISTS = 50;
/** The most records in one list. */
export const MAX_VISITOR_LIST_RECORDS = 500;
/** The longest name of a list. */
export const MAX_VISITOR_LIST_NAME = 100;
/** How the favourites are named where a list's ID would be. */
export const FAVOURITES = "favourites";

/** Whose lists: a visitor signed in on the site now. */
export interface VisitorListOwner {
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
  readonly visitorId: string;
}

/** One of a visitor's lists: the favourites (`key` is `FAVOURITES`), or one with a name. */
export interface VisitorList {
  /** Its ID, or `FAVOURITES`. */
  readonly key: string;
  readonly name?: string;
}

function check(owner: VisitorListOwner): void {
  if (
    !isOrganizationId(owner.organizationId) ||
    !isSiteId(owner.siteId) ||
    !isRecordId(owner.visitorId)
  ) {
    throw new TypeError("not an ID");
  }
}

/** The rows of `visitor_lists` (as `l`) that are the owner's. */
const own = (o: VisitorListOwner): Sql => sql`
  l.organization_id = ${o.organizationId}::uuid AND l.site_id = ${o.siteId}::uuid
  AND l.visitor_id = ${o.visitorId}::uuid`;

/** The owner's list `key` names; `undefined` for anything that can't be one. */
function named(o: VisitorListOwner, key: string): Sql | undefined {
  if (key === FAVOURITES) return sql`${own(o)} AND l.name IS NULL`;
  if (!isRecordId(key)) return undefined;
  return sql`${own(o)} AND l.name IS NOT NULL AND l.id = ${key}::uuid`;
}

/** A list's name as typed, spaces tidied; `undefined` when it can't be one. */
export function visitorListName(typed: unknown): string | undefined {
  if (typeof typed !== "string") return undefined;
  const name = typed.normalize("NFC").replace(/\s+/gu, " ").trim();
  if (
    name === "" ||
    Array.from(name).length > MAX_VISITOR_LIST_NAME ||
    /[\p{Cc}\p{Cs}]/u.test(name)
  ) {
    return undefined;
  }
  return name;
}

/** Holds the visitor's account, so their changes are made one at a time; false when it is gone. */
async function hold(tx: Queryable, o: VisitorListOwner): Promise<boolean> {
  const rows = await tx.rows(sql`
    SELECT 1 FROM public.visitor_accounts
    WHERE organization_id = ${o.organizationId}::uuid AND site_id = ${o.siteId}::uuid
      AND id = ${o.visitorId}::uuid
    FOR UPDATE`);
  return rows.length > 0;
}

/**
 * The visitor's lists: the favourites first (whether or not anything was
 * ever put there), then the named ones by name. With `recordId`, whether
 * each holds that record.
 */
export async function readVisitorLists(
  db: Queryable,
  owner: VisitorListOwner,
  recordId?: RecordId,
): Promise<readonly (VisitorList & { readonly has: boolean })[]> {
  check(owner);
  const rows = await db.rows<{ id: string; name: string | null; has: boolean }>(sql`
    SELECT l.id::text AS id, l.name,
           EXISTS (SELECT 1 FROM public.visitor_list_records x
                   WHERE x.organization_id = l.organization_id AND x.list_id = l.id
                     AND x.record_id = ${recordId ?? null}::uuid) AS has
    FROM public.visitor_lists l
    WHERE ${own(owner)}
    ORDER BY lower(l.name) COLLATE "C", l.id LIMIT ${MAX_VISITOR_LISTS + 1}`);
  return Object.freeze([
    Object.freeze({ key: FAVOURITES, has: rows.some((r) => r.name === null && r.has) }),
    ...rows.flatMap((r) =>
      r.name === null ? [] : [Object.freeze({ key: r.id, name: r.name, has: r.has })],
    ),
  ]);
}

/** One of the visitor's lists; `undefined` when they have none by that key. */
export async function readVisitorList(
  db: Queryable,
  owner: VisitorListOwner,
  key: string,
): Promise<VisitorList | undefined> {
  check(owner);
  if (key === FAVOURITES) return Object.freeze({ key });
  const which = named(owner, key);
  if (which === undefined) return undefined;
  const [row] = await db.rows<{ name: string }>(sql`
    SELECT l.name FROM public.visitor_lists l WHERE ${which}`);
  return row === undefined ? undefined : Object.freeze({ key, name: row.name });
}

/**
 * The records put in a list, newest first: IDs only, each to be read again
 * as this visitor before anything of it is shown.
 */
export async function visitorListRecords(
  db: Queryable,
  owner: VisitorListOwner,
  key: string,
  page: { readonly offset: number; readonly limit: number },
): Promise<readonly RecordId[]> {
  check(owner);
  const which = named(owner, key);
  if (which === undefined) return [];
  const rows = await db.rows<{ id: RecordId }>(sql`
    SELECT x.record_id::text AS id
    FROM public.visitor_lists l
    JOIN public.visitor_list_records x
      ON x.organization_id = l.organization_id AND x.list_id = l.id
    WHERE ${which}
    ORDER BY x.added_at DESC, x.record_id
    LIMIT ${Math.max(1, Math.min(200, page.limit))} OFFSET ${Math.max(0, page.offset)}`);
  return rows.map((r) => r.id);
}

/** Whether another of the visitor's lists has the name, capitals aside. */
async function taken(
  tx: Queryable,
  owner: VisitorListOwner,
  name: string,
  except?: string,
): Promise<boolean> {
  const rows = await tx.rows(sql`
    SELECT 1 FROM public.visitor_lists l
    WHERE ${own(owner)} AND lower(l.name) = lower(${name})
      AND l.id IS DISTINCT FROM ${except ?? null}::uuid`);
  return rows.length > 0;
}

/** Makes a named list (`name` as `visitorListName` gives it), with `recordId` in it if given. */
export async function makeVisitorList(
  db: Database,
  owner: VisitorListOwner,
  name: string,
  recordId?: RecordId,
): Promise<{ readonly key: string } | "taken" | "full" | "missing"> {
  check(owner);
  if (visitorListName(name) !== name) throw new TypeError("not a list's name");
  return db.transaction(async (tx) => {
    if (!(await hold(tx, owner))) return "missing";
    if (await taken(tx, owner, name)) return "taken";
    const [lists] = await tx.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.visitor_lists l
      WHERE ${own(owner)} AND l.name IS NOT NULL`);
    if ((lists?.n ?? 0) >= MAX_VISITOR_LISTS) return "full";
    const key = randomUUID();
    await tx.execute(sql`
      INSERT INTO public.visitor_lists (organization_id, site_id, id, visitor_id, name)
      VALUES (${owner.organizationId}::uuid, ${owner.siteId}::uuid, ${key}::uuid,
              ${owner.visitorId}::uuid, ${name})`);
    if (recordId !== undefined) await insertRecord(tx, owner, key, recordId);
    return Object.freeze({ key });
  });
}

/** Renames one of the visitor's named lists. */
export async function renameVisitorList(
  db: Database,
  owner: VisitorListOwner,
  key: string,
  name: string,
): Promise<"saved" | "taken" | "missing"> {
  check(owner);
  if (visitorListName(name) !== name) throw new TypeError("not a list's name");
  const which = key === FAVOURITES ? undefined : named(owner, key);
  if (which === undefined) return "missing";
  return db.transaction(async (tx) => {
    if (!(await hold(tx, owner))) return "missing";
    const found = await tx.rows(sql`SELECT 1 FROM public.visitor_lists l WHERE ${which}`);
    if (found.length === 0) return "missing";
    if (await taken(tx, owner, name, key)) return "taken";
    await tx.execute(sql`UPDATE public.visitor_lists l SET name = ${name} WHERE ${which}`);
    return "saved";
  });
}

/** Deletes one of the visitor's named lists, and nothing of the records in it. */
export async function deleteVisitorList(
  db: Queryable,
  owner: VisitorListOwner,
  key: string,
): Promise<boolean> {
  check(owner);
  const which = key === FAVOURITES ? undefined : named(owner, key);
  if (which === undefined) return false;
  return (await db.execute(sql`DELETE FROM public.visitor_lists l WHERE ${which}`)) > 0;
}

async function insertRecord(
  tx: Queryable,
  owner: VisitorListOwner,
  listId: string,
  recordId: RecordId,
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.visitor_list_records (organization_id, list_id, record_id)
    SELECT r.organization_id, ${listId}::uuid, r.id FROM public.records r
    WHERE r.organization_id = ${owner.organizationId}::uuid AND r.id = ${recordId}::uuid
      AND r.site_id = ${owner.siteId}::uuid
    ON CONFLICT DO NOTHING`);
}

/**
 * Puts a record in one of the visitor's lists. The caller has just read the
 * record as this visitor; one there already stays as it was.
 */
export async function addToVisitorList(
  db: Database,
  owner: VisitorListOwner,
  key: string,
  recordId: RecordId,
): Promise<"saved" | "missing" | "full"> {
  check(owner);
  const which = named(owner, key);
  if (which === undefined || !isRecordId(recordId)) return "missing";
  return db.transaction(async (tx) => {
    if (!(await hold(tx, owner))) return "missing";
    if (key === FAVOURITES) {
      // Made the first time something is put there.
      await tx.execute(sql`
        INSERT INTO public.visitor_lists (organization_id, site_id, id, visitor_id)
        VALUES (${owner.organizationId}::uuid, ${owner.siteId}::uuid, ${randomUUID()}::uuid,
                ${owner.visitorId}::uuid)
        ON CONFLICT DO NOTHING`);
    }
    const [list] = await tx.rows<{ id: string; n: number; has: boolean }>(sql`
      SELECT l.id::text AS id, count(x.record_id)::int AS n,
             coalesce(bool_or(x.record_id = ${recordId}::uuid), false) AS has
      FROM public.visitor_lists l
      LEFT JOIN public.visitor_list_records x
        ON x.organization_id = l.organization_id AND x.list_id = l.id
      WHERE ${which} GROUP BY l.id`);
    if (list === undefined) return "missing";
    if (list.has) return "saved";
    if (list.n >= MAX_VISITOR_LIST_RECORDS) return "full";
    await insertRecord(tx, owner, list.id, recordId);
    return "saved";
  });
}

/** Takes a record out of one of the visitor's lists; one not in it is left so. */
export async function removeFromVisitorList(
  db: Queryable,
  owner: VisitorListOwner,
  key: string,
  recordId: string,
): Promise<void> {
  check(owner);
  const which = named(owner, key);
  if (which === undefined || !isRecordId(recordId)) return;
  await db.execute(sql`
    DELETE FROM public.visitor_list_records x USING public.visitor_lists l
    WHERE ${which} AND x.organization_id = l.organization_id AND x.list_id = l.id
      AND x.record_id = ${recordId}::uuid`);
}
