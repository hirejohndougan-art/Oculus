/**
 * Site passwords (T-019d1, D-019, D-052 "Site passwords", D-128). The
 * tables are `0072_site_passwords.sql`'s; the password rule and throttle
 * keys are core's `site-passwords.ts`.
 *
 * - **Setting, changing and removing** a site's password
 *   (`setSitePassword`, `removeSitePassword`) is for a system manager acting
 *   from their own full session with their password entered in the last 10
 *   minutes (D-052's rule for sensitive changes). The new password is
 *   checked (core's `checkNewSitePassword`: 15 characters, the site's and
 *   organization's words) and hashed as a person's. Each change raises the
 *   site's password version, ends every unlock of the site and is written
 *   to `site_password_events`. The password and its hash never leave this
 *   module: no reply, log or event holds them.
 * - **Unlocking** (`unlockSite`): a signed-in person who may open the site
 *   (a system manager, or a role on it, as the site selector lists) types
 *   its password. The attempt is counted first on the person's counter for
 *   the site and the site's own (core's `SITE_USER_THROTTLE` and
 *   `SITE_THROTTLE`; growing waits, never a lockout); a wrong password is
 *   logged (`unlock_failed`); the right one records an unlock (the session,
 *   the site and the password version) and gives the session a **new
 *   token** (ASVS 5.0 7.2.4), in one transaction, and is logged
 *   (`unlocked`). The unlock ends with the session or when the password
 *   changes.
 * - **Checking** (`siteUnlocked`, `lockedSites`): whether a session may use
 *   a site now: yes if the site has no password, otherwise only with an
 *   unlock under the current version. The service layer asks this for every
 *   request on a site (T-019d2).
 * - **A stored hash today's settings no longer accept** (S-091): a site's
 *   hash is never replaced at an unlock, as a person's is at sign-in
 *   (0072 raises the version with every change of the row, which would end
 *   everyone's unlocks, and the database couldn't tell a re-hash from a new
 *   password). `readSiteProtection` says how the hash stands (`stored`) so
 *   the settings screen can ask a system manager to set the password again
 *   while the old settings are still accepted; once they aren't, `unlockSite`
 *   answers `password_unusable` without counting or checking anything.
 *
 * Database failures become the same fixed refusals as sessions.ts's
 * (`retry`, `timeout`, `database_unavailable`); programming errors throw.
 */
import { randomUUID } from "node:crypto";
import {
  PasswordWorkBusyError,
  SITE_THROTTLE,
  SITE_USER_THROTTLE,
  checkNewSitePassword,
  hashPassword,
  isOrganizationId,
  isPasswordHash,
  passwordHashNeedsRehash,
  isSessionId,
  isSiteId,
  siteThrottleKey,
  siteThrottleUserKey,
  verifyPassword,
  type OrganizationId,
  type SessionId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import { giveBack, takeAttempt } from "./accounts.js";
import type { Database, Queryable } from "./client.js";
import {
  NO_SESSION,
  callOptions,
  hasOnly,
  inTransaction,
  own,
  readActingSession,
  refused,
  refusedFor,
  resolveSession,
  rotateSession,
  tokenHash,
  type FullSession,
  type SessionCallOptions,
} from "./sessions.js";
import { sql } from "./sql.js";

/** The writer's grants on the site password tables (D-067 allow-list, roles.ts). */
export const SITE_PASSWORD_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Made once per site, then changed (UPDATE also for the unlock trigger's FOR SHARE).
    site_passwords: Object.freeze(["INSERT", "UPDATE"]),
    // Made at an unlock, removed when the password changes or the site is unlocked again.
    session_site_unlocks: Object.freeze(["INSERT", "DELETE"]),
    // The change log: insert only.
    site_password_events: Object.freeze(["INSERT"]),
  });

type Refusal = Extract<Validated<never>, { ok: false }>;

function refusal(code: string, message: string): Refusal {
  return refused<never>(code, message) as Refusal;
}

