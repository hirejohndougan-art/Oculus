/**
 * Stored membership levels and memberships (T-142b, D-338): the rows of
 * `0342_memberships.sql`. Core checks each (memberships.ts); who may do what
 * is the service's (packages/service `memberships.ts`). These functions only
 * read and write, each in the caller's transaction, always within one
 * organization. Loaded on demand (`@oculus/db/on-demand`, S-188's start-up
 * budget).
 *
 * - `readMembershipLevels` reads the organization's levels (at most
 *   `MAX_MEMBERSHIP_LEVELS`, by key); `saveMembershipLevel` makes or changes
 *   one at an expected version (0 for a new one).
 * - `readMemberships` reads an agent's memberships, `readMembership` one;
 *   `insertMembership` and `updateMembership` (expected version) save one; a
 *   level or agent gone meanwhile is `missing_level` or `missing_agent`.
 * - `lockMembershipLevels` and `lockAgentMemberships` hold a transaction's
 *   count-then-insert against another's (advisory locks 342 and 343).
 * - `readMembershipHistory` reads one's saved versions, oldest first.
 * - `memberAgents` says which of some agents have a membership (record
 *   deletion's check is in record-delete.ts).
 *
 * STAFF ONLY: nothing here may reach a public reply. Dues are amounts of
 * money: the service strips them for people without `finances.view`.
 */
import {
  MAX_AGENT_MEMBERSHIPS,
  MAX_MEMBERSHIP_LEVELS,
  isLevelKey,
  isMembershipId,
  isOrganizationId,
  isRecordId,
  type Membership,
  type MembershipLevel,
  type OrganizationId,
  type RecordId,
} from "@oculus/core";
import { oneBelow } from "./catalog.js";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** A stored level: its core definition and its version. */
export interface StoredMembershipLevel {
  readonly definition: unknown;
  readonly version: number;
  readonly updatedBy: string;
  readonly updatedAt: string;
}

/** A stored membership: its core definition and its row's bookkeeping. */
export interface StoredMembership {
  readonly definition: unknown;
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly updatedBy: string;
  readonly updatedAt: string;
}

/** One saved version of a membership. */
export interface StoredMembershipVersion {
  readonly version: number;
  readonly definition: unknown;
  readonly savedBy: string;
  readonly savedAt: string;
}

export type MembershipSaveOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly code: "version_conflict" | "missing_agent" | "missing_level";
    };

const LEVEL_COLUMNS = sql`definition, version, updated_by::text AS updated_by,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

const MEMBERSHIP_COLUMNS = sql`definition, version, created_by::text AS created_by,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
  updated_by::text AS updated_by,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

interface LevelRow {
  definition: unknown;
  version: number;
  updated_by: string;
  updated_at: string;
}

interface MembershipRow extends LevelRow {
  created_by: string;
  created_at: string;
}

function storedLevel(row: LevelRow): StoredMembershipLevel {
  return Object.freeze({
    definition: row.definition,
    version: row.version,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  });
}

function storedMembership(row: MembershipRow): StoredMembership {
  return Object.freeze({
    definition: row.definition,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  });
}

function refused<T>(error: unknown): MembershipSaveOutcome<T> {
  // A level or agent gone meanwhile (the foreign keys).
  if (typeof error === "object" && error !== null) {
    const e = error as { code?: unknown; constraint?: unknown };
    if (e.code === "23503") {
      return {
        ok: false,
        code:
          typeof e.constraint === "string" && e.constraint.includes("level")
            ? "missing_level"
            : "missing_agent",
      };
    }
  }
  throw error;
}

