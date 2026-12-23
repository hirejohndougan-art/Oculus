/**
 * Community records in storage (T-174, D-661; migration 0665): other
 * people's descriptions beside a record's own, their invitations, and the
 * log of every change with the description as it was left. Nothing here
 * decides who may change what: the service does, after core's checks
 * (`@oculus/core/community-records`); the database holds that only words in
 * review are published. Loaded through `@oculus/db/on-demand`, never at
 * start-up. STAFF ONLY: the public reads through `readPublicCommunityRecords`
 * (public-contents.ts).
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
  CommunityRecordInput,
  CommunityRecordState,
  CommunityVoice,
} from "@oculus/core/community-records";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The writer's grants on 0665's tables, kept in roles.ts so start-up never loads this file. */
export { COMMUNITY_RECORD_TABLE_PRIVILEGES } from "./roles.js";

/** The constraint 0665 raises for a protocol of another site than the record's. */
export const COMMUNITY_PROTOCOL_OTHER_SITE = "community_records_protocol_site";
/** At most this many changes of one record's community records read back at once. */
export const MAX_COMMUNITY_HISTORY = 100;
/** At most this many waiting for review listed for a site at once. */
export const MAX_COMMUNITY_WAITING = 200;

export interface StoredCommunityRecord extends CommunityRecordInput {
  readonly id: string;
  readonly recordId: RecordId;
  readonly state: CommunityRecordState;
  readonly version: number;
  readonly protocol: {
    readonly id: string;
    readonly name: string;
    readonly access: "open" | "group" | "strict";
  } | null;
  /** Whether it was sent through an invitation. */
  readonly invited: boolean;
  /** Whether the public may read it now, where its record is public. */
  readonly shown: boolean;
  readonly madeAt: string;
  readonly changedAt: string;
  readonly publishedAt: string | null;
}

export interface StoredCommunityInvitation {
  readonly id: string;
  readonly recordId: RecordId;
  readonly siteId: SiteId;
  readonly voice: CommunityVoice;
  readonly invited: string;
  readonly message: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly usedAt: string | null;
  readonly revokedAt: string | null;
  readonly expired: boolean;
}

export type CommunityEventAction =
  | "made"
  | "received"
  | "changed"
  | "submitted"
  | "published"
  | "returned"
  | "withdrawn"
  | "protocol_set"
  | "protocol_cleared"
  | "removed"
  | "restored"
  | "invited"
  | "invitation_withdrawn";

export interface StoredCommunityEvent {
  readonly id: string;
  readonly at: string;
  /** Null when the invited community sent it. */
  readonly actor: string | null;
  readonly subjectId: string;
  readonly action: CommunityEventAction;
  readonly credit: string;
  readonly note: string;
}

/** One waiting for review on a site, with its record's title. */
export interface WaitingCommunityRecord {
  readonly id: string;
  readonly recordId: RecordId;
  readonly recordTitle: string;
  readonly credit: string;
  readonly title: string;
  readonly invited: boolean;
  readonly changedAt: string;
}

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

function ids(organizationId: OrganizationId, id: string): void {
  if (!isOrganizationId(organizationId) || !isRecordId(id)) throw new TypeError("not an ID");
}

const lines = (names: string): readonly string[] =>
  Object.freeze(names === "" ? [] : names.split("\n"));

interface Row {
  id: string;
  record_id: RecordId;
  voice: CommunityVoice;
  credit: string;
  author: string;
  title: string;
  description: string;
  dates: string;
  names: string;
  language: string | null;
  contact_email: string | null;
  staff_note: string;
  state: CommunityRecordState;
  version: number;
  protocol_id: string | null;
  protocol_name: string | null;
  protocol_access: "open" | "group" | "strict" | null;
  invited: boolean;
  shown: boolean;
  made_at: string;
  changed_at: string;
  published_at: string | null;
}

