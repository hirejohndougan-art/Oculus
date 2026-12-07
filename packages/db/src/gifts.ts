/**
 * Stored gifts, funds and campaigns (T-142c, D-338): the rows of
 * `0346_gifts.sql`. Core checks each (gifts.ts); who may do what is the
 * service's (packages/service `gifts.ts`). These functions only read and
 * write, each in the caller's transaction, always within one organization.
 * Loaded on demand (`@oculus/db/on-demand`, S-188's start-up budget).
 *
 * - `readGiftDesignations` reads the organization's funds or campaigns (by
 *   key); `saveGiftDesignation` makes one (expected version 0) or changes one.
 * - `readGifts` reads an agent's gifts (newest received first, at most
 *   `MAX_AGENT_GIFTS`), `readGift` one; `insertGift` and `updateGift`
 *   (expected version) save one.
 * - `readGiftHistory` reads one's saved versions, oldest first.
 * - `designationTotals` sums the gifts (not voided) to each fund or campaign,
 *   in one grouped query.
 * - Pledges (T-142d, `0347_pledges.sql`): `readPledges`, `readPledge`,
 *   `insertPledge`, `updatePledge`, `readPledgeHistory`; `pledgePayments`
 *   reads the amounts of the gifts paying some pledges.
 * - `lockGiftDesignations` holds the count-then-insert of funds and
 *   campaigns against another transaction's (advisory lock 344).
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import {
  MAX_AGENT_GIFTS,
  isGiftId,
  isLevelKey,
  isOrganizationId,
  isRecordId,
  type Gift,
  type GiftCampaign,
  type GiftDesignationKind,
  type GiftFund,
  type Money,
  type OrganizationId,
  type Pledge,
  type RecordId,
  MAX_AGENT_PLEDGES,
  isPledgeId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** A stored fund or campaign: its core definition and its version. */
export interface StoredGiftDesignation {
  readonly definition: unknown;
  readonly version: number;
  readonly updatedAt: string;
}

/** A stored gift: its core definition and its row's bookkeeping. */
export interface StoredGift {
  readonly definition: unknown;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface StoredGiftVersion {
  readonly version: number;
  readonly definition: unknown;
  readonly savedBy: string;
  readonly savedAt: string;
}

export type GiftSaveOutcome<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly code: "version_conflict" | "missing_agent" | "missing_designation";
    };

const DESIGNATION_COLUMNS = sql`definition, version,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

const GIFT_COLUMNS = sql`definition, version,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS updated_at`;

interface DesignationRow {
  definition: unknown;
  version: number;
  updated_at: string;
}

interface GiftRow extends DesignationRow {
  created_at: string;
}

const storedDesignation = (row: DesignationRow): StoredGiftDesignation =>
  Object.freeze({ definition: row.definition, version: row.version, updatedAt: row.updated_at });

const storedGift = (row: GiftRow): StoredGift =>
  Object.freeze({
    definition: row.definition,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });

function refused<T>(error: unknown): GiftSaveOutcome<T> {
  if (typeof error === "object" && error !== null) {
    const e = error as { code?: unknown; constraint?: unknown };
    if (e.code === "23503") {
      return {
        ok: false,
        code:
          e.constraint === "gifts_fund" ||
          e.constraint === "gifts_campaign" ||
          e.constraint === "pledges_fund" ||
          e.constraint === "pledges_campaign"
            ? "missing_designation"
            : "missing_agent",
      };
    }
  }
  throw error;
}

function isKind(kind: unknown): kind is GiftDesignationKind {
  return kind === "fund" || kind === "campaign";
}

/** The organization's funds or campaigns, by key (at most `limit`). */
export async function readGiftDesignations(
  db: Queryable,
  organizationId: OrganizationId,
  kind: GiftDesignationKind,
  limit: number,
): Promise<readonly StoredGiftDesignation[]> {
  if (!isOrganizationId(organizationId) || !isKind(kind)) return Object.freeze([]);
  const rows = await db.rows<DesignationRow>(sql`
    SELECT ${DESIGNATION_COLUMNS} FROM public.gift_designations
    WHERE organization_id = ${organizationId}::uuid AND kind = ${kind}
    ORDER BY key
    LIMIT ${Math.max(1, Math.trunc(limit))}::integer`);
  return Object.freeze(rows.map(storedDesignation));
}

/** How many funds or campaigns the organization has. */
export async function countGiftDesignations(
  db: Queryable,
  organizationId: OrganizationId,
  kind: GiftDesignationKind,
): Promise<number> {
  if (!isOrganizationId(organizationId) || !isKind(kind)) return 0;
  const [row] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.gift_designations
    WHERE organization_id = ${organizationId}::uuid AND kind = ${kind}`);
  return row?.n ?? 0;
}

