/**
 * Visitor accounts and group membership in storage (T-172c, D-658;
 * migration 0660). A site's signed-in public visitors, apart from the staff
 * in every way: no account here is a `users` row, no session here is a
 * staff session, and nothing here gives or reads a permission. What a
 * visitor gains is only what `visitor_sees_protocol` (0660) lets the public
 * reader show them.
 *
 * - **Signing in.** `startVisitorCode` makes a code for an address and the
 *   browser that asked, whether or not the address has an account: it never
 *   looks. `finishVisitorCode` takes the code from that same browser (its
 *   token), at most `VISITOR_CODE_TRIES` times in `VISITOR_CODE_SECONDS`,
 *   makes the account if the address has none, and starts a session with a
 *   new token. Every reason a code isn't taken is one `undefined`.
 * - **Sessions** last `VISITOR_SESSION_SECONDS` from the sign-in, never
 *   longer, at most `MAX_VISITOR_SESSIONS` a visitor; turning sign-in off
 *   for a site ends them all.
 * - **Groups.** The staff's changes come through the service, which has
 *   checked who they are. A steward's (`asGroupSteward`) are checked here,
 *   in the transaction that makes the change, from their session's token.
 *
 * Every function names the organization and the site: a token, an account
 * or a group of another site is as one that doesn't exist.
 */
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  isUserId,
  normalizeEmail,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { deleteInBatches, type CleanupBatches } from "./batched-delete.js";
import { hashVisitorSession, type Database, type Queryable } from "./client.js";
import { sql } from "./sql.js";

/** How long an emailed code works. */
export const VISITOR_CODE_SECONDS = 10 * 60;
/** How many times a code may be tried, the right time included. */
export const VISITOR_CODE_TRIES = 5;
/** The digits of a code. */
export const VISITOR_CODE_DIGITS = 8;
/** Codes one address may ask for in an hour on a site. */
export const VISITOR_CODES_PER_HOUR = 5;
/** How long a sign-in lasts: 7 days from the sign-in, never lengthened. */
export const VISITOR_SESSION_SECONDS = 7 * 24 * 60 * 60;
/** The browsers one visitor may be signed in on; the oldest is signed out past it. */
export const MAX_VISITOR_SESSIONS = 5;
/** The most members of one visitor group. */
export const MAX_GROUP_MEMBERS = 1_000;
/** The most groups one visitor's page names. */
const MAX_VISITOR_GROUPS_SHOWN = 500;

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const CODE = /^[0-9]{8}$/;
const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

/** Who changes a group: a person on the staff (checked by the service) or a visitor. */
export type VisitorGroupActor = { readonly user: UserId } | { readonly visitor: string };

/** A signed-in visitor, as their own page shows them. */
export interface SignedInVisitor {
  readonly id: string;
  readonly email: string;
  readonly expiresAt: string;
  readonly groups: readonly VisitorGroupOfVisitor[];
}

export interface VisitorGroupOfVisitor {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly steward: boolean;
}

/** A group's member, as the site's managers and the group's stewards see them. */
export interface VisitorGroupMember {
  readonly visitorId: string;
  readonly email: string;
  readonly steward: boolean;
  readonly addedAt: string;
}

function where(organizationId: OrganizationId, siteId: SiteId): void {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) throw new TypeError("not an ID");
}

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

/** Whether `value` has a visitor token's shape (their session's or their code's). */
export function isVisitorSessionToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN.test(value);
}

/** The code's token as stored: hashed apart from a session's, so neither is ever taken for the other. */
const hashCodeToken = (token: string): string => sha256(`visitor-code:${token}`);
/** The code as stored: with the browser's token, which only the browser has. */
const hashCode = (token: string, code: string): string =>
  sha256(`visitor-code-digits:${token}:${code}`);

const newToken = (): string => randomBytes(32).toString("base64url");

