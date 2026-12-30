/**
 * User accounts, invitations and password sign-in (T-036, D-019, D-052,
 * D-068). The tables are `0009_users.sql`'s; the rules are core's
 * (`accounts.ts`, `passwords.ts`, `sign-in-throttle.ts`).
 *
 * - **No public sign-up.** `createFirstSystemAdmin` makes the install's one
 *   bootstrap account while there are no users at all; every other account
 *   comes from `acceptInvitation`, for an invitation a system admin made
 *   with `createInvitation`. A person who already has an account joins
 *   another organization with `acceptInvitationForUser`, which needs their
 *   user ID from a completed sign-in (T-037's session), never from a form.
 * - **Invitations** are bound to one organization and one email address,
 *   stored only as the SHA-256 of their token, single-use, and expire (7
 *   days by default, 14 at most). Every reason an invitation can't be used
 *   (unknown, expired, used, revoked, another organization, another
 *   address, a malformed token) gives the same `invalid_invitation`.
 * - **`signIn`** checks the throttle counters first (one per address typed,
 *   one per client address), counting the attempt up front; then reads the
 *   user and checks the password against its hash, or against the dummy
 *   hash for an unknown address, so both cost one scrypt run and give the
 *   same `invalid_credentials`. A disabled account, one with no access to
 *   the organization asked for, and one with no organization at all are
 *   refused the same way. Success says the second step is still to come
 *   (`secondStep: "required"`, D-052; T-038 builds it): **T-037 must not
 *   give a full session on this result alone.**
 *
 * Who may invite is, until T-041's roles, a system admin (D-019). Every
 * function takes the acting user's ID from the caller's verified session,
 * never from a request.
 */
import {
  ACCOUNT_THROTTLE,
  DEFAULT_INVITATION_SECONDS,
  MAX_INVITATION_SECONDS,
  MIN_INVITATION_SECONDS,
  KNOWN_SOURCE_SECONDS,
  MAX_KNOWN_SOURCES,
  OTHER_SOURCE_KEY,
  PasswordWorkBusyError,
  RESET_ACCOUNT_THROTTLE,
  RESET_NETWORK_THROTTLE,
  RESET_SOURCE_THROTTLE,
  SOURCE_THROTTLE,
  SITE_PUBLIC_THROTTLE,
  SITE_THROTTLE,
  SITE_USER_THROTTLE,
  VISITOR_THROTTLE,
  checkNewPassword,
  decideSignInAttempt,
  startPasswordWork,
  hashInvitationToken,
  hashPassword,
  isInvitationId,
  isInvitationToken,
  isOrganizationId,
  isPlainObject,
  isUserId,
  newInvitationId,
  newInvitationToken,
  newRecordId,
  newUserId,
  normalizeEmail,
  passwordText,
  resetThrottleAccountKey,
  throttleAccountKey,
  throttleAttempt,
  throttleReauthKey,
  throttleSourceKey,
  validateDisplayName,
  verifyPassword,
  type InvitationId,
  type Issue,
  type OrganizationId,
  type PasswordCheck,
  type RecordId,
  type SiteId,
  type ThrottleRule,
  type ThrottleState,
  type UserId,
  type Validated,
} from "@oculus/core";
import { deleteInBatches, type CleanupBatches } from "./batched-delete.js";
import { isDatabaseFailure, type Database, type Queryable } from "./client.js";
import { insertPeopleEvent } from "./people.js";
import { insertRoleAssignment, lockPeopleForRoleChange } from "./permissions.js";
import { sql } from "./sql.js";

/**
 * What the writer role needs on this module's tables, beyond SELECT on
 * every table (D-068). Part of `WRITER_PRIVILEGES` (roles.ts, D-067). `UPDATE` on `sign_in_throttles` is also what `SELECT … FOR UPDATE`
 * needs. Nothing deletes users, invitations or memberships.
 */
export const ACCOUNT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  users: Object.freeze(["INSERT", "UPDATE"]),
  invitations: Object.freeze(["INSERT", "UPDATE"]),
  // The role an invitation gives (S-473): written with it, never changed.
  invitation_roles: Object.freeze(["INSERT"]),
  organization_members: Object.freeze(["INSERT"]),
  sign_in_throttles: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  // Known addresses (S-018): recorded after a whole sign-in (S-044), counted
  // like the counters above, deleted by the cleanup.
  sign_in_known_sources: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  // T-150a (D-301): who was made a system manager, only ever added to.
  system_manager_grants: Object.freeze(["INSERT"]),
});

/** The longest a typed email may be before the request itself is refused. */
const MAX_TYPED_EMAIL = 1024;
/** The longest a typed password may be (in UTF-16 units) before the request is refused. */
const MAX_TYPED_PASSWORD = 4096;

// ---------------------------------------------------------------------------
// Small helpers

/** An own data property of a plain object, never a getter's result. */
function own(input: unknown, key: string): unknown {
  if (!isPlainObject(input)) return undefined;
  const d = Object.getOwnPropertyDescriptor(input, key);
  return d !== undefined && "value" in d ? (d.value as unknown) : undefined;
}

function hasOnly(input: unknown, keys: readonly string[]): boolean {
  if (!isPlainObject(input)) return false;
  return Reflect.ownKeys(input).every((k) => typeof k === "string" && keys.includes(k));
}

function refused<T>(code: string, message: string, path: (string | number)[] = []): Validated<T> {
  return { ok: false, issues: [{ path, code, message }] };
}

function refusedWith<T>(issues: readonly Issue[]): Validated<T> {
  return { ok: false, issues };
}

function sqlState(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const { code } = error as { code?: unknown };
  return typeof code === "string" ? code : undefined;
}

function constraintOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const { constraint } = error as { constraint?: unknown };
  return typeof constraint === "string" ? constraint : undefined;
}

const RETRYABLE = new Set(["40P01", "40001"]);

/** Runs `work` in a transaction, again (up to 3 times) after a deadlock or serialization failure. */
async function inTransaction<T>(db: Database, work: (tx: Queryable) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.transaction(work);
    } catch (error) {
      if (attempt >= 3 || !RETRYABLE.has(sqlState(error) ?? "")) throw error;
    }
  }
}

const BUSY_MESSAGE = "Too many sign-ins are being checked right now. Try again in a moment.";

// ---------------------------------------------------------------------------
// The first system admin

/** What `createFirstSystemAdmin` takes. */
export interface FirstSystemAdmin {
  readonly email: string;
  readonly displayName: string;
  readonly password: string;
}

/**
 * Makes the install's first system admin, without an invitation, only while
 * there are no users at all (`already_set_up` otherwise). The database
 * allows one such account ever (`users_one_bootstrap`). For the
 * installation step (T-051); never offer it over HTTP once anyone exists.
 */
