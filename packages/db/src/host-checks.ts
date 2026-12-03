/**
 * The host check's last results (T-111d, D-239; migration 0273): saved after
 * each check, read by the health screen, and asked whether a new check is
 * due (none yet, older than `maxAgeSeconds`, or made by another version of
 * Oculus, so an update is checked again). A feature whose status or way in
 * use changed from the check before keeps what it was and when it changed.
 */
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

export const HOST_CHECK_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    host_checks: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  });

export type HostCheckStatus = "ok" | "fallback" | "warning" | "stop";

/** What a check found for one feature (the host check's own shape). */
export interface HostCheckInput {
  readonly feature: string;
  readonly label: string;
  readonly status: HostCheckStatus;
  readonly using: string;
  readonly detail: string;
  readonly fix?: string;
}

/** A saved result. */
export interface SavedHostCheck extends HostCheckInput {
  /** What it was before it last changed, and when it changed. */
  readonly previous?: {
    readonly status: HostCheckStatus;
    readonly using: string;
    readonly at: string;
  };
  readonly checkedAt: string;
  readonly version: string;
}

/** One feature whose result changed in this check. */
export interface HostCheckChange {
  readonly feature: string;
  readonly label: string;
  readonly from: HostCheckStatus;
  readonly to: HostCheckStatus;
}

const VERSION = /^[0-9A-Za-z.+-]{1,64}$/;
const clip = (text: string, max: number): string =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

interface Row {
  readonly feature: string;
  readonly label: string;
  readonly status: HostCheckStatus;
  readonly using_text: string;
  readonly detail: string;
  readonly fix: string | null;
  readonly previous_status: HostCheckStatus | null;
  readonly previous_using: string | null;
  readonly changed_at: string | null;
  readonly checked_at: string;
  readonly version: string;
}

/**
 * Replaces the saved results with `probes`, in one transaction, keeping
 * each feature's last change; answers the features that changed now (a new
 * feature, one whose status or way in use differs).
 */
export async function saveHostChecks(
  db: Queryable & { transaction<T>(work: (tx: Queryable) => Promise<T>): Promise<T> },
  probes: readonly HostCheckInput[],
  version: string,
): Promise<readonly HostCheckChange[]> {
  const v = VERSION.test(version) ? version : "unknown";
  return db.transaction(async (tx) => {
    // Two checks saved at once (a timer's and a person's) take turns.
    await tx.rows(sql`SELECT pg_catalog.pg_advisory_xact_lock(7311001)`);
    const before = new Map(
      (
        await tx.rows<Row>(sql`
          SELECT feature, status, using_text, previous_status, previous_using,
            changed_at::text AS changed_at
          FROM public.host_checks FOR UPDATE`)
      ).map((r) => [r.feature, r]),
    );
    const changes: HostCheckChange[] = [];
    await tx.execute(sql`DELETE FROM public.host_checks`);
    const seen = new Set<string>();
    for (const p of probes) {
      if (!/^[a-z][a-z_]{1,30}$/.test(p.feature) || seen.has(p.feature) || seen.size >= 100) {
        continue;
      }
      const position = seen.size;
      seen.add(p.feature);
      const old = before.get(p.feature);
      const using = clip(p.using === "" ? "none" : p.using, 200);
      const changed = old !== undefined && (old.status !== p.status || old.using_text !== using);
      if (changed) {
        changes.push({ feature: p.feature, label: p.label, from: old.status, to: p.status });
      }
      // A change now keeps what it was; otherwise the last change carries on.
      const previousStatus = changed ? old.status : (old?.previous_status ?? null);
      const previousUsing = changed ? old.using_text : (old?.previous_using ?? null);
      const changedAt = changed
        ? sql`clock_timestamp()`
        : sql`${old?.changed_at ?? null}::timestamptz`;
      await tx.execute(sql`
        INSERT INTO public.host_checks (feature, position, label, status, using_text, detail,
          fix, previous_status, previous_using, changed_at, checked_at, version)
        VALUES (${p.feature}, ${position}, ${clip(p.label, 80)}, ${p.status}, ${using},
          ${clip(p.detail, 1000)}, ${p.fix === undefined ? null : clip(p.fix, 1000)},
          ${previousStatus}, ${previousUsing}, ${changedAt}, clock_timestamp(), ${v})`);
    }
    return changes;
  });
}

/** The saved results, in the order they were saved. */
export async function readHostChecks(db: Queryable): Promise<readonly SavedHostCheck[]> {
  const rows = await db.rows<Row>(sql`
    SELECT feature, label, status, using_text, detail, fix, previous_status, previous_using,
      to_char(changed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS changed_at,
      to_char(checked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS checked_at,
      version
    FROM public.host_checks ORDER BY position`);
  return rows.map((r) => ({
    feature: r.feature,
    label: r.label,
    status: r.status,
    using: r.using_text,
    detail: r.detail,
    ...(r.fix === null ? {} : { fix: r.fix }),
    ...(r.previous_status === null || r.changed_at === null
      ? {}
      : {
          previous: { status: r.previous_status, using: r.previous_using ?? "", at: r.changed_at },
        }),
    checkedAt: r.checked_at,
    version: r.version,
  }));
}

/** Whether a check is due: none saved, the last older than `maxAgeSeconds`, or another version's. */
export async function hostCheckDue(
  db: Queryable,
  version: string,
  maxAgeSeconds: number,
): Promise<boolean> {
  const rows = await db.rows<{ due: boolean }>(sql`
    SELECT NOT EXISTS (
      SELECT 1 FROM public.host_checks
      WHERE checked_at > clock_timestamp() - make_interval(secs => ${maxAgeSeconds})
        AND version = ${VERSION.test(version) ? version : "unknown"}
    ) AS due`);
  return rows[0]?.due !== false;
}