/** What was typed as a code: its digits, spaces and hyphens left out; undefined when it isn't one. */
export function visitorCodeTyped(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 40) return undefined;
  const digits = value.replace(/[\s\u00a0-]/gu, "");
  return CODE.test(digits) ? digits : undefined;
}

// ---------------------------------------------------------------------------
// The site's setting

/** Whether the site lets the public sign in. */
export async function readVisitorSignIn(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<boolean> {
  where(organizationId, siteId);
  const [row] = await db.rows<{ enabled: boolean }>(sql`
    SELECT enabled FROM public.visitor_sign_in_sites
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  return row?.enabled === true;
}

/**
 * Turns the public's sign-in on or off for a site (already permitted by the
 * caller) and logs it; nothing happens when it is already so. Off signs
 * every visitor of the site out and ends the codes waiting; their accounts
 * and groups stay for when it is on again.
 */
export async function writeVisitorSignIn(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  enabled: boolean,
  actor: UserId,
): Promise<void> {
  where(organizationId, siteId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const changed = await tx.execute(sql`
    INSERT INTO public.visitor_sign_in_sites AS v (organization_id, site_id, enabled, changed_by)
    SELECT ${organizationId}::uuid, ${siteId}::uuid, ${enabled}, ${actor}::uuid
    -- Never on is off already: nothing to write.
    WHERE ${enabled} OR EXISTS (SELECT 1 FROM public.visitor_sign_in_sites
                                WHERE organization_id = ${organizationId}::uuid
                                  AND site_id = ${siteId}::uuid)
    ON CONFLICT (organization_id, site_id) DO UPDATE
      SET enabled = EXCLUDED.enabled, changed_by = EXCLUDED.changed_by,
          changed_at = clock_timestamp()
      WHERE v.enabled <> EXCLUDED.enabled`);
  if (!enabled) await endSiteSignIns(tx, organizationId, siteId);
  if (changed === 0) return;
  await tx.execute(sql`
    INSERT INTO public.visitor_group_events (organization_id, id, site_id, action, actor_id)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${siteId}::uuid,
            ${enabled ? "sign_in_on" : "sign_in_off"}, ${actor}::uuid)`);
}

async function endSiteSignIns(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<void> {
  await tx.execute(sql`
    DELETE FROM public.visitor_sessions
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  await tx.execute(sql`
    DELETE FROM public.visitor_sign_in_codes
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
  await tx.execute(sql`
    DELETE FROM public.visitor_provider_states
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
}

// ---------------------------------------------------------------------------
// Signing in

/** A code to email, and the token the browser that asked keeps. */
export interface StartedVisitorCode {
  /** For the browser's host-only cookie only. */
  readonly token: string;
  readonly email: string;
  /** For the email only. */
  readonly code: string;
  readonly expiresAt: string;
}

/** A token like a real one, for a browser whose address got no code: the page says the same. */
export const decoyVisitorToken = newToken;

/**
 * Makes a code for `email` (as `normalizeEmail` gives it). `undefined` when
 * the site doesn't let visitors sign in, or the address has had
 * `VISITOR_CODES_PER_HOUR` codes in the last hour. Never reads the
 * accounts, so nothing here can tell whether the address has one.
 */
export async function startVisitorCode(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  email: string,
): Promise<StartedVisitorCode | undefined> {
  where(organizationId, siteId);
  if (normalizeEmail(email) !== email) throw new TypeError("not a stored email address");
  const token = newToken();
  const code = String(randomInt(10 ** VISITOR_CODE_DIGITS)).padStart(VISITOR_CODE_DIGITS, "0");
  return db.transaction(async (tx) => {
    if (!(await signInOn(tx, organizationId, siteId))) return undefined;
    // One address at a time, so two requests at once can't both take the last place.
    await tx.execute(sql`
      SELECT pg_advisory_xact_lock(hashtextextended(${`visitor-code:${siteId}:${email}`}, 0))`);
    const [asked] = await tx.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.visitor_sign_in_codes
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND email = ${email} AND created_at > clock_timestamp() - interval '1 hour'`);
    if ((asked?.n ?? 0) >= VISITOR_CODES_PER_HOUR) return undefined;
    const [made] = await tx.rows<{ expires_at: string }>(sql`
      INSERT INTO public.visitor_sign_in_codes
        (token_hash, organization_id, site_id, email, code_hash, created_at, expires_at)
      SELECT ${hashCodeToken(token)}, ${organizationId}::uuid, ${siteId}::uuid, ${email},
             ${hashCode(token, code)}, t.at, t.at + make_interval(secs => ${VISITOR_CODE_SECONDS})
      FROM (SELECT clock_timestamp() AS at) t
      RETURNING to_char(expires_at AT TIME ZONE 'UTC', ${ISO}) AS expires_at`);
    return Object.freeze({ token, email, code, expiresAt: made?.expires_at ?? "" });
  });
}

/** The site lets visitors sign in, held so until the transaction ends. */
export async function signInOn(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<boolean> {
  const rows = await tx.rows(sql`
    SELECT 1 FROM public.visitor_sign_in_sites
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid AND enabled
    FOR SHARE`);
  return rows.length > 0;
}

/**
 * Takes the code typed in the browser that asked for it (`token`, its
 * cookie): the try is counted and kept before the code is compared, so
 * tries sent together can't pass the limit. The right one ends every code
 * waiting for the address, makes its account if there is none, and starts
 * a session with a new token. `undefined` for every other case alike: a
 * wrong code, one too old, tried too often, another browser's or site's, or
 * sign-in turned off since.
 */
export async function finishVisitorCode(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  token: unknown,
  typed: unknown,
): Promise<{ readonly token: string } | undefined> {
  where(organizationId, siteId);
  if (!isVisitorSessionToken(token)) return undefined;
  const [tried] = await db.rows<{ email: string; code_hash: string }>(sql`
    UPDATE public.visitor_sign_in_codes SET tries = tries + 1
    WHERE token_hash = ${hashCodeToken(token)}
      AND organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND tries < ${VISITOR_CODE_TRIES} AND expires_at > clock_timestamp()
    RETURNING email, code_hash`);
  const code = visitorCodeTyped(typed);
  if (tried === undefined || code === undefined) return undefined;
  const given = Buffer.from(hashCode(token, code), "hex");
  if (!timingSafeEqual(given, Buffer.from(tried.code_hash, "hex"))) return undefined;
  return db.transaction(async (tx) => {
    if (!(await signInOn(tx, organizationId, siteId))) return undefined;
    // Used once: whoever takes the row away signs in.
    const used = await tx.execute(sql`
      DELETE FROM public.visitor_sign_in_codes
      WHERE token_hash = ${hashCodeToken(token)} AND organization_id = ${organizationId}::uuid
        AND site_id = ${siteId}::uuid`);
    if (used === 0) return undefined;
    await tx.execute(sql`
      DELETE FROM public.visitor_sign_in_codes
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND email = ${tried.email}`);
    const { token: session } = await startVisitorSession(tx, organizationId, siteId, tried.email);
    return Object.freeze({ token: session });
  });
}

/**
 * Starts a session for the visitor with an address already proved theirs (an
 * emailed code, or a provider's word, S-655), making their account if there
 * is none. In the caller's transaction, which holds `signInOn`.
 */
export async function startVisitorSession(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  email: string,
  provider?: "google" | "microsoft",
): Promise<{ readonly visitorId: string; readonly token: string }> {
  const session = newToken();
  const [account] = await tx.rows<{ id: string }>(sql`
    INSERT INTO public.visitor_accounts (organization_id, site_id, id, email, last_signed_in_at)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${randomUUID()}::uuid, ${email},
            clock_timestamp())
    ON CONFLICT (organization_id, site_id, email) DO UPDATE
      SET last_signed_in_at = clock_timestamp()
    RETURNING id::text AS id`);
  if (account === undefined) throw new Error("no visitor account after its sign-in");
  // The oldest browsers past the limit are signed out (the account's row is locked).
  await tx.execute(sql`
    DELETE FROM public.visitor_sessions
    WHERE token_hash IN (
      SELECT token_hash FROM public.visitor_sessions
      WHERE organization_id = ${organizationId}::uuid AND visitor_id = ${account.id}::uuid
      ORDER BY created_at DESC, token_hash OFFSET ${MAX_VISITOR_SESSIONS - 1})`);
  await tx.execute(sql`
    INSERT INTO public.visitor_sessions
      (token_hash, organization_id, site_id, visitor_id, provider, created_at, expires_at)
    SELECT ${hashVisitorSession(session)}, ${organizationId}::uuid, ${siteId}::uuid,
           ${account.id}::uuid, ${provider ?? null}, t.at, t.at + make_interval(secs => ${VISITOR_SESSION_SECONDS})
    FROM (SELECT clock_timestamp() AS at) t`);
  return { visitorId: account.id, token: session };
}

/** The visitor signed in with `token` on the site now, with their groups; else `undefined`. */
export async function readSignedInVisitor(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  token: unknown,
): Promise<SignedInVisitor | undefined> {
  where(organizationId, siteId);
  if (!isVisitorSessionToken(token)) return undefined;
  const [row] = await db.rows<{ id: string; email: string; expires_at: string }>(sql`
    SELECT v.id::text AS id, v.email,
           to_char(s.expires_at AT TIME ZONE 'UTC', ${ISO}) AS expires_at
    FROM public.visitor_sessions s
    JOIN public.visitor_accounts v
      ON v.organization_id = s.organization_id AND v.id = s.visitor_id
    JOIN public.visitor_sign_in_sites o
      ON o.organization_id = s.organization_id AND o.site_id = s.site_id AND o.enabled
    WHERE s.token_hash = ${hashVisitorSession(token)} AND s.expires_at > clock_timestamp()
      AND s.organization_id = ${organizationId}::uuid AND s.site_id = ${siteId}::uuid`);
  if (row === undefined) return undefined;
  const groups = await db.rows<VisitorGroupOfVisitor>(sql`
    SELECT g.id::text AS id, g.name, g.description, m.steward
    FROM public.visitor_group_members m
    JOIN public.visitor_groups g ON g.organization_id = m.organization_id AND g.id = m.group_id
    WHERE m.organization_id = ${organizationId}::uuid AND m.visitor_id = ${row.id}::uuid
    ORDER BY lower(g.name) COLLATE "C", g.id LIMIT ${MAX_VISITOR_GROUPS_SHOWN}`);
  return Object.freeze({
    id: row.id,
    email: row.email,
    expiresAt: row.expires_at,
    groups: Object.freeze(groups.map((g) => Object.freeze({ ...g }))),
  });
}

/** Signs the browser out. */
export async function endVisitorSession(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  token: unknown,
): Promise<void> {
  where(organizationId, siteId);
  if (!isVisitorSessionToken(token)) return;
  await db.execute(sql`
    DELETE FROM public.visitor_sessions
    WHERE token_hash = ${hashVisitorSession(token)}
      AND organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid`);
}

/**
 * Deletes the account of the visitor signed in with `token`: their address,
 * their place in every group and all their sessions. The log keeps only
 * the account's ID, which then names no one.
 */
export async function deleteOwnVisitorAccount(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  token: unknown,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const visitor = await readSignedInVisitor(tx, organizationId, siteId, token);
    if (visitor === undefined) return false;
    for (const group of visitor.groups) {
      await log(tx, organizationId, siteId, "member_removed", group, visitor.id, {
        visitor: visitor.id,
      });
    }
    await tx.execute(sql`
      DELETE FROM public.visitor_sign_in_codes
      WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
        AND email = ${visitor.email}`);
    await tx.execute(sql`
      DELETE FROM public.visitor_accounts
      WHERE organization_id = ${organizationId}::uuid AND id = ${visitor.id}::uuid`);
    return true;
  });
}

// ---------------------------------------------------------------------------
// Members of a group

async function log(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  action: "member_added" | "member_removed" | "steward_made" | "steward_ended",
  group: { readonly id: string; readonly name: string },
  visitorId: string,
  actor: VisitorGroupActor,
): Promise<void> {
  await tx.execute(sql`
    INSERT INTO public.visitor_group_events
      (organization_id, id, site_id, action, group_id, group_name, visitor_id, actor_id,
       actor_visitor_id)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${siteId}::uuid, ${action},
            ${group.id}::uuid, ${group.name}, ${visitorId}::uuid,
            ${"user" in actor ? actor.user : null}::uuid,
            ${"visitor" in actor ? actor.visitor : null}::uuid)`);
}

/** One of the site's groups, held against removal until the transaction ends. */
async function lockGroup(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  groupId: string,
): Promise<{ readonly id: string; readonly name: string } | undefined> {
  if (!isRecordId(groupId)) return undefined;
  const [row] = await tx.rows<{ id: string; name: string }>(sql`
    SELECT id::text AS id, name FROM public.visitor_groups
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${groupId}::uuid
    FOR UPDATE`);
  return row;
}

/** A group's members, stewards first, by address; `undefined` when the site has no such group. */
export async function listGroupMembers(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  groupId: string,
): Promise<readonly VisitorGroupMember[] | undefined> {
  where(organizationId, siteId);
  if (!isRecordId(groupId)) return undefined;
  const found = await db.rows(sql`
    SELECT 1 FROM public.visitor_groups
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND id = ${groupId}::uuid`);
  if (found.length === 0) return undefined;
  const rows = await db.rows<{
    visitor_id: string;
    email: string;
    steward: boolean;
    added_at: string;
  }>(sql`
    SELECT v.id::text AS visitor_id, v.email, m.steward,
           to_char(m.added_at AT TIME ZONE 'UTC', ${ISO}) AS added_at
    FROM public.visitor_group_members m
    JOIN public.visitor_accounts v
      ON v.organization_id = m.organization_id AND v.id = m.visitor_id
    WHERE m.organization_id = ${organizationId}::uuid AND m.site_id = ${siteId}::uuid
      AND m.group_id = ${groupId}::uuid
    ORDER BY m.steward DESC, v.email COLLATE "C" LIMIT ${MAX_GROUP_MEMBERS}`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        visitorId: r.visitor_id,
        email: r.email,
        steward: r.steward,
        addedAt: r.added_at,
      }),
    ),
  );
}

/**
 * Puts the owner of `email` in a group, and logs it. The address needs no
 * account: one is kept for it, and is theirs when they first sign in.
 * `already` says only that the address is in the group (its list shows
 * that), never whether it had an account.
 */
export async function addGroupMember(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  groupId: string,
  email: string,
  actor: VisitorGroupActor,
): Promise<"added" | "already" | "missing" | "full"> {
  where(organizationId, siteId);
  if (normalizeEmail(email) !== email) throw new TypeError("not a stored email address");
  const group = await lockGroup(tx, organizationId, siteId, groupId);
  if (group === undefined) return "missing";
  await tx.execute(sql`
    INSERT INTO public.visitor_accounts (organization_id, site_id, id, email)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${randomUUID()}::uuid, ${email})
    ON CONFLICT (organization_id, site_id, email) DO NOTHING`);
  const [visitor] = await tx.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.visitor_accounts
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND email = ${email} FOR SHARE`);
  if (visitor === undefined) throw new Error("no visitor account after it was made");
  const [members] = await tx.rows<{ n: number; there: boolean }>(sql`
    SELECT count(*)::int AS n, coalesce(bool_or(visitor_id = ${visitor.id}::uuid), false) AS there
    FROM public.visitor_group_members
    WHERE organization_id = ${organizationId}::uuid AND group_id = ${group.id}::uuid`);
  if (members?.there === true) return "already";
  if ((members?.n ?? 0) >= MAX_GROUP_MEMBERS) {
    await dropUnusedAccount(tx, organizationId, visitor.id);
    return "full";
  }
  await tx.execute(sql`
    INSERT INTO public.visitor_group_members
      (organization_id, site_id, group_id, visitor_id, added_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${group.id}::uuid, ${visitor.id}::uuid,
            ${"user" in actor ? actor.user : null}::uuid)`);
  await log(tx, organizationId, siteId, "member_added", group, visitor.id, actor);
  return "added";
}

