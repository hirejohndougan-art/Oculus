/**
 * Showing a published record on more than one of its organization's sites
 * (T-122, D-288; migration 0298). A row says the record also shows on that
 * site, besides its home site; `record_public_on_site` (every public read)
 * reads it. The database refuses a row for a record that isn't published
 * and on a site, or for its home site, and drops every row of a record when
 * its state or home site changes. Nothing here decides who may show or stop
 * a record anywhere: the service does.
 */
import { randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  type OrganizationId,
  type RecordId,
  isUserId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import type { ImageRights } from "@oculus/core/image-rights";
import type { Queryable } from "./client.js";
import { sql, type Sql } from "./sql.js";

/** The writer's grants on 0298's tables (D-067 allow-list, roles.ts). */
export const RECORD_SITE_SHOWING_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Shown by INSERT, stopped by DELETE; never changed (0298's trigger).
    record_site_showings: Object.freeze(["INSERT", "DELETE"]),
    // The change log: insert only (0298's guard).
    record_site_showing_events: Object.freeze(["INSERT"]),
    // The copy a withdrawal keeps (0493's trigger writes it, any change of
    // state or home drops it, the access-holds pass reads it back; S-232).
    record_site_showings_held: Object.freeze(["INSERT", "DELETE"]),
  });

/** The most showings one list gives (a site's lists in the admin). */
export const MAX_SHOWINGS_LIST = 200;

/** The SQLSTATE and constraints 0298's insert check raises. */
export const SHOWING_NOT_PUBLISHED = "record_site_showings_published";
export const SHOWING_HOME_SITE = "record_site_showings_not_home";

/** A site a record shows on besides its home site. */
export interface StoredShowing {
  readonly siteId: SiteId;
  readonly siteName: string;
  readonly shownAt: string;
}

/** A record shown on a site other than its home site, as a site's list holds it. */
export interface SiteShowingEntry {
  readonly recordId: RecordId;
  readonly title: string;
  /** The record's home site. */
  readonly homeSiteId: SiteId;
  readonly homeSiteName: string;
  /** The site it is shown on besides home. */
  readonly siteId: SiteId;
  readonly siteName: string;
  readonly shownAt: string;
}

function bad(): never {
  throw new TypeError("not an ID");
}

/** The organization's sites, by name (for the record editor's list). */
export async function sitesOfOrganization(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly { readonly id: SiteId; readonly name: string }[]> {
  if (!isOrganizationId(organizationId)) bad();
  const rows = await db.rows<{ id: string; name: string }>(sql`
    SELECT id::text AS id, name FROM public.sites
    WHERE organization_id = ${organizationId}::uuid
    ORDER BY name COLLATE "C", id
    LIMIT 1000`);
  return Object.freeze(
    rows
      .filter((row) => isSiteId(row.id))
      .map((row) => Object.freeze({ id: row.id as SiteId, name: row.name })),
  );
}

/** The sites the record shows on besides its home site, by name. */
export async function showingsOfRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly StoredShowing[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) bad();
  const rows = await db.rows<{ site_id: string; name: string; shown_at: string }>(sql`
    SELECT w.site_id::text AS site_id, s.name,
           to_char(w.shown_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS shown_at
    FROM public.record_site_showings w
    JOIN public.sites s ON s.organization_id = w.organization_id AND s.id = w.site_id
    WHERE w.organization_id = ${organizationId}::uuid AND w.record_id = ${recordId}::uuid
    ORDER BY s.name COLLATE "C", w.site_id`);
  return Object.freeze(
    rows
      .filter((row) => isSiteId(row.site_id))
      .map((row) =>
        Object.freeze({ siteId: row.site_id as SiteId, siteName: row.name, shownAt: row.shown_at }),
      ),
  );
}

/**
 * Shows the record on the site: `true` when a row was added and logged,
 * `false` when it already showed there. The database refuses (and throws) a
 * record that isn't published on a site, or its own home site
 * (`SHOWING_NOT_PUBLISHED`, `SHOWING_HOME_SITE`). Run it in the caller's
 * transaction, after the caller's checks.
 */