export async function createFirstSystemAdmin(
  db: Database,
  input: FirstSystemAdmin,
): Promise<Validated<{ readonly userId: UserId }>> {
  if (!hasOnly(input, ["email", "displayName", "password"])) {
    return refused("invalid_request", "Give the email, name and password only.");
  }
  const email = normalizeEmail(own(input, "email"));
  const displayName = validateDisplayName(own(input, "displayName"));
  const issues: Issue[] = [];
  if (email === undefined) {
    issues.push({
      path: ["email"],
      code: "invalid_email",
      message: "That isn't an email address Oculus accepts.",
    });
  }
  if (displayName === undefined) {
    issues.push({
      path: ["displayName"],
      code: "invalid_display_name",
      message: "A name is 1–200 characters, with no line breaks or spaces at either end.",
    });
  }
  const password = checkNewPassword(own(input, "password"), {
    ...(email === undefined ? {} : { email }),
    ...(displayName === undefined ? {} : { displayName }),
  });
  if (!password.ok)
    issues.push(...password.issues.map((i) => ({ ...i, path: ["password", ...i.path] })));
  if (issues.length > 0 || email === undefined || displayName === undefined || !password.ok) {
    return refusedWith(issues);
  }
  const existing = await db.rows(sql`SELECT 1 FROM public.users LIMIT 1`);
  if (existing.length > 0) {
    return refused(
      "already_set_up",
      "This install already has users; new ones need an invitation.",
    );
  }
  let hash: string;
  try {
    hash = await hashPassword(password.value);
  } catch (error) {
    if (error instanceof PasswordWorkBusyError) return refused("busy", BUSY_MESSAGE);
    throw error;
  }
  const userId = newUserId();
  try {
    await inTransaction(db, async (tx) => {
      const any = await tx.rows(sql`SELECT 1 FROM public.users LIMIT 1`);
      if (any.length > 0) throw new AlreadySetUp();
      await tx.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${userId}::uuid, ${email}, ${displayName}, ${hash}, true, true)`);
    });
  } catch (error) {
    if (error instanceof AlreadySetUp || sqlState(error) === "23505") {
      return refused(
        "already_set_up",
        "This install already has users; new ones need an invitation.",
      );
    }
    throw error;
  }
  return { ok: true, value: { userId } };
}

class AlreadySetUp extends Error {}

// ---------------------------------------------------------------------------
// Invitations

/**
 * The role an invitation gives when it is accepted (S-473): on one site or
 * every site (null), for the whole catalog (null) or one unit. The service
 * has checked that the inviter may give it (people.ts `invitePerson`).
 */
export interface InvitedRole {
  readonly role: string;
  readonly siteId: SiteId | null;
  readonly scope: RecordId | null;
}

/** What `createInvitation` takes. `invitedBy` comes from the session. */
export interface InvitationRequest {
  readonly organizationId: OrganizationId;
  readonly email: string;
  readonly invitedBy: UserId;
  /** How long it lasts: `MIN_INVITATION_SECONDS` to `MAX_INVITATION_SECONDS`, 7 days by default. */
  readonly expiresInSeconds?: number;
  /** The role to give when it is accepted (S-473). */
  readonly role?: InvitedRole;
}

/** A new invitation, as the inviter sees it: never its token. */
export interface CreatedInvitation {
  readonly invitationId: InvitationId;
  readonly organizationId: OrganizationId;
  readonly email: string;
  /** In core's form, `2026-11-30T17:05:00.000Z`. */
  readonly expiresAt: string;
}

/** What is handed to the delivery for the invitee: the only place the token goes. */
export interface InvitationMessage {
  readonly email: string;
  readonly organizationId: OrganizationId;
  readonly organizationName: string;
  readonly token: string;
  readonly expiresAt: string;
}

/**
 * Sends an invitation to its address (T-040 builds the email one; tests use
 * a double). Called after the invitation is committed, outside any
 * transaction, with a time limit: `signal` aborts at the limit, and the
 * sender should stop then. If it throws, rejects or runs out of time, the
 * invitation is revoked and the result is `delivery_failed` (or
 * `delivery_failed_may_be_pending` if it can't be revoked). It must never
 * show, log or keep the token anywhere but the message to the invitee
 * (D-068).
 */
export type InvitationDelivery = (message: InvitationMessage, signal: AbortSignal) => Promise<void>;

/** Whether `userId` is an active system admin, read in `q`. */
async function isActiveSystemAdmin(q: Queryable, userId: UserId): Promise<boolean> {
  const rows = await q.rows<{ ok: boolean }>(sql`
    SELECT system_admin AND disabled_at IS NULL AS ok FROM public.users WHERE id = ${userId}::uuid`);
  return rows[0]?.ok === true;
}

const NOT_PERMITTED = "Only a system admin can do that.";

/** Whether `userId` is an active site manager of the site (1504, D-1504), read in `q`. */
async function managesSite(
  q: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  siteId: SiteId,
): Promise<boolean> {
  const rows = await q.rows<{ ok: boolean }>(sql`
    SELECT public.is_site_manager(${organizationId}::uuid, ${userId}::uuid, ${siteId}::uuid) AS ok`);
  return rows[0]?.ok === true;
}

/**
 * Invites `email` to join `organizationId`. An active system admin may, and
 * a site manager with a role below site manager on their own site
 * (`not_permitted` otherwise; S-3330, D-1504). Refused for a person
 * already in the organization (`already_member`). Any pending invitation
 * for the same organization and address is revoked, so only the newest
 * link works; a site manager never replaces one that isn't for a site they
 * manage (`already_invited`). The reply never says whether the address has an account in
 * another organization (D-019).
 *
 * **The token never reaches the inviter**: it goes only to `deliver`, for
 * the invitee's mailbox. Otherwise an inviter could open their own link and
 * learn from `acceptInvitation` whether the address has an account (D-068).
 * Invitations for one organization and address are made one at a time (a
 * transaction-level advisory lock, classid 68).
 *
 * The result (D-068, S-016):
 * - `ok` with the invitation: stored and sent, and still pending (or
 *   accepted already). Its ID works with `revokeInvitation`.
 * - `superseded`: sent, but a newer invitation to the same address was made
 *   while this one was being sent and revoked it; only the newer one works,
 *   so no (dead) ID is returned. `revoked`: an admin withdrew it meanwhile.
 * - `delivery_failed`: not sent (or not known to be), so it was withdrawn.
 * - `delivery_failed_may_be_pending`: not sent, and the withdrawal failed
 *   twice: it may still work until it expires. Sending a new invitation
 *   replaces it.
 * - `database_unavailable`: the database or network failed before it was
 *   stored. Programming errors are thrown, never answered as this.
 */
export async function createInvitation(
  db: Database,
  input: InvitationRequest,
  deliver: InvitationDelivery,
  options: InvitationOptions = {},
): Promise<Validated<CreatedInvitation>> {
  if (typeof deliver !== "function") throw new TypeError("createInvitation needs a delivery.");
  const timeoutMs = own(options, "deliveryTimeoutMs") ?? DEFAULT_DELIVERY_TIMEOUT_MS;
  if (
    !hasOnly(options, ["deliveryTimeoutMs"]) ||
    typeof timeoutMs !== "number" ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > MAX_DELIVERY_TIMEOUT_MS
  ) {
    throw new TypeError("deliveryTimeoutMs is a whole number of milliseconds, 1 to 300,000.");
  }
  if (!hasOnly(input, ["organizationId", "email", "invitedBy", "expiresInSeconds", "role"])) {
    return refused("invalid_request", "Give the organization, email, inviter, life and role only.");
  }
  const role = own(input, "role") as InvitedRole | undefined;
  const organizationId = own(input, "organizationId");
  const invitedBy = own(input, "invitedBy");
  const email = normalizeEmail(own(input, "email"));
  const life = own(input, "expiresInSeconds") ?? DEFAULT_INVITATION_SECONDS;
  if (!isOrganizationId(organizationId)) {
    return refused("invalid_request", "That isn't an organization ID.", ["organizationId"]);
  }
  if (!isUserId(invitedBy)) {
    return refused("invalid_request", "That isn't a user ID.", ["invitedBy"]);
  }
  if (email === undefined) {
    return refused("invalid_email", "That isn't an email address Oculus accepts.", ["email"]);
  }
  if (
    typeof life !== "number" ||
    !Number.isInteger(life) ||
    life < MIN_INVITATION_SECONDS ||
    life > MAX_INVITATION_SECONDS
  ) {
    return refused(
      "invalid_life",
      "An invitation lasts from 1 hour to 14 days, given in whole seconds.",
      ["expiresInSeconds"],
    );
  }
  const token = newInvitationToken();
  const invitationId = newInvitationId();
  // 1. Store it, pending, and commit: no lock or connection is held while
  //    the message is sent.
  let stored: Validated<CreatedInvitation & { readonly organizationName: string }>;
  try {
    stored = await inTransaction(db, async (tx) => {
      // One at a time per organization and address, so a second invitation
      // waits and then revokes the first instead of failing the unique index.
      await tx.rows(sql`
        SELECT pg_advisory_xact_lock(68, hashtext(${organizationId} || ' ' || ${email}))`);
      const admin = await isActiveSystemAdmin(tx, invitedBy);
      if (
        !admin &&
        (role === undefined ||
          role.siteId === null ||
          role.role === "site_manager" ||
          !(await managesSite(tx, organizationId, invitedBy, role.siteId)))
      ) {
        return refused("not_permitted", NOT_PERMITTED);
      }
      const org = await tx.rows<{ name: string }>(sql`
        SELECT name FROM public.organizations WHERE id = ${organizationId}::uuid`);
      const organizationName = org[0]?.name;
      if (organizationName === undefined) {
        return refused("unknown_organization", "There is no such organization.", [
          "organizationId",
        ]);
      }
      const member = await tx.rows(sql`
        SELECT 1 FROM public.organization_members m JOIN public.users u ON u.id = m.user_id
        WHERE m.organization_id = ${organizationId}::uuid AND u.email = ${email}`);
      if (member.length > 0) {
        return refused("already_member", "That person is already in this organization.", ["email"]);
      }
      if (!admin) {
        // Someone else's invitation for another site, or for a role a site
        // manager can't give, stays as it is.
        const others = await tx.rows(sql`
          SELECT 1 FROM public.invitations i
          LEFT JOIN public.invitation_roles r
            ON r.organization_id = i.organization_id AND r.invitation_id = i.id
          WHERE i.organization_id = ${organizationId}::uuid AND i.email = ${email}
            AND i.accepted_at IS NULL AND i.revoked_at IS NULL
            AND i.expires_at > statement_timestamp()
            AND i.invited_by <> ${invitedBy}::uuid
            AND NOT coalesce(r.role <> 'site_manager' AND r.site_id IS NOT NULL
                  AND public.is_site_manager(${organizationId}::uuid, ${invitedBy}::uuid, r.site_id),
                false)`);
        if (others.length > 0) {
          return refused(
            "already_invited",
            "Someone else has invited this person already. Ask a system manager to add them to your site.",
            ["email"],
          );
        }
      }
      await tx.execute(sql`
        UPDATE public.invitations SET revoked_at = now(), revoked_by = ${invitedBy}::uuid
        WHERE organization_id = ${organizationId}::uuid AND email = ${email}
          AND accepted_at IS NULL AND revoked_at IS NULL`);
      const rows = await tx.rows<{ expires_at: string }>(sql`
        INSERT INTO public.invitations
          (organization_id, id, email, token_hash, invited_by, created_at, expires_at)
        VALUES (${organizationId}::uuid, ${invitationId}::uuid, ${email},
                ${hashInvitationToken(token)}, ${invitedBy}::uuid, now(),
                now() + make_interval(secs => ${life}))
        RETURNING to_char(expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at`);
      const expiresAt = rows[0]?.expires_at;
      if (expiresAt === undefined) throw new Error("The invitation was not stored.");
      if (role !== undefined) {
        await tx.execute(sql`
          INSERT INTO public.invitation_roles
            (organization_id, invitation_id, role, site_id, scope_record_id)
          VALUES (${organizationId}::uuid, ${invitationId}::uuid, ${role.role},
                  ${role.siteId}::uuid, ${role.scope}::uuid)`);
      }
      return {
        ok: true,
        value: { invitationId, organizationId, email, expiresAt, organizationName },
      };
    });
  } catch (error) {
    // The inviter was disabled or lost admin between the check and the
    // INSERT: the database's own check refused it.
    if (
      [
        "invitations_invited_by_admin",
        "invitation_roles_given_by",
        "invitations_role_required",
      ].includes(constraintOf(error) ?? "")
    ) {
      return refused("not_permitted", NOT_PERMITTED);
    }
    return databaseRefusal(error);
  }
  if (!stored.ok) return stored;
  const { organizationName, ...created } = stored.value;

  // 2. Send it, with a time limit. The token goes nowhere else.
  const sent = await deliverWithin(
    deliver,
    { email, organizationId, organizationName, token, expiresAt: created.expiresAt },
    timeoutMs,
  );
  if (sent) {
    // A newer invitation for the address may have revoked this one while it
    // was being sent: its ID is dead, so say so (S-016). If that can't be
    // read, it was stored and sent, which is the answer.
    let state: "usable" | "superseded" | "revoked" = "usable";
    try {
      state = await stateAfterSend(db, organizationId, invitationId);
    } catch (error) {
      if (!isDatabaseFailure(error)) throw error;
    }
    if (state === "superseded") {
      return refused(
        "superseded",
        "A newer invitation to this address replaced this one while it was being sent; only the newer one works.",
      );
    }
    if (state === "revoked") {
      return refused("revoked", "The invitation was withdrawn while it was being sent.");
    }
    return { ok: true, value: created };
  }

  // 3. Not sent (or not known to be): revoke it, unless it was accepted
  //    meanwhile, which means the message did get through. A failed revoke
  //    is tried once more (S-016).
  let revoked: number | undefined;
  for (let attempt = 1; attempt <= 2 && revoked === undefined; attempt++) {
    try {
      revoked = await inTransaction(db, (tx) =>
        tx.execute(sql`
          UPDATE public.invitations SET revoked_at = now(), revoked_by = ${invitedBy}::uuid
          WHERE organization_id = ${organizationId}::uuid AND id = ${invitationId}::uuid
            AND accepted_at IS NULL AND revoked_at IS NULL`),
      );
    } catch (error) {
      if (!isDatabaseFailure(error)) throw error;
    }
  }
  if (revoked === undefined) {
    // Not sent, and not withdrawn either: the link was never shown to anyone
    // here, but it may still work until it expires.
    return refused(
      "delivery_failed_may_be_pending",
      "The invitation couldn't be sent, and it couldn't be withdrawn either, so it may still be pending until it expires. Send a new one (which replaces it) or withdraw it from the pending invitations.",
    );
  }
  if (revoked === 0) {
    try {
      const accepted = await db.rows(sql`
        SELECT 1 FROM public.invitations
        WHERE id = ${invitationId}::uuid AND accepted_at IS NOT NULL`);
      if (accepted.length > 0) return { ok: true, value: created };
    } catch (error) {
      // Not pending any more either way (accepted or revoked meanwhile).
      if (!isDatabaseFailure(error)) throw error;
    }
  }
  return refused(
    "delivery_failed",
    "The invitation couldn't be sent, so it was withdrawn. Try again later.",
  );
}

/**
 * An invitation's state once its message was sent: still usable (pending,
 * or accepted already), `superseded` (revoked by a newer invitation for the
 * same organization and address, which revokes and inserts in one
 * transaction, so its `created_at` is this one's `revoked_at`), or
 * `revoked` (withdrawn by an admin meanwhile).
 */
async function stateAfterSend(
  db: Database,
  organizationId: OrganizationId,
  invitationId: InvitationId,
): Promise<"usable" | "superseded" | "revoked"> {
  const rows = await db.rows<{ revoked: boolean; superseded: boolean }>(sql`
    SELECT i.revoked_at IS NOT NULL AS revoked,
           EXISTS (SELECT 1 FROM public.invitations n
                   WHERE n.organization_id = i.organization_id AND n.email = i.email
                     AND n.id <> i.id AND n.created_at = i.revoked_at) AS superseded
    FROM public.invitations i
    WHERE i.organization_id = ${organizationId}::uuid AND i.id = ${invitationId}::uuid`);
  const row = rows[0];
  if (!row?.revoked) return "usable";
  return row.superseded ? "superseded" : "revoked";
}

/** Options for `createInvitation`. */
export interface InvitationOptions {
  /** How long `deliver` may take before it is abandoned (default 30 s, at most 5 minutes). */
  readonly deliveryTimeoutMs?: number;
}

/** Default time limit for sending an invitation. */
export const DEFAULT_DELIVERY_TIMEOUT_MS = 30_000;
/** The longest time limit a caller may give a delivery: 5 minutes. */
export const MAX_DELIVERY_TIMEOUT_MS = 300_000;

/**
 * Runs `deliver` with an AbortSignal that fires at the time limit. True
 * only if it resolved in time; a throw, a rejection or the time limit is
 * false. A late result is ignored, and what it threw or rejected with is
 * dropped (it might hold the message, and with it the token). Also used by
 * password-resets.ts; not exported from `@oculus/db`.
 */
export async function deliverWithin<M>(
  deliver: (message: M, signal: AbortSignal) => Promise<void>,
  message: M,
  timeoutMs: number,
): Promise<boolean> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<false>((resolve) => {
    timer = setTimeout(() => {
      controller.abort(new Error("The message took too long to send."));
      resolve(false);
    }, timeoutMs);
  });
  try {
    const sending = Promise.resolve()
      .then(() => deliver(message, controller.signal))
      .then(
        () => true,
        () => false,
      );
    return await Promise.race([sending, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * A database or network failure as a fixed refusal, never the database's own
 * message. Anything else (a programming error, Node's `ERR_*`) is rethrown
 * (S-016).
 */
function databaseRefusal<T>(error: unknown): Validated<T> {
  if (!isDatabaseFailure(error)) throw error;
  return refused(
    "database_unavailable",
    "The database couldn't do that just now. Try again in a moment.",
  );
}

/**
 * Revokes a pending invitation of `organizationId` (`unknown_invitation` if
 * it has none by that ID that is still pending). Only an active system
 * admin (`not_permitted`).
 */
export async function revokeInvitation(
  db: Database,
  input: {
    readonly organizationId: OrganizationId;
    readonly invitationId: InvitationId;
    readonly by: UserId;
  },
): Promise<Validated<{ readonly revoked: true }>> {
  const organizationId = own(input, "organizationId");
  const invitationId = own(input, "invitationId");
  const by = own(input, "by");
  if (
    !hasOnly(input, ["organizationId", "invitationId", "by"]) ||
    !isOrganizationId(organizationId) ||
    !isInvitationId(invitationId) ||
    !isUserId(by)
  ) {
    return refused("invalid_request", "Give the organization, invitation and user IDs only.");
  }
  return inTransaction(db, async (tx) => {
    // Any system manager; a site manager one that gives a role on their site (S-3330).
    if (!(await isActiveSystemAdmin(tx, by))) {
      const [carried] = await tx.rows<{ role: string; site_id: string | null }>(sql`
        SELECT role, site_id::text AS site_id FROM public.invitation_roles
        WHERE organization_id = ${organizationId}::uuid AND invitation_id = ${invitationId}::uuid`);
      if (
        carried === undefined ||
        carried.site_id === null ||
        carried.role === "site_manager" ||
        !(await managesSite(tx, organizationId, by, carried.site_id as SiteId))
      ) {
        return refused("not_permitted", NOT_PERMITTED);
      }
    }
    const n = await tx.execute(sql`
      UPDATE public.invitations SET revoked_at = now(), revoked_by = ${by}::uuid
      WHERE organization_id = ${organizationId}::uuid AND id = ${invitationId}::uuid
        AND accepted_at IS NULL AND revoked_at IS NULL`);
    return n === 1
      ? { ok: true, value: { revoked: true } }
      : refused(
          "unknown_invitation",
          "There is no pending invitation by that ID in this organization.",
        );
  });
}

const INVALID_INVITATION = "This invitation link can't be used. Ask for a new one.";

/**
 * A usable invitation's ID, organization and organization name, or
 * undefined. Without `organizationId` the organization is the invitation's
 * own (token hashes are unique, so the token names one invitation): the
 * link in the email carries only the token (T-075).
 */
async function usableInvitation(
  q: Queryable,
  tokenHash: Uint8Array,
  organizationId: OrganizationId | undefined,
  email: string,
  claimFor?: UserId,
): Promise<
  { id: InvitationId; organizationId: OrganizationId; organizationName: string } | undefined
> {
  const inOrganization =
    organizationId === undefined ? sql`TRUE` : sql`i.organization_id = ${organizationId}::uuid`;
  const conditions = sql`
    i.token_hash = ${tokenHash} AND ${inOrganization}
    AND i.email = ${email} AND i.accepted_at IS NULL AND i.revoked_at IS NULL
    AND i.expires_at > clock_timestamp()`;
  interface Row {
    id: InvitationId;
    organization_id: OrganizationId;
    name: string;
  }
  const rows =
    claimFor === undefined
      ? await q.rows<Row>(sql`
          SELECT i.id::text AS id, i.organization_id::text AS organization_id, o.name
          FROM public.invitations i
          JOIN public.organizations o ON o.id = i.organization_id
          WHERE ${conditions}`)
      : await q.rows<Row>(sql`
          UPDATE public.invitations i SET accepted_at = clock_timestamp(), accepted_by = ${claimFor}::uuid
          FROM public.organizations o
          WHERE o.id = i.organization_id AND ${conditions}
          RETURNING i.id::text AS id, i.organization_id::text AS organization_id, o.name`);
  const row = rows[0];
  return row === undefined
    ? undefined
    : { id: row.id, organizationId: row.organization_id, organizationName: row.name };
}

/**
 * Gives the role the accepted invitation carries (S-473), in the transaction
 * that adds the person, as granted by whoever invited them, and logs it.
 * `role_assignments`' triggers decide again now: when the inviter may no
 * longer give it, or the role, the site or the unit is gone, the person
 * joins without it (`false`). Nothing else is swallowed. An invitation from a
 * site manager is to their site and nothing else (S-3330, D-1504): when its
 * role can't be given any more, nobody joins by it (`RoleNotGiven`).
 */
async function giveInvitedRole(
  tx: Queryable,
  organizationId: OrganizationId,
  invitationId: InvitationId,
  userId: UserId,
): Promise<boolean> {
  const [carried] = await tx.rows<{
    role: string;
    site_id: string | null;
    scope: string | null;
    invited_by: string;
    by_site_manager: boolean;
  }>(sql`
    SELECT r.role, r.site_id::text AS site_id, r.scope_record_id::text AS scope,
           i.invited_by::text AS invited_by, i.by_site_manager
    FROM public.invitation_roles r
    JOIN public.invitations i
      ON i.organization_id = r.organization_id AND i.id = r.invitation_id
    WHERE r.organization_id = ${organizationId}::uuid AND r.invitation_id = ${invitationId}::uuid`);
  if (carried === undefined) return false;
  const inviter = carried.invited_by as UserId;
  const given = await giveCarriedRole(tx, organizationId, userId, inviter, carried);
  if (!given && carried.by_site_manager) throw new RoleNotGiven();
  return given;
}

/** Nobody joins by a site manager's invitation whose role can't be given any more. */
class RoleNotGiven extends Error {}

async function giveCarriedRole(
  tx: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  inviter: UserId,
  carried: {
    readonly role: string;
    readonly site_id: string | null;
    readonly scope: string | null;
  },
): Promise<boolean> {
  // Both people's rows, as every role change locks them.
  await lockPeopleForRoleChange(tx, [inviter, userId]);
  await tx.execute(sql`SAVEPOINT oculus_invited_role`);
  try {
    const given = await insertRoleAssignment(tx, {
      id: newRecordId(),
      organizationId,
      userId,
      role: carried.role,
      siteId: carried.site_id as SiteId | null,
      scope: carried.scope as RecordId | null,
      grantedBy: inviter,
    });
    if (given.ok) {
      await insertPeopleEvent(tx, {
        id: newRecordId(),
        organizationId,
        actorId: inviter,
        subjectId: userId,
        kind: "role_granted",
        role: carried.role,
        siteId: carried.site_id as SiteId | null,
        scope: carried.scope,
      });
    }
    await tx.execute(sql`RELEASE SAVEPOINT oculus_invited_role`);
    return given.ok;
  } catch (error) {
    // Class 23: a trigger, key or check refused the grant itself.
    if (sqlState(error)?.startsWith("23") !== true) throw error;
    await tx.execute(sql`ROLLBACK TO SAVEPOINT oculus_invited_role`);
    await tx.execute(sql`RELEASE SAVEPOINT oculus_invited_role`);
    return false;
  }
}

/**
 * What `acceptInvitation` takes: everything from the invitation form.
 * `organizationId` may be left out: the invitation's own is used (the link
 * carries only the token; T-075).
 */
export interface InvitationAcceptance {
  readonly token: string;
  readonly organizationId?: OrganizationId;
  readonly email: string;
  readonly displayName: string;
  readonly password: string;
}

/**
 * Makes a new account from an invitation (with the role it carries, S-473): the token, the organization and
 * the address must all be the invitation's, and it must be pending and
 * unexpired (else `invalid_invitation`, the same for every reason). Then
 * the name and the new password are checked (`invalid_display_name`,
 * core's password issues), whatever the address. Only a complete, valid
 * form learns that the address already has an account (`account_exists`:
 * sign in and use `acceptInvitationForUser`); only the invitee has the
 * token, since `createInvitation` gives it to the delivery alone. The invitation
 * is claimed, and the account and its membership written, in one
 * transaction; two acceptances of one token can't both succeed.
 */
export async function acceptInvitation(
  db: Database,
  input: InvitationAcceptance,
): Promise<Validated<Membership>> {
  if (!hasOnly(input, ["token", "organizationId", "email", "displayName", "password"])) {
    return refused(
      "invalid_request",
      "Give the token, organization, email, name and password only.",
    );
  }
  const token = own(input, "token");
  const organizationId = own(input, "organizationId");
  const email = normalizeEmail(own(input, "email"));
  if (
    !isInvitationToken(token) ||
    (organizationId !== undefined && !isOrganizationId(organizationId)) ||
    email === undefined
  ) {
    return refused("invalid_invitation", INVALID_INVITATION);
  }
  const tokenHash = hashInvitationToken(token);
  const found = await usableInvitation(db, tokenHash, organizationId, email);
  if (found === undefined) return refused("invalid_invitation", INVALID_INVITATION);
  // The form is checked in full before anything about the address is read,
  // so a bad name or password gives the same answer whether or not the
  // address has an account (D-068).
  const displayName = validateDisplayName(own(input, "displayName"));
  const password = checkNewPassword(own(input, "password"), {
    email,
    organizationName: found.organizationName,
    ...(displayName === undefined ? {} : { displayName }),
  });
  const issues: Issue[] = [];
  if (displayName === undefined) {
    issues.push({
      path: ["displayName"],
      code: "invalid_display_name",
      message: "A name is 1–200 characters, with no line breaks or spaces at either end.",
    });
  }
  if (!password.ok)
    issues.push(...password.issues.map((i) => ({ ...i, path: ["password", ...i.path] })));
  if (displayName === undefined || !password.ok) return refusedWith(issues);
  const exists = await db.rows(sql`SELECT 1 FROM public.users WHERE email = ${email}`);
  if (exists.length > 0) {
    return refused(
      "account_exists",
      "You already have an Oculus account. Sign in, then open the invitation link again.",
    );
  }
  let hash: string;
  try {
    hash = await hashPassword(password.value);
  } catch (error) {
    if (error instanceof PasswordWorkBusyError) return refused("busy", BUSY_MESSAGE);
    throw error;
  }
  const userId = newUserId();
  try {
    return await inTransaction(db, async (tx) => {
      const claimed = await usableInvitation(tx, tokenHash, organizationId, email, userId);
      if (claimed === undefined) return refused("invalid_invitation", INVALID_INVITATION);
      await tx.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, created_by_invitation)
        VALUES (${userId}::uuid, ${email}, ${displayName}, ${hash}, ${claimed.id}::uuid)`);
      await tx.execute(sql`
        INSERT INTO public.organization_members (organization_id, user_id, invitation_id)
        VALUES (${claimed.organizationId}::uuid, ${userId}::uuid, ${claimed.id}::uuid)`);
      await giveInvitedRole(tx, claimed.organizationId, claimed.id, userId);
      return { ok: true, value: { userId, organizationId: claimed.organizationId } };
    });
  } catch (error) {
    if (error instanceof RoleNotGiven) return refused("invalid_invitation", INVALID_INVITATION);
    // Another invitation made an account for this address meanwhile.
    if (sqlState(error) === "23505" && constraintOf(error) === "users_email_key") {
      return refused(
        "account_exists",
        "You already have an Oculus account. Sign in, then open the invitation link again.",
      );
    }
    throw error;
  }
}

