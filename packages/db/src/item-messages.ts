/**
 * Messages from the public about an item in storage (T-196a, D-474's T-196
 * bullets; migration 0570): what a visitor sent about one record on one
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
import type {
  ItemMessage,
  ItemMessageJunk,
  ItemMessageKind,
  ItemMessageState,
} from "@oculus/core/item-messages";
import type { Queryable } from "./client.js";
import { joinSql, sql } from "./sql.js";

/** The writer's grants on 0570's table, kept in roles.ts so start-up never loads this file. */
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
  /** The language of the page it was written on (S-3360); null before that was kept. */
  readonly language: string | null;
  /** When its sender proved their address (S-3360). */
  readonly confirmedAt: string | null;
  /** Why it is in Junk (S-3360); null when it isn't. */
  readonly junk: ItemMessageJunk | null;
  /** When it was put in Junk, or taken out. */
  readonly junkAt: string | null;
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
  language: string | null;
  confirmed_at: string | null;
  junk: ItemMessageJunk | null;
  junk_at: string | null;
}

const COLUMNS = sql`m.id::text AS id, m.site_id::text AS site_id, m.record_id::text AS record_id,
  r.title AS record_title, m.kind, m.urgent, m.sender_name, m.sender_email, m.sender_phone,
  m.message, m.how_known,
  to_char(m.received_at AT TIME ZONE 'UTC', ${US}) AS received_at,
  m.state, m.state_changed_by::text AS state_changed_by,
  to_char(m.state_changed_at AT TIME ZONE 'UTC', ${US}) AS state_changed_at,
  m.note, m.note_by::text AS note_by,
  to_char(m.note_at AT TIME ZONE 'UTC', ${US}) AS note_at,
  m.language, to_char(m.confirmed_at AT TIME ZONE 'UTC', ${US}) AS confirmed_at,
  m.junk, to_char(m.junk_at AT TIME ZONE 'UTC', ${US}) AS junk_at`;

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
    language: row.language,
    confirmedAt: row.confirmed_at,
    junk: row.junk,
    junkAt: row.junk_at,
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
    /** Chosen beforehand when a file comes with it (T-196c2): its copy's log names the message. */
    readonly id?: string;
    /** The page's language, the words' hash and why it goes to Junk (S-3360). */
    readonly language?: string;
    readonly wordsHash?: string;
    readonly junk?: ItemMessageJunk;
  },
): Promise<{ readonly id: string; readonly receivedAt: string }> {
  org(organizationId);
  if (!isSiteId(input.siteId) || !isRecordId(input.recordId)) throw new TypeError("not an ID");
  if (input.id !== undefined && !isRecordId(input.id)) throw new TypeError("not an ID");
  const id = input.id ?? randomUUID();
  const m = input.message;
  const [row] = await tx.rows<{ received_at: string }>(sql`
    INSERT INTO public.item_messages (organization_id, id, site_id, record_id, kind, urgent,
      sender_name, sender_email, sender_phone, message, how_known, language, words_hash,
      junk, junk_at)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${input.siteId}::uuid, ${input.recordId}::uuid,
      ${m.kind}, ${input.urgent}, ${m.name}, ${m.email}, ${m.phone}, ${m.message}, ${m.howKnown},
      ${input.language ?? null}, ${input.wordsHash ?? null}, ${input.junk ?? null}::text,
      CASE WHEN ${input.junk ?? null}::text IS NOT NULL THEN clock_timestamp() END)
    RETURNING to_char(received_at AT TIME ZONE 'UTC', ${US}) AS received_at`);
  return Object.freeze({ id, receivedAt: row?.received_at ?? "" });
}

/**
 * The sites' messages (one, or every one a person reads): urgent first, then
 * newest; by state, kind or record if asked, or by a word in the sender's
 * name, the item's title or the message. Junk is a list of its own.
 */
