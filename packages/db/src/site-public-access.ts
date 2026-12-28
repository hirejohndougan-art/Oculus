/**
 * A site's public access and visitors' unlocks (T-080f2, D-152, on D-128;
 * migration 0152). The rules are core's `site-passwords.ts`.
 *
 * - **The setting** (`readPublicAccess`, `writePublicAccess`): `open`,
 *   `password` or `restricted` per site; a site with no row is `open`.
 *   Who may change it is the service's (site managers and system managers,
 *   T-080f2's `setSitePublicAccess`); every change raises the version, is
 *   logged, and leaving `password` ends every visitor's unlock of the site.
 *   `effective` is what the public side must do: `password` with no site
 *   password set is `restricted` (closed, never open).
 * - **A visitor unlocking** (`unlockSiteForVisitor`): the site's password
 *   (D-128's hash), typed on the public host. Counted first on the
 *   visitor's address and the site's public counter (`visitor:` and
 *   `site-public:`, apart from staff's, D-152), growing waits, never a
 *   lockout; the right password makes a new random token (stored only as
 *   its SHA-256) lasting 7 days, under the site's current password version.
 * - **Checking** (`visitorUnlocked`): the token's unlock is for that site,
 *   under the current password version, not ended, and the site is still
 *   `password`. Anything else is `false`.
 *
 * These run on the writer's connection (a visitor's try writes the
 * counters and the unlock), never on the public reader's, which can read no
 * table (D-080); T-080f3's gate calls them before any public route.
 * Database failures are thrown; the caller answers them as it answers any
 * other (the public side fails closed, D-152).
 */
import { randomUUID } from "node:crypto";
import {
  PasswordWorkBusyError,
  SITE_PUBLIC_THROTTLE,
  VISITOR_THROTTLE,
  VISITOR_UNLOCK_SECONDS,
  hashVisitorToken,
  isOrganizationId,
  isPublicAccess,
  isSiteId,
  isVisitorToken,
  issue,
  newVisitorToken,
  siteThrottlePublicKey,
  verifyPassword,
  visitorThrottleKey,
  type OrganizationId,
  type PublicAccess,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import { giveBack, takeAttempt } from "./accounts.js";
import type { Database, Queryable } from "./client.js";
import { inTransaction } from "./sessions.js";
import { sql } from "./sql.js";

/** The writer's grants on 0152's tables (D-067 allow-list, roles.ts). */
export const SITE_PUBLIC_ACCESS_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Made once per site, then changed; never deleted.
    site_public_access: Object.freeze(["INSERT", "UPDATE"]),
    // The change log: insert only.
    site_public_access_events: Object.freeze(["INSERT"]),
    // Made at a visitor's unlock; deleted when the setting leaves password and by the cleanup.
    site_visitor_unlocks: Object.freeze(["INSERT", "DELETE"]),
  });

/** A site's public access as stored, and what the public side must do. */
export interface PublicAccessState {
  /** The setting (`open` when never set). */
  readonly access: PublicAccess;
  /** Its version (0: never set). */
  readonly version: number;
  /** Whether the site has a password now (D-128). */
  readonly passwordSet: boolean;
  /** What visitors get: `password` with no password set is `restricted`. */
  readonly effective: PublicAccess;
}

/** The site's public access, or `undefined` for a site that isn't the organization's. */
export async function readPublicAccess(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<PublicAccessState | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  const [row] = await db.rows<{
    access: string | null;
    version: number | null;
    password_set: boolean;
  }>(sql`
    SELECT a.access, a.version, coalesce(p.password_hash IS NOT NULL, false) AS password_set
    FROM public.sites s
    LEFT JOIN public.site_public_access a
      ON a.organization_id = s.organization_id AND a.site_id = s.id
    LEFT JOIN public.site_passwords p ON p.organization_id = s.organization_id AND p.site_id = s.id
    WHERE s.organization_id = ${organizationId}::uuid AND s.id = ${siteId}::uuid`);
  if (row === undefined) return undefined;
  // Anything unreadable closes the site rather than opening it.
  const access: PublicAccess =
    row.access === null ? "open" : isPublicAccess(row.access) ? row.access : "restricted";
  const effective: PublicAccess =
    access === "password" && !row.password_set ? "restricted" : access;
  return Object.freeze({
    access,
    version: row.version ?? 0,
    passwordSet: row.password_set,
    effective,
  });
}