/** An address kept only for a group it is no longer in, whose owner never signed in, is let go. */
async function dropUnusedAccount(
  tx: Queryable,
  organizationId: OrganizationId,
  visitorId: string,
): Promise<void> {
  await tx.execute(sql`
    DELETE FROM public.visitor_accounts v
    WHERE v.organization_id = ${organizationId}::uuid AND v.id = ${visitorId}::uuid
      AND v.last_signed_in_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.visitor_group_members m
                      WHERE m.organization_id = v.organization_id AND m.visitor_id = v.id)`);
}

/** Makes a member one of the group's stewards, or ends it (the staff only), and logs it. */
export async function writeGroupSteward(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  groupId: string,
  visitorId: string,
  steward: boolean,
  actor: UserId,
): Promise<"saved" | "missing" | "no_member"> {
  where(organizationId, siteId);
  const group = await lockGroup(tx, organizationId, siteId, groupId);
  if (group === undefined) return "missing";
  if (!isRecordId(visitorId)) return "no_member";
  const [member] = await tx.rows<{ steward: boolean }>(sql`
    SELECT steward FROM public.visitor_group_members
    WHERE organization_id = ${organizationId}::uuid AND group_id = ${group.id}::uuid
      AND visitor_id = ${visitorId}::uuid`);
  if (member === undefined) return "no_member";
  if (member.steward === steward) return "saved";
  await tx.execute(sql`
    UPDATE public.visitor_group_members SET steward = ${steward}
    WHERE organization_id = ${organizationId}::uuid AND group_id = ${group.id}::uuid
      AND visitor_id = ${visitorId}::uuid`);
  await log(
    tx,
    organizationId,
    siteId,
    steward ? "steward_made" : "steward_ended",
    group,
    visitorId,
    { user: actor },
  );
  return "saved";
}