/**
 * Adds an existing, signed-in user to the invitation's organization, with
 * the role it carries (S-473).
 * `userId` must come from a completed sign-in (T-037's session), never
 * from the form. The invitation must be pending, unexpired, of
 * `organizationId` and for the user's own address (else
 * `invalid_invitation`); `already_member` if they are in it already.
 */
export async function acceptInvitationForUser(
  db: Database,
  input: {
    readonly token: string;
    /** Left out: the invitation's own (T-075). */
    readonly organizationId?: OrganizationId;
    readonly userId: UserId;
  },
): Promise<Validated<Membership>> {
  const token = own(input, "token");
  const organizationId = own(input, "organizationId");
  const userId = own(input, "userId");
  if (!hasOnly(input, ["token", "organizationId", "userId"]) || !isUserId(userId)) {
    return refused("invalid_request", "Give the token, organization and user ID only.");
  }
  if (
    !isInvitationToken(token) ||
    (organizationId !== undefined && !isOrganizationId(organizationId))
  ) {
    return refused("invalid_invitation", INVALID_INVITATION);
  }
  const tokenHash = hashInvitationToken(token);
  return inTransaction(db, async (tx): Promise<Validated<Membership>> => {
    const users = await tx.rows<{ email: string; disabled: boolean }>(sql`
      SELECT email, disabled_at IS NOT NULL AS disabled FROM public.users
      WHERE id = ${userId}::uuid FOR KEY SHARE`);
    const user = users[0];
    if (user === undefined || user.disabled)
      return refused("invalid_invitation", INVALID_INVITATION);
    const claimed = await usableInvitation(tx, tokenHash, organizationId, user.email, userId);
    if (claimed === undefined) return refused("invalid_invitation", INVALID_INVITATION);
    const inserted = await tx.execute(sql`
      INSERT INTO public.organization_members (organization_id, user_id, invitation_id)
      VALUES (${claimed.organizationId}::uuid, ${userId}::uuid, ${claimed.id}::uuid)
      ON CONFLICT (organization_id, user_id) DO NOTHING`);
    if (inserted === 0) {
      // Already in: the claim is rolled back with everything else.
      throw new AlreadyMember();
    }
    await giveInvitedRole(tx, claimed.organizationId, claimed.id, userId);
    return { ok: true, value: { userId, organizationId: claimed.organizationId } };
  }).catch((error: unknown) => {
    if (error instanceof RoleNotGiven) {
      return refused<Membership>("invalid_invitation", INVALID_INVITATION);
    }
    if (error instanceof AlreadyMember) {
      return refused<Membership>("already_member", "You are already in this organization.");
    }
    throw error;
  });
}