export async function insertShowing(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  siteId: SiteId,
  shownBy: UserId,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId) || !isSiteId(siteId)) bad();
  const added = await tx.rows<{ one: number }>(sql`
    INSERT INTO public.record_site_showings (organization_id, record_id, site_id, shown_by)
    VALUES (${organizationId}::uuid, ${recordId}::uuid, ${siteId}::uuid, ${shownBy}::uuid)
    ON CONFLICT (organization_id, record_id, site_id) DO NOTHING
    RETURNING 1 AS one`);
  if (added.length === 0) return false;
  await logShowing(tx, organizationId, recordId, siteId, "shown", shownBy);
  return true;
}

/** Stops showing the record on the site: `true` when a row went (and was logged). */
export async function deleteShowing(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  siteId: SiteId,
  stoppedBy: UserId,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId) || !isSiteId(siteId)) bad();
  const gone = await tx.rows<{ one: number }>(sql`
    DELETE FROM public.record_site_showings
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
      AND site_id = ${siteId}::uuid
    RETURNING 1 AS one`);
  if (gone.length === 0) return false;
  await logShowing(tx, organizationId, recordId, siteId, "stopped", stoppedBy);
  return true;
}

/** A showing a withdrawal kept (S-232, 0493): where, and who chose it. */
export interface HeldShowing {
  readonly siteId: SiteId;
  readonly homeSiteId: SiteId;
  readonly shownBy: UserId;
}

/**
 * The showings the record's last withdrawal kept (0493): empty unless the
 * record went from published to withdrawn and nothing has changed its state
 * or home since. Read it before publishing the record again: the change of
 * state drops the copy.
 */
export async function heldShowings(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly HeldShowing[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) bad();
  const rows = await tx.rows<{ site_id: string; home_site_id: string; shown_by: string }>(sql`
    SELECT site_id::text AS site_id, home_site_id::text AS home_site_id,
           shown_by::text AS shown_by
    FROM public.record_site_showings_held
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    ORDER BY site_id`);
  const out: HeldShowing[] = [];
  for (const row of rows) {
    if (isSiteId(row.site_id) && isSiteId(row.home_site_id) && isUserId(row.shown_by)) {
      out.push(
        Object.freeze({ siteId: row.site_id, homeSiteId: row.home_site_id, shownBy: row.shown_by }),
      );
    }
  }
  return Object.freeze(out);
}

/**
 * Puts back showings a withdrawal kept, for the access-holds pass only
 * (S-232, D-487), once it has published the record again in this
 * transaction: each row whose home is still the record's home, as chosen by
 * the person who first chose it, logged `restored` with no actor. The
 * database's insert check still refuses a record that isn't published, or
 * its home site. Returns how many were put back.
 */
export async function restoreHeldShowings(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  held: readonly HeldShowing[],
): Promise<number> {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) bad();
  let restored = 0;
  for (const h of held) {
    if (!isSiteId(h.siteId) || !isSiteId(h.homeSiteId) || !isUserId(h.shownBy)) bad();
    const added = await tx.rows<{ one: number }>(sql`
      INSERT INTO public.record_site_showings (organization_id, record_id, site_id, shown_by)
      SELECT r.organization_id, r.id, ${h.siteId}::uuid, ${h.shownBy}::uuid
      FROM public.records r
      WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${recordId}::uuid
        AND r.site_id = ${h.homeSiteId}::uuid AND r.site_id <> ${h.siteId}::uuid
      ON CONFLICT (organization_id, record_id, site_id) DO NOTHING
      RETURNING 1 AS one`);
    if (added.length === 0) continue;
    await tx.execute(sql`
      INSERT INTO public.record_site_showing_events
        (organization_id, id, record_id, site_id, action, actor_id)
      VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${recordId}::uuid,
              ${h.siteId}::uuid, 'restored', NULL)`);
    restored++;
  }
  return restored;
}