/** The organization's levels, by key (at most `MAX_MEMBERSHIP_LEVELS`). */
export async function readMembershipLevels(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly StoredMembershipLevel[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<LevelRow>(sql`
    SELECT ${LEVEL_COLUMNS} FROM public.membership_levels
    WHERE organization_id = ${organizationId}::uuid
    ORDER BY key
    LIMIT ${MAX_MEMBERSHIP_LEVELS + 1}::integer`);
  return Object.freeze(rows.slice(0, MAX_MEMBERSHIP_LEVELS).map(storedLevel));
}

/** How many levels the organization has. */
export async function countMembershipLevels(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<number> {
  if (!isOrganizationId(organizationId)) return 0;
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.membership_levels
    WHERE organization_id = ${organizationId}::uuid`);
  return row?.n ?? 0;
}

/**
 * Makes the level (`expectedVersion` 0) or replaces it if its version is
 * still `expectedVersion`. A level already there when making one, or a
 * changed version, is `version_conflict`.
 */
export async function saveMembershipLevel(
  db: Queryable,
  level: MembershipLevel,
  userId: string,
  expectedVersion: number,
): Promise<MembershipSaveOutcome<StoredMembershipLevel>> {
  const definition = JSON.stringify(level);
  const rows =
    expectedVersion === 0
      ? await db.rows<LevelRow>(sql`
          INSERT INTO public.membership_levels (organization_id, key, definition, updated_by)
          VALUES (${level.organizationId}::uuid, ${level.key}, ${definition}::jsonb,
                  ${userId}::uuid)
          ON CONFLICT (organization_id, key) DO NOTHING
          RETURNING ${LEVEL_COLUMNS}`)
      : await db.rows<LevelRow>(sql`
          UPDATE public.membership_levels
          SET definition = ${definition}::jsonb, version = version + 1,
              updated_by = ${userId}::uuid
          WHERE organization_id = ${level.organizationId}::uuid AND key = ${level.key}
            AND version = ${expectedVersion}
          RETURNING ${LEVEL_COLUMNS}`);
  const [row] = rows;
  return row === undefined
    ? { ok: false, code: "version_conflict" }
    : { ok: true, value: storedLevel(row) };
}

/** An agent's memberships, newest joined first (at most `MAX_AGENT_MEMBERSHIPS`). */
export async function readMemberships(
  db: Queryable,
  organizationId: OrganizationId,
  agentId: RecordId,
): Promise<readonly StoredMembership[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(agentId)) return Object.freeze([]);
  const rows = await db.rows<MembershipRow>(sql`
    SELECT ${MEMBERSHIP_COLUMNS} FROM public.memberships
    WHERE organization_id = ${organizationId}::uuid AND agent_id = ${agentId}::uuid
    ORDER BY definition ->> 'joinedOn' DESC, created_at DESC, id
    LIMIT ${MAX_AGENT_MEMBERSHIPS}::integer`);
  return Object.freeze(rows.map(storedMembership));
}

/** How many memberships an agent has. */
export async function countMemberships(
  db: Queryable,
  organizationId: OrganizationId,
  agentId: RecordId,
): Promise<number> {
  if (!isOrganizationId(organizationId) || !isRecordId(agentId)) return 0;
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.memberships
    WHERE organization_id = ${organizationId}::uuid AND agent_id = ${agentId}::uuid`);
  return row?.n ?? 0;
}

/** One membership, or undefined (another organization's is undefined too). */
export async function readMembership(
  db: Queryable,
  organizationId: OrganizationId,
  membershipId: string,
): Promise<StoredMembership | undefined> {
  if (!isOrganizationId(organizationId) || !isMembershipId(membershipId)) return undefined;
  const [row] = await db.rows<MembershipRow>(sql`
    SELECT ${MEMBERSHIP_COLUMNS} FROM public.memberships
    WHERE organization_id = ${organizationId}::uuid AND id = ${membershipId}::uuid`);
  return row === undefined ? undefined : storedMembership(row);
}

/** Saves a new membership. */
export async function insertMembership(
  db: Queryable,
  membership: Membership,
  userId: string,
): Promise<MembershipSaveOutcome<StoredMembership>> {
  if (!isLevelKey(membership.levelKey)) throw new TypeError("Not a level key.");
  try {
    const [row] = await db.rows<MembershipRow>(sql`
      INSERT INTO public.memberships
        (organization_id, id, agent_id, level_key, definition, created_by, updated_by)
      VALUES (${membership.organizationId}::uuid, ${membership.id}::uuid,
              ${membership.agentId}::uuid, ${membership.levelKey},
              ${JSON.stringify(membership)}::jsonb, ${userId}::uuid, ${userId}::uuid)
      RETURNING ${MEMBERSHIP_COLUMNS}`);
    if (row === undefined) throw new Error("the membership was not saved");
    return { ok: true, value: storedMembership(row) };
  } catch (error) {
    return refused(error);
  }
}

/** Replaces the membership's definition if its version is still `expectedVersion`. */
export async function updateMembership(
  db: Queryable,
  membership: Membership,
  userId: string,
  expectedVersion: number,
): Promise<MembershipSaveOutcome<StoredMembership>> {
  try {
    const [row] = await db.rows<MembershipRow>(sql`
      UPDATE public.memberships
      SET definition = ${JSON.stringify(membership)}::jsonb, level_key = ${membership.levelKey},
          version = version + 1, updated_by = ${userId}::uuid
      WHERE organization_id = ${membership.organizationId}::uuid
        AND id = ${membership.id}::uuid AND agent_id = ${membership.agentId}::uuid
        AND version = ${expectedVersion}
      RETURNING ${MEMBERSHIP_COLUMNS}`);
    return row === undefined
      ? { ok: false, code: "version_conflict" }
      : { ok: true, value: storedMembership(row) };
  } catch (error) {
    return refused(error);
  }
}

/** The most versions `readMembershipHistory` reads (the newest). */
export const MAX_MEMBERSHIP_VERSIONS = 200;

/** A membership's latest saved versions, oldest first (empty for another organization's). */
export async function readMembershipHistory(
  db: Queryable,
  organizationId: OrganizationId,
  membershipId: string,
): Promise<readonly StoredMembershipVersion[]> {
  if (!isOrganizationId(organizationId) || !isMembershipId(membershipId)) {
    return Object.freeze([]);
  }
  const rows = await db.rows<{
    version: number;
    definition: unknown;
    saved_by: string;
    saved_at: string;
  }>(sql`
    SELECT version, definition, saved_by::text AS saved_by,
           to_char(saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at
    FROM public.membership_versions
    WHERE organization_id = ${organizationId}::uuid AND membership_id = ${membershipId}::uuid
    ORDER BY version DESC
    LIMIT ${MAX_MEMBERSHIP_VERSIONS}::integer`);
  rows.reverse();
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        version: r.version,
        definition: r.definition,
        savedBy: r.saved_by,
        savedAt: r.saved_at,
      }),
    ),
  );
}