/** Holds other transactions' fund and campaign counts and inserts until this one ends. */
export async function lockGiftDesignations(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<void> {
  await db.rows(sql`SELECT pg_advisory_xact_lock(344, hashtext(${organizationId}::text))`);
}

/** Makes the fund or campaign (`expectedVersion` 0) or replaces it at its version. */
export async function saveGiftDesignation(
  db: Queryable,
  kind: GiftDesignationKind,
  designation: GiftFund | GiftCampaign,
  userId: string,
  expectedVersion: number,
): Promise<GiftSaveOutcome<StoredGiftDesignation>> {
  if (!isKind(kind) || !isLevelKey(designation.key)) throw new TypeError("Not a fund or campaign.");
  const definition = JSON.stringify(designation);
  const rows =
    expectedVersion === 0
      ? await db.rows<DesignationRow>(sql`
          INSERT INTO public.gift_designations (organization_id, kind, key, definition, updated_by)
          VALUES (${designation.organizationId}::uuid, ${kind}, ${designation.key},
                  ${definition}::jsonb, ${userId}::uuid)
          ON CONFLICT (organization_id, kind, key) DO NOTHING
          RETURNING ${DESIGNATION_COLUMNS}`)
      : await db.rows<DesignationRow>(sql`
          UPDATE public.gift_designations
          SET definition = ${definition}::jsonb, version = version + 1,
              updated_by = ${userId}::uuid
          WHERE organization_id = ${designation.organizationId}::uuid AND kind = ${kind}
            AND key = ${designation.key} AND version = ${expectedVersion}
          RETURNING ${DESIGNATION_COLUMNS}`);
  const [row] = rows;
  return row === undefined
    ? { ok: false, code: "version_conflict" }
    : { ok: true, value: storedDesignation(row) };
}

/** An agent's gifts, newest received first (at most `MAX_AGENT_GIFTS`). */
export async function readGifts(
  db: Queryable,
  organizationId: OrganizationId,
  agentId: RecordId,
): Promise<readonly StoredGift[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(agentId)) return Object.freeze([]);
  const rows = await db.rows<GiftRow>(sql`
    SELECT ${GIFT_COLUMNS} FROM public.gifts
    WHERE organization_id = ${organizationId}::uuid AND agent_id = ${agentId}::uuid
    ORDER BY definition ->> 'receivedOn' DESC, created_at DESC, id
    LIMIT ${MAX_AGENT_GIFTS}::integer`);
  return Object.freeze(rows.map(storedGift));
}

/** One gift, or undefined (another organization's is undefined too). */
export async function readGift(
  db: Queryable,
  organizationId: OrganizationId,
  giftId: string,
): Promise<StoredGift | undefined> {
  if (!isOrganizationId(organizationId) || !isGiftId(giftId)) return undefined;
  const [row] = await db.rows<GiftRow>(sql`
    SELECT ${GIFT_COLUMNS} FROM public.gifts
    WHERE organization_id = ${organizationId}::uuid AND id = ${giftId}::uuid`);
  return row === undefined ? undefined : storedGift(row);
}