async function logShowing(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  siteId: SiteId,
  action: "shown" | "stopped",
  actor: UserId,
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.record_site_showing_events
      (organization_id, id, record_id, site_id, action, actor_id)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${recordId}::uuid, ${siteId}::uuid,
            ${action}, ${actor}::uuid)`);
}

function entries(
  rows: readonly {
    record_id: string;
    title: string;
    home_site_id: string;
    home_name: string;
    site_id: string;
    site_name: string;
    shown_at: string;
  }[],
): readonly SiteShowingEntry[] {
  const out: SiteShowingEntry[] = [];
  for (const row of rows) {
    if (!isRecordId(row.record_id) || !isSiteId(row.home_site_id) || !isSiteId(row.site_id)) {
      continue;
    }
    out.push(
      Object.freeze({
        recordId: row.record_id,
        title: row.title,
        homeSiteId: row.home_site_id,
        homeSiteName: row.home_name,
        siteId: row.site_id,
        siteName: row.site_name,
        shownAt: row.shown_at,
      }),
    );
  }
  return Object.freeze(out);
}

/**
 * A site's two lists, newest first, at most `MAX_SHOWINGS_LIST` each (one
 * more is read, so `more` says whether there were others): `elsewhere`, the
 * site's own records shown on other sites; `here`, other sites' records
 * shown on this one. Only rows of published records on a site (the
 * database keeps no others).
 */
export async function showingsOfSite(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<{
  readonly elsewhere: readonly SiteShowingEntry[];
  readonly here: readonly SiteShowingEntry[];
  readonly more: boolean;
}> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) bad();
  const list = (where: Sql) =>
    db.rows<{
      record_id: string;
      title: string;
      home_site_id: string;
      home_name: string;
      site_id: string;
      site_name: string;
      shown_at: string;
    }>(sql`
      SELECT w.record_id::text AS record_id, r.title, r.site_id::text AS home_site_id,
             hs.name AS home_name, w.site_id::text AS site_id, ws.name AS site_name,
             to_char(w.shown_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS shown_at
      FROM public.record_site_showings w
      JOIN public.records r ON r.organization_id = w.organization_id AND r.id = w.record_id
      JOIN public.sites hs ON hs.organization_id = r.organization_id AND hs.id = r.site_id
      JOIN public.sites ws ON ws.organization_id = w.organization_id AND ws.id = w.site_id
      WHERE w.organization_id = ${organizationId}::uuid AND ${where}
        AND r.workflow_state = 'published'
      ORDER BY w.shown_at DESC, w.record_id DESC, w.site_id DESC
      LIMIT ${MAX_SHOWINGS_LIST + 1}`);
  const elsewhere = await list(sql`r.site_id = ${siteId}::uuid`);
  const here = await list(sql`w.site_id = ${siteId}::uuid`);
  return Object.freeze({
    elsewhere: entries(elsewhere.slice(0, MAX_SHOWINGS_LIST)),
    here: entries(here.slice(0, MAX_SHOWINGS_LIST)),
    more: elsewhere.length > MAX_SHOWINGS_LIST || here.length > MAX_SHOWINGS_LIST,
  });
}

// ---------------------------------------------------------------------------
// Digital assets hidden from the public (T-132a, D-391; migration 0425),
// kept here beside the other per-record public-visibility table so the
// one-request start-up loads no extra module. A row in `hidden_assets`
// means the asset's files are never served publicly (`public_record_files`
// leaves them out), whether or not the asset itself is published; each
// change is logged in `hidden_asset_events`. Nothing here decides who may
// hide or show an asset: the service does.

/** The writer's grants on 0425's tables (D-067 allow-list, roles.ts). */
export const HIDDEN_ASSET_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Hidden by INSERT, shown again by DELETE; never changed (0425's trigger).
    hidden_assets: Object.freeze(["INSERT", "DELETE"]),
    // The change log: insert only (0425's guard).
    hidden_asset_events: Object.freeze(["INSERT"]),
  });

/** The constraint 0425 raises for a record that isn't a digital asset. */
export const HIDDEN_ASSET_NOT_ASSET = "hidden_assets_digital_asset";

function ids(organizationId: OrganizationId, recordId: RecordId): void {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    throw new TypeError("not an ID");
  }
}

/** Whether an asset is hidden from the public, and since when. */
export async function readAssetHidden(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<{ readonly hidden: boolean; readonly hiddenAt?: string }> {
  ids(organizationId, recordId);
  const rows = await db.rows<{ hidden_at: string }>(sql`
    SELECT to_char(hidden_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS hidden_at
    FROM public.hidden_assets
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  const row = rows[0];
  return row === undefined ? { hidden: false } : { hidden: true, hiddenAt: row.hidden_at };
}

/**
 * Hides an asset from the public, or shows it again, and logs the change;
 * nothing happens (and nothing is logged) when it is already so. Returns
 * whether anything changed. Run in the caller's transaction, after its
 * permission check and the record's lock.
 */
export async function writeAssetHidden(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  actor: UserId,
  hidden: boolean,
): Promise<boolean> {
  ids(organizationId, recordId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const changed = hidden
    ? await tx.execute(sql`
        INSERT INTO public.hidden_assets (organization_id, record_id, hidden_by)
        VALUES (${organizationId}::uuid, ${recordId}::uuid, ${actor}::uuid)
        ON CONFLICT (organization_id, record_id) DO NOTHING`)
    : await tx.execute(sql`
        DELETE FROM public.hidden_assets
        WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  if (changed === 0) return false;
  await tx.execute(sql`
    INSERT INTO public.hidden_asset_events (organization_id, id, record_id, action, actor_id)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${recordId}::uuid,
            ${hidden ? "hidden" : "shown"}, ${actor}::uuid)`);
  return true;
}

// ---------------------------------------------------------------------------
// An organization's own pictures on the sign-in screens (T-124k, D-409;
// migration 0437), kept here beside the other per-record visibility tables
// so the one-request start-up loads no extra module. A row names a digital
// asset and its credit line; the picture is read through the public reader's
// rules when shown. Nothing here decides who may choose one: the service
// does (system managers).

/** The writer's grants on 0437's tables (D-067 allow-list, roles.ts). */
export const SIGN_IN_PICTURE_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Chosen by INSERT, its credit line changed by UPDATE, taken away by DELETE.
    sign_in_pictures: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // The change log: insert only (0437's guard).
    sign_in_picture_events: Object.freeze(["INSERT"]),
  });

/** The most sign-in pictures one organization keeps (0437's check). */
export const MAX_SIGN_IN_PICTURES = 12;
/** The most a sign-in screen lists, across organizations. */
export const MAX_SIGN_IN_PICTURES_SHOWN = 24;
/** The longest credit line (0437's check). */
export const SIGN_IN_CREDIT_MAX = 200;
/** The constraints 0437 raises: not an asset, and the limit. */
export const SIGN_IN_PICTURE_NOT_ASSET = "sign_in_pictures_digital_asset";
export const SIGN_IN_PICTURE_LIMIT = "sign_in_pictures_limit";

/** One organization's sign-in picture as its system managers see it. */
export interface StoredSignInPicture {
  readonly recordId: RecordId;
  readonly credit: string;
  readonly chosenAt: string;
  /** The asset's title now. */
  readonly title: string;
  /** The site the asset is on (often not the one being looked at, S-1532), or null. */
  readonly siteId: SiteId | null;
}

/** An organization's sign-in pictures, oldest choice first. */
export async function listSignInPictures(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly StoredSignInPicture[]> {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an ID");
  const rows = await db.rows<{
    record_id: string;
    credit: string;
    chosen_at: string;
    title: string;
    site_id: string | null;
  }>(sql`
    SELECT p.record_id::text AS record_id, p.credit, r.title, r.site_id::text AS site_id,
           to_char(p.chosen_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS chosen_at
    FROM public.sign_in_pictures p
    JOIN public.records r ON r.organization_id = p.organization_id AND r.id = p.record_id
    WHERE p.organization_id = ${organizationId}::uuid
    ORDER BY p.chosen_at, p.record_id
    LIMIT ${MAX_SIGN_IN_PICTURES}`);
  return Object.freeze(
    rows.flatMap((row) =>
      isRecordId(row.record_id)
        ? [
            Object.freeze({
              recordId: row.record_id,
              credit: row.credit,
              chosenAt: row.chosen_at,
              title: row.title,
              siteId: isSiteId(row.site_id) ? row.site_id : null,
            }),
          ]
        : [],
    ),
  );
}

/**
 * Every organization's chosen pictures that may show (published digital
 * assets on a site, not hidden from the public), oldest choice first, for
 * the sign-in screens: candidates only; the caller reads each through the
 * public reader's rules before showing anything of it.
 */
export async function signInPictureCandidates(db: Queryable): Promise<
  readonly {
    readonly organizationId: OrganizationId;
    readonly recordId: RecordId;
    readonly siteId: SiteId;
    readonly credit: string;
  }[]
> {
  const rows = await db.rows<{
    organization_id: string;
    record_id: string;
    site_id: string;
    credit: string;
  }>(sql`
    SELECT p.organization_id::text AS organization_id, p.record_id::text AS record_id,
           r.site_id::text AS site_id, p.credit
    FROM public.sign_in_pictures p
    JOIN public.records r ON r.organization_id = p.organization_id AND r.id = p.record_id
    WHERE r.kind = 'digital_asset' AND r.workflow_state = 'published' AND r.site_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.hidden_assets h
                      WHERE h.organization_id = p.organization_id AND h.record_id = p.record_id)
    ORDER BY p.chosen_at, p.organization_id, p.record_id
    LIMIT ${MAX_SIGN_IN_PICTURES_SHOWN}`);
  return Object.freeze(
    rows.flatMap((row) =>
      isOrganizationId(row.organization_id) && isRecordId(row.record_id) && isSiteId(row.site_id)
        ? [
            Object.freeze({
              organizationId: row.organization_id,
              recordId: row.record_id,
              siteId: row.site_id,
              credit: row.credit,
            }),
          ]
        : [],
    ),
  );
}

/**
 * Chooses an asset as a sign-in picture with its credit line, or changes
 * the credit line of one already chosen, and logs it; returns what was
 * done. Run in the caller's transaction, after its permission check and the
 * record's lock.
 */
export async function writeSignInPicture(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  actor: UserId,
  credit: string,
): Promise<"chosen" | "credit_changed" | "unchanged"> {
  ids(organizationId, recordId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const [before] = await tx.rows<{ credit: string }>(sql`
    SELECT credit FROM public.sign_in_pictures
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    FOR UPDATE`);
  let action: "chosen" | "credit_changed";
  if (before === undefined) {
    await tx.execute(sql`
      INSERT INTO public.sign_in_pictures (organization_id, record_id, credit, chosen_by)
      VALUES (${organizationId}::uuid, ${recordId}::uuid, ${credit}, ${actor}::uuid)`);
    action = "chosen";
  } else {
    if (before.credit === credit) return "unchanged";
    await tx.execute(sql`
      UPDATE public.sign_in_pictures SET credit = ${credit}
      WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
    action = "credit_changed";
  }
  await signInPictureEvent(tx, organizationId, recordId, actor, action);
  return action;
}

/** Takes an asset off the sign-in screens and logs it; false when it wasn't on them. */
export async function deleteSignInPicture(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  actor: UserId,
): Promise<boolean> {
  ids(organizationId, recordId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const removed = await tx.execute(sql`
    DELETE FROM public.sign_in_pictures
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  if (removed === 0) return false;
  await signInPictureEvent(tx, organizationId, recordId, actor, "removed");
  return true;
}

async function signInPictureEvent(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  actor: UserId,
  action: "chosen" | "credit_changed" | "removed",
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.sign_in_picture_events (organization_id, id, record_id, action, actor_id)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${recordId}::uuid, ${action},
            ${actor}::uuid)`);
}

// ---------------------------------------------------------------------------
// Image adjustments (S-437b, D-430; migration 0546), kept here beside the
// other per-record public-visibility tables so the one-request start-up
// loads no extra module: a recipe per image file of a digital asset
// (rotate, flip, crop, tone), kept beside the file and never written into
// it. Each change is logged in `image_adjustment_events` with the recipe it
// set (null for a reset). Nothing here decides who may adjust: the service
// does, and checks the recipe with core's `parseImageAdjustment` first.

/** The writer's grants on 0546's tables (D-067 allow-list, roles.ts). */
export const IMAGE_ADJUSTMENT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Set by INSERT … ON CONFLICT DO UPDATE, reset by DELETE.
    image_adjustments: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // The change log: insert only (0546's guard).
    image_adjustment_events: Object.freeze(["INSERT"]),
  });