const COLUMNS = sql`
  c.id::text AS id, c.record_id::text AS record_id, c.voice, c.credit, c.author, c.title,
  c.description, c.dates, c.names, c.language, c.contact_email, c.staff_note, c.state,
  c.version, c.protocol_id::text AS protocol_id, p.name AS protocol_name,
  p.access AS protocol_access, c.invitation_id IS NOT NULL AS invited,
  public.community_record_shown(c) AS shown,
  to_char(c.made_at AT TIME ZONE 'UTC', ${ISO}) AS made_at,
  to_char(c.changed_at AT TIME ZONE 'UTC', ${ISO}) AS changed_at,
  to_char(c.published_at AT TIME ZONE 'UTC', ${ISO}) AS published_at`;

function fromRow(r: Row): StoredCommunityRecord {
  return Object.freeze({
    id: r.id,
    recordId: r.record_id,
    voice: r.voice,
    credit: r.credit,
    author: r.author,
    title: r.title,
    description: r.description,
    dates: r.dates,
    names: lines(r.names),
    language: r.language,
    contactEmail: r.contact_email,
    staffNote: r.staff_note,
    state: r.state,
    version: r.version,
    protocol:
      r.protocol_id === null || r.protocol_name === null || r.protocol_access === null
        ? null
        : Object.freeze({ id: r.protocol_id, name: r.protocol_name, access: r.protocol_access }),
    invited: r.invited,
    shown: r.shown,
    madeAt: r.made_at,
    changedAt: r.changed_at,
    publishedAt: r.published_at,
  });
}

