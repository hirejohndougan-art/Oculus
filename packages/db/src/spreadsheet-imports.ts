/**
 * Spreadsheet import's saved columns and its updates (T-116, D-646): the
 * rows of `0640_spreadsheet_mappings.sql`. Core checks a mapping's contents;
 * who may read and change them is the service's (spreadsheet-imports.ts
 * there). Every read and write names the site, and an update its maker.
 * Loaded on demand.
 *
 * STAFF ONLY.
 */
import type { OrganizationId, SiteId, UserId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most mappings one site keeps. */
export const MAX_SHEET_MAPPINGS = 200;
/** How many of a person's updates on one site are kept: the newest. */
export const MAX_KEPT_SHEET_UPDATES = 20;

interface Place {
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
}

export interface StoredSheetMapping {
  readonly id: string;
  readonly name: string;
  readonly templateKey: string;
  readonly contents: unknown;
  readonly version: number;
  readonly updatedAt: string;
}

interface MappingRow {
  id: string;
  name: string;
  template_key: string;
  contents: unknown;
  version: number;
  updated_at: string;
}

const MAPPING = sql`id::text, name, template_key, contents, version,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

function mapping(row: MappingRow): StoredSheetMapping {
  return Object.freeze({
    id: row.id,
    name: row.name,
    templateKey: row.template_key,
    contents: row.contents,
    version: row.version,
    updatedAt: row.updated_at,
  });
}

/** The site's saved mappings, by name. */
export async function listSheetMappings(
  db: Queryable,
  at: Place,
): Promise<readonly StoredSheetMapping[]> {
  const rows = await db.rows<MappingRow>(sql`
    SELECT ${MAPPING} FROM public.spreadsheet_mappings
    WHERE organization_id = ${at.organizationId}::uuid AND site_id = ${at.siteId}::uuid
    ORDER BY lower(name), id
    LIMIT ${MAX_SHEET_MAPPINGS}::integer`);
  return Object.freeze(rows.map(mapping));
}

/**
 * Saves a mapping at the version after `expectedVersion` (0 for a new one).
 * `conflict`: it isn't at that version (or is another site's); `name_taken`:
 * another of the site's has the name.
 */
export async function saveSheetMapping(
  db: Queryable,
  at: Place,
  input: {
    readonly id: string;
    readonly name: string;
    readonly templateKey: string;
    readonly contents: unknown;
    readonly savedBy: UserId;
    readonly expectedVersion: number;
  },
): Promise<StoredSheetMapping | "conflict" | "name_taken"> {
  // One save of the site's names at a time, so the name check holds.
  await db.rows(
    sql`SELECT pg_advisory_xact_lock(646, hashtext(${at.organizationId}::text || ${at.siteId}::text))`,
  );
  const taken = await db.rows(sql`
    SELECT 1 AS one FROM public.spreadsheet_mappings
    WHERE organization_id = ${at.organizationId}::uuid AND site_id = ${at.siteId}::uuid
      AND lower(name) = lower(${input.name}) AND id <> ${input.id}::uuid`);
  if (taken.length > 0) return "name_taken";
  const contents = JSON.stringify(input.contents);
  const [row] = await db.rows<MappingRow>(
    input.expectedVersion === 0
      ? sql`
        INSERT INTO public.spreadsheet_mappings
          (organization_id, site_id, id, name, template_key, contents, version, saved_by)
        VALUES (${at.organizationId}::uuid, ${at.siteId}::uuid, ${input.id}::uuid, ${input.name},
                ${input.templateKey}, ${contents}::jsonb, 1, ${input.savedBy}::uuid)
        ON CONFLICT (organization_id, id) DO NOTHING
        RETURNING ${MAPPING}`
      : sql`
        UPDATE public.spreadsheet_mappings
        SET name = ${input.name}, template_key = ${input.templateKey},
            contents = ${contents}::jsonb, version = version + 1,
            saved_by = ${input.savedBy}::uuid, updated_at = clock_timestamp()
        WHERE organization_id = ${at.organizationId}::uuid AND site_id = ${at.siteId}::uuid
          AND id = ${input.id}::uuid AND version = ${input.expectedVersion}::integer
        RETURNING ${MAPPING}`,
  );
  return row === undefined ? "conflict" : mapping(row);
}

/** Whether it was there, at that version, and is now gone. */
export async function deleteSheetMapping(
  db: Queryable,
  at: Place,
  id: string,
  version: number,
): Promise<boolean> {
  const rows = await db.rows(sql`
    DELETE FROM public.spreadsheet_mappings
    WHERE organization_id = ${at.organizationId}::uuid AND site_id = ${at.siteId}::uuid
      AND id = ${id}::uuid AND version = ${version}::integer
    RETURNING 1 AS one`);
  return rows.length > 0;
}

export interface StoredSheetUpdate {
  readonly id: string;
  readonly fileName: string;
  readonly madeAt: string;
  readonly steps: unknown;
}

interface UpdateRow {
  id: string;
  file_name: string;
  made_at: string;
  steps: unknown;
}

const UPDATE = sql`id::text, file_name, steps,
  to_char(made_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS made_at`;

function update(row: UpdateRow): StoredSheetUpdate {
  return Object.freeze({
    id: row.id,
    fileName: row.file_name,
    madeAt: row.made_at,
    steps: row.steps,
  });
}

type Maker = Place & { readonly madeBy: UserId };

const own = (at: Maker) => sql`organization_id = ${at.organizationId}::uuid
  AND site_id = ${at.siteId}::uuid AND made_by = ${at.madeBy}::uuid`;

/** An update as the list shows it: how many steps it has, never the steps. */
export interface ListedSheetUpdate extends Omit<StoredSheetUpdate, "steps"> {
  readonly records: number;
  readonly undone: number;
}

/**
 * The person's own updates on the site, newest first, their steps counted by
 * the database (S-1825): 20 updates of a big sheet are 100,000 steps.
 */
export async function listSheetUpdates(
  db: Queryable,
  at: Maker,
): Promise<readonly ListedSheetUpdate[]> {
  const rows = await db.rows<Omit<UpdateRow, "steps"> & { records: number; undone: number }>(sql`
    SELECT id::text, file_name,
      to_char(made_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS made_at,
      jsonb_array_length(steps) AS records,
      jsonb_array_length(jsonb_path_query_array(steps, '$[*] ? (@.undone == true)')) AS undone
    FROM public.spreadsheet_updates
    WHERE ${own(at)}
    ORDER BY spreadsheet_updates.made_at DESC, id
    LIMIT ${MAX_KEPT_SHEET_UPDATES}::integer`);
  return Object.freeze(
    rows.map((row) =>
      Object.freeze({
        id: row.id,
        fileName: row.file_name,
        madeAt: row.made_at,
        records: row.records,
        undone: row.undone,
      }),
    ),
  );
}

/** One of the person's own updates, locked for the rest of the transaction when asked. */
export async function readSheetUpdate(
  db: Queryable,
  at: Maker,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredSheetUpdate | undefined> {
  const where = sql`${own(at)} AND id = ${id}::uuid`;
  const [row] = await db.rows<UpdateRow>(
    options.lock === true
      ? sql`SELECT ${UPDATE} FROM public.spreadsheet_updates WHERE ${where} FOR UPDATE`
      : sql`SELECT ${UPDATE} FROM public.spreadsheet_updates WHERE ${where}`,
  );
  return row === undefined ? undefined : update(row);
}

/**
 * Adds steps to the person's own update, made when there is none by that
 * ID (their oldest ones past `MAX_KEPT_SHEET_UPDATES` then go). False when
 * the ID is someone else's or another site's.
 */
export async function addSheetUpdateSteps(
  db: Queryable,
  at: Maker,
  input: { readonly id: string; readonly fileName: string; readonly steps: readonly unknown[] },
): Promise<boolean> {
  const steps = JSON.stringify(input.steps);
  const rows = await db.rows(sql`
    INSERT INTO public.spreadsheet_updates
      (organization_id, site_id, id, made_by, file_name, steps)
    VALUES (${at.organizationId}::uuid, ${at.siteId}::uuid, ${input.id}::uuid,
            ${at.madeBy}::uuid, ${input.fileName}, ${steps}::jsonb)
    ON CONFLICT (organization_id, id) DO UPDATE
      SET steps = spreadsheet_updates.steps || EXCLUDED.steps
      WHERE spreadsheet_updates.site_id = EXCLUDED.site_id
        AND spreadsheet_updates.made_by = EXCLUDED.made_by
    RETURNING 1 AS one`);
  if (rows.length === 0) return false;
  await db.execute(sql`
    DELETE FROM public.spreadsheet_updates
    WHERE ${own(at)} AND id IN (
      SELECT id FROM public.spreadsheet_updates WHERE ${own(at)}
      ORDER BY made_at DESC, id OFFSET ${MAX_KEPT_SHEET_UPDATES}::integer)`);
  return true;
}

/** Replaces an update's steps (each marked undone or left); lock it first. */
export async function setSheetUpdateSteps(
  db: Queryable,
  at: Maker,
  id: string,
  steps: readonly unknown[],
): Promise<void> {
  await db.execute(sql`
    UPDATE public.spreadsheet_updates SET steps = ${JSON.stringify(steps)}::jsonb
    WHERE ${own(at)} AND id = ${id}::uuid`);
}