/**
 * Stores a site's public access (already permitted by the caller) if it is
 * still at `expectedVersion` (0: never set); `version_conflict` otherwise.
 * Logs the change, and when it isn't `password` ends every visitor's
 * unlock of the site. Run it in the caller's transaction.
 */
export async function writePublicAccess(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  access: PublicAccess,
  expectedVersion: number,
  changedBy: UserId,
): Promise<Validated<{ readonly version: number }>> {
  const [row] =
    expectedVersion === 0
      ? await tx.rows<{ version: number }>(sql`
          INSERT INTO public.site_public_access (organization_id, site_id, access, version, changed_by)
          VALUES (${organizationId}::uuid, ${siteId}::uuid, ${access}, 1, ${changedBy}::uuid)
          ON CONFLICT (organization_id, site_id) DO NOTHING
          RETURNING version`)
      : await tx.rows<{ version: number }>(sql`
          UPDATE public.site_public_access
          SET access = ${access}, version = version + 1, changed_by = ${changedBy}::uuid,
              changed_at = clock_timestamp()
          WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
            AND version = ${expectedVersion}
          RETURNING version`);
  if (row === undefined) {
    return {
      ok: false,
      issues: [
        issue(
          ["expectedVersion"],
          "version_conflict",
          "The site's public access was changed by someone else meanwhile. Read it again.",
        ),
      ],
    };
  }
  await tx.execute(sql`
    INSERT INTO public.site_public_access_events
      (organization_id, id, actor_id, site_id, access, version)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${changedBy}::uuid, ${siteId}::uuid,
            ${access}, ${row.version})`);
  if (access !== "password") {
    await tx.execute(sql`
      DELETE FROM public.site_visitor_unlocks
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  }
  return { ok: true, value: Object.freeze({ version: row.version }) };
}

/** What `unlockSiteForVisitor` answers. */
export type VisitorUnlockResult =
  | {
      readonly ok: true;
      /** The new token, for the host-only cookie only (never a log or a page). */
      readonly token: string;
      readonly expiresAt: string;
    }
  | {
      readonly ok: false;
      readonly code:
        | "invalid_request"
        | "unknown_site"
        | "not_locked"
        | "restricted"
        | "wrong_password"
        | "password_changed"
        | "busy";
    }
  | { readonly ok: false; readonly code: "throttled"; readonly retryAfterSeconds: number };

/**
 * A visitor's try at a `password` site's password (D-152). `address` is the
 * visitor's address as the server read it (the trusted proxy's, D-051).
 * `not_locked` for an open site, `restricted` for a closed one (or
 * `password` with no password set): nothing is counted then. Otherwise the
 * try is counted before the password is checked; a wait is `throttled`.
 */
export async function unlockSiteForVisitor(
  db: Database,
  input: {
    readonly organizationId: OrganizationId;
    readonly siteId: SiteId;
    readonly password: unknown;
    readonly address: unknown;
  },
): Promise<VisitorUnlockResult> {
  const { organizationId, siteId, password, address } = input;
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || typeof password !== "string") {
    return Object.freeze({ ok: false, code: "invalid_request" });
  }
  const state = await readPublicAccess(db, organizationId, siteId);
  if (state === undefined) return Object.freeze({ ok: false, code: "unknown_site" });
  if (state.effective === "open") return Object.freeze({ ok: false, code: "not_locked" });
  if (state.effective === "restricted") return Object.freeze({ ok: false, code: "restricted" });
  const [site] = await db.rows<{ hash: string | null; version: number }>(sql`
    SELECT password_hash AS hash, version FROM public.site_passwords
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  if (site?.hash == null) return Object.freeze({ ok: false, code: "restricted" });
  const attempt = await takeAttempt(
    db,
    visitorThrottleKey(address),
    siteThrottlePublicKey(siteId),
    { account: VISITOR_THROTTLE, source: SITE_PUBLIC_THROTTLE },
  );
  if (!attempt.allowed) {
    return Object.freeze({
      ok: false,
      code: "throttled",
      retryAfterSeconds: attempt.retryAfterSeconds,
    });
  }
  // In key order, as the counting locks them.
  const counted = [...attempt.counted].sort((a, b) => (a.key < b.key ? -1 : 1));
  // A try never checked, or a right password whose unlock wasn't recorded,
  // was no wrong try: both counters give it back, their times too (S-091,
  // S-114), as they do for staff (site-passwords.ts).
  const notCounted = (): Promise<void> =>
    inTransaction(db, async (tx) => {
      for (const one of counted) await giveBack(tx, one);
    });
  let check;
  try {
    check = await verifyPassword(password, site.hash);
  } catch (error) {
    if (error instanceof PasswordWorkBusyError) {
      await notCounted();
      return Object.freeze({ ok: false, code: "busy" });
    }
    throw error;
  }
  if (!check.ok) return Object.freeze({ ok: false, code: "wrong_password" });
  const version = site.version;
  const token = newVisitorToken();
  const unlocked = await inTransaction(db, async (tx): Promise<VisitorUnlockResult> => {
    const [current] = await tx.rows<{ version: number }>(sql`
      SELECT version FROM public.site_passwords
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND password_hash IS NOT NULL
      FOR SHARE`);
    const [access] = await tx.rows<{ access: string }>(sql`
      SELECT access FROM public.site_public_access
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      FOR SHARE`);
    if (current?.version !== version || access?.access !== "password") {
      return Object.freeze({ ok: false, code: "password_changed" });
    }
    const [made] = await tx.rows<{ expires_at: string }>(sql`
      INSERT INTO public.site_visitor_unlocks
        (token_hash, organization_id, site_id, password_version, created_at, expires_at)
      SELECT ${hashVisitorToken(token)}, ${organizationId}::uuid, ${siteId}::uuid, ${version},
             t.at, t.at + make_interval(secs => ${VISITOR_UNLOCK_SECONDS})
      -- One reading of the clock for both: the column's own default is read
      -- before the end is worked out, and an end a microsecond past seven
      -- days from it fails the table's check (the merge train's gate).
      FROM (SELECT clock_timestamp() AS at) t
      RETURNING to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at`);
    // The visitor's counter starts again; the site's gives back this try and
    // its time, so visitors who know the password don't keep each other
    // waiting after someone else's wrong tries.
    for (const one of counted) await giveBack(tx, one);
    await tx.execute(sql`
      DELETE FROM public.sign_in_throttles WHERE key = ${visitorThrottleKey(address)}`);
    return Object.freeze({ ok: true, token, expiresAt: made?.expires_at ?? "" });
  });
  if (!unlocked.ok) await notCounted().catch(() => undefined);
  return unlocked;
}

/**
 * Whether `token` (the visitor's cookie) unlocks the site now: its unlock is
 * for this site, under the current password version, not past its end, and
 * the site's public access is still `password`. Anything else is `false`.
 */
export async function visitorUnlocked(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  token: unknown,
): Promise<boolean> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isVisitorToken(token)) {
    return false;
  }
  const rows = await db.rows<{ one: number }>(sql`
    SELECT 1 AS one
    FROM public.site_visitor_unlocks u
    JOIN public.site_passwords p
      ON p.organization_id = u.organization_id AND p.site_id = u.site_id
    JOIN public.site_public_access a
      ON a.organization_id = u.organization_id AND a.site_id = u.site_id
    WHERE u.token_hash = ${hashVisitorToken(token)}
      AND u.organization_id = ${organizationId}::uuid AND u.site_id = ${siteId}::uuid
      AND u.expires_at > clock_timestamp()
      AND p.password_hash IS NOT NULL AND p.version = u.password_version
      AND a.access = 'password'`);
  return rows.length > 0;
}

/** Deletes visitors' unlocks that have ended (time, or a password changed since). */
export async function deleteEndedVisitorUnlocks(db: Queryable): Promise<number> {
  return db.execute(sql`
    DELETE FROM public.site_visitor_unlocks u
    WHERE u.expires_at <= clock_timestamp()
       OR NOT EXISTS (
         SELECT 1 FROM public.site_passwords p
         WHERE p.organization_id = u.organization_id AND p.site_id = u.site_id
           AND p.password_hash IS NOT NULL AND p.version = u.password_version)`);
}