/** A site's password state, without the hash. */
export interface SiteProtection {
  /** Whether the site has a password now. */
  readonly protected: boolean;
  /** Its password version (0 if it never had one). */
  readonly version: number;
  /**
   * How the stored hash stands against today's settings (S-091; never the
   * hash): `none` without a password; `current`; `outdated` when it was
   * made with older settings that are still accepted (set the password
   * again before they are dropped); `unusable` when it can't be checked
   * any more, so nobody can unlock the site until the password is set again.
   */
  readonly stored: "none" | "current" | "outdated" | "unusable";
}

function storedAs(hash: string | null): SiteProtection["stored"] {
  if (hash === null) return "none";
  if (!isPasswordHash(hash)) return "unusable";
  return passwordHashNeedsRehash(hash) ? "outdated" : "current";
}

const BUSY_MESSAGE = "The server is busy. Try again in a moment.";
const SITE_UNKNOWN = "There is no such site.";
const NOT_PERMITTED = "Only a system manager can change a site's password.";
const REAUTH = "Enter your own password again to change a site's password.";

/** The site's password state (no hash), or `undefined` for a site that doesn't exist. */
export async function readSiteProtection(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<SiteProtection | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  // The hash is read to judge its settings and goes no further.
  const [row] = await db.rows<{ hash: string | null; version: number | null }>(sql`
    SELECT p.password_hash AS hash, p.version
    FROM public.sites s
    LEFT JOIN public.site_passwords p ON p.organization_id = s.organization_id AND p.site_id = s.id
    WHERE s.organization_id = ${organizationId}::uuid AND s.id = ${siteId}::uuid`);
  if (row === undefined) return undefined;
  return Object.freeze({
    protected: row.hash !== null,
    version: row.version ?? 0,
    stored: storedAs(row.hash),
  });
}

function siteInput(
  input: unknown,
  extra: readonly string[],
): { organizationId: OrganizationId; siteId: SiteId } | undefined {
  const organizationId = own(input, "organizationId");
  const siteId = own(input, "siteId");
  if (!hasOnly(input, ["organizationId", "siteId", ...extra])) return undefined;
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) return undefined;
  return { organizationId, siteId };
}