/**
 * Takes a member out of a group, and logs it; what the group let them see
 * is hidden from their next request on. A visitor (a steward) can't take
 * out a steward, themselves included: `no_member`, as for someone not in
 * the group.
 */
export async function removeGroupMember(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  groupId: string,
  visitorId: string,
  actor: VisitorGroupActor,
): Promise<"removed" | "missing" | "no_member"> {
  where(organizationId, siteId);
  const group = await lockGroup(tx, organizationId, siteId, groupId);
  if (group === undefined) return "missing";
  if (!isRecordId(visitorId)) return "no_member";
  const removed = await tx.execute(sql`
    DELETE FROM public.visitor_group_members
    WHERE organization_id = ${organizationId}::uuid AND group_id = ${group.id}::uuid
      AND visitor_id = ${visitorId}::uuid
      AND (${"user" in actor} OR NOT steward)`);
  if (removed === 0) return "no_member";
  await log(tx, organizationId, siteId, "member_removed", group, visitorId, actor);
  await dropUnusedAccount(tx, organizationId, visitorId);
  return "removed";
}

/**
 * Runs `work` for the visitor signed in with `token` if they are a steward
 * of the group now, in one transaction that holds that so until it ends;
 * `undefined` otherwise (not signed in, no such group, or not its steward).
 */