/** The constraint 0546 raises for a file that isn't an image of a digital asset. */
export const IMAGE_ADJUSTMENT_NOT_IMAGE = "image_adjustments_image_file";

/** One file's stored recipe. */
export interface StoredImageAdjustment {
  readonly fileId: string;
  readonly adjust: ImageAdjustment;
  /** When it was last set (UTC). */
  readonly adjustedAt: string;
}

const FILE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/**
 * The recipes of a record's files, by file ID. A stored recipe that no
 * longer reads as one (a newer Oculus's, say) is left out: the file shows
 * as uploaded.
 */
export async function readImageAdjustments(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<ReadonlyMap<string, StoredImageAdjustment>> {
  ids(organizationId, recordId);
  const rows = await db.rows<{ file_id: string; recipe: unknown; adjusted_at: string }>(sql`
    SELECT file_id::text AS file_id, recipe,
           to_char(adjusted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS adjusted_at
    FROM public.image_adjustments
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  const out = new Map<string, StoredImageAdjustment>();
  if (rows.length === 0) return out;
  // Core's recipe reader, loaded only when a file has a recipe (never at start-up).
  const { parseImageAdjustment } = await import("@oculus/core/image-adjustments");
  for (const row of rows) {
    const parsed = parseImageAdjustment(row.recipe);
    if (!parsed.ok) continue;
    out.set(
      row.file_id,
      Object.freeze({ fileId: row.file_id, adjust: parsed.value, adjustedAt: row.adjusted_at }),
    );
  }
  return out;
}

/** The recipe as stored: only what differs from no change. */
function stored(adjust: ImageAdjustment): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (adjust.turns !== 0) out.turns = adjust.turns;
  if (adjust.flip) out.flip = true;
  if (adjust.angle !== undefined && adjust.angle !== 0) out.angle = adjust.angle;
  if (adjust.crop !== undefined) out.crop = { ...adjust.crop };
  if (adjust.brightness !== 0) out.brightness = adjust.brightness;
  if (adjust.contrast !== 0) out.contrast = adjust.contrast;
  if (adjust.levels !== undefined) out.levels = { ...adjust.levels };
  if (adjust.invert) out.invert = true;
  if (adjust.greyscale) out.greyscale = true;
  return out;
}

/**
 * Sets a file's recipe, or resets it to the original (`undefined`, or a
 * recipe that changes nothing), and logs the change; nothing happens (and
 * nothing is logged) when it is already so. Returns whether anything
 * changed. Run in the caller's transaction, after its permission check and
 * the record's lock; the recipe must already be checked.
 */
export async function writeImageAdjustment(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  fileId: string,
  actor: UserId,
  adjust: ImageAdjustment | undefined,
): Promise<boolean> {
  ids(organizationId, recordId);
  if (!FILE_UUID.test(fileId) || !isUserId(actor)) throw new TypeError("not an ID");
  const now = (await readImageAdjustments(tx, organizationId, recordId)).get(fileId);
  const { imageAdjustmentKey } = await import("@oculus/core/image-adjustments");
  const wanted = adjust === undefined ? "" : imageAdjustmentKey(adjust);
  const had = now === undefined ? "" : imageAdjustmentKey(now.adjust);
  if (wanted === had) return false;
  const recipe = wanted === "" || adjust === undefined ? undefined : JSON.stringify(stored(adjust));
  if (recipe === undefined) {
    await tx.execute(sql`
      DELETE FROM public.image_adjustments
      WHERE organization_id = ${organizationId}::uuid AND file_id = ${fileId}::uuid`);
  } else {
    await tx.execute(sql`
      INSERT INTO public.image_adjustments
        (organization_id, file_id, record_id, recipe, adjusted_by)
      VALUES (${organizationId}::uuid, ${fileId}::uuid, ${recordId}::uuid, ${recipe}::jsonb,
              ${actor}::uuid)
      ON CONFLICT (organization_id, file_id) DO UPDATE
        SET recipe = EXCLUDED.recipe, adjusted_by = EXCLUDED.adjusted_by,
            adjusted_at = clock_timestamp()`);
  }
  await tx.execute(sql`
    INSERT INTO public.image_adjustment_events
      (organization_id, id, record_id, file_id, recipe, actor_id)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${recordId}::uuid, ${fileId}::uuid,
            ${recipe ?? null}::jsonb, ${actor}::uuid)`);
  return true;
}

// ---------------------------------------------------------------------------
// Image rights (T-158b, D-432; migration 0547): a largest public side and a
// watermark for a site or a record (an item, a collection or a digital
// asset). Each change is logged in `image_rights_events`. Nothing here
// decides who may set them: the service does, and checks the settings with
// core's `parseImageRights` first.

/** The writer's grants on 0547's tables (D-067 allow-list, roles.ts). */
export const IMAGE_RIGHTS_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Set by INSERT … ON CONFLICT DO UPDATE, cleared by DELETE.
    image_rights: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // The change log: insert only (0547's guard).
    image_rights_events: Object.freeze(["INSERT"]),
  });

/** What image rights are set for: a site, or a record. */
export type ImageRightsTarget =
  | { readonly kind: "site"; readonly id: SiteId }
  | { readonly kind: "record"; readonly id: RecordId };

/** Stored image rights, with when they were set. */
export interface StoredImageRights {
  readonly rights: ImageRights;
  readonly setAt: string;
}

function targetChecked(organizationId: OrganizationId, target: ImageRightsTarget): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an ID");
  if (target.kind === "site" ? !isSiteId(target.id) : !isRecordId(target.id)) {
    throw new TypeError("not an ID");
  }
}

/** Reads a stored row's settings, checked again; one that no longer reads sets nothing. */
async function rightsOf(largestSide: number | null, watermark: unknown): Promise<ImageRights> {
  // Core's reader, loaded only where rights are read (never at start-up).
  const { parseImageRights } = await import("@oculus/core/image-rights");
  const parsed = parseImageRights({ largestSide, watermark });
  return parsed.ok ? parsed.value : {};
}

/** The image rights set for a site or record, or `undefined` for none. */
export async function readImageRights(
  db: Queryable,
  organizationId: OrganizationId,
  target: ImageRightsTarget,
): Promise<StoredImageRights | undefined> {
  targetChecked(organizationId, target);
  const rows = await db.rows<{ largest_side: number | null; watermark: unknown; set_at: string }>(
    sql`
    SELECT largest_side, watermark,
           to_char(set_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS set_at
    FROM public.image_rights
    WHERE organization_id = ${organizationId}::uuid AND target_kind = ${target.kind}
      AND target_id = ${target.id}::uuid`,
  );
  const row = rows[0];
  if (row === undefined) return undefined;
  return Object.freeze({
    rights: await rightsOf(row.largest_side, row.watermark),
    setAt: row.set_at,
  });
}

/**
 * The image rights that apply to a record's pictures on a site (0547's
 * `image_rights_for`: the record's own, else the record it represents, else
 * its collections up the arrangement, else the site's); `{}` for none.
 */
export async function effectiveImageRights(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
): Promise<ImageRights> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    throw new TypeError("not an ID");
  }
  const rows = await db.rows<{ rights: unknown }>(sql`
    SELECT public.image_rights_for(${organizationId}::uuid, ${siteId}::uuid,
      ${recordId}::uuid) AS rights`);
  const { parseImageRights } = await import("@oculus/core/image-rights");
  const parsed = parseImageRights(rows[0]?.rights ?? {});
  return parsed.ok ? parsed.value : {};
}

/**
 * Sets a site's or record's image rights, or clears them (settings that set
 * nothing), and logs the change; nothing happens (and nothing is logged)
 * when they are already so. Returns whether anything changed. Run in the
 * caller's transaction after its permission check; the settings must
 * already be checked.
 */
export async function writeImageRights(
  tx: Queryable,
  organizationId: OrganizationId,
  target: ImageRightsTarget,
  actor: UserId,
  rights: ImageRights,
): Promise<boolean> {
  targetChecked(organizationId, target);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const now = (await readImageRights(tx, organizationId, target))?.rights ?? {};
  if (JSON.stringify(now) === JSON.stringify(rights)) return false;
  const side = rights.largestSide ?? null;
  const watermark = rights.watermark === undefined ? null : JSON.stringify(rights.watermark);
  if (side === null && watermark === null) {
    await tx.execute(sql`
      DELETE FROM public.image_rights
      WHERE organization_id = ${organizationId}::uuid AND target_kind = ${target.kind}
        AND target_id = ${target.id}::uuid`);
  } else {
    await tx.execute(sql`
      INSERT INTO public.image_rights
        (organization_id, target_kind, target_id, largest_side, watermark, set_by)
      VALUES (${organizationId}::uuid, ${target.kind}, ${target.id}::uuid, ${side}::integer,
              ${watermark}::jsonb, ${actor}::uuid)
      ON CONFLICT (organization_id, target_kind, target_id) DO UPDATE
        SET largest_side = EXCLUDED.largest_side, watermark = EXCLUDED.watermark,
            set_by = EXCLUDED.set_by, set_at = clock_timestamp()`);
  }
  await tx.execute(sql`
    INSERT INTO public.image_rights_events
      (organization_id, id, target_kind, target_id, largest_side, watermark, actor_id)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${target.kind}, ${target.id}::uuid,
            ${side}::integer, ${watermark}::jsonb, ${actor}::uuid)`);
  return true;
}