async function insertEvent(
  tx: Queryable,
  event: {
    organizationId: OrganizationId;
    siteId: SiteId;
    actorId: UserId;
    kind: "password_set" | "password_removed" | "unlock_failed" | "unlocked";
    version: number;
  },
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.site_password_events
      (organization_id, id, actor_id, site_id, kind, password_version)
    VALUES (${event.organizationId}::uuid, ${randomUUID()}::uuid, ${event.actorId}::uuid,
            ${event.siteId}::uuid, ${event.kind}, ${event.version})`);
}

/**
 * The acting system manager, if `hash` is a live full session of one who
 * entered their password in the last 10 minutes; otherwise the refusal.
 */
async function actingManager(
  tx: Queryable,
  hash: Uint8Array,
): Promise<{ ok: true; userId: UserId } | Refusal> {
  const admin = await readActingSession(tx, hash);
  if (admin === undefined) return refusal(NO_SESSION.code, NO_SESSION.message);
  if (!admin.systemAdmin) return refusal("not_permitted", NOT_PERMITTED);
  if (!admin.recent) return refusal("reauthentication_required", REAUTH);
  return { ok: true, userId: admin.userId };
}

/**
 * Sets or changes a site's password: `{ organizationId, siteId, password }`,
 * for a system manager's recently re-authenticated session (`adminToken`).
 * Refusals: `invalid_request`, `no_session`, `not_permitted`,
 * `reauthentication_required`, `unknown_site`, the password rule's codes,
 * `busy` (too many password hashes at once) and the database failures.
 * Returns the new version.
 */
export async function setSitePassword(
  db: Database,
  adminToken: unknown,
  input: unknown,
  options: SessionCallOptions = {},
): Promise<Validated<{ readonly version: number }>> {
  const call = callOptions(options);
  const site = siteInput(input, ["password"]);
  const password = own(input, "password");
  if (site === undefined) {
    return refused("invalid_request", "Give the organization, the site and the password only.");
  }
  const hash = tokenHash(adminToken);
  if (hash === undefined) return refused(NO_SESSION.code, NO_SESSION.message);
  let names: { site: string; organization: string } | undefined;
  try {
    // Who is asking and where, before any password work.
    const first = await inTransaction(db, async (tx) => {
      const acting = await actingManager(tx, hash);
      if (!acting.ok) return acting;
      const [row] = await tx.rows<{ site: string; organization: string }>(sql`
        SELECT s.name AS site, o.name AS organization
        FROM public.sites s JOIN public.organizations o ON o.id = s.organization_id
        WHERE s.organization_id = ${site.organizationId}::uuid AND s.id = ${site.siteId}::uuid`);
      if (row === undefined) return refused<never>("unknown_site", SITE_UNKNOWN);
      names = row;
      return { ok: true as const };
    });
    if (!first.ok) return first;
  } catch (error) {
    return refusedFor(error, call);
  }
  if (names === undefined) return refused("unknown_site", SITE_UNKNOWN);
  const checked = checkNewSitePassword(password, {
    organizationName: names.organization,
    siteName: names.site,
  });
  if (!checked.ok) return checked;
  let stored: string;
  try {
    stored = await hashPassword(checked.value);
  } catch (error) {
    if (error instanceof PasswordWorkBusyError) return refused("busy", BUSY_MESSAGE);
    throw error;
  }
  try {
    return await inTransaction(db, async (tx) => {
      const acting = await actingManager(tx, hash);
      if (!acting.ok) return acting;
      const [row] = await tx.rows<{ version: number }>(sql`
        INSERT INTO public.site_passwords (organization_id, site_id, password_hash, version, set_by)
        SELECT s.organization_id, s.id, ${stored}, 1, ${acting.userId}::uuid
        FROM public.sites s
        WHERE s.organization_id = ${site.organizationId}::uuid AND s.id = ${site.siteId}::uuid
        ON CONFLICT (organization_id, site_id) DO UPDATE
          SET password_hash = EXCLUDED.password_hash,
              version = public.site_passwords.version + 1,
              set_by = EXCLUDED.set_by, set_at = clock_timestamp()
        RETURNING version`);
      if (row === undefined)
        return refused<{ readonly version: number }>("unknown_site", SITE_UNKNOWN);
      await endUnlocks(tx, site.organizationId, site.siteId);
      await insertEvent(tx, {
        ...site,
        actorId: acting.userId,
        kind: "password_set",
        version: row.version,
      });
      return { ok: true, value: Object.freeze({ version: row.version }) };
    });
  } catch (error) {
    return refusedFor(error, call);
  }
}

/**
 * Removes a site's password (`{ organizationId, siteId }`), for a system
 * manager as `setSitePassword`. The version still goes up, so an unlock
 * under the old password never counts again if a password is set later.
 * `not_protected` if the site has none.
 */
export async function removeSitePassword(
  db: Database,
  adminToken: unknown,
  input: unknown,
  options: SessionCallOptions = {},
): Promise<Validated<{ readonly version: number }>> {
  const call = callOptions(options);
  const site = siteInput(input, []);
  if (site === undefined)
    return refused("invalid_request", "Give the organization and the site only.");
  const hash = tokenHash(adminToken);
  if (hash === undefined) return refused(NO_SESSION.code, NO_SESSION.message);
  try {
    return await inTransaction(db, async (tx) => {
      const acting = await actingManager(tx, hash);
      if (!acting.ok) return acting;
      const [row] = await tx.rows<{ version: number }>(sql`
        UPDATE public.site_passwords
        SET password_hash = NULL, version = version + 1, set_by = ${acting.userId}::uuid,
            set_at = clock_timestamp()
        WHERE organization_id = ${site.organizationId}::uuid AND site_id = ${site.siteId}::uuid
          AND password_hash IS NOT NULL
        RETURNING version`);
      if (row === undefined) {
        const known = await tx.rows(sql`
          SELECT 1 FROM public.sites
          WHERE organization_id = ${site.organizationId}::uuid AND id = ${site.siteId}::uuid`);
        return known.length === 0
          ? refused<{ readonly version: number }>("unknown_site", SITE_UNKNOWN)
          : refused<{ readonly version: number }>("not_protected", "That site has no password.");
      }
      await endUnlocks(tx, site.organizationId, site.siteId);
      await insertEvent(tx, {
        ...site,
        actorId: acting.userId,
        kind: "password_removed",
        version: row.version,
      });
      return { ok: true, value: Object.freeze({ version: row.version }) };
    });
  } catch (error) {
    return refusedFor(error, call);
  }
}

async function endUnlocks(tx: Queryable, organizationId: OrganizationId, siteId: SiteId) {
  await tx.execute(sql`
    DELETE FROM public.session_site_unlocks
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
}