class AlreadyMember extends Error {}

/** A user's place in one organization. */
export interface Membership {
  readonly userId: UserId;
  readonly organizationId: OrganizationId;
}

// ---------------------------------------------------------------------------
// Sign-in

/** What `signIn` takes. `source` is the client address from the HTTP layer (D-058). */
export interface SignInRequest {
  readonly email: string;
  readonly password: string;
  readonly source: string;
  /** If given, the user must have access to this organization. */
  readonly organizationId?: OrganizationId;
}

/** A correct password. The second step (T-038) is still to come. */
export interface SignInSuccess {
  readonly ok: true;
  readonly userId: UserId;
  readonly systemAdmin: boolean;
  /** The organizations the user is a member of, sorted. A system admin may manage any (D-019). */
  readonly organizationIds: readonly OrganizationId[];
  /**
   * Always `"required"` (D-052: two-step sign-in for everyone). T-037 must
   * treat this result as half a sign-in until T-038's check passes.
   */
  readonly secondStep: "required";
}

export type SignInFailure =
  | { readonly ok: false; readonly code: "invalid_credentials"; readonly message: string }
  | {
      readonly ok: false;
      readonly code: "throttled";
      readonly message: string;
      readonly retryAfterSeconds: number;
    }
  | { readonly ok: false; readonly code: "busy"; readonly message: string }
  | { readonly ok: false; readonly code: "invalid_request"; readonly message: string };

