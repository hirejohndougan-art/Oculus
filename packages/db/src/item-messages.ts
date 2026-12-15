/**
 * Messages from the public about an item in storage (T-196a, D-474's T-196
 * bullets; migration 0482): what a visitor sent about one record on one
 * site (their contact details staff-only), and staff's state and note.
 * Nothing here decides who may do what: the service does, after core's
 * checks (`@oculus/core/item-messages`). Loaded with `@oculus/db/on-demand`,
 * never at start-up.
 */
import { randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  isUserId,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { ItemMessage, ItemMessageKind, ItemMessageState } from "@oculus/core/item-messages";
import type { Queryable } from "./client.js";
import { joinSql, sql } from "./sql.js";

/** The writer's grants on 0482's table, kept in roles.ts so start-up never loads this file. */
export { ITEM_MESSAGE_TABLE_PRIVILEGES } from "./roles.js";

/** Times to the microsecond, in UTC, so a list goes on exactly where it stopped. */
const US = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';

export interface StoredItemMessage {
  readonly id: string;
  readonly siteId: SiteId;
  readonly recordId: RecordId;
  /** The record's title now ("" when it has none). */
  readonly recordTitle: string;
  readonly kind: ItemMessageKind;
  readonly urgent: boolean;
  readonly senderName: string;
  /** STAFF ONLY. */
  readonly senderEmail: string;
  /** STAFF ONLY. */
  readonly senderPhone: string | null;
  readonly message: string;
  readonly howKnown: string | null;
  readonly receivedAt: string;
  readonly state: ItemMessageState;
  readonly stateChangedBy: UserId | null;
  readonly stateChangedAt: string | null;
  readonly note: string | null;
  readonly noteBy: UserId | null;
  readonly noteAt: string | null;
}

/** Where a list goes on from: the last message listed. */
export interface ItemMessageCursor {
  readonly urgent: boolean;
  readonly receivedAt: string;
  readonly id: string;
}

function org(organizationId: OrganizationId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an ID");
}

interface Row {
  id: string;
  site_id: SiteId;
  record_id: RecordId;
  record_title: string | null;
  kind: ItemMessageKind;
  urgent: boolean;
  sender_name: string;
  sender_email: string;
  sender_phone: string | null;
  message: string;
  how_known: string | null;
  received_at: string;
  state: ItemMessageState;
  state_changed_by: UserId | null;
  state_changed_at: string | null;
  note: string | null;
  note_by: UserId | null;
  note_at: string | null;
}

const COLUMNS = sql`m.id::text AS id, m.site_id::text AS site_id, m.record_id::text AS record_id,
  r.title AS record_title, m.kind, m.urgent, m.sender_name, m.sender_email, m.sender_phone,
  m.message, m.how_known,
  to_char(m.received_at AT TIME ZONE 'UTC', ${US}) AS received_at,
  m.state, m.state_changed_by::text AS state_changed_by,
  to_char(m.state_changed_at AT TIME ZONE 'UTC', ${US}) AS state_changed_at,
  m.note, m.note_by::text AS note_by,
  to_char(m.note_at AT TIME ZONE 'UTC', ${US}) AS note_at`;

const FROM = sql`FROM public.item_messages m
  LEFT JOIN public.records r ON r.organization_id = m.organization_id AND r.id = m.record_id`;

function stored(row: Row): StoredItemMessage {
  return Object.freeze({
    id: row.id,
    siteId: row.site_id,
    recordId: row.record_id,
    recordTitle: row.record_title ?? "",
    kind: row.kind,
    urgent: row.urgent,
    senderName: row.sender_name,
    senderEmail: row.sender_email,
    senderPhone: row.sender_phone,
    message: row.message,
    howKnown: row.how_known,
    receivedAt: row.received_at,
    state: row.state,
    stateChangedBy: row.state_changed_by,
    stateChangedAt: row.state_changed_at,
    note: row.note,
    noteBy: row.note_by,
    noteAt: row.note_at,
  });
}

/** Serializes a site's incoming messages (for the daily count). */
export async function lockSiteItemMessages(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<void> {
  org(organizationId);
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  await tx.rows(sql`SELECT pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(${`item-messages:${organizationId}:${siteId}`}, 0))`);
}

/** How many messages the site has taken since `since`. */
export async function countRecentItemMessages(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  since: Date,
): Promise<number> {
  org(organizationId);
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  const [row] = await db.rows<{ n: string }>(sql`
    SELECT count(*) AS n FROM public.item_messages
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND received_at >= ${since.toISOString()}::timestamptz`);
  return Number(row?.n ?? 0);
}

/** A record's title, for the message form ("" when it has none). */
export async function itemMessageRecordTitle(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<string> {
  org(organizationId);
  if (!isRecordId(recordId)) return "";
  const [row] = await db.rows<{ title: string | null }>(sql`
    SELECT title FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND id = ${recordId}::uuid`);
  return row?.title ?? "";
}

/** Stores a message core has checked. */
export async function insertItemMessage(
  tx: Queryable,
  organizationId: OrganizationId,
  input: {
    readonly siteId: SiteId;
    readonly recordId: RecordId;
    readonly message: ItemMessage;
    readonly urgent: boolean;
  },
): Promise<{ readonly id: string; readonly receivedAt: string }> {
  org(organizationId);
  if (!isSiteId(input.siteId) || !isRecordId(input.recordId)) throw new TypeError("not an ID");
  const id = randomUUID();
  const m = input.message;
  const [row] = await tx.rows<{ received_at: string }>(sql`
    INSERT INTO public.item_messages (organization_id, id, site_id, record_id, kind, urgent,
      sender_name, sender_email, sender_phone, message, how_known)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${input.siteId}::uuid, ${input.recordId}::uuid,
      ${m.kind}, ${input.urgent}, ${m.name}, ${m.email}, ${m.phone}, ${m.message}, ${m.howKnown})
    RETURNING to_char(received_at AT TIME ZONE 'UTC', ${US}) AS received_at`);
  return Object.freeze({ id, receivedAt: row?.received_at ?? "" });
}

/** A site's messages: urgent first, then newest; by state, kind or record if asked. */
export async function listItemMessages(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  options: {
    readonly state?: ItemMessageState;
    readonly kind?: ItemMessageKind;
    readonly recordId?: RecordId;
    readonly before?: ItemMessageCursor;
    readonly limit: number;
  },
): Promise<readonly StoredItemMessage[]> {
  org(organizationId);
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  if (options.recordId !== undefined && !isRecordId(options.recordId)) return [];
  const b = options.before;
  if (b !== undefined && !isRecordId(b.id)) throw new TypeError("not an ID");
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} ${FROM}
    WHERE m.organization_id = ${organizationId}::uuid AND m.site_id = ${siteId}::uuid
      ${options.state === undefined ? sql`` : sql`AND m.state = ${options.state}`}
      ${options.kind === undefined ? sql`` : sql`AND m.kind = ${options.kind}`}
      ${options.recordId === undefined ? sql`` : sql`AND m.record_id = ${options.recordId}::uuid`}
      ${
        b === undefined
          ? sql``
          : sql`AND (
              (m.urgent < ${b.urgent})
              OR (m.urgent = ${b.urgent} AND m.received_at < ${b.receivedAt}::timestamptz)
              OR (m.urgent = ${b.urgent} AND m.received_at = ${b.receivedAt}::timestamptz
                  AND m.id > ${b.id}::uuid))`
      }
    ORDER BY m.urgent DESC, m.received_at DESC, m.id
    LIMIT ${Math.max(1, Math.min(options.limit, 501))}`);
  return Object.freeze(rows.map(stored));
}

/** One of a site's messages, optionally under its row lock. */
export async function readItemMessage(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredItemMessage | undefined> {
  org(organizationId);
  if (!isSiteId(siteId) || !isRecordId(id)) return undefined;
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS} ${FROM}
    WHERE m.organization_id = ${organizationId}::uuid AND m.site_id = ${siteId}::uuid
      AND m.id = ${id}::uuid
    ${options.lock === true ? sql`FOR UPDATE OF m` : sql``}`);
  return row === undefined ? undefined : stored(row);
}

/** Sets a message's state and/or note, naming who; returns it as it now is. */
export async function updateItemMessage(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  change: { readonly state?: ItemMessageState; readonly note?: string | null },
  by: UserId,
): Promise<StoredItemMessage | undefined> {
  org(organizationId);
  if (!isSiteId(siteId) || !isRecordId(id) || !isUserId(by)) throw new TypeError("not an ID");
  const sets = [
    ...(change.state === undefined
      ? []
      : [
          sql`state = ${change.state}, state_changed_by = ${by}::uuid,
            state_changed_at = clock_timestamp()`,
        ]),
    ...(change.note === undefined
      ? []
      : change.note === null
        ? [sql`note = NULL, note_by = NULL, note_at = NULL`]
        : [sql`note = ${change.note}, note_by = ${by}::uuid, note_at = clock_timestamp()`]),
  ];
  if (sets.length > 0) {
    await tx.execute(sql`
      UPDATE public.item_messages SET ${joinSql(sets, sql`, `)}
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND id = ${id}::uuid`);
  }
  return readItemMessage(tx, organizationId, siteId, id);
}

/** Deletes one of a site's messages; false when there was none. */
export async function deleteItemMessage(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
): Promise<boolean> {
  org(organizationId);
  if (!isSiteId(siteId) || !isRecordId(id)) return false;
  const rows = await tx.rows<{ id: string }>(sql`
    DELETE FROM public.item_messages
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${id}::uuid
    RETURNING id::text AS id`);
  return rows.length === 1;
}

/** How many messages a record has, on the given sites (`"all"`: every site): all, and those still new. */
export async function countItemMessagesOfRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  siteIds: "all" | readonly string[],
): Promise<{ readonly all: number; readonly unread: number }> {
  org(organizationId);
  if (!isRecordId(recordId) || siteIds.length === 0) return { all: 0, unread: 0 };
  if (siteIds !== "all" && !siteIds.every(isSiteId)) throw new TypeError("not an ID");
  const [row] = await db.rows<{ total: string; unread: string }>(sql`
    SELECT count(*) AS total, count(*) FILTER (WHERE state = 'new') AS unread
    FROM public.item_messages
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
      AND (${siteIds === "all"}::boolean OR site_id = ANY(${siteIds === "all" ? [] : [...siteIds]}::uuid[]))`);
  return { all: Number(row?.total ?? 0), unread: Number(row?.unread ?? 0) };
}