export async function listItemMessages(
  db: Queryable,
  organizationId: OrganizationId,
  siteIds: SiteId | readonly SiteId[],
  options: {
    readonly junk?: boolean;
    readonly find?: string;
    readonly state?: ItemMessageState;
    readonly kind?: ItemMessageKind;
    readonly recordId?: RecordId;
    readonly before?: ItemMessageCursor;
    readonly limit: number;
  },
): Promise<readonly StoredItemMessage[]> {
  org(organizationId);
  const sites = typeof siteIds === "string" ? [siteIds] : siteIds;
  if (!sites.every(isSiteId)) throw new TypeError("not an ID");
  if (sites.length === 0) return [];
  const like =
    options.find === undefined || options.find === ""
      ? undefined
      : `%${options.find.replace(/[\\%_]/g, "\\$&")}%`;
  if (options.recordId !== undefined && !isRecordId(options.recordId)) return [];
  const b = options.before;
  if (b !== undefined && !isRecordId(b.id)) throw new TypeError("not an ID");
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS} ${FROM}
    WHERE m.organization_id = ${organizationId}::uuid AND m.site_id = ANY(${[...sites]}::uuid[])
      AND (m.junk IS NOT NULL) = ${options.junk === true}
      ${
        like === undefined
          ? sql``
          : sql`AND (m.sender_name ILIKE ${like} OR r.title ILIKE ${like} OR m.message ILIKE ${like})`
      }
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
      AND junk IS NULL
      AND (${siteIds === "all"}::boolean OR site_id = ANY(${siteIds === "all" ? [] : [...siteIds]}::uuid[]))`);
  return { all: Number(row?.total ?? 0), unread: Number(row?.unread ?? 0) };
}

// ---------------------------------------------------------------------------
// Junk, the code a sender proves their address with, and replies (S-3360)

/** Whether staff's last word on this address, on the site, was Junk. */
export async function senderInJunk(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  email: string,
): Promise<boolean> {
  org(organizationId);
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  const [row] = await db.rows<{ junk: string | null }>(sql`
    SELECT junk FROM public.item_messages
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND sender_email = ${email} AND junk_by IS NOT NULL
    ORDER BY junk_at DESC LIMIT 1`);
  return row !== undefined && row.junk !== null;
}

/**
 * The same words already sent lately about other items on the site: how
 * many items, and whether staff said one of them isn't junk.
 */
export async function sameWordsElsewhere(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  words: {
    readonly hash: string;
    readonly recordId: RecordId;
    /** Only from this address, when the words are too few to be told apart. */
    readonly email?: string;
    readonly days: number;
  },
): Promise<{ readonly items: number; readonly cleared: boolean }> {
  org(organizationId);
  if (!isSiteId(siteId) || !isRecordId(words.recordId)) throw new TypeError("not an ID");
  const [row] = await db.rows<{ items: string; cleared: boolean | null }>(sql`
    SELECT count(DISTINCT record_id) FILTER (WHERE record_id <> ${words.recordId}::uuid) AS items,
      bool_or(junk IS NULL AND junk_by IS NOT NULL) AS cleared
    FROM public.item_messages
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND words_hash = ${words.hash}
      AND received_at > clock_timestamp() - make_interval(days => ${words.days})
      ${words.email === undefined ? sql`` : sql`AND sender_email = ${words.email}`}`);
  return { items: Number(row?.items ?? 0), cleared: row?.cleared === true };
}

/** Puts the ones nobody has opened, with the same words, in Junk too. */
export async function junkSameWords(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  words: { readonly hash: string; readonly email?: string; readonly days: number },
): Promise<void> {
  org(organizationId);
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  await tx.execute(sql`
    UPDATE public.item_messages SET junk = 'repeated', junk_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND words_hash = ${words.hash} AND state = 'new' AND junk IS NULL AND junk_by IS NULL
      AND received_at > clock_timestamp() - make_interval(days => ${words.days})
      ${words.email === undefined ? sql`` : sql`AND sender_email = ${words.email}`}`);
}

/** Staff put a message in Junk, or take it out. */
export async function setItemMessageJunk(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  id: string,
  junk: boolean,
  by: UserId,
): Promise<void> {
  org(organizationId);
  if (!isSiteId(siteId) || !isRecordId(id) || !isUserId(by)) throw new TypeError("not an ID");
  await tx.execute(sql`
    UPDATE public.item_messages
    SET junk = ${junk ? "staff" : null}::text, junk_by = ${by}::uuid, junk_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${id}::uuid`);
}

/** Keeps a message's code, or a new one in its place; false once it was sent `most` times. */
export async function keepItemMessageCode(
  tx: Queryable,
  organizationId: OrganizationId,
  messageId: string,
  code: { readonly hash: string; readonly minutes: number; readonly most: number },
): Promise<string | undefined> {
  org(organizationId);
  if (!isRecordId(messageId)) return undefined;
  const [row] = await tx.rows<{ expires_at: string }>(sql`
    INSERT INTO public.item_message_codes (organization_id, message_id, code_hash, expires_at)
    VALUES (${organizationId}::uuid, ${messageId}::uuid, ${code.hash},
      clock_timestamp() + make_interval(mins => ${code.minutes}))
    ON CONFLICT (organization_id, message_id) DO UPDATE SET code_hash = EXCLUDED.code_hash,
      expires_at = EXCLUDED.expires_at, tries = 0, sent = item_message_codes.sent + 1
      WHERE item_message_codes.sent < ${code.most}
    RETURNING to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at`);
  return row?.expires_at;
}

/**
 * Tries a code: the try is counted whatever it is. The right one proves the
 * sender's address, and takes the message out of Junk if a link was all that
 * kept it there.
 */
export async function tryItemMessageCode(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  messageId: string,
  hash: string,
  most: number,
): Promise<boolean> {
  org(organizationId);
  if (!isSiteId(siteId) || !isRecordId(messageId)) return false;
  const [tried] = await tx.rows<{ good: boolean }>(sql`
    UPDATE public.item_message_codes c SET tries = c.tries + 1
    FROM public.item_messages m
    WHERE c.organization_id = ${organizationId}::uuid AND c.message_id = ${messageId}::uuid
      AND m.organization_id = c.organization_id AND m.id = c.message_id
      AND m.site_id = ${siteId}::uuid
      AND c.tries < ${most} AND c.expires_at > clock_timestamp()
    RETURNING c.code_hash = ${hash} AS good`);
  if (tried?.good !== true) return false;
  await tx.execute(sql`
    DELETE FROM public.item_message_codes
    WHERE organization_id = ${organizationId}::uuid AND message_id = ${messageId}::uuid`);
  await tx.execute(sql`
    UPDATE public.item_messages SET confirmed_at = clock_timestamp(),
      junk = CASE WHEN junk = 'link' THEN NULL ELSE junk END,
      junk_at = CASE WHEN junk = 'link' THEN NULL ELSE junk_at END
    WHERE organization_id = ${organizationId}::uuid AND id = ${messageId}::uuid`);
  return true;
}

/** Who answers: the name a visitor sees, and the address their answer goes to. */
export async function itemMessageReplier(
  db: Queryable,
  userId: UserId,
): Promise<{ readonly name: string; readonly email: string } | undefined> {
  if (!isUserId(userId)) return undefined;
  const [row] = await db.rows<{ name: string; email: string }>(sql`
    SELECT display_name AS name, email FROM public.users
    WHERE id = ${userId}::uuid AND disabled_at IS NULL`);
  return row === undefined ? undefined : Object.freeze({ name: row.name, email: row.email });
}

/** What staff answered by email. */
export interface StoredItemMessageReply {
  readonly id: string;
  /** Who, by the name they have now. */
  readonly author: string;
  readonly body: string;
  readonly sentAt: string;
}

export async function insertItemMessageReply(
  tx: Queryable,
  organizationId: OrganizationId,
  messageId: string,
  by: UserId,
  body: string,
): Promise<void> {
  org(organizationId);
  if (!isRecordId(messageId) || !isUserId(by)) throw new TypeError("not an ID");
  await tx.execute(sql`
    INSERT INTO public.item_message_replies (organization_id, message_id, author_id, body)
    VALUES (${organizationId}::uuid, ${messageId}::uuid, ${by}::uuid, ${body})`);
}

/** A message's replies, first to last. */
export async function listItemMessageReplies(
  db: Queryable,
  organizationId: OrganizationId,
  messageId: string,
): Promise<readonly StoredItemMessageReply[]> {
  org(organizationId);
  if (!isRecordId(messageId)) return [];
  const rows = await db.rows<{ id: string; author: string; body: string; sent_at: string }>(sql`
    SELECT p.id::text AS id, u.display_name AS author, p.body,
      to_char(p.sent_at AT TIME ZONE 'UTC', ${US}) AS sent_at
    FROM public.item_message_replies p JOIN public.users u ON u.id = p.author_id
    WHERE p.organization_id = ${organizationId}::uuid AND p.message_id = ${messageId}::uuid
    ORDER BY p.sent_at, p.id LIMIT 500`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ id: r.id, author: r.author, body: r.body, sentAt: r.sent_at })),
  );
}

/** How many wait unread on the sites: messages, and those in Junk, with the urgent ones there. */
export async function countItemMessageBoxes(
  db: Queryable,
  organizationId: OrganizationId,
  siteIds: readonly SiteId[],
): Promise<{ readonly unread: number; readonly junk: number; readonly urgentJunk: number }> {
  org(organizationId);
  if (!siteIds.every(isSiteId)) throw new TypeError("not an ID");
  if (siteIds.length === 0) return { unread: 0, junk: 0, urgentJunk: 0 };
  const [row] = await db.rows<{ unread: string; junk: string; urgent: string }>(sql`
    SELECT count(*) FILTER (WHERE junk IS NULL AND state = 'new') AS unread,
      count(*) FILTER (WHERE junk IS NOT NULL) AS junk,
      count(*) FILTER (WHERE junk IS NOT NULL AND urgent) AS urgent
    FROM public.item_messages
    WHERE organization_id = ${organizationId}::uuid AND site_id = ANY(${[...siteIds]}::uuid[])`);
  return {
    unread: Number(row?.unread ?? 0),
    junk: Number(row?.junk ?? 0),
    urgentJunk: Number(row?.urgent ?? 0),
  };
}

/** Who the background job that erases old junk acts as. */
export const ITEM_MESSAGE_JUNK_ACTOR = "system:item-message-junk";

/**
 * Erases what has been in Junk for `days`, everywhere, at most `limit` at a
 * time, each one's file logged as removed in the same statement (as staff's
 * Delete does), so the purge can free the copy. Answers how many.
 */
export async function eraseOldItemMessageJunk(
  db: Queryable,
  days: number,
  limit = 500,
): Promise<number> {
  const [row] = await db.rows<{ n: string }>(sql`
    WITH old AS (
      SELECT organization_id, id FROM public.item_messages
      WHERE junk IS NOT NULL AND junk_at < clock_timestamp() - make_interval(days => ${days})
      ORDER BY junk_at LIMIT ${limit} FOR UPDATE SKIP LOCKED),
    files AS (
      SELECT f.organization_id, f.message_id, f.sha256, f.byte_size
      FROM public.item_message_files f JOIN old
        ON old.organization_id = f.organization_id AND old.id = f.message_id),
    gone AS (
      DELETE FROM public.item_messages m USING old
      WHERE m.organization_id = old.organization_id AND m.id = old.id RETURNING m.id),
    logged AS (
      INSERT INTO public.item_message_file_events (organization_id, id, kind, message_id, sha256,
        byte_size, actor)
      SELECT organization_id, gen_random_uuid(), 'removed', message_id, sha256, byte_size,
        ${ITEM_MESSAGE_JUNK_ACTOR}
      FROM files RETURNING id)
    SELECT (SELECT count(*) FROM gone) + 0 * (SELECT count(*) FROM logged) AS n`);
  return Number(row?.n ?? 0);
}

// ---------------------------------------------------------------------------
// Chosen readers (T-196c5; migration 0575, built as 0483)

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

// ---------------------------------------------------------------------------
// The email to the site's managers (T-196c3; migration 0576, built as 0484)

/** A site's setting: whether its managers are emailed when messages arrive. */
export interface ItemMessageAlertSetting {
  readonly emailManagers: boolean;
  readonly changedBy: UserId | null;
  readonly changedAt: string | null;
}

/** The site's setting (off, never set, when it has no row). */
export async function readItemMessageAlertSetting(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<ItemMessageAlertSetting> {
  org(organizationId);
  if (!isSiteId(siteId)) throw new TypeError("not an ID");
  const [row] = await db.rows<{ email_managers: boolean; changed_by: UserId; changed_at: string }>(
    sql`
    SELECT email_managers, changed_by::text AS changed_by,
      to_char(changed_at AT TIME ZONE 'UTC', ${US}) AS changed_at
    FROM public.item_message_alerts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`,
  );
  return row === undefined
    ? Object.freeze({ emailManagers: false, changedBy: null, changedAt: null })
    : Object.freeze({
        emailManagers: row.email_managers,
        changedBy: row.changed_by,
        changedAt: row.changed_at,
      });
}

/**
 * Sets the site's setting, naming who. Turning it on starts what is
 * emailed now: the messages already there are not.
 */
export async function saveItemMessageAlertSetting(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  emailManagers: boolean,
  by: UserId,
): Promise<ItemMessageAlertSetting> {
  org(organizationId);
  if (!isSiteId(siteId) || !isUserId(by)) throw new TypeError("not an ID");
  await tx.execute(sql`
    INSERT INTO public.item_message_alerts
      (organization_id, site_id, email_managers, changed_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${emailManagers}, ${by}::uuid)
    ON CONFLICT (organization_id, site_id) DO UPDATE SET
      email_managers = EXCLUDED.email_managers,
      changed_by = EXCLUDED.changed_by,
      changed_at = clock_timestamp(),
      notified_through = CASE
        WHEN EXCLUDED.email_managers AND NOT item_message_alerts.email_managers
          THEN greatest(item_message_alerts.notified_through, clock_timestamp())
        ELSE item_message_alerts.notified_through END`);
  return readItemMessageAlertSetting(tx, organizationId, siteId);
}

/** One site's email, due now: what arrived since the last one, never a message's text or sender. */
export interface DueItemMessageAlert {
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
  readonly siteName: string;
  /** The newest message counted: the job moves the site's mark to it. */
  readonly through: string;
  /** The mark it was read at (the job moves it only from this). */
  readonly from: string;
  /** How many of each kind arrived. */
  readonly kinds: Readonly<Partial<Record<ItemMessageKind, number>>>;
  readonly urgent: number;
  /** The items' titles ("" for none), newest first, at most 10. */
  readonly items: readonly string[];
  /** How many items in all. */
  readonly itemCount: number;
  /** The site's managers' addresses: active users with the site manager role there, unscoped. */
  readonly recipients: readonly string[];
}

/**
 * The sites whose managers are due an email: the setting on, messages
 * received after the site's mark, and one of them urgent or no email in
 * the last `everyMs`.
 */
export async function dueItemMessageAlerts(
  db: Queryable,
  options: { readonly everyMs: number; readonly limit?: number },
): Promise<readonly DueItemMessageAlert[]> {
  const every = Math.max(0, Math.floor(options.everyMs));
  const rows = await db.rows<{
    organization_id: OrganizationId;
    site_id: SiteId;
    site_name: string;
    through: string;
    from_mark: string;
    kinds: Record<string, string>;
    urgent: string;
    items: string[];
    item_count: string;
    recipients: string[] | null;
  }>(sql`
    SELECT a.organization_id::text AS organization_id, a.site_id::text AS site_id,
      s.name AS site_name,
      to_char(n.through AT TIME ZONE 'UTC', ${US}) AS through,
      to_char(a.notified_through AT TIME ZONE 'UTC', ${US}) AS from_mark,
      n.kinds, n.urgent, n.items, n.item_count,
      (SELECT array_agg(DISTINCT u.email ORDER BY u.email)
         FROM public.role_assignments g JOIN public.users u ON u.id = g.user_id
         WHERE g.organization_id = a.organization_id AND g.role = 'site_manager'
           AND (g.site_id = a.site_id OR g.site_id IS NULL) AND g.scope_record_id IS NULL
           AND u.disabled_at IS NULL) AS recipients
    FROM public.item_message_alerts a
    JOIN public.sites s ON s.organization_id = a.organization_id AND s.id = a.site_id
    CROSS JOIN LATERAL (
      SELECT max(coalesce(m.confirmed_at, m.received_at)) AS through,
        count(*) FILTER (WHERE m.urgent) AS urgent,
        (SELECT jsonb_object_agg(k.kind, k.n) FROM (
           SELECT m2.kind, count(*) AS n FROM public.item_messages m2
           WHERE m2.organization_id = a.organization_id AND m2.site_id = a.site_id
             AND m2.junk IS NULL
             AND coalesce(m2.confirmed_at, m2.received_at) > a.notified_through
           GROUP BY m2.kind) k) AS kinds,
        (SELECT array_agg(coalesce(t.title, '') ORDER BY t.newest DESC) FROM (
           SELECT r.title, max(coalesce(m3.confirmed_at, m3.received_at)) AS newest FROM public.item_messages m3
           LEFT JOIN public.records r
             ON r.organization_id = m3.organization_id AND r.id = m3.record_id
           WHERE m3.organization_id = a.organization_id AND m3.site_id = a.site_id
             AND m3.junk IS NULL
             AND coalesce(m3.confirmed_at, m3.received_at) > a.notified_through
           GROUP BY m3.record_id, r.title
           ORDER BY newest DESC LIMIT 10) t) AS items,
        (SELECT count(DISTINCT m4.record_id) FROM public.item_messages m4
           WHERE m4.organization_id = a.organization_id AND m4.site_id = a.site_id
             AND m4.junk IS NULL
             AND coalesce(m4.confirmed_at, m4.received_at) > a.notified_through) AS item_count
      FROM public.item_messages m
      WHERE m.organization_id = a.organization_id AND m.site_id = a.site_id
        AND m.junk IS NULL
             AND coalesce(m.confirmed_at, m.received_at) > a.notified_through
    ) n
    WHERE a.email_managers AND n.through IS NOT NULL
      AND (n.urgent > 0 OR a.last_sent_at IS NULL
           OR a.last_sent_at <= clock_timestamp() - make_interval(secs => ${every / 1000}))
    ORDER BY a.organization_id, a.site_id
    LIMIT ${Math.max(1, Math.min(options.limit ?? 100, 1000))}`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        organizationId: r.organization_id,
        siteId: r.site_id,
        siteName: r.site_name,
        through: r.through,
        from: r.from_mark,
        kinds: Object.freeze(
          Object.fromEntries(Object.entries(r.kinds).map(([k, n]) => [k, Number(n)])),
        ),
        urgent: Number(r.urgent),
        items: Object.freeze([...r.items]),
        itemCount: Number(r.item_count),
        recipients: Object.freeze([...(r.recipients ?? [])]),
      }),
    ),
  );
}

/**
 * Moves the site's mark from `from` to `through` and notes the email as
 * sent now, before it is sent; false when another process moved it first
 * (or the setting was turned off), so this one sends nothing.
 */
export async function claimItemMessageAlert(
  tx: Queryable,
  alert: Pick<DueItemMessageAlert, "organizationId" | "siteId" | "from" | "through">,
): Promise<boolean> {
  org(alert.organizationId);
  if (!isSiteId(alert.siteId)) throw new TypeError("not an ID");
  const rows = await tx.rows<{ site_id: string }>(sql`
    UPDATE public.item_message_alerts
    SET notified_through = greatest(notified_through, ${alert.through}::timestamptz),
      last_sent_at = greatest(coalesce(last_sent_at, '-infinity'), clock_timestamp())
    WHERE organization_id = ${alert.organizationId}::uuid AND site_id = ${alert.siteId}::uuid
      AND email_managers AND notified_through = ${alert.from}::timestamptz
    RETURNING site_id::text AS site_id`);
  return rows.length === 1;
}

// ---------------------------------------------------------------------------
// The tagger beside a message (T-196c4)

/**
 * Whether the site's message is about the digital asset or the record the
 * asset represents: a tag on that asset's file may name the message.
 */
export async function itemMessageCoversAsset(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  messageId: string,
  assetId: string,
): Promise<boolean> {
  org(organizationId);
  if (!isSiteId(siteId) || !isRecordId(messageId) || !isRecordId(assetId)) return false;
  const rows = await db.rows<{ ok: boolean }>(sql`
    SELECT true AS ok FROM public.item_messages m
    JOIN public.records a ON a.organization_id = m.organization_id AND a.id = ${assetId}::uuid
    WHERE m.organization_id = ${organizationId}::uuid AND m.site_id = ${siteId}::uuid
      AND m.id = ${messageId}::uuid
      AND (m.record_id = a.id OR m.record_id = a.represents_id)`);
  return rows.length === 1;
}