/** A record's community records, in the order they were made. */
export async function listCommunityRecords(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly StoredCommunityRecord[]> {
  ids(organizationId, recordId);
  const rows = await db.rows<Row>(sql`
    SELECT ${COLUMNS}
    FROM public.community_records c
    LEFT JOIN public.cultural_protocols p
      ON p.organization_id = c.organization_id AND p.id = c.protocol_id
    WHERE c.organization_id = ${organizationId}::uuid AND c.record_id = ${recordId}::uuid
    ORDER BY c.made_at, c.id`);
  return Object.freeze(rows.map(fromRow));
}

/** One of a record's community records, or undefined. */
export async function readCommunityRecord(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  id: string,
): Promise<StoredCommunityRecord | undefined> {
  ids(organizationId, recordId);
  if (!isRecordId(id)) return undefined;
  const [row] = await db.rows<Row>(sql`
    SELECT ${COLUMNS}
    FROM public.community_records c
    LEFT JOIN public.cultural_protocols p
      ON p.organization_id = c.organization_id AND p.id = c.protocol_id
    WHERE c.organization_id = ${organizationId}::uuid AND c.record_id = ${recordId}::uuid
      AND c.id = ${id}::uuid`);
  return row === undefined ? undefined : fromRow(row);
}

/** Logs a change, with the description as it is now (never its contact address). */
async function log(
  tx: Queryable,
  organizationId: OrganizationId,
  entry: {
    readonly recordId: RecordId;
    readonly subjectId: string;
    readonly action: CommunityEventAction;
    readonly credit: string;
    readonly note?: string;
    readonly actor: UserId | null;
  },
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.community_record_events
      (organization_id, id, record_id, subject_id, action, credit, note, snapshot, actor_id)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${entry.recordId}::uuid,
            ${entry.subjectId}::uuid, ${entry.action}, ${entry.credit}, ${entry.note ?? ""},
            (SELECT to_jsonb(c) - 'words' - 'contact_email' - 'organization_id'
             FROM public.community_records c
             WHERE c.organization_id = ${organizationId}::uuid
               AND c.id = ${entry.subjectId}::uuid),
            ${entry.actor}::uuid)`);
}

/**
 * Adds a community record (already checked by core) and logs it: by staff
 * (`draft`), by an invited community (`review`, `actor` null), or put back
 * with its record (`restored`).
 */
export async function insertCommunityRecord(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  words: CommunityRecordInput,
  options: {
    readonly state: "draft" | "review";
    readonly actor: UserId | null;
    readonly invitationId?: string;
    readonly action?: "made" | "received" | "restored";
    /** Its own ID when it is put back. */
    readonly id?: string;
    readonly protocolId?: string | null;
  },
): Promise<string> {
  ids(organizationId, recordId);
  const id = options.id ?? randomUUID();
  await tx.execute(sql`
    INSERT INTO public.community_records
      (organization_id, id, record_id, voice, credit, author, title, description, dates, names,
       language, contact_email, staff_note, state, invitation_id, protocol_id, made_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${recordId}::uuid, ${words.voice},
            ${words.credit}, ${words.author}, ${words.title}, ${words.description},
            ${words.dates}, ${words.names.join("\n")}, ${words.language}, ${words.contactEmail},
            ${words.staffNote}, ${options.state}, ${options.invitationId ?? null}::uuid,
            ${options.protocolId ?? null}::uuid, ${options.actor}::uuid)`);
  await log(tx, organizationId, {
    recordId,
    subjectId: id,
    action: options.action ?? "made",
    credit: words.credit,
    actor: options.actor,
  });
  return id;
}

/** Writes new words, leaving it in `state` (published words go back to review), and logs it. */
export async function writeCommunityWords(
  tx: Queryable,
  organizationId: OrganizationId,
  before: StoredCommunityRecord,
  words: CommunityRecordInput,
  state: CommunityRecordState,
  actor: UserId,
): Promise<void> {
  ids(organizationId, before.recordId);
  await tx.execute(sql`
    UPDATE public.community_records
    SET voice = ${words.voice}, credit = ${words.credit}, author = ${words.author},
        title = ${words.title}, description = ${words.description}, dates = ${words.dates},
        names = ${words.names.join("\n")}, language = ${words.language},
        contact_email = ${words.contactEmail}, staff_note = ${words.staffNote},
        state = ${state}, version = version + 1, changed_at = clock_timestamp(),
        published_at = CASE WHEN ${state}::text = 'published' THEN published_at END,
        published_by = CASE WHEN ${state}::text = 'published' THEN published_by END
    WHERE organization_id = ${organizationId}::uuid AND id = ${before.id}::uuid`);
  await log(tx, organizationId, {
    recordId: before.recordId,
    subjectId: before.id,
    action: "changed",
    credit: words.credit,
    actor,
  });
}

/** Moves it to `state`, with who and why, and logs it. */
export async function writeCommunityState(
  tx: Queryable,
  organizationId: OrganizationId,
  before: StoredCommunityRecord,
  state: CommunityRecordState,
  action: "submitted" | "published" | "returned" | "withdrawn",
  note: string,
  actor: UserId,
): Promise<void> {
  ids(organizationId, before.recordId);
  const published = state === "published";
  await tx.execute(sql`
    UPDATE public.community_records
    SET state = ${state}, version = version + 1, changed_at = clock_timestamp(),
        published_at = CASE WHEN ${published}::boolean THEN clock_timestamp() END,
        published_by = CASE WHEN ${published}::boolean THEN ${actor}::uuid END
    WHERE organization_id = ${organizationId}::uuid AND id = ${before.id}::uuid`);
  await log(tx, organizationId, {
    recordId: before.recordId,
    subjectId: before.id,
    action,
    credit: before.credit,
    note,
    actor,
  });
}

/**
 * Puts it under a protocol of its record's home site (another's is refused
 * with `COMMUNITY_PROTOCOL_OTHER_SITE`), or takes it off (`null`), and logs
 * it.
 */
export async function writeCommunityProtocol(
  tx: Queryable,
  organizationId: OrganizationId,
  before: StoredCommunityRecord,
  protocolId: string | null,
  actor: UserId,
): Promise<void> {
  ids(organizationId, before.recordId);
  await tx.execute(sql`
    UPDATE public.community_records
    SET protocol_id = ${protocolId}::uuid, version = version + 1, changed_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${before.id}::uuid`);
  await log(tx, organizationId, {
    recordId: before.recordId,
    subjectId: before.id,
    action: protocolId === null ? "protocol_cleared" : "protocol_set",
    credit: before.credit,
    actor,
  });
}

/** Removes it for good; the log keeps that it was, and its words as last changed. */
export async function deleteCommunityRecord(
  tx: Queryable,
  organizationId: OrganizationId,
  before: StoredCommunityRecord,
  actor: UserId,
): Promise<void> {
  ids(organizationId, before.recordId);
  await tx.execute(sql`
    DELETE FROM public.community_records
    WHERE organization_id = ${organizationId}::uuid AND id = ${before.id}::uuid`);
  await log(tx, organizationId, {
    recordId: before.recordId,
    subjectId: before.id,
    action: "removed",
    credit: before.credit,
    actor,
  });
}

/** The changes of a record's community records and invitations, newest first. */
export async function readCommunityHistory(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly StoredCommunityEvent[]> {
  ids(organizationId, recordId);
  const rows = await db.rows<{
    id: string;
    at: string;
    actor: string | null;
    subject_id: string;
    action: CommunityEventAction;
    credit: string;
    note: string;
  }>(sql`
    SELECT id::text AS id, to_char(occurred_at AT TIME ZONE 'UTC', ${ISO}) AS at,
           actor_id::text AS actor, subject_id::text AS subject_id, action, credit, note
    FROM public.community_record_events
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    ORDER BY occurred_at DESC, id DESC
    LIMIT ${MAX_COMMUNITY_HISTORY}`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        at: r.at,
        actor: r.actor,
        subjectId: r.subject_id,
        action: r.action,
        credit: r.credit,
        note: r.note,
      }),
    ),
  );
}

/** A site's community records waiting for review, oldest first. */
export async function listWaitingCommunityRecords(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<readonly WaitingCommunityRecord[]> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) throw new TypeError("not an ID");
  const rows = await db.rows<{
    id: string;
    record_id: RecordId;
    record_title: string;
    credit: string;
    title: string;
    invited: boolean;
    changed_at: string;
  }>(sql`
    SELECT c.id::text AS id, c.record_id::text AS record_id, r.title AS record_title, c.credit,
           c.title, c.invitation_id IS NOT NULL AS invited,
           to_char(c.changed_at AT TIME ZONE 'UTC', ${ISO}) AS changed_at
    FROM public.community_records c
    JOIN public.records r ON r.organization_id = c.organization_id AND r.id = c.record_id
    WHERE c.organization_id = ${organizationId}::uuid AND c.state = 'review'
      AND r.site_id = ${siteId}::uuid
    ORDER BY c.changed_at, c.id
    LIMIT ${MAX_COMMUNITY_WAITING}`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        recordId: r.record_id,
        recordTitle: r.record_title,
        credit: r.credit,
        title: r.title,
        invited: r.invited,
        changedAt: r.changed_at,
      }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Invitations

interface InvitationRow {
  id: string;
  record_id: RecordId;
  site_id: SiteId;
  voice: CommunityVoice;
  invited: string;
  message: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
  expired: boolean;
}

const INVITATION = sql`
  i.id::text AS id, i.record_id::text AS record_id, i.site_id::text AS site_id, i.voice,
  i.invited, i.message,
  to_char(i.created_at AT TIME ZONE 'UTC', ${ISO}) AS created_at,
  to_char(i.expires_at AT TIME ZONE 'UTC', ${ISO}) AS expires_at,
  to_char(i.used_at AT TIME ZONE 'UTC', ${ISO}) AS used_at,
  to_char(i.revoked_at AT TIME ZONE 'UTC', ${ISO}) AS revoked_at,
  i.expires_at <= clock_timestamp() AS expired`;

function invitationOf(r: InvitationRow): StoredCommunityInvitation {
  return Object.freeze({
    id: r.id,
    recordId: r.record_id,
    siteId: r.site_id,
    voice: r.voice,
    invited: r.invited,
    message: r.message,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    usedAt: r.used_at,
    revokedAt: r.revoked_at,
    expired: r.expired,
  });
}

/** A record's invitations, newest first (never their secrets). */
export async function listCommunityInvitations(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<readonly StoredCommunityInvitation[]> {
  ids(organizationId, recordId);
  const rows = await db.rows<InvitationRow>(sql`
    SELECT ${INVITATION} FROM public.community_invitations i
    WHERE i.organization_id = ${organizationId}::uuid AND i.record_id = ${recordId}::uuid
    ORDER BY i.created_at DESC, i.id
    LIMIT 100`);
  return Object.freeze(rows.map(invitationOf));
}

/** Makes an invitation and logs it; only the secret's SHA-256 is given and kept. */
export async function insertCommunityInvitation(
  tx: Queryable,
  organizationId: OrganizationId,
  invitation: {
    readonly recordId: RecordId;
    readonly siteId: SiteId;
    readonly tokenHash: string;
    readonly voice: CommunityVoice;
    readonly invited: string;
    readonly message: string;
    readonly days: number;
  },
  actor: UserId,
): Promise<StoredCommunityInvitation> {
  ids(organizationId, invitation.recordId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const [row] = await tx.rows<InvitationRow>(sql`
    INSERT INTO public.community_invitations AS i
      (organization_id, id, record_id, site_id, token_hash, voice, invited, message, created_by,
       created_at, expires_at)
    SELECT ${organizationId}::uuid, ${randomUUID()}::uuid, ${invitation.recordId}::uuid,
           ${invitation.siteId}::uuid, ${invitation.tokenHash}, ${invitation.voice},
           ${invitation.invited}, ${invitation.message}, ${actor}::uuid, t.now,
           t.now + make_interval(days => ${invitation.days}::integer)
    FROM (SELECT clock_timestamp() AS now) t
    RETURNING ${INVITATION}`);
  if (row === undefined) throw new Error("The invitation was not stored.");
  await log(tx, organizationId, {
    recordId: invitation.recordId,
    subjectId: row.id,
    action: "invited",
    credit: row.invited,
    actor,
  });
  return invitationOf(row);
}

/** Withdraws an open invitation and logs it; false when there is no open one by that ID. */
export async function revokeCommunityInvitation(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  id: string,
  actor: UserId,
): Promise<boolean> {
  ids(organizationId, recordId);
  if (!isRecordId(id)) return false;
  const [row] = await tx.rows<{ invited: string }>(sql`
    UPDATE public.community_invitations
    SET revoked_at = clock_timestamp(), revoked_by = ${actor}::uuid
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
      AND id = ${id}::uuid AND used_at IS NULL AND revoked_at IS NULL
    RETURNING invited`);
  if (row === undefined) return false;
  await log(tx, organizationId, {
    recordId,
    subjectId: id,
    action: "invitation_withdrawn",
    credit: row.invited,
    actor,
  });
  return true;
}

/**
 * The open invitation with this secret's hash on a site, while its record
 * is still the site's own; and the record's title only when the public may
 * see the record there (so a link never tells of one that is kept back).
 * `lock` holds its row for the send.
 */
export async function openCommunityInvitation(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  tokenHash: string,
  lock = false,
): Promise<
  | {
      readonly invitation: StoredCommunityInvitation;
      readonly publicTitle: string | null;
    }
  | undefined
> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) throw new TypeError("not an ID");
  const [row] = await db.rows<InvitationRow & { public_title: string | null }>(sql`
    SELECT ${INVITATION},
           CASE WHEN public.record_public_on_site(r, i.site_id) THEN r.title END AS public_title
    FROM public.community_invitations i
    JOIN public.records r ON r.organization_id = i.organization_id AND r.id = i.record_id
    WHERE i.organization_id = ${organizationId}::uuid AND i.site_id = ${siteId}::uuid
      AND i.token_hash = ${tokenHash} AND r.site_id = i.site_id
      AND i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > clock_timestamp()
    ${lock ? sql`FOR UPDATE OF i` : sql``}`);
  return row === undefined
    ? undefined
    : { invitation: invitationOf(row), publicTitle: row.public_title };
}

/** Marks an open invitation used; false when it was used or withdrawn meanwhile. */
export async function useCommunityInvitation(
  tx: Queryable,
  organizationId: OrganizationId,
  id: string,
): Promise<boolean> {
  ids(organizationId, id);
  return (
    (await tx.execute(sql`
      UPDATE public.community_invitations SET used_at = clock_timestamp()
      WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid
        AND used_at IS NULL AND revoked_at IS NULL AND expires_at > clock_timestamp()`)) === 1
  );
}

// ---------------------------------------------------------------------------
// Protocols, and a restored record

/**
 * The records with a community record under this protocol: what a change of
 * the protocol shows or hides, and what keeps it from being removed.
 */
export async function recordsWithCommunityProtocol(
  db: Queryable,
  organizationId: OrganizationId,
  protocolId: string,
): Promise<readonly RecordId[]> {
  ids(organizationId, protocolId);
  const rows = await db.rows<{ id: RecordId }>(sql`
    SELECT DISTINCT record_id::text AS id FROM public.community_records
    WHERE organization_id = ${organizationId}::uuid AND protocol_id = ${protocolId}::uuid
    ORDER BY id`);
  return Object.freeze(rows.map((r) => r.id));
}

/**
 * Puts a restored record's community records back, as the log last left
 * each (they went with the row at its deletion). None comes back published:
 * what was published or waiting comes back to review, the rest as a draft.
 * One whose protocol is gone, or no longer of the record's site, comes back
 * without it and with a line in its staff note saying so. Contact addresses
 * aren't in the log, so they don't come back.
 */
export async function restoreCommunityRecords(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  actor: string,
): Promise<void> {
  ids(organizationId, recordId);
  const rows = await db.rows<{
    id: string;
    snapshot: Record<string, unknown> | null;
    actor_id: UserId | null;
    protocol_id: string | null;
  }>(sql`
    SELECT e.id, e.snapshot, e.actor_id, c.id::text AS protocol_id
    FROM (SELECT DISTINCT ON (subject_id) subject_id::text AS id, action, snapshot,
                 actor_id::text AS actor_id
          FROM public.community_record_events
          WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
          ORDER BY subject_id, occurred_at DESC, id DESC) e
    JOIN public.records r ON r.organization_id = ${organizationId}::uuid
                         AND r.id = ${recordId}::uuid
    LEFT JOIN public.cultural_protocols c
      ON c.organization_id = r.organization_id AND c.site_id = r.site_id
     AND c.id::text = e.snapshot ->> 'protocol_id'
    WHERE e.snapshot IS NOT NULL
    ORDER BY e.snapshot ->> 'made_at', e.id`);
  const user = actor.startsWith("user:") ? (actor.slice(5) as UserId) : undefined;
  const text = (x: unknown): string => (typeof x === "string" ? x : "");
  for (const row of rows) {
    const s = row.snapshot;
    if (s === null) continue;
    // A job has no person: whoever changed it last is named, as for Labels.
    const by = user ?? row.actor_id;
    const lost = typeof s.protocol_id === "string" && row.protocol_id === null;
    const note = text(s.staff_note);
    await insertCommunityRecord(
      db,
      organizationId,
      recordId,
      {
        voice: s.voice as CommunityVoice,
        credit: text(s.credit),
        author: text(s.author),
        title: text(s.title),
        description: text(s.description),
        dates: text(s.dates),
        names: lines(text(s.names)),
        language: typeof s.language === "string" ? s.language : null,
        contactEmail: null,
        staffNote: lost
          ? `It was under a cultural protocol that is gone: check who may see it.\n${note}`
              .trim()
              .slice(0, 2000)
          : note,
      },
      {
        id: row.id,
        // Never without a person looking again.
        state: s.state === "published" || s.state === "review" ? "review" : "draft",
        actor: by,
        action: "restored",
        protocolId: row.protocol_id,
        ...(typeof s.invitation_id === "string" ? { invitationId: s.invitation_id } : {}),
      },
    );
  }
}