/**
 * Locks the site's two counters in key order, as `takeAttempt` does, so an
 * unlock and another try sent at once never wait on each other's rows.
 */
async function lockSiteCounters(tx: Queryable, siteId: SiteId, userId: UserId): Promise<void> {
  await tx.rows(sql`
    SELECT 1 FROM public.sign_in_throttles
    WHERE key IN (${siteThrottleUserKey(siteId, userId)}, ${siteThrottleKey(siteId)})
    ORDER BY key FOR UPDATE`);
}

/** What `unlockSite` answers. */
export type UnlockResult =
  | {
      readonly ok: true;
      /** The session's new token: the old one no longer works. */
      readonly token: string;
      readonly session: FullSession;
    }
  | {
      readonly ok: false;
      readonly code:
        | "invalid_request"
        | "no_session"
        | "unknown_site"
        | "not_protected"
        | "wrong_password"
        | "password_changed"
        | "password_unusable"
        | "busy"
        | "internal_error"
        | "retry"
        | "timeout"
        | "database_unavailable";
      readonly message: string;
    }
  | {
      readonly ok: false;
      readonly code: "throttled";
      readonly message: string;
      readonly retryAfterSeconds: number;
    };

function failed(code: Exclude<UnlockResult, { ok: true }>["code"], message: string): UnlockResult {
  return Object.freeze({ ok: false, code, message }) as UnlockResult;
}

/** The reply when the stored hash can't be checked any more (S-091). */
export const UNUSABLE_SITE_PASSWORD =
  "This site's password has to be set again by a system manager before anyone can enter it.";

/** One reply for a wrong password, whoever is asking. */
export const WRONG_SITE_PASSWORD = "That isn't this site's password.";

/**
 * Unlocks `{ siteId, password }` in the session `token` works in (D-052):
 * the site must be in the session's organization and one the person may
 * open; a site with no password is `not_protected`, and a site they can't
 * open the same `unknown_site` as one that doesn't exist. The attempt is
 * counted before the password is checked; a wait gives `throttled` with
 * `retryAfterSeconds` and checks nothing. The right password ends any older
 * unlock of the site in this session, records the new one, rotates the
 * token and clears the person's counter for the site, in one transaction;
 * if the password changed meanwhile, `password_changed` and nothing is
 * recorded. A stored hash today's settings don't accept is
 * `password_unusable`: no password could match it, so nothing is counted,
 * checked or logged.
 */