/** Holds other transactions' level counts and inserts until this one ends. */
export async function lockMembershipLevels(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<void> {
  await db.rows(sql`SELECT pg_advisory_xact_lock(342, hashtext(${organizationId}::text))`);
}

/** Holds other transactions' counts and inserts of the agent's memberships until this one ends. */
export async function lockAgentMemberships(
  db: Queryable,
  organizationId: OrganizationId,
  agentId: RecordId,
): Promise<void> {
  await db.rows(
    sql`SELECT pg_advisory_xact_lock(343, hashtext(${organizationId} || ' ' || ${agentId}))`,
  );
}

/**
 * Which of `agentIds` (at most 1,000) someone reaches whose donor sites are
 * `sites`, in one statement (S-1952): the agent's home site, one of a record
 * named by an accession it is the source of, or one of a record below any of
 * those is among them, as `recordsNamedWithSource` and `sitesBelow` say of
 * one agent (S-059a).
 */
export async function agentsReachedFrom(
  db: Queryable,
  organizationId: OrganizationId,
  agentIds: readonly string[],
  sites: readonly string[],
): Promise<ReadonlySet<string>> {
  const ids = [...new Set(agentIds)].filter((id) => isRecordId(id));
  const within = sites.filter((id) => isRecordId(id));
  if (ids.length > 1_000) throw new RangeError("At most 1,000 agents at once.");
  if (!isOrganizationId(organizationId) || ids.length === 0 || within.length === 0) {
    return new Set();
  }
  const own = await db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND id = ANY (${ids}::uuid[])
      AND kind = 'agent' AND site_id = ANY (${within}::uuid[])`);
  const reached = new Set(own.map((r) => r.id));
  const left = ids.filter((id) => !reached.has(id));
  if (left.length === 0) return reached;
  const named = await db.rows<{ id: string }>(sql`
    WITH RECURSIVE down(agent, id) AS (
      SELECT * FROM (
        SELECT a.id, a.id FROM unnest(${left}::uuid[]) AS a(id)
        UNION
        SELECT a.source_agent_id, ar.record_id
        FROM public.accessions a
        JOIN public.accession_records ar
          ON ar.organization_id = a.organization_id AND ar.accession_id = a.id
        WHERE a.organization_id = ${organizationId}::uuid
          AND a.source_agent_id = ANY (${left}::uuid[])
      ) AS first(agent, id)
      UNION
      SELECT down.agent, r.id
      FROM down CROSS JOIN ${oneBelow(organizationId, sql`down.id`)} r
    )
    SELECT DISTINCT down.agent::text AS id
    FROM down
    JOIN public.records r ON r.organization_id = ${organizationId}::uuid AND r.id = down.id
    JOIN public.records me
      ON me.organization_id = ${organizationId}::uuid AND me.id = down.agent AND me.kind = 'agent'
    WHERE r.site_id = ANY (${within}::uuid[])`);
  for (const r of named) reached.add(r.id);
  return reached;
}

/** Which rows of a list to read: at most `limit`, after the first `offset`. */
export interface ListPart {
  readonly offset?: number;
  readonly limit?: number;
}

/** The most rows one part reads of a list that shows fewer. */
const MAX_PART = 1_000;

/** A part's numbers, whole and in bounds: a list's `most` and one more (to tell there are more), or `MAX_PART`. */
function partOf(part: ListPart, most: number): { readonly offset: number; readonly limit: number } {
  return {
    offset: Math.max(0, Math.trunc(part.offset ?? 0)),
    limit: Math.min(Math.max(most + 1, MAX_PART), Math.max(1, Math.trunc(part.limit ?? most))),
  };
}

/** The most memberships the list of those due shows. */
export const MAX_DUE_MEMBERSHIPS = 200;

/**
 * Active memberships of the organization ending on or before `until`
 * (`YYYY-MM-DD`), soonest first, with their member's title (T-142g2), a
 * part at a time. STAFF ONLY: the service keeps only those whose member the
 * person reaches.
 */
export async function membershipsDue(
  db: Queryable,
  organizationId: OrganizationId,
  until: string,
  part: ListPart = {},
): Promise<readonly (StoredMembership & { readonly agentTitle: string })[]> {
  if (!isOrganizationId(organizationId) || !/^\d{4}-\d{2}-\d{2}$/.test(until)) {
    return Object.freeze([]);
  }
  const { offset, limit } = partOf(part, MAX_DUE_MEMBERSHIPS);
  const rows = await db.rows<MembershipRow & { agent_title: string }>(sql`
    SELECT m.definition, m.version, m.created_by::text AS created_by,
           to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
           m.updated_by::text AS updated_by,
           to_char(m.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at,
           r.title AS agent_title
    FROM public.memberships m
    JOIN public.records r ON r.organization_id = m.organization_id AND r.id = m.agent_id
    WHERE m.organization_id = ${organizationId}::uuid
      AND m.definition ->> 'status' = 'active'
      AND m.definition ? 'expiresOn'
      AND (m.definition ->> 'expiresOn') <= ${until}
    ORDER BY m.definition ->> 'expiresOn', m.id
    OFFSET ${offset}::integer
    LIMIT ${limit}::integer`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ ...storedMembership(r), agentTitle: r.agent_title })),
  );
}

/** The most memberships the roster lists. */
export const MAX_ROSTER_MEMBERSHIPS = 2_000;

/**
 * Every membership of the organization, whatever its status, with its
 * member's title, by title and then newest joined (T-143d2), a part at a
 * time. STAFF ONLY: the service keeps only those whose member the person
 * reaches.
 */
export async function membershipRoster(
  db: Queryable,
  organizationId: OrganizationId,
  part: ListPart = {},
): Promise<readonly (StoredMembership & { readonly agentTitle: string })[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const { offset, limit } = partOf(part, MAX_ROSTER_MEMBERSHIPS);
  const rows = await db.rows<MembershipRow & { agent_title: string }>(sql`
    SELECT m.definition, m.version, m.created_by::text AS created_by,
           to_char(m.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
           m.updated_by::text AS updated_by,
           to_char(m.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at,
           r.title AS agent_title
    FROM public.memberships m
    JOIN public.records r ON r.organization_id = m.organization_id AND r.id = m.agent_id
    WHERE m.organization_id = ${organizationId}::uuid
    ORDER BY r.title, m.agent_id, m.definition ->> 'joinedOn' DESC, m.id
    OFFSET ${offset}::integer
    LIMIT ${limit}::integer`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ ...storedMembership(r), agentTitle: r.agent_title })),
  );
}

/** The most people a mailing list holds. */
export const MAX_MAILING_LIST = 5_000;

/**
 * One row per person for a mailing list (T-142h): `members`, every agent
 * with an active membership (and its level key); `contacts`, every agent
 * with saved contact details. Each with the agent's title and their saved
 * email, phone and address (empty when none), by title, a part at a time.
 * STAFF ONLY: the service keeps only those the person reaches.
 */
export async function mailingListRows(
  db: Queryable,
  organizationId: OrganizationId,
  who: "members" | "contacts",
  part: ListPart = {},
): Promise<
  readonly {
    readonly agentId: string;
    readonly title: string;
    readonly levelKey: string;
    readonly contact: unknown;
  }[]
> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const { offset, limit } = partOf(part, MAX_MAILING_LIST);
  const rows =
    who === "members"
      ? await db.rows<{ agent_id: string; title: string; level_key: string; contact: unknown }>(sql`
          SELECT DISTINCT ON (r.title, m.agent_id)
                 m.agent_id::text AS agent_id, r.title, m.level_key, c.definition AS contact
          FROM public.memberships m
          JOIN public.records r ON r.organization_id = m.organization_id AND r.id = m.agent_id
          LEFT JOIN public.donor_contacts c
            ON c.organization_id = m.organization_id AND c.agent_id = m.agent_id
          WHERE m.organization_id = ${organizationId}::uuid
            AND m.definition ->> 'status' = 'active'
          ORDER BY r.title, m.agent_id, m.definition ->> 'joinedOn' DESC
          OFFSET ${offset}::integer
          LIMIT ${limit}::integer`)
      : await db.rows<{ agent_id: string; title: string; level_key: string; contact: unknown }>(sql`
          SELECT c.agent_id::text AS agent_id, r.title, '' AS level_key, c.definition AS contact
          FROM public.donor_contacts c
          JOIN public.records r ON r.organization_id = c.organization_id AND r.id = c.agent_id
          WHERE c.organization_id = ${organizationId}::uuid
          ORDER BY r.title, c.agent_id
          OFFSET ${offset}::integer
          LIMIT ${limit}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        agentId: r.agent_id,
        title: r.title,
        levelKey: r.level_key,
        contact: r.contact,
      }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Reminders sent (S-303, `0369_membership_reminders.sql`)

/** Records a batch of reminders sent by `userId` (insert only; the note isn't kept). */
export async function insertReminderBatch(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  userId: string,
  membershipIds: readonly string[],
): Promise<void> {
  if (!isOrganizationId(organizationId) || !isMembershipId(id)) throw new TypeError("Bad batch.");
  if (
    membershipIds.length < 1 ||
    membershipIds.length > 200 ||
    !membershipIds.every((m) => isMembershipId(m))
  ) {
    throw new TypeError("A batch names 1 to 200 memberships.");
  }
  await db.execute(sql`
    INSERT INTO public.membership_reminders (organization_id, id, sent_by, membership_ids)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${userId}::uuid, ${[...membershipIds]}::uuid[])`);
}

/** When each of `membershipIds` was last reminded, by ID (those never reminded left out). */
export async function lastReminded(
  db: Queryable,
  organizationId: OrganizationId,
  membershipIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const ids = [...new Set(membershipIds)].filter((m) => isMembershipId(m)).slice(0, 1_000);
  if (!isOrganizationId(organizationId) || ids.length === 0) return new Map();
  const rows = await db.rows<{ id: string; at: string }>(sql`
    SELECT m.id::text AS id,
           to_char(max(r.sent_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
    FROM public.membership_reminders r
    CROSS JOIN LATERAL unnest(r.membership_ids) AS m(id)
    WHERE r.organization_id = ${organizationId}::uuid
      AND r.membership_ids && ${ids}::uuid[]
      AND m.id = ANY(${ids}::uuid[])
    GROUP BY m.id`);
  return new Map(rows.map((r) => [r.id, r.at]));
}

/** The organization's latest batches (at most 50): who, when, how many. */
export async function readReminderBatches(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<
  readonly { readonly sentBy: string; readonly sentAt: string; readonly count: number }[]
> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<{ sent_by: string; sent_at: string; n: number }>(sql`
    SELECT u.display_name AS sent_by,
           to_char(r.sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS sent_at,
           cardinality(r.membership_ids) AS n
    FROM public.membership_reminders r
    JOIN public.users u ON u.id = r.sent_by
    WHERE r.organization_id = ${organizationId}::uuid
    ORDER BY r.sent_at DESC
    LIMIT 50`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ sentBy: r.sent_by, sentAt: r.sent_at, count: r.n })),
  );
}