export async function asGroupSteward<T>(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  token: unknown,
  groupId: string,
  work: (
    tx: Queryable,
    steward: { readonly visitorId: string; readonly group: VisitorGroupOfVisitor },
  ) => Promise<T>,
): Promise<T | undefined> {
  where(organizationId, siteId);
  if (!isRecordId(groupId)) return undefined;
  return db.transaction(async (tx) => {
    // The group first, as every change of its members locks it.
    if ((await lockGroup(tx, organizationId, siteId, groupId)) === undefined) return undefined;
    const visitor = await readSignedInVisitor(tx, organizationId, siteId, token);
    const group = visitor?.groups.find((g) => g.id === groupId && g.steward);
    if (visitor === undefined || group === undefined) return undefined;
    return work(tx, { visitorId: visitor.id, group });
  });
}

// ---------------------------------------------------------------------------
// What a visitor's groups let them see

/**
 * The records put under a protocol that lets this visitor through (its time
 * of year aside), newest first: IDs only, to be read again through the
 * public reader as that visitor before anything of them is shown. The
 * records filed below them are on their own pages.
 */
export async function visitorRecordCandidates(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  visitorId: string,
  page: { readonly offset: number; readonly limit: number },
): Promise<readonly RecordId[]> {
  where(organizationId, siteId);
  if (!isRecordId(visitorId)) return [];
  const rows = await db.rows<{ id: RecordId }>(sql`
    SELECT x.record_id::text AS id
    FROM public.record_protocols x
    JOIN public.cultural_protocols c
      ON c.organization_id = x.organization_id AND c.id = x.protocol_id
    JOIN public.records r ON r.organization_id = x.organization_id AND r.id = x.record_id
    WHERE x.organization_id = ${organizationId}::uuid AND c.site_id = ${siteId}::uuid
      AND r.site_id = c.site_id AND r.workflow_state = 'published' AND c.access <> 'open'
      AND EXISTS (
        SELECT 1 FROM public.visitor_group_members m
        WHERE m.organization_id = x.organization_id AND m.visitor_id = ${visitorId}::uuid
          AND m.site_id = c.site_id
          AND (c.access = 'group'
               OR EXISTS (SELECT 1 FROM public.cultural_protocol_groups g
                          WHERE g.organization_id = c.organization_id AND g.protocol_id = c.id
                            AND g.group_id = m.group_id)))
    ORDER BY x.set_at DESC, x.record_id
    LIMIT ${Math.max(1, Math.min(200, page.limit))} OFFSET ${Math.max(0, page.offset)}`);
  return rows.map((r) => r.id);
}

// ---------------------------------------------------------------------------
// The cleanup

/**
 * Deletes sessions that are over and codes past the hour their address's
 * limit counts them for. The reads refuse them anyway.
 */
export async function deleteEndedVisitorSignIns(
  db: Queryable,
  batches: CleanupBatches = {},
): Promise<number> {
  const sessions = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.visitor_sessions
      WHERE token_hash IN (SELECT token_hash FROM public.visitor_sessions
                           WHERE expires_at <= clock_timestamp() LIMIT ${limit})`,
    batches,
  );
  const codes = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.visitor_sign_in_codes
      WHERE token_hash IN (SELECT token_hash FROM public.visitor_sign_in_codes
                           WHERE created_at < clock_timestamp() - interval '1 hour' LIMIT ${limit})`,
    batches,
  );
  const states = await deleteInBatches(
    db,
    (limit) => sql`
      DELETE FROM public.visitor_provider_states
      WHERE state_hash IN (SELECT state_hash FROM public.visitor_provider_states
                           WHERE expires_at <= clock_timestamp() LIMIT ${limit})`,
    batches,
  );
  return sessions + codes + states;
}
