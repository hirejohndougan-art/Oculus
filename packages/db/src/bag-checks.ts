/**
 * Checks of finished bags (S-593, D-773; migration 0855): asked for by a
 * system manager, done by the background job a piece at a time. Loaded
 * through `@oculus/db/on-demand`, never at start-up. STAFF ONLY.
 */
import { isOrganizationId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** A problem as kept: a code, and the file and detail it is about. */
export interface BagCheckProblem {
  readonly code: string;
  readonly path?: string;
  readonly detail?: string;
}

export interface BagCheck {
  readonly bagId: string;
  readonly state: "waiting" | "passed" | "problems" | "failed";
  readonly askedAt: string;
  readonly finishedAt: string | null;
  readonly done: number;
  readonly total: number;
  readonly problems: readonly BagCheckProblem[];
  readonly problemCount: number;
  readonly tooLarge: number;
  readonly failure: string | null;
}

/** A check a run holds. */
export interface ClaimedBagCheck extends BagCheck {
  readonly organizationId: OrganizationId;
  readonly bagName: string;
  readonly bagState: string;
  readonly token: string;
  readonly attempts: number;
}

/** How long a run holds a check without saying so again. */
const LEASE_SECONDS = 300;

interface CheckRow {
  bag_id: string;
  state: BagCheck["state"];
  asked_at: string;
  finished_at: string | null;
  done_pieces: number;
  total_pieces: number;
  problems: BagCheckProblem[];
  problem_count: number;
  too_large: number;
  failure: string | null;
}

const COLUMNS = sql`c.bag_id::text AS bag_id, c.state,
  to_char(c.asked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS asked_at,
  to_char(c.finished_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS finished_at,
  c.done_pieces, c.total_pieces, c.problems, c.problem_count, c.too_large, c.failure`;

function checkOf(row: CheckRow): BagCheck {
  return Object.freeze({
    bagId: row.bag_id,
    state: row.state,
    askedAt: row.asked_at,
    finishedAt: row.finished_at,
    done: row.done_pieces,
    total: row.total_pieces,
    problems: Object.freeze(row.problems),
    problemCount: row.problem_count,
    tooLarge: row.too_large,
    failure: row.failure,
  });
}

/** Asks for a bag to be checked, from the start; false when a check of it is under way. */
export async function askForBagCheck(
  db: Queryable,
  organizationId: OrganizationId,
  bagId: string,
  actor: string,
): Promise<boolean> {
  const n = await db.execute(sql`
    INSERT INTO public.bag_checks AS c (organization_id, bag_id, asked_by)
    VALUES (${organizationId}::uuid, ${bagId}::uuid, ${actor})
    ON CONFLICT (organization_id, bag_id) DO UPDATE SET
      state = 'waiting', asked_by = EXCLUDED.asked_by, asked_at = clock_timestamp(),
      finished_at = NULL, done_pieces = 0, total_pieces = 0, problems = '[]'::jsonb,
      problem_count = 0, too_large = 0, failure = NULL, lease_until = NULL, lease_token = NULL,
      attempts = 0
    WHERE c.state <> 'waiting'`);
  return n === 1;
}

/** The organization's checks, by bag. */
export async function bagChecks(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<ReadonlyMap<string, BagCheck>> {
  const rows = await db.rows<CheckRow>(sql`
    SELECT ${COLUMNS} FROM public.bag_checks c WHERE c.organization_id = ${organizationId}::uuid`);
  return new Map(rows.map((row) => [row.bag_id, checkOf(row)]));
}

/** Takes up the check asked for longest ago that no run holds, or undefined. */
export async function claimBagCheck(db: Queryable): Promise<ClaimedBagCheck | undefined> {
  const rows = await db.rows<
    CheckRow & {
      organization_id: string;
      name: string;
      bag_state: string;
      lease_token: string;
      attempts: number;
    }
  >(sql`
    UPDATE public.bag_checks c
    SET lease_until = clock_timestamp() + make_interval(secs => ${LEASE_SECONDS}),
        lease_token = gen_random_uuid(), attempts = c.attempts + 1
    FROM public.bag_exports b
    WHERE b.organization_id = c.organization_id AND b.id = c.bag_id
      AND (c.organization_id, c.bag_id) = (
        SELECT n.organization_id, n.bag_id FROM public.bag_checks n
        WHERE n.state = 'waiting'
          AND (n.lease_until IS NULL OR n.lease_until < clock_timestamp())
        ORDER BY n.asked_at, n.bag_id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING ${COLUMNS}, c.organization_id::text AS organization_id, b.name,
              b.state AS bag_state, c.lease_token::text AS lease_token, c.attempts`);
  const row = rows[0];
  if (row === undefined || !isOrganizationId(row.organization_id)) return undefined;
  return Object.freeze({
    ...checkOf(row),
    organizationId: row.organization_id,
    bagName: row.name,
    bagState: row.bag_state,
    token: row.lease_token,
    attempts: row.attempts,
  });
}

/** Saves how far a run got, and lets the check go; false when another run holds it now. */
export async function saveBagCheck(
  db: Queryable,
  check: ClaimedBagCheck,
  found: {
    readonly state: BagCheck["state"];
    readonly done: number;
    readonly total: number;
    readonly problems: readonly BagCheckProblem[];
    readonly problemCount: number;
    readonly tooLarge: number;
    readonly failure?: string;
  },
): Promise<boolean> {
  const n = await db.execute(sql`
    UPDATE public.bag_checks
    SET state = ${found.state}, done_pieces = ${found.done}, total_pieces = ${found.total},
        problems = ${JSON.stringify(found.problems)}::jsonb, problem_count = ${found.problemCount},
        too_large = ${found.tooLarge}, failure = ${found.failure ?? null},
        finished_at = CASE WHEN ${found.state} = 'waiting' THEN NULL ELSE clock_timestamp() END,
        attempts = CASE WHEN ${found.done} > done_pieces THEN 0 ELSE attempts END,
        lease_until = NULL, lease_token = NULL
    WHERE organization_id = ${check.organizationId}::uuid AND bag_id = ${check.bagId}::uuid
      AND state = 'waiting' AND lease_token = ${check.token}::uuid`);
  return n === 1;
}