export type SignInResult = SignInSuccess | SignInFailure;

/** The one reply for every wrong address, wrong password or account that can't sign in. */
export const INVALID_CREDENTIALS: SignInFailure = Object.freeze({
  ok: false,
  code: "invalid_credentials",
  message: "That email address and password don't match an account that can sign in here.",
});

const INVALID_REQUEST: SignInFailure = Object.freeze({
  ok: false,
  code: "invalid_request",
  message: "Give an email address, a password and the client address.",
});

interface CounterRow {
  key: string;
  failures: number;
  last_ms: number | null;
}

/** The rules for a pair of counters: one per address typed, one per client address. */
export interface ThrottleRules {
  readonly account: ThrottleRule;
  readonly source: ThrottleRule;
}

const SIGN_IN_RULES: ThrottleRules = Object.freeze({
  account: ACCOUNT_THROTTLE,
  source: SOURCE_THROTTLE,
});

/**
 * A counter an attempt was counted on (S-091): the time the attempt stamped
 * on it and the time it held before, both in milliseconds by the database's
 * clock (`previousAt` null for a counter with no failure yet). `giveBack`
 * needs them to take the attempt off again.
 */
export interface CountedOn {
  readonly key: string;
  readonly stampedAt: number;
  readonly previousAt: number | null;
}

/**
 * Takes an attempt back off a counter (S-091): one failure fewer, and the
 * counter's time put back to what it was before the attempt, unless a later
 * attempt has stamped it since (that one's time stays). For an attempt that
 * turned out right, or was never checked (`busy`): it must not count as a
 * failure, and it must not start the counter's wait or its forgetting time
 * again either, or a counter in steady use by people with the right
 * password would keep everyone waiting and never be forgotten.
 */
export async function giveBack(tx: Queryable, counted: CountedOn): Promise<void> {
  await tx.execute(sql`
    UPDATE public.sign_in_throttles
    SET failures = greatest(failures - 1, 0),
        last_failure_at = CASE
          WHEN last_failure_at = to_timestamp(${counted.stampedAt}::float8 / 1000)
            THEN to_timestamp(${counted.previousAt}::float8 / 1000)
          ELSE last_failure_at END
    WHERE key = ${counted.key}`);
}

/**
 * Counts this attempt against both counters, or says how long to wait. One
 * short transaction with both rows locked (account key first; every caller
 * locks in key order), so attempts sent at once are counted one by one.
 * Sign-in's rules unless others are given (password-resets.ts gives its own,
 * with its own keys, and an `extra` counter per IPv6 /48). An attempt let
 * through comes with what it was counted on, in the order given (account,
 * source, then `extra`), for `giveBack`. Not exported from `@oculus/db`.
 */
export async function takeAttempt(
  db: Database,
  accountKey: string,
  sourceKey: string,
  rules: ThrottleRules = SIGN_IN_RULES,
  extra: readonly { readonly key: string; readonly rule: ThrottleRule }[] = [],
): Promise<
  { allowed: true; counted: readonly CountedOn[] } | { allowed: false; retryAfterSeconds: number }