// ---------------------------------------------------------------------------
// Chosen readers (T-196c5; migration 0483)

/** A person chosen to read a site's messages, or one who may be. */
export interface ItemMessagePerson {
  readonly userId: UserId;
  readonly displayName: string;
  /** STAFF ONLY: shown to the site's managers. */
  readonly email: string;
}

/** The people chosen to read a site's messages, by name. */
export async function listItemMessageReaders(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly (ItemMessagePerson & { readonly addedAt: string })[]> {
  org(organizationId);
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  const rows = await db.rows<{
    user_id: UserId;
    display_name: string;
    email: string;
    added_at: string;
  }>(sql`
    SELECT r.user_id::text AS user_id, u.display_name, u.email,
      to_char(r.added_at AT TIME ZONE 'UTC', ${US}) AS added_at
    FROM public.item_message_readers r JOIN public.users u ON u.id = r.user_id
    WHERE r.organization_id = ${organizationId}::uuid AND r.site_id = ${siteId}::uuid
    ORDER BY lower(u.display_name), r.user_id
    LIMIT 500`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        userId: r.user_id,
        displayName: r.display_name,
        email: r.email,
        addedAt: r.added_at,
      }),
    ),
  );
}

/**
 * The organization's members who hold a role on the site (granted there or
 * on every site): the people who may be chosen, by name.
 */
