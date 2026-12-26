/**
 * A site's published exhibits as its Exhibits page lists them (T-207e,
 * D-1060; migration 1070), read through the public reader only: never one
 * that is only drafted, taken down, or whose main page isn't live. What
 * comes back is as stored; the page escapes it and checks the address.
 */
import { isOrganizationId, isSiteId, type OrganizationId, type SiteId } from "@oculus/core";
import type { Database } from "./client.js";
import { sql } from "./sql.js";
import { MAX_PUBLIC_READ_TIME_LIMIT_MS, PUBLIC_READ_TIME_LIMIT_MS } from "./workflow.js";

/** How many exhibits one page lists. */
export const EXHIBITS_ON_A_PAGE = 50;

export interface ShownExhibit {
  readonly title: string;
  readonly address: string;
  readonly summary?: string;
  /** Days, `YYYY-MM-DD`. */
  readonly opensOn?: string;
  readonly closesOn?: string;
}

export interface ShownExhibits {
  readonly total: number;
  readonly exhibits: readonly ShownExhibit[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const words = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;
const day = (value: unknown): string | undefined =>
  typeof value === "string" && DAY.test(value) ? value : undefined;

function exhibitOf(value: unknown): ShownExhibit | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const v = value as Record<string, unknown>;
  const [title, address] = [words(v.title), words(v.address)];
  if (title === undefined || address === undefined) return undefined;
  const [summary, opensOn, closesOn] = [words(v.summary), day(v.opensOn), day(v.closesOn)];
  return Object.freeze({
    title,
    address,
    ...(summary === undefined ? {} : { summary }),
    ...(opensOn === undefined ? {} : { opensOn }),
    ...(closesOn === undefined ? {} : { closesOn }),
  });
}

/**
 * One page (from 1) of the site's published exhibits: all of them, or with
 * `past` only those that have closed, or only those that haven't, by the
 * organization's own days.
 */
export async function readPublicExhibits(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  asked: { readonly now: Date; readonly page?: number; readonly past?: boolean },
  options: { readonly timeLimitMs?: number } = {},
): Promise<ShownExhibits> {
  const { now, page = 1, past = null } = asked;
  const none = Object.freeze({ total: 0, exhibits: Object.freeze([]) });
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return none;
  if (!Number.isSafeInteger(page) || page < 1 || Number.isNaN(now.getTime())) return none;
  const limit = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PUBLIC_READ_TIME_LIMIT_MS) {
    throw new RangeError("Not a time limit.");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limit)}, true)`,
    );
    const [row] = await tx.rows<{ found: unknown }>(sql`
      SELECT public.public_site_exhibits(${organizationId}::uuid, ${siteId}::uuid,
        ${now.toISOString()}::timestamptz, ${past}::boolean,
        ${(page - 1) * EXHIBITS_ON_A_PAGE}::integer, ${EXHIBITS_ON_A_PAGE}::integer) AS found`);
    const found = (row?.found ?? {}) as { readonly total?: unknown; readonly exhibits?: unknown };
    const listed = Array.isArray(found.exhibits) ? (found.exhibits as unknown[]) : [];
    return Object.freeze({
      total: typeof found.total === "number" ? found.total : 0,
      exhibits: Object.freeze(listed.flatMap((one) => exhibitOf(one) ?? [])),
    });
  });
}