export async function unlockSite(
  db: Database,
  token: unknown,
  input: unknown,
  options: SessionCallOptions = {},
): Promise<UnlockResult> {
  const call = callOptions(options);
  const siteId = own(input, "siteId");
  const password = own(input, "password");
  if (
    !hasOnly(input, ["siteId", "password"]) ||
    !isSiteId(siteId) ||
    typeof password !== "string"
  ) {
    return failed("invalid_request", "Give the site and its password only.");
  }
  const resolved = await resolveSession(db, token, call);
  if (!resolved.ok) return failed(resolved.code, resolved.message);
  const session = resolved.session;
  const organizationId = session.organizationId;
  try {
    const [site] = await db.rows<{ hash: string | null; version: number | null }>(sql`
      SELECT p.password_hash AS hash, p.version
      FROM public.sites s
      JOIN public.users u ON u.id = ${session.userId}::uuid AND u.disabled_at IS NULL
      LEFT JOIN public.site_passwords p ON p.organization_id = s.organization_id AND p.site_id = s.id
      WHERE s.organization_id = ${organizationId}::uuid AND s.id = ${siteId}::uuid
        AND (u.system_admin OR EXISTS (
          SELECT 1 FROM public.role_assignments a
          JOIN public.organization_members m
            ON m.organization_id = a.organization_id AND m.user_id = a.user_id
          WHERE a.organization_id = s.organization_id AND a.user_id = u.id
            AND (a.site_id IS NULL OR a.site_id = s.id)))`);
    if (site === undefined) return failed("unknown_site", SITE_UNKNOWN);
    if (site.hash === null || site.version === null) {
      return failed("not_protected", "That site has no password; open it as it is.");
    }
    if (!isPasswordHash(site.hash)) return failed("password_unusable", UNUSABLE_SITE_PASSWORD);
    const attempt = await takeAttempt(
      db,
      siteThrottleUserKey(siteId, session.userId),
      siteThrottleKey(siteId),
      { account: SITE_USER_THROTTLE, source: SITE_THROTTLE },
    );
    if (!attempt.allowed) {
      return Object.freeze({
        ok: false,
        code: "throttled",
        message: `Too many tries. Wait ${String(attempt.retryAfterSeconds)} seconds and try again.`,
        retryAfterSeconds: attempt.retryAfterSeconds,
      });
    }
    let check;
    try {
      check = await verifyPassword(password, site.hash);
    } catch (error) {
      if (error instanceof PasswordWorkBusyError) {
        // Counted up front but never checked: taken back, as sign-in does,
        // each counter's time too (S-091).
        await inTransaction(db, async (tx) => {
          await lockSiteCounters(tx, siteId, session.userId);
          for (const counted of attempt.counted) await giveBack(tx, counted);
        });
        return failed("busy", BUSY_MESSAGE);
      }
      throw error;
    }
    const version = site.version;
    const event = { organizationId, siteId, actorId: session.userId, version };
    if (!check.ok) {
      await insertEvent(db, { ...event, kind: "unlock_failed" });
      return failed("wrong_password", WRONG_SITE_PASSWORD);
    }
    // A right password whose unlock isn't recorded (the password changed
    // meanwhile, the session ended, or the database refused) was no wrong
    // try: both counters give it back, their times too (S-114). In a
    // transaction of its own, since the unlock's own was rolled back or
    // holds nothing of the counters.
    const notCounted = (): Promise<void> =>
      inTransaction(db, async (tx) => {
        await lockSiteCounters(tx, siteId, session.userId);
        for (const counted of attempt.counted) await giveBack(tx, counted);
      });
    const recordUnlock = (): Promise<UnlockResult> =>
      inTransaction(db, async (tx): Promise<UnlockResult> => {
        const [current] = await tx.rows<{ version: number }>(sql`
        SELECT version FROM public.site_passwords
        WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
          AND password_hash IS NOT NULL
        FOR SHARE`);
        if (current?.version !== version) {
          return failed("password_changed", "The site's password changed just now. Try again.");
        }
        const rotated = await rotateSession(tx, token, call);
        if (!rotated.ok) return failed(rotated.code, rotated.message);
        await tx.execute(sql`
        DELETE FROM public.session_site_unlocks
        WHERE session_id = ${session.sessionId}::uuid AND site_id = ${siteId}::uuid`);
        await tx.execute(sql`
        INSERT INTO public.session_site_unlocks (session_id, organization_id, site_id, password_version)
        VALUES (${session.sessionId}::uuid, ${organizationId}::uuid, ${siteId}::uuid, ${version})`);
        await insertEvent(tx, { ...event, kind: "unlocked" });
        // The person's counter starts again; the site's gives back this
        // attempt and its time (S-091): a right password neither counts
        // against the site nor starts its wait or its quiet hour again, so
        // colleagues who know the password don't keep each other waiting
        // after someone else's wrong tries.
        await lockSiteCounters(tx, siteId, session.userId);
        await tx.execute(sql`
        DELETE FROM public.sign_in_throttles
        WHERE key = ${siteThrottleUserKey(siteId, session.userId)}`);
        const siteKey = siteThrottleKey(siteId);
        for (const counted of attempt.counted) {
          if (counted.key === siteKey) await giveBack(tx, counted);
        }
        return Object.freeze({ ok: true, token: rotated.token, session: rotated.session });
      });
    let outcome: UnlockResult;
    try {
      outcome = await recordUnlock();
    } catch (error) {
      // Best effort: the error that stopped the unlock is the one to answer with.
      await notCounted().catch(() => undefined);
      throw error;
    }
    if (!outcome.ok) await notCounted().catch(() => undefined);
    return outcome;
  } catch (error) {
    const refusal = refusedFor(error, call);
    const issue = refusal.ok ? undefined : refusal.issues[0];
    return failed(
      (issue?.code ?? "database_unavailable") as Exclude<UnlockResult, { ok: true }>["code"],
      issue?.message ?? "",
    );
  }
}