export async function itemMessageReaderCandidates(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly ItemMessagePerson[]> {
  org(organizationId);
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  const rows = await db.rows<{ user_id: UserId; display_name: string; email: string }>(sql`
    SELECT DISTINCT u.id::text AS user_id, u.display_name, u.email, lower(u.display_name) AS k
    FROM public.role_assignments a JOIN public.users u ON u.id = a.user_id
    WHERE a.organization_id = ${organizationId}::uuid
      AND (a.site_id = ${siteId}::uuid OR a.site_id IS NULL)
    ORDER BY k, user_id
    LIMIT 500`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({ userId: r.user_id, displayName: r.display_name, email: r.email }),
    ),
  );
}

/** Chooses a reader; false when they were chosen already. */
export async function addItemMessageReader(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  userId: UserId,
  by: UserId,
): Promise<boolean> {
  org(organizationId);
  if (!isSiteId(siteId) || !isUserId(userId) || !isUserId(by)) throw new TypeError("not an ID");
  const rows = await tx.rows<{ user_id: string }>(sql`
    INSERT INTO public.item_message_readers (organization_id, site_id, user_id, added_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${userId}::uuid, ${by}::uuid)
    ON CONFLICT DO NOTHING
    RETURNING user_id::text AS user_id`);
  return rows.length === 1;
}

/** Removes a chosen reader; false when they weren't one. */
export async function removeItemMessageReader(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  userId: UserId,
): Promise<boolean> {
  org(organizationId);
  if (!isSiteId(siteId) || !isUserId(userId)) return false;
  const rows = await tx.rows<{ user_id: string }>(sql`
    DELETE FROM public.item_message_readers
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND user_id = ${userId}::uuid
    RETURNING user_id::text AS user_id`);
  return rows.length === 1;
}

/** The sites whose messages the person was chosen to read. */
export async function itemMessageReaderSites(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
): Promise<readonly SiteId[]> {
  org(organizationId);
  if (!isUserId(userId)) return [];
  const rows = await db.rows<{ site_id: SiteId }>(sql`
    SELECT site_id::text AS site_id FROM public.item_message_readers
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid
    ORDER BY site_id`);
  return Object.freeze(rows.map((r) => r.site_id));
}