> {
  const counters = [
    { key: accountKey, rule: rules.account },
    { key: sourceKey, rule: rules.source },
    ...extra,
  ];
  for (let attempt = 1; ; attempt++) {
    const decided = await inTransaction(db, (tx) => decideAttempt(tx, counters));
    // A counter deleted by the cleanup between the INSERT and the lock: go again.
    if (decided !== "row_gone" || attempt >= 3) {
      return decided === "row_gone" ? { allowed: false, retryAfterSeconds: 1 } : decided;
    }
  }
}

async function decideAttempt(
  tx: Queryable,
  counters: readonly { readonly key: string; readonly rule: ThrottleRule }[],
): Promise<
  | { allowed: true; counted: readonly CountedOn[] }
  | { allowed: false; retryAfterSeconds: number }
  | "row_gone"
> {
  const keys = counters.map((c) => c.key);
  await tx.execute(sql`
    INSERT INTO public.sign_in_throttles (key) SELECT unnest(${keys}::text[])
    ON CONFLICT (key) DO NOTHING`);
  // Locked in key order, as every caller does, so attempts sent at once are
  // counted one by one and never deadlock.
  const rows = await tx.rows<CounterRow>(sql`
    SELECT key, failures, (extract(epoch FROM last_failure_at) * 1000)::float8 AS last_ms
    FROM public.sign_in_throttles WHERE key = ANY(${keys}::text[])
    ORDER BY key FOR UPDATE`);
  if (rows.length !== new Set(keys).size) return "row_gone";
  const clock = await tx.rows<{ now_ms: number }>(sql`
    SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS now_ms`);
  const now = clock[0]?.now_ms;
  if (now === undefined) throw new Error("The database gave no time.");
  const state = (key: string): ThrottleState | undefined => {
    const row = rows.find((r) => r.key === key);
    return row === undefined ? undefined : { failures: row.failures, lastFailureAt: row.last_ms };
  };
  const decisions = counters.map((c) => ({
    key: c.key,
    d: throttleAttempt(c.rule, state(c.key), now),
  }));
  if (decisions.some((x) => !x.d.allowed)) {
    const waits = decisions.map((x) => (x.d.allowed ? 0 : x.d.retryAfterSeconds));
    return { allowed: false, retryAfterSeconds: Math.max(...waits) };
  }
  const counted: CountedOn[] = [];
  for (const { key, d } of decisions) {
    if (!d.allowed) continue;
    await tx.execute(sql`
      UPDATE public.sign_in_throttles
      SET failures = ${d.next.failures}, last_failure_at = to_timestamp(${d.next.lastFailureAt}::float8 / 1000)
      WHERE key = ${key}`);
    // A key given twice is stamped twice with the same time; its time before
    // is the stored one, not the first stamp.
    if (!counted.some((c) => c.key === key)) {
      counted.push({ key, stampedAt: now, previousAt: state(key)?.lastFailureAt ?? null });
    }
  }
  return { allowed: true, counted };
}

/** Which counters an attempt let through was counted on, to give it back. */
interface Counted {
  /**
   * The known address's own counter, when the attempt was counted on it:
   * the time stamped and the time it held before, for a `busy` try's
   * give-back (S-114), as `CountedOn` keeps them for the other two.
   */
  readonly known: { readonly stampedAt: number; readonly previousAt: number | null } | undefined;
  readonly account: CountedOn;
  readonly source: CountedOn;
}

/**
 * Counts this attempt against its counters, or says how long to wait. One
 * short transaction with the rows locked (the two counters in key order,
 * then the known address's row; `markKnown` locks known rows only, so no
 * cycle), so
 * attempts sent at once are counted one by one. `knownSources` says whether
 * the address may be known for the account (sign-in; never re-entry, S-018).
 */
async function takeSignInAttempt(
  db: Database,
  accountKey: string,
  sourceKey: string,
  knownSources: boolean,
): Promise<({ allowed: true } & Counted) | { allowed: false; retryAfterSeconds: number }> {
  for (let attempt = 1; ; attempt++) {
    const decided = await inTransaction(db, (tx) =>
      decideSignInAttemptRows(
        tx,
        accountKey,
        sourceKey,
        knownSources && sourceKey !== OTHER_SOURCE_KEY,
      ),
    );
    // A counter deleted by the cleanup between the INSERT and the lock: go again.
    if (decided !== "row_gone" || attempt >= 3) {
      return decided === "row_gone" ? { allowed: false, retryAfterSeconds: 1 } : decided;
    }
  }
}

interface KnownRow {
  failures: number;
  last_ms: number | null;
  recent: boolean;
}

async function decideSignInAttemptRows(
  tx: Queryable,
  accountKey: string,
  sourceKey: string,
  knownSources: boolean,
): Promise<
  ({ allowed: true } & Counted) | { allowed: false; retryAfterSeconds: number } | "row_gone"
> {
  {
    await tx.execute(sql`
      INSERT INTO public.sign_in_throttles (key) VALUES (${accountKey}), (${sourceKey})
      ON CONFLICT (key) DO NOTHING`);
    const rows = await tx.rows<CounterRow>(sql`
      SELECT key, failures, (extract(epoch FROM last_failure_at) * 1000)::float8 AS last_ms
      FROM public.sign_in_throttles WHERE key IN (${accountKey}, ${sourceKey})
      ORDER BY key FOR UPDATE`);
    if (rows.length !== 2) return "row_gone";
    // Known for the account if a whole sign-in (password and second step,
    // S-044) came from here recently (S-018). Read the same way whether or not the
    // address typed has an account.
    const knownRows = knownSources
      ? await tx.rows<KnownRow>(sql`
          SELECT failures, (extract(epoch FROM last_failure_at) * 1000)::float8 AS last_ms,
                 signed_in_at > clock_timestamp() - make_interval(secs => ${KNOWN_SOURCE_SECONDS})
                   AS recent
          FROM public.sign_in_known_sources
          WHERE account_key = ${accountKey} AND source_key = ${sourceKey}
          FOR UPDATE`)
      : [];
    const knownRow = knownRows[0]?.recent === true ? knownRows[0] : undefined;
    const clock = await tx.rows<{ now_ms: number }>(sql`
      SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS now_ms`);
    const now = clock[0]?.now_ms;
    if (now === undefined) throw new Error("The database gave no time.");
    const state = (key: string): ThrottleState | undefined => {
      const row = rows.find((r) => r.key === key);
      return row === undefined ? undefined : { failures: row.failures, lastFailureAt: row.last_ms };
    };
    const decided = decideSignInAttempt(
      {
        account: state(accountKey),
        source: state(sourceKey),
        known:
          knownRow === undefined
            ? undefined
            : { failures: knownRow.failures, lastFailureAt: knownRow.last_ms },
        isKnown: knownRow !== undefined,
      },
      now,
    );
    if (!decided.allowed) return decided;
    for (const [key, next] of [
      [accountKey, decided.account],
      [sourceKey, decided.source],
    ] as const) {
      await tx.execute(sql`
        UPDATE public.sign_in_throttles
        SET failures = ${next.failures}, last_failure_at = to_timestamp(${next.lastFailureAt}::float8 / 1000)
        WHERE key = ${key}`);
    }
    if (decided.known !== undefined) {
      await tx.execute(sql`
        UPDATE public.sign_in_known_sources
        SET failures = ${decided.known.failures},
            last_failure_at = to_timestamp(${decided.known.lastFailureAt}::float8 / 1000)
        WHERE account_key = ${accountKey} AND source_key = ${sourceKey}`);
    }
    return {
      allowed: true,
      known:
        decided.known === undefined
          ? undefined
          : {
              stampedAt: now,
              previousAt: knownRow?.last_ms ?? null,
            },
      account: {
        key: accountKey,
        stampedAt: now,
        previousAt: state(accountKey)?.lastFailureAt ?? null,
      },
      source: {
        key: sourceKey,
        stampedAt: now,
        previousAt: state(sourceKey)?.lastFailureAt ?? null,
      },
    };
  }
}

/** Takes back an attempt counted up front that was never checked (`busy`). */
async function giveBackAttempt(
  db: Database,
  accountKey: string,
  sourceKey: string,
  counted: Counted,
): Promise<void> {
  await inTransaction(db, async (tx) => {
    // In key order, as the counting locks them. The counters' times go back
    // too (S-091): a try never checked starts no wait.
    for (const one of [counted.account, counted.source].sort((a, b) =>
      a.key < b.key ? -1 : a.key > b.key ? 1 : 0,
    )) {
      await giveBack(tx, one);
    }
    if (counted.known !== undefined) {
      // Its time too (S-114), unless a later try has stamped it since.
      await tx.execute(sql`
        UPDATE public.sign_in_known_sources
        SET failures = greatest(failures - 1, 0),
            last_failure_at = CASE
              WHEN last_failure_at = to_timestamp(${counted.known.stampedAt}::float8 / 1000)
                THEN to_timestamp(${counted.known.previousAt}::float8 / 1000)
              ELSE last_failure_at END
        WHERE account_key = ${accountKey} AND source_key = ${sourceKey}`);
    }
  });
}