/** Saves a new gift. */
export async function insertGift(
  db: Queryable,
  gift: Gift,
  userId: string,
): Promise<GiftSaveOutcome<StoredGift>> {
  try {
    const [row] = await db.rows<GiftRow>(sql`
      INSERT INTO public.gifts
        (organization_id, id, agent_id, fund_key, campaign_key, definition, created_by, updated_by)
      VALUES (${gift.organizationId}::uuid, ${gift.id}::uuid, ${gift.agentId}::uuid,
              ${gift.fundKey ?? null}, ${gift.campaignKey ?? null},
              ${JSON.stringify(gift)}::jsonb, ${userId}::uuid, ${userId}::uuid)
      RETURNING ${GIFT_COLUMNS}`);
    if (row === undefined) throw new Error("the gift was not saved");
    return { ok: true, value: storedGift(row) };
  } catch (error) {
    return refused(error);
  }
}

/** Replaces the gift's definition if its version is still `expectedVersion`. */
export async function updateGift(
  db: Queryable,
  gift: Gift,
  userId: string,
  expectedVersion: number,
): Promise<GiftSaveOutcome<StoredGift>> {
  try {
    const [row] = await db.rows<GiftRow>(sql`
      UPDATE public.gifts
      SET definition = ${JSON.stringify(gift)}::jsonb, fund_key = ${gift.fundKey ?? null},
          campaign_key = ${gift.campaignKey ?? null}, version = version + 1,
          updated_by = ${userId}::uuid
      WHERE organization_id = ${gift.organizationId}::uuid AND id = ${gift.id}::uuid
        AND agent_id = ${gift.agentId}::uuid AND version = ${expectedVersion}
      RETURNING ${GIFT_COLUMNS}`);
    return row === undefined
      ? { ok: false, code: "version_conflict" }
      : { ok: true, value: storedGift(row) };
  } catch (error) {
    return refused(error);
  }
}

/** The most versions `readGiftHistory` reads (the newest). */
export const MAX_GIFT_VERSIONS = 200;