/**
 * Whether the session may use the site now (D-052): the site has no
 * password, or the session unlocked it under the current one. A site that
 * doesn't exist is `false`. It doesn't check the session itself (a site
 * with no password is open whatever `sessionId` is, and an ended session's
 * unlocks stay until the cleanup removes it), so call it only for a session
 * `resolveSession` has just answered for.
 */
export async function siteUnlocked(
  db: Queryable,
  sessionId: SessionId,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<boolean> {
  if (!isSessionId(sessionId) || !isOrganizationId(organizationId) || !isSiteId(siteId)) {
    return false;
  }
  const [row] = await db.rows<{ open: boolean }>(sql`
    SELECT p.password_hash IS NULL OR EXISTS (
             SELECT 1 FROM public.session_site_unlocks u
             WHERE u.session_id = ${sessionId}::uuid AND u.organization_id = p.organization_id
               AND u.site_id = p.site_id AND u.password_version = p.version) AS open
    FROM public.sites s
    LEFT JOIN public.site_passwords p ON p.organization_id = s.organization_id AND p.site_id = s.id
    WHERE s.organization_id = ${organizationId}::uuid AND s.id = ${siteId}::uuid`);
  return row?.open === true;
}

/**
 * The organization's sites that have a password the session hasn't
 * unlocked under its current version, in ID order: for the site selector
 * to mark. Only sites the session's own person may open (a system manager,
 * or a role on the site or on every site, as `unlockSite` and the selector
 * decide), so nobody learns which other sites have a password; none for a
 * session that doesn't exist.
 */
export async function lockedSites(
  db: Queryable,
  sessionId: SessionId,
  organizationId: OrganizationId,
): Promise<readonly SiteId[]> {
  if (!isSessionId(sessionId) || !isOrganizationId(organizationId)) return [];
  const rows = await db.rows<{ site_id: SiteId }>(sql`
    SELECT p.site_id::text AS site_id
    FROM public.site_passwords p
    WHERE p.organization_id = ${organizationId}::uuid AND p.password_hash IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.session_site_unlocks u
        WHERE u.session_id = ${sessionId}::uuid AND u.organization_id = p.organization_id
          AND u.site_id = p.site_id AND u.password_version = p.version)
      AND EXISTS (
        SELECT 1 FROM public.sessions s
        JOIN public.users x ON x.id = s.user_id AND x.disabled_at IS NULL
        WHERE s.id = ${sessionId}::uuid
          AND (x.system_admin OR EXISTS (
            SELECT 1 FROM public.role_assignments a
            JOIN public.organization_members m
              ON m.organization_id = a.organization_id AND m.user_id = a.user_id
            WHERE a.organization_id = p.organization_id AND a.user_id = x.id
              AND (a.site_id IS NULL OR a.site_id = p.site_id))))
    ORDER BY p.site_id`);
  return Object.freeze(rows.map((r) => r.site_id));
}