interface UserRow {
  id: UserId;
  password_hash: string;
  system_admin: boolean;
  disabled: boolean;
  organization_ids: OrganizationId[];
  organization_exists: boolean;
  sessions_valid_after: string;
}

/**
 * Checks an email address and password (D-052, D-068; ASVS 5.0 6.3.1,
 * 6.3.8). In order:
 * 1. The request's shape (`invalid_request`: not text, or absurdly long).
 * 2. The throttle (`throttled`, with `retryAfterSeconds`): the account and
 *    address counters, where an address the account completed a sign-in
 *    from (S-044: after the second step) in the last 30 days counts on its own counter for
 *    the account instead of waiting for the account's (S-018: strangers
 *    can't keep anyone out at their usual addresses); the attempt is
 *    counted now.
 * 3. One query for the user by address, then exactly one scrypt run: the
 *    user's hash, or the dummy hash for an unknown address.
 * 4. `invalid_credentials`, the same reply, for a wrong password, an unknown
 *    address, a disabled account, an account with no organization, and one
 *    without access to `organizationId` (for a system admin: one that
 *    doesn't exist). The attempt stays counted.
 * 5. On success: the account counter is cleared, one is taken off the
 *    address counter, and an old-settings hash is replaced. The sign-in
 *    time is stored only once the second step passes (`markSignedIn`, S-053). `busy` if too many passwords are being checked at once
 *    (the attempt is then not counted).
 */
export async function signIn(db: Database, input: SignInRequest): Promise<SignInResult> {
  return signInChecked(db, input);
}

/**
 * What a successful `signInChecked` verified, read in the same statement as
 * the user row: the stored password hash the password matched (the new one
 * if it was re-hashed) and the account's `sessions_valid_after` (exact,
 * as PostgreSQL text). Sessions (T-037, D-069) make a session only if both
 * are unchanged when they insert it, so a password change or an "end all
 * sessions" that commits between the check and the insert wins.
 */
export interface VerifiedSignIn {
  readonly passwordHash: string;
  readonly sessionsValidAfter: string;
}

/**
 * How `signInChecked` counts: at sign-in (the default), or for re-entering
 * the password in a session of `reauthOf` (S-018), which counts on that
 * person's own `reauth:` counter and the address counter, never on the
 * account counter strangers push by typing the address, and neither uses
 * nor records known addresses.
 */
export interface SignInCounting {
  readonly reauthOf?: UserId;
}

/**
 * `signIn`, also filling `out.verified` on success. For sessions.ts and
 * second-factor.ts only; not exported from `@oculus/db`: the hash must
 * never leave the package.
 */
export async function signInChecked(
  db: Database,
  input: SignInRequest,
  out: { verified?: VerifiedSignIn } = {},
  counting: SignInCounting = {},
): Promise<SignInResult> {
  if (!hasOnly(input, ["email", "password", "source", "organizationId"])) return INVALID_REQUEST;
  const typed = own(input, "email");
  const password = own(input, "password");
  const source = own(input, "source");
  const organizationId = own(input, "organizationId");
  if (
    typeof typed !== "string" ||
    typed.length > MAX_TYPED_EMAIL ||
    typeof password !== "string" ||
    password.length > MAX_TYPED_PASSWORD ||
    typeof source !== "string" ||
    (organizationId !== undefined && !isOrganizationId(organizationId)) ||
    // Text PostgreSQL can't store (NUL) or that isn't well-formed: refused
    // before anything is read or counted. Neither says anything about an
    // account, so it needs no hash to hide behind.
    typed.includes("\u0000") ||
    passwordText(typed) === undefined ||
    passwordText(password) === undefined
  ) {
    return INVALID_REQUEST;
  }
  // Made once per process, before anything differs between a known and an
  // unknown address, so the first unknown address doesn't pay for it.
  try {
    await startPasswordWork();
  } catch (error) {
    if (error instanceof PasswordWorkBusyError)
      return { ok: false, code: "busy", message: BUSY_MESSAGE };
    throw error;
  }
  const normalized = normalizeEmail(typed);
  const reauthOf = counting.reauthOf;
  if (reauthOf !== undefined && !isUserId(reauthOf)) return INVALID_REQUEST;
  const accountKey =
    reauthOf === undefined ? throttleAccountKey(normalized ?? typed) : throttleReauthKey(reauthOf);
  const sourceKey = throttleSourceKey(source);
  const attempt = await takeSignInAttempt(db, accountKey, sourceKey, reauthOf === undefined);
  if (!attempt.allowed) {
    return {
      ok: false,
      code: "throttled",
      message: "Too many sign-in attempts. Wait a little and try again.",
      retryAfterSeconds: attempt.retryAfterSeconds,
    };
  }
  // The same query whatever was typed. An address normalizeEmail refuses is
  // looked up as typed and matches nothing, since every stored address is
  // normalized (so no Unicode case folding, such as the Kelvin sign to "k",
  // can reach an account).
  const rows = await db.rows<UserRow>(sql`
    SELECT u.id::text AS id, u.password_hash, u.system_admin, u.disabled_at IS NOT NULL AS disabled,
           ARRAY(SELECT m.organization_id::text FROM public.organization_members m
                 WHERE m.user_id = u.id ORDER BY 1) AS organization_ids,
           EXISTS (SELECT 1 FROM public.organizations o
                   WHERE o.id = ${organizationId ?? null}::uuid) AS organization_exists,
           u.sessions_valid_after::text AS sessions_valid_after
    FROM public.users u WHERE u.email = ${normalized ?? typed}`);
  const user = rows[0];
  let check: PasswordCheck;
  try {
    check = await verifyPassword(password, user?.password_hash);
  } catch (error) {
    if (error instanceof PasswordWorkBusyError) {
      await giveBackAttempt(db, accountKey, sourceKey, attempt);
      return { ok: false, code: "busy", message: BUSY_MESSAGE };
    }
    throw error;
  }
  const reachable =
    user !== undefined &&
    !user.disabled &&
    (organizationId === undefined
      ? user.system_admin || user.organization_ids.length > 0
      : // A system admin may enter any organization that exists (D-019); one
        // that doesn't is a failed attempt like any other, so the counters
        // keep it (T-037 review).
        (user.system_admin && user.organization_exists) ||
        user.organization_ids.includes(organizationId));
  if (!check.ok || user === undefined || !reachable) return INVALID_CREDENTIALS;
  // Re-entry is for the session's own person only.
  if (reauthOf !== undefined && user.id !== reauthOf) return INVALID_CREDENTIALS;

  let newHash: string | undefined;
  if (check.needsRehash) {
    try {
      newHash = await hashPassword(password);
    } catch (error) {
      // The sign-in still succeeds; the hash is replaced next time.
      if (!(error instanceof PasswordWorkBusyError)) throw error;
    }
  }
  let verifiedHash = user.password_hash;
  await inTransaction(db, async (tx) => {
    verifiedHash = user.password_hash;
    await tx.execute(sql`DELETE FROM public.sign_in_throttles WHERE key = ${accountKey}`);
    // The address's counter gives this attempt back, its time too (S-091):
    // a right password from an office that shares an address doesn't start
    // the address's wait, or its hour, again for everyone there.
    await giveBack(tx, attempt.source);
    // The address becomes known, and "last sign-in" is stamped, only once
    // the second step passes (`markSignedIn`, S-044, S-053): a right
    // password alone could otherwise push the person's real addresses out
    // of the newest MAX_KNOWN_SOURCES, and show admins a sign-in that
    // failed at the code.
    if (newHash !== undefined) {
      // Only if the hash is still the one checked, so a password changed
      // meanwhile is never put back.
      const rehashed = await tx.execute(sql`
        UPDATE public.users SET password_hash = ${newHash}
        WHERE id = ${user.id}::uuid AND password_hash = ${user.password_hash}`);
      if (rehashed === 1) verifiedHash = newHash;
    }
  });
  out.verified = Object.freeze({
    passwordHash: verifiedHash,
    sessionsValidAfter: user.sessions_valid_after,
  });
  return {
    ok: true,
    userId: user.id,
    systemAdmin: user.system_admin,
    organizationIds: Object.freeze([...user.organization_ids]),
    secondStep: "required",
  };
}