/** A gift's latest saved versions, oldest first (empty for another organization's). */
export async function readGiftHistory(
  db: Queryable,
  organizationId: OrganizationId,
  giftId: string,
): Promise<readonly StoredGiftVersion[]> {
  if (!isOrganizationId(organizationId) || !isGiftId(giftId)) return Object.freeze([]);
  const rows = await db.rows<{
    version: number;
    definition: unknown;
    saved_by: string;
    saved_at: string;
  }>(sql`
    SELECT version, definition, saved_by::text AS saved_by,
           to_char(saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at
    FROM public.gift_versions
    WHERE organization_id = ${organizationId}::uuid AND gift_id = ${giftId}::uuid
    ORDER BY version DESC
    LIMIT ${MAX_GIFT_VERSIONS}::integer`);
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

/**
 * The totals of the gifts (not voided) to each of the organization's funds
 * or campaigns, by key and currency, in one grouped query (summed exactly in
 * the database, numeric), using the partial index on the key.
 */
export async function designationTotals(
  db: Queryable,
  organizationId: OrganizationId,
  kind: GiftDesignationKind,
): Promise<ReadonlyMap<string, { readonly totals: readonly Money[]; readonly gifts: number }>> {
  const out = new Map<string, { totals: Money[]; gifts: number }>();
  if (!isOrganizationId(organizationId) || !isKind(kind)) return out;
  const select = (column: "fund_key" | "campaign_key") =>
    column === "fund_key"
      ? sql`
    SELECT fund_key AS key, definition #>> '{amount,currency}' AS currency,
           to_char(sum((definition #>> '{amount,amount}')::numeric), 'FM999999999999999990.00') AS total,
           count(*)::integer AS n
    FROM public.gifts
    WHERE organization_id = ${organizationId}::uuid AND fund_key IS NOT NULL
      AND NOT coalesce((definition ->> 'voided')::boolean, false)
    GROUP BY 1, 2
    ORDER BY 1, 2`
      : sql`
    SELECT campaign_key AS key, definition #>> '{amount,currency}' AS currency,
           to_char(sum((definition #>> '{amount,amount}')::numeric), 'FM999999999999999990.00') AS total,
           count(*)::integer AS n
    FROM public.gifts
    WHERE organization_id = ${organizationId}::uuid AND campaign_key IS NOT NULL
      AND NOT coalesce((definition ->> 'voided')::boolean, false)
    GROUP BY 1, 2
    ORDER BY 1, 2`;
  const rows = await db.rows<{ key: string; currency: string; total: string; n: number }>(
    select(kind === "fund" ? "fund_key" : "campaign_key"),
  );
  for (const r of rows) {
    const entry = out.get(r.key) ?? { totals: [], gifts: 0 };
    entry.totals.push(Object.freeze({ amount: r.total, currency: r.currency }));
    entry.gifts += r.n;
    out.set(r.key, entry);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pledges (T-142d)

/** An agent's pledges, newest first (at most `MAX_AGENT_PLEDGES`). */
export async function readPledges(
  db: Queryable,
  organizationId: OrganizationId,
  agentId: RecordId,
): Promise<readonly StoredGift[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(agentId)) return Object.freeze([]);
  const rows = await db.rows<GiftRow>(sql`
    SELECT ${GIFT_COLUMNS} FROM public.pledges
    WHERE organization_id = ${organizationId}::uuid AND agent_id = ${agentId}::uuid
    ORDER BY definition ->> 'pledgedOn' DESC, created_at DESC, id
    LIMIT ${MAX_AGENT_PLEDGES}::integer`);
  return Object.freeze(rows.map(storedGift));
}

/** One pledge, or undefined (another organization's is undefined too). */
export async function readPledge(
  db: Queryable,
  organizationId: OrganizationId,
  pledgeId: string,
): Promise<StoredGift | undefined> {
  if (!isOrganizationId(organizationId) || !isPledgeId(pledgeId)) return undefined;
  const [row] = await db.rows<GiftRow>(sql`
    SELECT ${GIFT_COLUMNS} FROM public.pledges
    WHERE organization_id = ${organizationId}::uuid AND id = ${pledgeId}::uuid`);
  return row === undefined ? undefined : storedGift(row);
}

/** Saves a new pledge. */
export async function insertPledge(
  db: Queryable,
  pledge: Pledge,
  userId: string,
): Promise<GiftSaveOutcome<StoredGift>> {
  try {
    const [row] = await db.rows<GiftRow>(sql`
      INSERT INTO public.pledges
        (organization_id, id, agent_id, fund_key, campaign_key, definition, created_by, updated_by)
      VALUES (${pledge.organizationId}::uuid, ${pledge.id}::uuid, ${pledge.agentId}::uuid,
              ${pledge.fundKey ?? null}, ${pledge.campaignKey ?? null},
              ${JSON.stringify(pledge)}::jsonb, ${userId}::uuid, ${userId}::uuid)
      RETURNING ${GIFT_COLUMNS}`);
    if (row === undefined) throw new Error("the pledge was not saved");
    return { ok: true, value: storedGift(row) };
  } catch (error) {
    return refused(error);
  }
}

/** Replaces the pledge's definition if its version is still `expectedVersion`. */
export async function updatePledge(
  db: Queryable,
  pledge: Pledge,
  userId: string,
  expectedVersion: number,
): Promise<GiftSaveOutcome<StoredGift>> {
  try {
    const [row] = await db.rows<GiftRow>(sql`
      UPDATE public.pledges
      SET definition = ${JSON.stringify(pledge)}::jsonb, fund_key = ${pledge.fundKey ?? null},
          campaign_key = ${pledge.campaignKey ?? null}, version = version + 1,
          updated_by = ${userId}::uuid
      WHERE organization_id = ${pledge.organizationId}::uuid AND id = ${pledge.id}::uuid
        AND agent_id = ${pledge.agentId}::uuid AND version = ${expectedVersion}
      RETURNING ${GIFT_COLUMNS}`);
    return row === undefined
      ? { ok: false, code: "version_conflict" }
      : { ok: true, value: storedGift(row) };
  } catch (error) {
    return refused(error);
  }
}

/** A pledge's latest saved versions, oldest first (empty for another organization's). */
export async function readPledgeHistory(
  db: Queryable,
  organizationId: OrganizationId,
  pledgeId: string,
): Promise<readonly StoredGiftVersion[]> {
  if (!isOrganizationId(organizationId) || !isPledgeId(pledgeId)) return Object.freeze([]);
  const rows = await db.rows<{
    version: number;
    definition: unknown;
    saved_by: string;
    saved_at: string;
  }>(sql`
    SELECT version, definition, saved_by::text AS saved_by,
           to_char(saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS saved_at
    FROM public.pledge_versions
    WHERE organization_id = ${organizationId}::uuid AND pledge_id = ${pledgeId}::uuid
    ORDER BY version DESC
    LIMIT ${MAX_GIFT_VERSIONS}::integer`);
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

/**
 * The gifts paying each of `pledgeIds` (at most 1,000 pledges), by pledge:
 * each gift's amount and whether it was voided, read through the
 * `gifts_pledge` index; only gifts of the pledge's own giver count.
 */
export async function pledgePayments(
  db: Queryable,
  organizationId: OrganizationId,
  pledgeIds: readonly string[],
): Promise<ReadonlyMap<string, readonly { amount: Money; voided?: true }[]>> {
  const ids = [...new Set(pledgeIds)].filter((id) => isPledgeId(id)).slice(0, 1_000);
  const out = new Map<string, { amount: Money; voided?: true }[]>();
  if (!isOrganizationId(organizationId) || ids.length === 0) return out;
  const rows = await db.rows<{ pledge: string; amount: Money; voided: boolean }>(sql`
    SELECT g.definition ->> 'pledgeId' AS pledge, g.definition -> 'amount' AS amount,
           coalesce((g.definition ->> 'voided')::boolean, false) AS voided
    FROM public.gifts g
    JOIN public.pledges p
      ON p.organization_id = g.organization_id AND p.id::text = g.definition ->> 'pledgeId'
         AND p.agent_id = g.agent_id
    WHERE g.organization_id = ${organizationId}::uuid AND g.definition ? 'pledgeId'
      AND (g.definition ->> 'pledgeId') = ANY(${ids}::text[])`);
  for (const r of rows) {
    const list = out.get(r.pledge) ?? [];
    list.push(r.voided ? { amount: r.amount, voided: true } : { amount: r.amount });
    out.set(r.pledge, list);
  }
  return out;
}

/** Holds the pledge's row against a change until this transaction ends (a gift paying it). */
export async function lockPledge(
  db: Queryable,
  organizationId: OrganizationId,
  pledgeId: string,
): Promise<void> {
  if (!isOrganizationId(organizationId) || !isPledgeId(pledgeId)) return;
  await db.rows(sql`
    SELECT 1 FROM public.pledges
    WHERE organization_id = ${organizationId}::uuid AND id = ${pledgeId}::uuid
    FOR SHARE`);
}

/**
 * The organization's gifts (not voided) by year and currency, newest year
 * first, summed exactly in the database (T-142h): the year, the currency,
 * the total and how many gifts.
 */
export async function giftsByYear(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly { readonly year: string; readonly total: Money; readonly gifts: number }[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<{ year: string; currency: string; total: string; n: number }>(sql`
    SELECT left(definition ->> 'receivedOn', 4) AS year,
           definition #>> '{amount,currency}' AS currency,
           to_char(sum((definition #>> '{amount,amount}')::numeric), 'FM999999999999999990.00') AS total,
           count(*)::integer AS n
    FROM public.gifts
    WHERE organization_id = ${organizationId}::uuid
      AND NOT coalesce((definition ->> 'voided')::boolean, false)
    GROUP BY 1, 2
    ORDER BY 1 DESC, 2
    LIMIT 1000`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        year: r.year,
        total: Object.freeze({ amount: r.total, currency: r.currency }),
        gifts: r.n,
      }),
    ),
  );
}