/**
 * Records a whole sign-in, after `completeSecondStep` or `confirmEnrolment`
 * promoted the session: stamps the person's `last_sign_in_at` (S-053; never
 * at the password alone, so admins don't see a "last sign-in" for an attempt
 * that failed at the code) and makes `source` known (`markKnownSource`).
 * The stamp is a statement of its own after the promotion committed, not in
 * the promotion's transaction, which holds the user row `FOR SHARE` (two
 * promotions upgrading it at once would deadlock). Never throws, like
 * `markKnownSource`: a failure only leaves the stamp at the previous sign-in
 * and must not turn a finished sign-in into an error whose new token is lost.
 */
export async function markSignedIn(db: Database, userId: string, source: string): Promise<void> {
  try {
    await db.execute(
      sql`UPDATE public.users SET last_sign_in_at = clock_timestamp() WHERE id = ${userId}::uuid`,
    );
  } catch (error) {
    // Best effort, as above, but said like `markKnownSource`'s (S-050): only
    // the failure's class, never the person.
    process.emitWarning(`Couldn't stamp a sign-in's time (${failureClass(error)}).`, {
      code: "OCULUS_LAST_SIGN_IN",
    });
  }
  await markKnownSource(db, userId, source);
}

/**
 * Marks `source` as known for the person's account (S-018) once their sign-in
 * has passed its second step, never on the password alone (S-044): someone
 * who has only the password could otherwise sign in from MAX_KNOWN_SOURCES
 * fresh addresses, push the person's real ones out, and keep them waiting
 * behind the account counter with one wrong guess per wait. The newest
 * MAX_KNOWN_SOURCES addresses are kept. Called after the session was
 * promoted, so it never throws: a failure here only leaves the address
 * unknown (it waits like a stranger's during an account wait) and must not
 * turn a finished sign-in into an error whose new token is lost.
 */
export async function markKnownSource(db: Database, userId: string, source: string): Promise<void> {
  const sourceKey = throttleSourceKey(source);
  if (sourceKey === OTHER_SOURCE_KEY) return;
  try {
    await markKnown(db, userId, sourceKey);
  } catch (error) {
    // Best effort, as above, but said (S-050): only the failure's class (a
    // PostgreSQL SQLSTATE or the error's name), never the address or person.
    process.emitWarning(`Couldn't mark a sign-in address as known (${failureClass(error)}).`, {
      code: "OCULUS_KNOWN_SOURCE",
    });
  }
}

/** A failure's class for a log line: a five-character SQLSTATE, or the error's name. */
export function failureClass(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  // An SQLSTATE: five digits or capitals with at least one digit (Node's
  // EPERM, EPIPE … are errno names, logged as such).
  if (typeof code === "string" && /^(?=.*[0-9])[0-9A-Z]{5}$/.test(code)) return `SQLSTATE ${code}`;
  if (typeof code === "string" && /^E[A-Z]{2,15}$/.test(code)) return code;
  const name = (error as { name?: unknown } | null)?.name;
  return typeof name === "string" && /^[A-Za-z]{1,40}$/.test(name) ? name : "unknown";
}

async function markKnown(db: Database, userId: string, sourceKey: string): Promise<void> {
  await inTransaction(db, async (tx) => {
    const rows = await tx.rows<{ email: string }>(sql`
      SELECT email FROM public.users WHERE id = ${userId}::uuid`);
    const email = rows[0]?.email;
    if (email === undefined) return;
    const accountKey = throttleAccountKey(email);
    await tx.execute(sql`
      INSERT INTO public.sign_in_known_sources (account_key, source_key, signed_in_at)
      VALUES (${accountKey}, ${sourceKey}, clock_timestamp())
      ON CONFLICT (account_key, source_key) DO UPDATE
      SET signed_in_at = excluded.signed_in_at, failures = 0, last_failure_at = NULL`);
    // At most MAX_KNOWN_SOURCES per account, the newest (S-018 review).
    await tx.execute(sql`
      DELETE FROM public.sign_in_known_sources k
      WHERE k.account_key = ${accountKey}
        AND k.source_key NOT IN (
          SELECT n.source_key FROM public.sign_in_known_sources n
          WHERE n.account_key = ${accountKey}
          ORDER BY n.signed_in_at DESC, n.source_key
          LIMIT ${MAX_KNOWN_SOURCES})`);
  });
}

// ---------------------------------------------------------------------------
// Throttle upkeep

/**
 * Clears the account counter for an address typed at sign-in, so a person
 * kept waiting by someone else's guessing can sign in at once. Only an
 * active system admin (`not_permitted`). The address counter is left. Also
 * clears the address's reset-request counter (D-078).
 */
export async function clearSignInThrottle(
  db: Database,
  input: { readonly email: string; readonly by: UserId },
): Promise<Validated<{ readonly cleared: boolean }>> {
  const email = own(input, "email");
  const by = own(input, "by");
  if (
    !hasOnly(input, ["email", "by"]) ||
    typeof email !== "string" ||
    email.length > MAX_TYPED_EMAIL ||
    !isUserId(by)
  ) {
    return refused("invalid_request", "Give the email address and the user ID only.");
  }
  return inTransaction(db, async (tx) => {
    if (!(await isActiveSystemAdmin(tx, by))) return refused("not_permitted", NOT_PERMITTED);
    // The reset counter too (D-078, review L4): someone asking for links in
    // a person's name can't keep them from getting one.
    const n = await tx.execute(sql`
      DELETE FROM public.sign_in_throttles
      WHERE key IN (${throttleAccountKey(email)}, ${resetThrottleAccountKey(email)})`);
    return { ok: true, value: { cleared: n > 0 } };
  });
}

/**
 * Deletes counters that no longer matter: none at all, or no failure (or
 * reset request) for longer than their own rule's reset time: the account,
 * re-entry, reset-account and site password counters of a person or a
 * visitor's address 24 hours, the address and whole-site counters 1 hour;
 * and known addresses with no whole sign-in from there in 30 days (S-018).
 * For the cleanup command any scheduler runs (T-037, D-035). Returns how
 * many went.
 */
export async function deleteExpiredSignInThrottles(
  db: Queryable,
  batches: CleanupBatches = {},
): Promise<number> {
  // Each kind of counter by its own rule's reset time (D-078, review L6), so
  // a counter is never deleted while its rule still remembers it, whatever
  // the rules become.
  const ended = sql`(t.failures = 0 OR t.last_failure_at IS NULL
       OR t.last_failure_at < clock_timestamp() - make_interval(secs =>
            CASE WHEN t.key LIKE 'reset:account:%' THEN ${RESET_ACCOUNT_THROTTLE.resetAfterSeconds}::int
                 WHEN t.key LIKE 'reset:%::/48' THEN ${RESET_NETWORK_THROTTLE.resetAfterSeconds}::int
                 WHEN t.key LIKE 'reset:%' THEN ${RESET_SOURCE_THROTTLE.resetAfterSeconds}::int
                 WHEN t.key LIKE 'account:%' THEN ${ACCOUNT_THROTTLE.resetAfterSeconds}::int
                 WHEN t.key LIKE 'reauth:%' THEN ${ACCOUNT_THROTTLE.resetAfterSeconds}::int
                 WHEN t.key LIKE 'site-user:%' THEN ${SITE_USER_THROTTLE.resetAfterSeconds}::int
                 WHEN t.key LIKE 'site:%' THEN ${SITE_THROTTLE.resetAfterSeconds}::int
                 WHEN t.key LIKE 'site-public:%' THEN ${SITE_PUBLIC_THROTTLE.resetAfterSeconds}::int
                 WHEN t.key LIKE 'visitor:%' THEN ${VISITOR_THROTTLE.resetAfterSeconds}::int
                 ELSE ${SOURCE_THROTTLE.resetAfterSeconds}::int END))`;
  // In batches (S-170); the condition again outside the subquery, so a
  // counter a sign-in raised while this waited for it is kept
  // (batched-delete.ts).
  const counters = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.sign_in_throttles t
      WHERE t.key IN (SELECT t.key FROM public.sign_in_throttles t WHERE ${ended} LIMIT ${limit})
        AND ${ended}`,
    batches,
  );
  // Addresses no longer known (S-018): no whole sign-in from there in 30 days.
  const old = sql`k.signed_in_at < clock_timestamp() - make_interval(secs => ${KNOWN_SOURCE_SECONDS})`;
  const known = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.sign_in_known_sources k
      WHERE (k.account_key, k.source_key) IN (
          SELECT k.account_key, k.source_key FROM public.sign_in_known_sources k
          WHERE ${old} LIMIT ${limit})
        AND ${old}`,
    batches,
  );
  return counters + known;
}
