/**
 * People in an organization, the change log of what administrators do to
 * them, and the organization-wide audit trail (T-048, D-084). Reads and
 * writes for the service's people operations (`packages/service/src/
 * people.ts`), which decide every permission; nothing here checks who is
 * asking, except `actingSession`, which reads the asker's own session.
 *
 * Nothing here returns a password hash, a token or its hash, a client
 * address or a second factor's secret. Session rows are listed by ID,
 * organization, stage, times and label only (as `listSessions`, D-069).
 */
import { randomUUID } from "node:crypto";
import {
  DEED_STATUSES,
  isBuiltInRole,
  isCustomRoleKey,
  isOrganizationId,
  isRecordId,
  isSiteId,
  isUserId,
  issue,
  type DeedStatus,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import type * as ImageAdjustments from "@oculus/core/image-adjustments";
import type { Queryable } from "./client.js";
import { readActingSession, tokenHash } from "./sessions.js";
import { sql, type Sql } from "./sql.js";
import type { SystemEventKind } from "./system-events.js";

/** The writer's grants for this module's table (D-067): the change log is insert-only. */
export const PEOPLE_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  people_events: Object.freeze(["INSERT"]),
  // API keys (T-162b1, D-350): made, and revoked once (0382's guard).
  api_keys: Object.freeze(["INSERT", "UPDATE"]),
});

// ---------------------------------------------------------------------------
// The asker's own session

/**
 * The live full session `token` names, as the person acting: their user ID
 * and whether they entered their password and second step in the last 10
 * minutes (D-069, D-077). Read in the caller's transaction, without locking
 * or refreshing it. `undefined` for anything else.
 */
export async function actingSession(
  tx: Queryable,
  token: unknown,
): Promise<{ readonly userId: UserId; readonly recent: boolean } | undefined> {
  const hash = tokenHash(token);
  if (hash === undefined) return undefined;
  const acting = await readActingSession(tx, hash);
  return acting === undefined ? undefined : { userId: acting.userId, recent: acting.recent };
}

// ---------------------------------------------------------------------------
// Members

/** One member of an organization, as the people screens show them. */
export interface Member {
  readonly userId: UserId;
  readonly displayName: string;
  readonly email: string;
  readonly systemAdmin: boolean;
  readonly disabled: boolean;
  readonly addedAt: string;
  readonly lastSignInAt: string | null;
  /** No role assignment at all, read in the same statement as the rest (T-064). */
  readonly roleless: boolean;
}

interface MemberRow {
  user_id: UserId;
  display_name: string;
  email: string;
  system_admin: boolean;
  disabled: boolean;
  added_at: string;
  last_sign_in_at: string | null;
  roleless: boolean;
}

const MEMBER_COLUMNS = sql`
  u.id::text AS user_id, u.display_name, u.email, u.system_admin,
  u.disabled_at IS NOT NULL AS disabled, to_char(m.added_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS added_at,
  to_char(u.last_sign_in_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS last_sign_in_at,
  NOT EXISTS (SELECT 1 FROM public.role_assignments g
              WHERE g.organization_id = m.organization_id AND g.user_id = m.user_id) AS roleless`;

function memberFromRow(r: MemberRow): Member {
  return Object.freeze({
    userId: r.user_id,
    displayName: r.display_name,
    email: r.email,
    systemAdmin: r.system_admin,
    disabled: r.disabled,
    addedAt: r.added_at,
    lastSignInAt: r.last_sign_in_at,
    roleless: r.roleless,
  });
}

/** The most members `listMembers` returns at once. */
export const MAX_MEMBERS = 2000;

/**
 * The organization's members, by name, at most `MAX_MEMBERS` (`truncated`
 * when there are more). With `visibleTo`, only those holding a role on one
 * of these sites or on every site for the whole catalog (S-042), or no role at all in the
 * organization (a site manager's view, D-074: people who work only on other
 * sites are not shown).
 */
export async function listMembers(
  db: Queryable,
  organizationId: OrganizationId,
  options: { readonly visibleTo?: readonly SiteId[] } = {},
): Promise<{ readonly members: readonly Member[]; readonly truncated: boolean }> {
  if (!isOrganizationId(organizationId)) return { members: [], truncated: false };
  const sites = options.visibleTo?.filter((s) => isSiteId(s)) ?? null;
  const rows = await db.rows<MemberRow>(sql`
    SELECT ${MEMBER_COLUMNS}
    FROM public.organization_members m JOIN public.users u ON u.id = m.user_id
    WHERE m.organization_id = ${organizationId}::uuid
      AND (${sites === null}::boolean
           OR EXISTS (SELECT 1 FROM public.role_assignments g
                      WHERE g.organization_id = m.organization_id AND g.user_id = m.user_id
                        AND (g.site_id = ANY (${sites ?? []}::uuid[])
                             -- A role on every site includes the viewer's (S-042).
                             OR (g.site_id IS NULL AND g.scope_record_id IS NULL
                                 AND cardinality(${sites ?? []}::uuid[]) > 0)))
           OR NOT EXISTS (SELECT 1 FROM public.role_assignments g
                          WHERE g.organization_id = m.organization_id AND g.user_id = m.user_id))
    ORDER BY lower(u.display_name), u.id
    LIMIT ${MAX_MEMBERS + 1}`);
  return Object.freeze({
    members: Object.freeze(rows.slice(0, MAX_MEMBERS).map(memberFromRow)),
    truncated: rows.length > MAX_MEMBERS,
  });
}

/** One member of the organization, or `undefined` (not a member, or no such account). */
export async function readMember(
  db: Queryable,
  organizationId: OrganizationId,
  userId: string,
): Promise<Member | undefined> {
  if (!isOrganizationId(organizationId) || !isUserId(userId)) return undefined;
  const [row] = await db.rows<MemberRow>(sql`
    SELECT ${MEMBER_COLUMNS}
    FROM public.organization_members m JOIN public.users u ON u.id = m.user_id
    WHERE m.organization_id = ${organizationId}::uuid AND m.user_id = ${userId}::uuid`);
  return row === undefined ? undefined : memberFromRow(row);
}

/** A person's role assignment, as the people screens list it. */
export interface MemberGrant {
  readonly id: string;
  readonly role: string;
  readonly siteId: SiteId | null;
  readonly scope: string | null;
  readonly grantedAt: string;
}

/**
 * The person's role assignments in the organization, oldest first. With
 * `siteIds`, only those on these sites (never on every site), and with
 * `exceptRole`, not that role: what a site manager may manage (D-072).
 */
export async function memberGrants(
  db: Queryable,
  organizationId: OrganizationId,
  userId: UserId,
  options: { readonly siteIds?: readonly SiteId[]; readonly exceptRole?: string } = {},
): Promise<readonly MemberGrant[]> {
  if (!isOrganizationId(organizationId) || !isUserId(userId)) return [];
  const sites = options.siteIds?.filter((s) => isSiteId(s)) ?? null;
  const rows = await db.rows<{
    id: string;
    role: string;
    site_id: SiteId | null;
    scope: string | null;
    granted_at: string;
  }>(sql`
    SELECT id::text AS id, role, site_id::text AS site_id, scope_record_id::text AS scope,
           to_char(granted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS granted_at
    FROM public.role_assignments
    WHERE organization_id = ${organizationId}::uuid AND user_id = ${userId}::uuid
      AND (${sites === null}::boolean OR site_id = ANY (${sites ?? []}::uuid[]))
      AND (${options.exceptRole ?? null}::text IS NULL OR role <> ${options.exceptRole ?? null}::text)
    ORDER BY granted_at, id
    LIMIT 1000`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        role: r.role,
        siteId: r.site_id,
        scope: r.scope,
        grantedAt: r.granted_at,
      }),
    ),
  );
}

/**
 * The role assignments of several people at once (one query), with
 * `memberGrants`'s options; every ID asked for is in the map.
 */
export async function membersGrants(
  db: Queryable,
  organizationId: OrganizationId,
  userIds: readonly UserId[],
  options: { readonly siteIds?: readonly SiteId[]; readonly exceptRole?: string } = {},
): Promise<ReadonlyMap<UserId, readonly MemberGrant[]>> {
  const ids = userIds.filter((id) => isUserId(id));
  const out = new Map<UserId, MemberGrant[]>(ids.map((id) => [id, []]));
  if (!isOrganizationId(organizationId) || ids.length === 0) return out;
  const sites = options.siteIds?.filter((s) => isSiteId(s)) ?? null;
  const rows = await db.rows<{
    user_id: UserId;
    id: string;
    role: string;
    site_id: SiteId | null;
    scope: string | null;
    granted_at: string;
  }>(sql`
    SELECT user_id::text AS user_id, id::text AS id, role, site_id::text AS site_id,
           scope_record_id::text AS scope,
           to_char(granted_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS granted_at
    FROM public.role_assignments
    WHERE organization_id = ${organizationId}::uuid AND user_id = ANY (${ids}::uuid[])
      AND (${sites === null}::boolean OR site_id = ANY (${sites ?? []}::uuid[]))
      AND (${options.exceptRole ?? null}::text IS NULL OR role <> ${options.exceptRole ?? null}::text)
    ORDER BY user_id, granted_at, id`);
  for (const r of rows) {
    out.get(r.user_id)?.push(
      Object.freeze({
        id: r.id,
        role: r.role,
        siteId: r.site_id,
        scope: r.scope,
        grantedAt: r.granted_at,
      }),
    );
  }
  return out;
}

/** A person's live session, as an administrator sees it: never a token, hash or address. */
export interface MemberSession {
  readonly sessionId: string;
  readonly organizationId: string | null;
  readonly stage: "second_step" | "full";
  readonly signedInAt: string;
  readonly lastSeenAt: string;
  readonly label: string | null;
}

/** The person's live sessions in every organization, newest use first, at most 200. */
export async function memberSessions(
  db: Queryable,
  userId: UserId,
): Promise<readonly MemberSession[]> {
  if (!isUserId(userId)) return [];
  const rows = await db.rows<{
    id: string;
    organization_id: string | null;
    stage: "second_step" | "full";
    signed_in_at: string;
    last_seen_at: string;
    label: string | null;
  }>(sql`
    SELECT s.id::text AS id, s.organization_id::text AS organization_id, s.stage,
           to_char(s.signed_in_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS signed_in_at, to_char(s.last_seen_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS last_seen_at,
           s.client_label AS label
    FROM public.sessions s
    WHERE s.user_id = ${userId}::uuid AND public.session_live(s)
      AND public.session_access_ok(s.user_id, s.organization_id, s.signed_in_at)
    ORDER BY s.last_seen_at DESC, s.id
    LIMIT 200`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        sessionId: r.id,
        organizationId: r.organization_id,
        stage: r.stage,
        signedInAt: r.signed_in_at,
        lastSeenAt: r.last_seen_at,
        label: r.label,
      }),
    ),
  );
}

/** Two-step sign-in as an administrator sees it, and the wrong-code alerts (D-077). */
export interface MemberSecondStep {
  /** A factor in use (confirmed and not revoked). */
  readonly inUse: boolean;
  /** How (T-104c, D-215): an authenticator app or emailed codes; `null` when not in use. */
  readonly method: "authenticator" | "email" | null;
  readonly enrolledAt: string | null;
  /** Rows of `second_step_alerts` in the last 30 days: someone typed wrong codes. */
  readonly recentAlerts: number;
  readonly lastAlertAt: string | null;
  /**
   * The newest of those (at most `MEMBER_ALERTS_LISTED`), each with what the
   * notice sender made of it (D-085): `emailed` (the person and the system
   * admins were sent the notice), `covered` (an earlier notice in the window
   * covered it, or it was seen too late), `pending` (not yet handled). An
   * email lost in a crash or a long outage still leaves this trace.
   */
  readonly alerts: readonly {
    readonly at: string;
    readonly failures: number;
    readonly notice: "emailed" | "covered" | "pending";
  }[];
}

/** Alerts listed on a person's page at most. */
export const MEMBER_ALERTS_LISTED = 10;

export async function memberSecondStep(db: Queryable, userId: UserId): Promise<MemberSecondStep> {
  const [row] = await db.rows<{
    enrolled_at: string | null;
    kind: string | null;
    alerts: number;
    last_alert: string | null;
  }>(sql`
    SELECT (SELECT to_char(f.confirmed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.second_factors f
            WHERE f.user_id = ${userId}::uuid AND f.state = 'active') AS enrolled_at,
           (SELECT f.kind FROM public.second_factors f
            WHERE f.user_id = ${userId}::uuid AND f.state = 'active') AS kind,
           (SELECT count(*)::int FROM public.second_step_alerts a
            WHERE a.user_id = ${userId}::uuid
              AND a.created_at > clock_timestamp() - interval '30 days') AS alerts,
           (SELECT to_char(max(a.created_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.second_step_alerts a
            WHERE a.user_id = ${userId}::uuid) AS last_alert`);
  const listed = await db.rows<{ at: string; failures: number; outcome: string | null }>(sql`
    SELECT to_char(a.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at,
           a.failures, n.outcome
    FROM public.second_step_alerts a
    LEFT JOIN public.second_step_alert_notices n ON n.alert_id = a.id
    WHERE a.user_id = ${userId}::uuid
      AND a.created_at > clock_timestamp() - interval '30 days'
    ORDER BY a.created_at DESC, a.id DESC
    LIMIT ${MEMBER_ALERTS_LISTED}`);
  return Object.freeze({
    inUse: row?.enrolled_at != null,
    method: row?.enrolled_at == null ? null : row.kind === "email" ? "email" : "authenticator",
    enrolledAt: row?.enrolled_at ?? null,
    recentAlerts: row?.alerts ?? 0,
    lastAlertAt: row?.last_alert ?? null,
    alerts: Object.freeze(
      listed.map((a) =>
        Object.freeze({
          at: a.at,
          failures: a.failures,
          notice:
            a.outcome === "notified"
              ? ("emailed" as const)
              : a.outcome === "folded"
                ? ("covered" as const)
                : ("pending" as const),
        }),
      ),
    ),
  });
}

// ---------------------------------------------------------------------------
// Invitations whose sending failed (T-048 review: logged too)

/** The database's clock now, in the form `invitationMadeSince` takes. */
export async function databaseNow(db: Queryable): Promise<string> {
  const [row] = await db.rows<{ now: string }>(
    sql`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') AS now`,
  );
  return row?.now ?? "1970-01-01T00:00:00.000000";
}

/**
 * The newest invitation `inviter` made for `email` in the organization since
 * `since` (`databaseNow`), whatever became of it: for the change log when
 * `createInvitation` answers without an ID (its message failed or was
 * superseded).
 */
export async function invitationMadeSince(
  db: Queryable,
  organizationId: OrganizationId,
  inviter: UserId,
  email: string,
  since: string,
): Promise<string | undefined> {
  const [row] = await db.rows<{ id: string }>(sql`
    SELECT id::text AS id FROM public.invitations
    WHERE organization_id = ${organizationId}::uuid AND invited_by = ${inviter}::uuid
      AND email = lower(${email}) AND created_at >= (${since}::timestamp AT TIME ZONE 'UTC')
    ORDER BY created_at DESC, id DESC LIMIT 1`);
  return row?.id;
}

/** An invitation not answered yet, and still good (S-3330). */
export interface PendingInvitation {
  readonly invitationId: string;
  readonly email: string;
  /** The role it gives; null when a system manager sent it without one. */
  readonly grant: {
    readonly role: string;
    readonly siteId: string | null;
    readonly scope: string | null;
  } | null;
  readonly invitedBy: string;
  readonly expiresAt: string;
}

/**
 * The invitations nobody has answered yet: all of them, or (`siteIds`) those
 * that give a role below site manager on one of the sites. One by its ID, or
 * for one address, when asked.
 */
export async function pendingInvitations(
  db: Queryable,
  organizationId: OrganizationId,
  options: {
    readonly siteIds?: readonly SiteId[];
    readonly invitationId?: string;
    readonly email?: string;
  } = {},
): Promise<readonly PendingInvitation[]> {
  const sites = options.siteIds ?? null;
  const rows = await db.rows<{
    id: string;
    email: string;
    role: string | null;
    site_id: string | null;
    scope: string | null;
    invited_by: string;
    expires_at: string;
  }>(sql`
    SELECT i.id::text AS id, i.email, r.role, r.site_id::text AS site_id,
      r.scope_record_id::text AS scope, u.display_name AS invited_by,
      to_char(i.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at
    FROM public.invitations i
    JOIN public.users u ON u.id = i.invited_by
    LEFT JOIN public.invitation_roles r
      ON r.organization_id = i.organization_id AND r.invitation_id = i.id
    WHERE i.organization_id = ${organizationId}::uuid
      AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > clock_timestamp()
      AND (${sites === null}::boolean
           OR (r.role <> 'site_manager' AND r.site_id = ANY (${[...(sites ?? [])]}::uuid[])))
      AND (${options.invitationId ?? null}::uuid IS NULL
           OR i.id = ${options.invitationId ?? null}::uuid)
      AND (${options.email ?? null}::text IS NULL OR i.email = ${options.email ?? null})
    ORDER BY i.created_at DESC, i.id
    LIMIT 500`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        invitationId: r.id,
        email: r.email,
        grant:
          r.role === null
            ? null
            : Object.freeze({ role: r.role, siteId: r.site_id, scope: r.scope }),
        invitedBy: r.invited_by,
        expiresAt: r.expires_at,
      }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Disabling

/**
 * Disables or re-enables an account (install-wide, D-068), with its user
 * row locked. Disabling ends every session (0010's trigger moves
 * `sessions_valid_after`); re-enabling revives none. `unchanged` when it
 * was already so; `last_system_admin` when it is the last active system
 * admin (0020's trigger, for every writer).
 */
export async function setAccountDisabled(
  tx: Queryable,
  userId: UserId,
  disabled: boolean,
): Promise<Validated<{ readonly changed: boolean }>> {
  if (!isUserId(userId)) {
    return { ok: false, issues: [issue(["userId"], "unknown_person", "No such person.")] };
  }
  try {
    const rows = await tx.rows(sql`
      UPDATE public.users
      SET disabled_at = CASE WHEN ${disabled}::boolean THEN clock_timestamp() ELSE NULL END
      WHERE id = ${userId}::uuid AND (disabled_at IS NOT NULL) <> ${disabled}::boolean
      RETURNING 1`);
    return { ok: true, value: Object.freeze({ changed: rows.length > 0 }) };
  } catch (error) {
    // T-150b (D-330): another system manager must confirm disabling one.
    if (constraintOf(error) === "users_system_admin_disabled") {
      return {
        ok: false,
        issues: [
          issue(
            ["userId"],
            "second_manager_required",
            "A system manager is disabled only when another system manager confirms it: ask for it, and another confirms with a code.",
          ),
        ],
      };
    }
    if (constraintOf(error) === "users_last_system_admin") {
      return {
        ok: false,
        issues: [
          issue(
            ["userId"],
            "last_system_manager",
            "This is the last active system manager, so the account stays enabled.",
          ),
        ],
      };
    }
    throw error;
  }
}

function constraintOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const d = Object.getOwnPropertyDescriptor(error, "constraint");
  return d !== undefined && typeof d.value === "string" ? d.value : undefined;
}

// ---------------------------------------------------------------------------
// The change log

export const PEOPLE_EVENT_KINDS = Object.freeze([
  "invited",
  "account_disabled",
  "account_enabled",
  "role_granted",
  "role_revoked",
  "second_factor_reset",
  "password_reset_sent",
  "sessions_ended",
  // T-150a (D-301): someone was made a system manager.
  "system_manager_made",
  // T-150b (D-330): a removal asked for, cancelled, or a demotion confirmed
  // (a confirmed disabling is logged as account_disabled).
  "system_manager_removal_asked",
  "system_manager_removal_cancelled",
  "system_manager_demoted",
  // S-290 (D-388): a request to make a system manager asked for or cancelled.
  "system_manager_grant_asked",
  "system_manager_grant_cancelled",
  // S-444 (D-742): their account at a sign-in provider was untied.
  "provider_account_untied",
  // S-3330 (D-1504): a pending invitation was withdrawn.
  "invitation_withdrawn",
] as const);

export type PeopleEventKind = (typeof PEOPLE_EVENT_KINDS)[number];

export interface NewPeopleEvent {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly actorId: UserId;
  readonly kind: PeopleEventKind;
  readonly subjectId?: UserId | null;
  readonly role?: string | null;
  readonly siteId?: SiteId | null;
  readonly scope?: string | null;
  readonly invitationId?: string | null;
}

/** Appends one row to the change log, stamped now by the database. */
export async function insertPeopleEvent(tx: Queryable, event: NewPeopleEvent): Promise<void> {
  if (
    !isRecordId(event.id) ||
    !isOrganizationId(event.organizationId) ||
    !isUserId(event.actorId) ||
    !PEOPLE_EVENT_KINDS.includes(event.kind) ||
    (event.role != null && !isBuiltInRole(event.role) && !isCustomRoleKey(event.role))
  ) {
    throw new TypeError("insertPeopleEvent: a malformed event.");
  }
  await tx.execute(sql`
    INSERT INTO public.people_events
      (organization_id, id, actor_id, subject_id, kind, role, site_id, scope_record_id,
       invitation_id)
    VALUES (${event.organizationId}::uuid, ${event.id}::uuid, ${event.actorId}::uuid,
            ${event.subjectId ?? null}::uuid, ${event.kind}, ${event.role ?? null}::text,
            ${event.siteId ?? null}::uuid, ${event.scope ?? null}::uuid,
            ${event.invitationId ?? null}::uuid)`);
}

// ---------------------------------------------------------------------------
// The audit trail

/** What the trail is filtered by; every field optional. */
export interface AuditFilter {
  /** Only changes made by this person (user ID). */
  readonly actorId?: UserId;
  /** Only this record's versions (people events have no record). */
  readonly recordId?: string;
  /** Inclusive lower and exclusive upper bounds, ISO times. */
  readonly from?: string;
  readonly to?: string;
  /** The previous page's `next`. */
  readonly after?: string;
  /** 1 to `MAX_AUDIT_PAGE`. */
  readonly limit?: number;
}

/** Which rows the viewer may see (the service decides; D-084). */
export interface AuditScope {
  /** Record versions: every record, records whose current home site is one of these, or none. */
  readonly records: "all" | readonly SiteId[];
  /** People events: all of the organization's, role changes on these sites (no site manager grants), or none. */
  readonly people: "all" | readonly SiteId[];
  /** Changes to the server itself (installs, rollbacks: T-060a): system managers only. */
  readonly system?: boolean;
  /**
   * Accession saves (S-064, D-117): only for those who may read donor
   * matters on every site (`donors.view`, D-036); the service decides.
   */
  readonly accessions?: boolean;
  /**
   * Virus scan events (S-072, D-124): infected verdicts, rescans and
   * releases of false positives with their reasons. System managers only
   * (the service decides), like the virus scanning settings.
   */
  readonly scans?: boolean;
  /**
   * The receiving side of shares (S-070): the steps of shares offered to
   * these sites (every site of the organization for "all"), as D-094 shows
   * them to the site's manager; never a deleted or moved record's share
   * (0043), never a title. The service gives the sites the viewer manages.
   */
  readonly receivedShares?: "all" | readonly SiteId[];
}

export const MAX_AUDIT_PAGE = 100;
export const DEFAULT_AUDIT_PAGE = 50;

/** One line of the audit trail. */
export type AuditEntry =
  | {
      readonly type: "record";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly recordId: string;
      readonly version: number;
      readonly action: string;
      readonly title: string | null;
      readonly kind: string | null;
      readonly changedFields: readonly string[];
      readonly reason: string | null;
      /** The record has been deleted (its history stays, D-067). */
      readonly deleted: boolean;
    }
  | {
      readonly type: "people";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: PeopleEventKind;
      readonly subjectId: string | null;
      readonly subjectName: string | null;
      readonly role: string | null;
      readonly siteId: string | null;
      readonly scope: string | null;
      /** For invitations, the address invited. */
      readonly invitedEmail: string | null;
    }
  | {
      readonly type: "system";
      readonly at: string;
      /**
       * `user:<id>`, `command_line` for a command on the server, or `timer`
       * for the daily purge (S-052).
       */
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: SystemEventKind;
      /** The version after an update; "" for a purge (S-052). */
      readonly version: string;
      readonly fromVersion: string | null;
      /** A purge's contents and bytes (S-052); null for an update. */
      readonly files: number | null;
      readonly bytes: number | null;
      /**
       * `second_factors_key_lost` (S-034g): how many two-step set-ups the
       * reset revoked; null for every other kind.
       */
      readonly factors: number | null;
    }
  | {
      /**
       * A definition the records lean on was made or changed (S-064, D-117):
       * an identifier type, a term, a site, the storage levels or a
       * location, a Dublin Core mapping or (system managers only) the
       * System settings.
       */
      readonly type: "definition";
      readonly at: string;
      /** `user:<id>`, or `command_line` for set-up or a command on the server. */
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly subject: DefinitionSubject;
      /** The type's key, the term's, site's or location's ID, the mapping's template; null for the levels and settings. */
      readonly key: string | null;
      /** `deleted` for an installed pack only (S-519). */
      readonly action: "created" | "changed" | "deleted";
      /** Its name or label after the change (before it, when deleted), where it has one. */
      readonly name: string | null;
      /** The stored properties that changed (empty when created). */
      readonly changes: readonly string[];
    }
  | {
      /** A file attached to a record or removed from it (M-002). */
      readonly type: "file";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "attached" | "removed";
      readonly recordId: string;
      /** The record's title now; null once it has been deleted. */
      readonly title: string | null;
      readonly fileId: string;
      readonly bytes: number;
    }
  | {
      /**
       * A recording's caption, subtitle, description or chapter track added,
       * replaced or removed, or removed with its file (S-361, D-363), or a
       * change held for approval asked for or decided (S-523), from the
       * tracks' own log (0404); scoped like file events.
       */
      readonly type: "track";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: TrackStep;
      readonly recordId: string;
      /** The record's title now; null once it has been deleted. */
      readonly title: string | null;
      readonly fileId: string;
      readonly trackId: string;
      readonly trackKind: string;
      /** `""` for chapters in no particular language. */
      readonly language: string;
      readonly label: string;
    }
  | {
      /**
       * A picture for the sign-in screens chosen, its credit line changed or
       * taken away (S-420, D-409; 0437's log, append-only); system managers
       * only (scope.system), as they alone choose them.
       */
      readonly type: "sign_in_picture";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "chosen" | "credit_changed" | "removed";
      readonly recordId: string;
      /** The asset's title now; null once it has been deleted. */
      readonly title: string | null;
    }
  | {
      /** The text of every file not read yet asked for (S-619), of a site or of all of them. */
      readonly type: "page_text_all";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      /** The site's name now; null for every site (`all`), or one that is gone. */
      readonly site: string | null;
      readonly all: boolean;
      readonly files: number;
      /** Whether files whose reading had stopped were asked for too. */
      readonly stopped: boolean;
    }
  | {
      /**
       * A page's text added, changed, published, taken off the public side,
       * removed or removed with its file (S-394, D-440), from the page
       * texts' own log (0456); scoped like file events. Never the text.
       */
      readonly type: "page_text";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind:
        "added" | "replaced" | "published" | "unpublished" | "removed" | "removed_with_file";
      readonly recordId: string;
      /** The record's title now; null once it has been deleted. */
      readonly title: string | null;
      readonly fileId: string;
      readonly page: number;
      /** Read by a machine, or written or checked by a person. */
      readonly source: "machine" | "person";
      readonly public: boolean;
      /** How many characters the page's text has. */
      readonly length: number;
    }
  | {
      /**
       * A digital asset's files hidden from the public or shown again
       * (T-132b, D-391; 0425's log), scoped like file events.
       */
      readonly type: "hidden_asset";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly hidden: boolean;
      readonly recordId: string;
      /** The asset's title now; null once it has been deleted. */
      readonly title: string | null;
    }
  | {
      /**
       * A picture's adjustments set or reset (S-437b5, D-430; 0546's log),
       * scoped like file events.
       */
      readonly type: "image_adjustment";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      /** Reset to the original (no recipe). */
      readonly reset: boolean;
      readonly recordId: string;
      /** The asset's title now; null once it has been deleted. */
      readonly title: string | null;
      readonly fileId: string;
      /** The recipe set; null for a reset or one that no longer reads. */
      readonly adjust: ImageAdjustment | null;
    }
  | {
      /**
       * A held change of a published asset's file (S-082, D-181; in the
       * trail since S-112, D-200): asked for (`asked`), then approved,
       * rejected, withdrawn by whoever asked, or `closed` by the database
       * when the asset was deleted (actor `automatic`). Scoped like file
       * events.
       */
      readonly type: "file_hold";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly holdId: string;
      readonly kind: FileHoldStep;
      /** `attach`: a file added, held until approved; `remove`: its removal, held. */
      readonly change: "attach" | "remove";
      readonly recordId: string;
      /** The record's title now; null once it has been deleted. */
      readonly title: string | null;
      readonly deleted: boolean;
      readonly fileId: string;
      /** The file's name while it is still on its record; null once it is gone. */
      readonly fileName: string | null;
      /** Why a closed hold closed (`record_deleted`); null otherwise. */
      readonly reason: string | null;
    }
  | {
      /**
       * Someone reset their own two-step sign-in with the "Lost your code?"
       * link emailed to them (S-422, D-414), read from the link's own row
       * (never deleted, 0567); system managers only (scope.system), for
       * people of this organization and system managers. Never the token.
       */
      readonly type: "two_step_reset";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "lost_code_link";
    }
  | {
      /**
       * A read-only API key made or revoked (S-356; T-162b1, D-350), read
       * from the key's own row (never deleted); system managers only
       * (scope.system). Never the secret: the key's name and its last four
       * characters, as the keys list shows them.
       */
      readonly type: "api_key";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "made" | "revoked";
      readonly name: string | null;
      readonly hint: string | null;
    }
  | {
      /**
       * A sync key made or revoked (S-360; T-162c2a, D-361), read from the
       * key's own row (never deleted); system managers only, as API keys.
       * Never the secret or its hash: the key's name and last four characters.
       */
      readonly type: "sync_key";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "made" | "revoked";
      readonly name: string | null;
      readonly hint: string | null;
    }
  | {
      /** A record moved to a storage location (T-018d). */
      readonly type: "move";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly recordId: string;
      readonly title: string | null;
      readonly locationId: string;
      readonly locationName: string | null;
    }
  | {
      /** An accession saved (T-018c); only with `donors.view` on every site (scope.accessions). */
      readonly type: "accession";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly accessionId: string;
      readonly version: number;
      readonly number: string | null;
    }
  | {
      /**
       * A deed scan attached to an accession or removed from it (S-095b1);
       * like accession saves, only with `donors.view` on every site
       * (scope.accessions), and by the accession's number only: never the
       * file's name or the donor.
       */
      readonly type: "deed_scan";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "attached" | "removed";
      readonly accessionId: string;
      /** The accession's number now; null once the accession is gone. */
      readonly number: string | null;
      readonly fileId: string;
      readonly bytes: number;
    }
  | {
      /**
       * A deed of gift's status or signing day changed (T-066c's log,
       * S-095b2); like accession saves, only with `donors.view` on every
       * site (scope.accessions), and by the accession's number only. A new
       * accession whose deed is simply missing is no line: its save is one.
       */
      readonly type: "deed";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly accessionId: string;
      /** The accession's version this change was saved as. */
      readonly version: number;
      /** The accession's number now. */
      readonly number: string | null;
      /** The status before; null on the accession's first save. */
      readonly from: DeedStatus | null;
      readonly to: DeedStatus;
      /** The signing day the accession gave then (`YYYY-MM-DD`), if any. */
      readonly signedOn: string | null;
    }
  | {
      /**
       * A step in a share's life (T-041c): offered, accepted or declined,
       * then withdrawn or removed (by a person) or ended because the
       * record was deleted or moved (`automatic`). In the home
       * organization's trail only, for those who see the record.
       */
      readonly type: "share";
      readonly at: string;
      /**
       * `user:<id>`; `automatic` for an ending the database made;
       * `other_organization` for someone of the other organization;
       * `other_site` for someone of the home site, to a viewer who sees
       * only the receiving site of a share inside one organization (S-070).
       */
      readonly actor: string;
      readonly actorName: string | null;
      readonly shareId: string;
      readonly kind: ShareStep;
      readonly recordId: string;
      /** The record's title, for those who see the record; null otherwise or once deleted. */
      readonly title: string | null;
      readonly deleted: boolean;
      readonly targetSiteId: string | null;
    }
  | {
      /**
       * A virus scan event (S-072, D-124): a content found infected and
       * quarantined, every file asked to be scanned again, or a quarantined
       * content released as a false positive (with the reason). Clean and
       * failed results are routine and only counted (System settings).
       */
      readonly type: "scan";
      readonly at: string;
      /** `user:<id>`, or `system:virus-scan` for the scanner's verdicts. */
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: ScanEventKind;
      /** The content (null for a rescan of every file). */
      readonly sha256: string | null;
      /** What the scanner found (infected) or what was released. */
      readonly signature: string | null;
      /** Why a release was made. */
      readonly reason: string | null;
      /** How many contents a rescan queued. */
      readonly queued: number | null;
      /** The first stored file holding the content now, if any: its name and record. */
      readonly fileName: string | null;
      readonly recordId: string | null;
      readonly title: string | null;
      /** How many stored files hold the content now. */
      readonly files: number;
      /** How many deed scans (accession files) and site logos hold it now (never named). */
      readonly deedFiles: number;
      readonly siteLogos: number;
    }
  | {
      /**
       * A site's password set, changed or removed, a wrong one typed, or a
       * site unlocked with it (T-019d3, D-128): for whole-organization
       * viewers (system managers) only. Never the password.
       */
      readonly type: "site_password";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "password_set" | "password_removed" | "unlock_failed" | "unlocked";
      readonly siteId: string;
      /** The site's password version it happened under. */
      readonly version: number;
    }
  | {
      /**
       * A site's public access set (T-080f4, D-152): open, password or
       * restricted. For whole-organization viewers only.
       */
      readonly type: "site_public_access";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly access: "open" | "password" | "restricted";
      readonly siteId: string;
      readonly version: number;
    }
  | {
      /**
       * A site's visitor groups and cultural protocols made, changed and
       * removed (for whole-organization viewers only), and records put
       * under a protocol or taken off one (scoped as record events are)
       * (T-172f, D-502; 0553's log). The name is the group's or
       * protocol's at the time.
       */
      readonly type: "cultural_protocol";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly action:
        | "group_made"
        | "group_changed"
        | "group_removed"
        | "protocol_made"
        | "protocol_changed"
        | "protocol_removed"
        | "record_set"
        | "record_cleared"
        // Visitors' sign-in and a group's members (T-172c, 0660's log).
        | "sign_in_on"
        | "sign_in_off"
        | "member_added"
        | "member_removed"
        | "steward_made"
        | "steward_ended"
        // Visitors' sign-in with Google or Microsoft (S-655, 0811's log).
        | "provider_saved"
        | "provider_removed"
        | "provider_on"
        | "provider_off";
      readonly name: string;
      readonly siteId: string | null;
      /** The record put under it or taken off, with its title now (null once deleted). */
      readonly recordId: string | null;
      readonly title: string | null;
    }
  | {
      /**
       * A record's TK and BC Labels set (S-509, T-173a; 0572's log): how
       * many it carries after the change (0 when every one was taken off)
       * and the record's title now (null once deleted). Scoped as record
       * events are.
       */
      readonly type: "record_labels";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly recordId: string;
      readonly title: string | null;
      readonly count: number;
    }
  | {
      /**
       * A community record beside a record, or an invitation to write one,
       * made, changed, reviewed or removed (T-174, D-661; 0665's log),
       * with who it is credited to and the record's title now (null once
       * deleted). Never its words. Scoped as record events are.
       */
      readonly type: "community_record";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly action:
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
      readonly credit: string;
      readonly recordId: string;
      readonly title: string | null;
    }
  | {
      /**
       * Someone's profile for the people they work with changed (S-3170;
       * 1500's log): its words, its photo, or the name of the account.
       */
      readonly type: "staff_profile";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly action: "changed" | "renamed" | "photo" | "photo_removed";
      /** Their name now, and before a change of it ("" otherwise). */
      readonly name: string;
      readonly formerName: string;
    }
  | {
      /**
       * A site's public people changed (T-201, D-730; 0824's log): someone
       * marked, changed, shown, hidden or unmarked, by the name their
       * profile had then, or the site's groups or order changed.
       */
      readonly type: "personnel";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly action:
        "marked" | "changed" | "listed" | "unlisted" | "unmarked" | "groups" | "order";
      readonly name: string;
      readonly siteId: string;
    }
  | {
      /**
       * A site's rights choices changed: which rights statements and
       * licenses its editors are offered (T-112, D-223). For
       * whole-organization viewers only.
       */
      readonly type: "site_rights_choices";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      /** How many of the accepted rights the site now hides. */
      readonly hiddenCount: number;
      readonly siteId: string;
      readonly version: number;
    }
  | {
      /**
       * "Powered by Oculus" turned on or off in a site's footer (T-108,
       * D-218). For whole-organization viewers only.
       */
      readonly type: "site_footer_credit";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly shown: boolean;
      readonly siteId: string;
      readonly version: number;
    }
  | {
      /**
       * A site's languages changed (T-139a4b, D-611): those it offers and
       * its default. For whole-organization viewers only.
       */
      readonly type: "site_languages";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly offered: readonly string[];
      readonly default: string;
      readonly siteId: string;
      readonly version: number;
    }
  | {
      /**
       * A site's Advanced design turned on or off by a system manager
       * (T-131f, D-247). For whole-organization viewers only.
       */
      readonly type: "site_advanced_design";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly enabled: boolean;
      readonly siteId: string;
      readonly version: number;
    }
  | {
      /**
       * One of the organization's own roles made, changed or deleted
       * (T-041a's change log, D-121; in the trail since T-041g2). For
       * system managers only, who alone manage custom roles.
       */
      readonly type: "custom_role";
      readonly at: string;
      readonly actor: string;
      readonly actorName: string | null;
      readonly eventId: string;
      readonly kind: "role_created" | "role_changed" | "role_deleted";
      readonly roleKey: string;
      /** The role's label after the change (its last, for a deletion). */
      readonly label: string;
      /** Its permissions after the change (its last, for a deletion). */
      readonly permissions: readonly string[];
      /** How many grants named it then. */
      readonly grants: number;
      /** For a deletion: the role its holders were moved to, if it had any. */
      readonly movedTo: string | null;
    };

/** The scan events the audit trail shows (S-072). */
export const SCAN_EVENT_KINDS = Object.freeze(["infected", "rescan", "released"] as const);
export type ScanEventKind = (typeof SCAN_EVENT_KINDS)[number];

export const DEFINITION_SUBJECTS = Object.freeze([
  "identifier_type",
  "term",
  "site",
  "storage_levels",
  "storage_location",
  "dublin_core_mapping",
  "system_settings",
  // S-073: an install's themes, and a site's theme settings.
  "theme",
  "site_theme",
  // T-133a: container profiles (0306).
  "container_profile",
  // T-155b1: relationship types (0331).
  "relationship_type",
  // T-123b: installed packs (0563).
  "pack",
] as const);
export type DefinitionSubject = (typeof DEFINITION_SUBJECTS)[number];

/** What the tracks' log says happened (0404), and what was asked and decided of a held change (S-523, 0817). */
export const TRACK_STEPS = Object.freeze([
  "added",
  "replaced",
  "removed",
  "removed_with_file",
  "asked_add",
  "asked_replace",
  "asked_remove",
  "approved",
  "rejected",
  "withdrawn",
  "closed",
] as const);
export type TrackStep = (typeof TRACK_STEPS)[number];

/** The steps of a held file change the audit trail shows (S-112). */
export const FILE_HOLD_STEPS = Object.freeze([
  "asked",
  "approved",
  "rejected",
  "withdrawn",
  "closed",
] as const);
export type FileHoldStep = (typeof FILE_HOLD_STEPS)[number];

export type ShareStep =
  "offered" | "accepted" | "declined" | "withdrawn" | "removed" | "deleted" | "moved";

/**
 * The top-level properties (and one level into a stored `definition`,
 * `mapping` or `settings` document) whose values differ, sorted.
 */
export function changedProperties(before: unknown, after: unknown): readonly string[] {
  const plain = (v: unknown): Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const a = plain(before);
  const b = plain(after);
  const out = new Set<string>();
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (key === "version") continue;
    const x = a[key];
    const y = b[key];
    if (JSON.stringify(x) === JSON.stringify(y)) continue;
    const nested = key === "definition" || key === "mapping" || key === "settings";
    const xs = plain(x);
    const ys = plain(y);
    if (nested && (Object.keys(xs).length > 0 || Object.keys(ys).length > 0)) {
      for (const inner of new Set([...Object.keys(xs), ...Object.keys(ys)])) {
        if (JSON.stringify(xs[inner]) !== JSON.stringify(ys[inner])) out.add(inner);
      }
    } else {
      out.add(key);
    }
  }
  return Object.freeze([...out].sort());
}

export interface AuditPage {
  readonly entries: readonly AuditEntry[];
  readonly next: string | null;
}

/**
 * `<time to the microsecond>_<r|e|s|d|f|m|v|a|h|p|c|k|g|o|y><key>`, as `next` gives it (`c`: a deed
 * scan, S-095b1; `k`: a custom role's change, T-041g2; `g`: a deed change, S-095b2, and a site's
 * public access, T-080f4; `o`: a held file change proposed or decided, S-112; `y`: an API key
 * made or revoked, S-356; `z`: a sync key made or revoked, S-360; `w`: a site's footer credit
 * shown or hidden; `u`: an asset hidden from the public or shown again, T-132b; `t`: a recording's track change, its log's number in 20 digits, S-361;
 * `z` and `w` accepted since S-367; `rc`: a site's rights choices, accepted since T-132b;
 * `l`: a two-step sign-in reset by emailed link, S-422; `q`: a sign-in picture's change, S-420;
 * `sl`: a site's languages changed, T-139a4b; `xa`: every unread file's text
 * asked for, accepted since S-1950).
 */
const AUDIT_CURSOR =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6})_((?:[ra][0-9a-f-]{36}:\d{10})|(?:[esdfmvpckguilq][0-9a-f-]{36})|(?:h[0-9a-f-]{36}:[ode])|(?:o[0-9a-f-]{36}:[ad])|(?:[yz][0-9a-f-]{36}:[mr])|(?:(?:w|sl|rc|ad|cp|cr|lb|pn|sp|vg|vp)[0-9a-f-]{36})|(?:(?:t|xa?)\d{20}))$/;

function deedStatus(value: unknown): DeedStatus | null {
  return (DEED_STATUSES as readonly unknown[]).includes(value) ? (value as DeedStatus) : null;
}

export function isAuditCursor(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 80) return false;
  const match = AUDIT_CURSOR.exec(value);
  return match?.[1] !== undefined && isRealTime(match[1]);
}

/**
 * Whether `YYYY-MM-DDTHH:MM:SS.ffffff` names a real moment from year 1 to
 * 9999 (no 13th month, 30 February or hour 99): it reads back the same
 * after a round trip through `Date` (to the millisecond; the microseconds
 * are digits by the pattern).
 */
function isRealTime(text: string): boolean {
  const year = Number(text.slice(0, 4));
  if (!Number.isInteger(year) || year < 1) return false;
  const time = new Date(`${text.slice(0, 23)}Z`);
  return !Number.isNaN(time.getTime()) && time.toISOString().slice(0, 23) === text.slice(0, 23);
}

const CULTURAL_PROTOCOL_ACTIONS = [
  "group_made",
  "group_changed",
  "group_removed",
  "protocol_made",
  "protocol_changed",
  "protocol_removed",
  "record_set",
  "record_cleared",
  "sign_in_on",
  "sign_in_off",
  "member_added",
  "member_removed",
  "steward_made",
  "steward_ended",
  "provider_saved",
  "provider_removed",
  "provider_on",
  "provider_off",
] as const;

const STAFF_PROFILE_EVENTS = ["changed", "renamed", "photo", "photo_removed"] as const;
const PERSONNEL_EVENTS = [
  "marked",
  "changed",
  "listed",
  "unlisted",
  "unmarked",
  "groups",
  "order",
] as const;

const COMMUNITY_RECORD_EVENTS = [
  "made",
  "received",
  "changed",
  "submitted",
  "published",
  "returned",
  "withdrawn",
  "protocol_set",
  "protocol_cleared",
  "removed",
  "restored",
  "invited",
  "invitation_withdrawn",
] as const;

interface AuditRow {
  type:
    | "track"
    | "page_text"
    | "page_text_all"
    | "api_key"
    | "sync_key"
    | "two_step_reset"
    | "sign_in_picture"
    | "record"
    | "people"
    | "system"
    | "definition"
    | "file"
    | "file_hold"
    | "hidden_asset"
    | "image_adjustment"
    | "move"
    | "accession"
    | "deed_scan"
    | "deed"
    | "share"
    | "scan"
    | "site_password"
    | "site_public_access"
    | "site_footer_credit"
    | "site_languages"
    | "site_advanced_design"
    | "site_rights_choices"
    | "cultural_protocol"
    | "record_labels"
    | "community_record"
    | "personnel"
    | "staff_profile"
    | "custom_role";
  at: string;
  position: string;
  actor: string;
  actor_name: string | null;
  record_id: string | null;
  version: number | null;
  action: string | null;
  title: string | null;
  record_kind: string | null;
  changed_fields: string[] | null;
  reason: string | null;
  deleted: boolean | null;
  event_id: string | null;
  kind: string | null;
  subject_id: string | null;
  subject_name: string | null;
  role: string | null;
  site_id: string | null;
  scope: string | null;
  invited_email: string | null;
  version_to: string | null;
  version_from: string | null;
  file_count: number | null;
  byte_count: number | null;
  detail: Record<string, unknown> | null;
}

const text = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** The S-064 kinds of line (D-117); `undefined` for the older three. */
function auditEntryOf(
  r: AuditRow,
  /** Core's recipe reader, loaded only for a page with an adjustment (never at start-up). */
  adjustments: typeof ImageAdjustments | undefined,
): AuditEntry | undefined {
  const detail = r.detail ?? {};
  const base = { at: r.at, actor: r.actor, actorName: r.actor_name };
  switch (r.type) {
    case "track":
      return Object.freeze({
        type: "track" as const,
        ...base,
        eventId: r.event_id ?? "",
        kind: TRACK_STEPS.find((k) => k === r.kind) ?? ("replaced" as const),
        recordId: r.record_id ?? "",
        title: r.title,
        fileId: text(detail.fileId) ?? "",
        trackId: text(detail.trackId) ?? "",
        trackKind: text(detail.trackKind) ?? "",
        language: text(detail.language) ?? "",
        label: text(detail.label) ?? "",
      });
    case "page_text_all":
      return Object.freeze({
        type: "page_text_all" as const,
        ...base,
        eventId: r.event_id ?? "",
        site: r.title,
        all: r.site_id === null,
        files: Number(detail.files ?? 0),
        stopped: detail.stopped === true,
      });
    case "page_text":
      return Object.freeze({
        type: "page_text" as const,
        ...base,
        eventId: r.event_id ?? "",
        kind:
          (
            [
              "added",
              "replaced",
              "published",
              "unpublished",
              "removed",
              "removed_with_file",
            ] as const
          ).find((k) => k === r.kind) ?? ("replaced" as const),
        recordId: r.record_id ?? "",
        title: r.title,
        fileId: text(detail.fileId) ?? "",
        page: typeof detail.page === "number" ? detail.page : 0,
        source: detail.source === "person" ? ("person" as const) : ("machine" as const),
        public: detail.public === true,
        length: typeof detail.length === "number" ? detail.length : 0,
      });
    case "sync_key":
      return Object.freeze({
        type: "sync_key" as const,
        ...base,
        eventId: r.event_id ?? "",
        kind: r.kind === "revoked" ? ("revoked" as const) : ("made" as const),
        name: text(detail.name),
        hint: text(detail.hint),
      });
    case "two_step_reset":
      return Object.freeze({
        type: "two_step_reset" as const,
        ...base,
        eventId: r.event_id ?? "",
        kind: "lost_code_link" as const,
      });
    case "api_key":
      return Object.freeze({
        type: "api_key" as const,
        ...base,
        eventId: r.event_id ?? "",
        kind: r.kind === "revoked" ? ("revoked" as const) : ("made" as const),
        name: text(detail.name),
        hint: text(detail.hint),
      });
    case "cultural_protocol":
      return Object.freeze({
        type: "cultural_protocol" as const,
        ...base,
        eventId: r.event_id ?? "",
        action: (CULTURAL_PROTOCOL_ACTIONS as readonly string[]).includes(r.kind ?? "")
          ? (r.kind as (typeof CULTURAL_PROTOCOL_ACTIONS)[number])
          : "protocol_changed",
        name: r.title ?? "",
        siteId: r.site_id,
        recordId: r.record_id,
        title: r.role,
      });
    case "record_labels":
      return Object.freeze({
        type: "record_labels" as const,
        ...base,
        eventId: r.event_id ?? "",
        recordId: r.record_id ?? "",
        title: r.role,
        count: Math.max(0, Math.min(20, Number(r.kind ?? "0") || 0)),
      });
    case "community_record":
      return Object.freeze({
        type: "community_record" as const,
        ...base,
        eventId: r.event_id ?? "",
        action: (COMMUNITY_RECORD_EVENTS as readonly string[]).includes(r.kind ?? "")
          ? (r.kind as (typeof COMMUNITY_RECORD_EVENTS)[number])
          : "changed",
        credit: r.title ?? "",
        recordId: r.record_id ?? "",
        title: r.role,
      });
    case "staff_profile":
      return Object.freeze({
        type: "staff_profile" as const,
        ...base,
        eventId: r.event_id ?? "",
        action: STAFF_PROFILE_EVENTS.find((e) => e === r.kind) ?? "changed",
        name: r.title ?? "",
        formerName: r.role ?? "",
      });
    case "personnel":
      return Object.freeze({
        type: "personnel" as const,
        ...base,
        eventId: r.event_id ?? "",
        action: PERSONNEL_EVENTS.find((e) => e === r.kind) ?? "changed",
        name: r.title ?? "",
        siteId: r.site_id ?? "",
      });
    case "site_rights_choices":
      return Object.freeze({
        type: "site_rights_choices" as const,
        ...base,
        eventId: r.event_id ?? "",
        hiddenCount: Number(r.kind ?? "0"),
        siteId: r.site_id ?? "",
        version: r.version ?? 0,
      });
    case "site_footer_credit":
      return Object.freeze({
        type: "site_footer_credit" as const,
        ...base,
        eventId: r.event_id ?? "",
        shown: r.kind === "shown",
        siteId: r.site_id ?? "",
        version: r.version ?? 0,
      });
    case "site_languages":
      return Object.freeze({
        type: "site_languages" as const,
        ...base,
        eventId: r.event_id ?? "",
        offered: Object.freeze([...(r.changed_fields ?? [])]),
        default: r.kind ?? "",
        siteId: r.site_id ?? "",
        version: r.version ?? 0,
      });
    case "site_advanced_design":
      return Object.freeze({
        type: "site_advanced_design" as const,
        ...base,
        eventId: r.event_id ?? "",
        enabled: r.kind === "enabled",
        siteId: r.site_id ?? "",
        version: r.version ?? 0,
      });
    case "site_public_access":
      return Object.freeze({
        type: "site_public_access" as const,
        ...base,
        eventId: r.event_id ?? "",
        access: r.kind === "open" || r.kind === "password" ? r.kind : "restricted",
        siteId: r.site_id ?? "",
        version: r.version ?? 0,
      });
    case "site_password":
      return Object.freeze({
        type: "site_password" as const,
        ...base,
        eventId: r.event_id ?? "",
        kind: (r.kind ?? "unlock_failed") as Extract<AuditEntry, { type: "site_password" }>["kind"],
        siteId: r.site_id ?? "",
        version: r.version ?? 0,
      });
    case "custom_role":
      return Object.freeze({
        type: "custom_role" as const,
        ...base,
        eventId: r.event_id ?? "",
        kind:
          r.kind === "role_created" || r.kind === "role_deleted"
            ? r.kind
            : ("role_changed" as const),
        roleKey: r.role ?? "",
        label: r.title ?? "",
        permissions: Object.freeze([...(r.changed_fields ?? [])]),
        grants: r.file_count ?? 0,
        movedTo: r.version_to,
      });
    case "definition":
      return Object.freeze({
        type: "definition" as const,
        ...base,
        eventId: r.event_id ?? "",
        subject: (r.kind ?? "term") as DefinitionSubject,
        key: text(detail.key),
        action: r.action === "created" || r.action === "deleted" ? r.action : ("changed" as const),
        name: r.title,
        changes:
          r.action === "created" || r.action === "deleted"
            ? Object.freeze([] as string[])
            : changedProperties(detail.before, detail.after),
      });
    case "file":
      return Object.freeze({
        type: "file" as const,
        ...base,
        eventId: r.event_id ?? "",
        kind: r.kind === "removed" ? ("removed" as const) : ("attached" as const),
        recordId: r.record_id ?? "",
        title: r.title,
        fileId: text(detail.fileId) ?? "",
        bytes: r.byte_count ?? 0,
      });
    case "file_hold":
      return Object.freeze({
        type: "file_hold" as const,
        ...base,
        holdId: r.event_id ?? "",
        kind: (FILE_HOLD_STEPS as readonly string[]).includes(r.kind ?? "")
          ? (r.kind as FileHoldStep)
          : "asked",
        change: r.action === "remove" ? ("remove" as const) : ("attach" as const),
        recordId: r.record_id ?? "",
        title: r.title,
        deleted: r.deleted === true,
        fileId: text(detail.fileId) ?? "",
        fileName: text(detail.fileName),
        reason: r.reason,
      });
    case "sign_in_picture":
      return Object.freeze({
        type: "sign_in_picture" as const,
        ...base,
        eventId: r.event_id ?? "",
        kind:
          (["chosen", "credit_changed", "removed"] as const).find((k) => k === r.kind) ??
          ("chosen" as const),
        recordId: r.record_id ?? "",
        title: r.title,
      });
    case "hidden_asset":
      return Object.freeze({
        type: "hidden_asset" as const,
        ...base,
        eventId: r.event_id ?? "",
        hidden: r.kind === "hidden",
        recordId: r.record_id ?? "",
        title: r.title,
      });
    case "image_adjustment": {
      // The recipe as stored, checked again: one that no longer reads (a
      // newer Oculus's) is shown as a change without its details.
      const parsed =
        detail.recipe === null || detail.recipe === undefined || adjustments === undefined
          ? undefined
          : adjustments.parseImageAdjustment(detail.recipe);
      return Object.freeze({
        type: "image_adjustment" as const,
        ...base,
        eventId: r.event_id ?? "",
        reset: r.kind === "reset",
        recordId: r.record_id ?? "",
        title: r.title,
        fileId: text(detail.fileId) ?? "",
        adjust: parsed?.ok === true ? parsed.value : null,
      });
    }
    case "move":
      return Object.freeze({
        type: "move" as const,
        ...base,
        eventId: r.event_id ?? "",
        recordId: r.record_id ?? "",
        title: r.title,
        locationId: text(detail.locationId) ?? "",
        locationName: text(detail.locationName),
      });
    case "accession":
      return Object.freeze({
        type: "accession" as const,
        ...base,
        accessionId: r.event_id ?? "",
        version: r.version ?? 0,
        number: text(detail.number),
      });
    case "deed_scan":
      return Object.freeze({
        type: "deed_scan" as const,
        ...base,
        eventId: r.event_id ?? "",
        kind: r.kind === "removed" ? ("removed" as const) : ("attached" as const),
        accessionId: text(detail.accessionId) ?? "",
        number: text(detail.number),
        fileId: text(detail.fileId) ?? "",
        bytes: r.byte_count ?? 0,
      });
    case "deed":
      return Object.freeze({
        type: "deed" as const,
        ...base,
        eventId: r.event_id ?? "",
        accessionId: text(detail.accessionId) ?? "",
        version: r.version ?? 0,
        number: text(detail.number),
        from: deedStatus(detail.from),
        to: deedStatus(r.kind) ?? ("missing" as const),
        signedOn: text(detail.signedOn),
      });
    case "share":
      return Object.freeze({
        type: "share" as const,
        ...base,
        shareId: r.event_id ?? "",
        kind: (r.kind ?? "offered") as ShareStep,
        recordId: r.record_id ?? "",
        title: r.title,
        deleted: r.deleted === true,
        targetSiteId: r.site_id,
      });
    case "scan":
      return Object.freeze({
        type: "scan" as const,
        ...base,
        eventId: r.event_id ?? "",
        kind: (SCAN_EVENT_KINDS as readonly string[]).includes(r.kind ?? "")
          ? (r.kind as ScanEventKind)
          : "infected",
        sha256: text(detail.sha256),
        signature: text(detail.signature),
        reason: r.reason,
        queued: r.file_count,
        fileName: text(detail.fileName),
        recordId: r.record_id,
        title: r.title,
        files: typeof detail.files === "number" ? detail.files : 0,
        deedFiles: typeof detail.deedFiles === "number" ? detail.deedFiles : 0,
        siteLogos: typeof detail.siteLogos === "number" ? detail.siteLogos : 0,
      });
    default:
      return undefined;
  }
}

/**
 * The organization's change log, newest first, a page at a time: record
 * versions (every save, deletion and workflow move, deleted records'
 * included), people events and, for system managers, changes to the server
 * itself (installs and rollbacks, T-060a), filtered in the query by `scope` (so a
 * page's length never shows that hidden rows matched) and by `filter`.
 * Since S-064 (D-117) it also shows definitions made or changed, files
 * attached and removed, moves, accession saves and share steps, and since
 * S-072 (D-124) virus scan events for system managers, and since T-041g2
 * the organization's custom role changes for system managers, each scoped
 * as its own comment in the query says.
 * Names are given for actors and subjects who are members of the
 * organization or system admins; anyone else is an ID only.
 */
export async function readAuditTrail(
  db: Queryable,
  organizationId: OrganizationId,
  scope: AuditScope,
  filter: AuditFilter,
): Promise<AuditPage> {
  const limit = filter.limit ?? DEFAULT_AUDIT_PAGE;
  const cursor = filter.after === undefined ? null : AUDIT_CURSOR.exec(filter.after);
  const recordSites = scope.records === "all" ? null : scope.records.filter((s) => isSiteId(s));
  const peopleSites = scope.people === "all" ? null : scope.people.filter((s) => isSiteId(s));
  const wantRecords = recordSites === null || recordSites.length > 0;
  const wantPeople = (peopleSites === null || peopleSites.length > 0) && !filter.recordId;
  const wantSystem = scope.system === true && !filter.recordId;
  const receivedSites =
    scope.receivedShares === undefined || scope.receivedShares === "all"
      ? []
      : scope.receivedShares.filter((x) => isSiteId(x));
  const actor = filter.actorId ?? null;
  const from = filter.from ?? null;
  const to = filter.to ?? null;
  const cursorAt = cursor?.[1] ?? null;
  const cursorKey = cursor?.[2] ?? null;
  // Each kind of entry is read newest first and only one page of it (S-066):
  // with its `(organization_id, time DESC)` index, a long history costs a
  // page per kind, not the whole table. The outer query then merges them.
  // Each part's columns are typed here: a part on its own would read its
  // blank (NULL) columns as text.
  const paged = (branch: Sql): Sql => sql`(
      SELECT b.type::text, b.at::timestamptz, b.key::text, b.actor::text, b.record_id::text,
             b.version::integer, b.action::text, b.title::text, b.record_kind::text,
             b.changed_fields::text[], b.reason::text, b.deleted::boolean, b.event_id::text,
             b.kind::text, b.subject_id::uuid, b.role::text, b.site_id::text, b.scope::text,
             b.invitation_id::uuid, b.version_to::text, b.version_from::text,
             b.file_count::integer, b.byte_count::bigint, b.detail::jsonb
      FROM (${branch}) AS b (type, at, key, actor, record_id, version, action, title,
                             record_kind, changed_fields, reason, deleted, event_id, kind,
                             subject_id, role, site_id, scope, invitation_id, version_to,
                             version_from, file_count, byte_count, detail)
      WHERE ${cursorAt}::text IS NULL
         OR (b.at <= (${cursorAt}::timestamp AT TIME ZONE 'UTC')
             AND (b.at, b.key) < ((${cursorAt}::timestamp AT TIME ZONE 'UTC'), ${cursorKey}::text))
      ORDER BY b.at DESC, b.key DESC
      LIMIT ${limit + 1})`;
  const rows = await db.rows<AuditRow>(sql`
    WITH names AS (
      SELECT u.id, u.display_name FROM public.users u
      WHERE u.system_admin
         OR EXISTS (SELECT 1 FROM public.organization_members m
                    WHERE m.organization_id = ${organizationId}::uuid AND m.user_id = u.id)
    ),
    entries AS (
      ${paged(sql`
      SELECT 'record' AS type, v.recorded_at AS at,
             'r' || v.record_id::text || ':' || lpad(v.version::text, 10, '0') AS key,
             v.actor, v.record_id::text AS record_id, v.version, v.action,
             v.record ->> 'title' AS title, v.record ->> 'kind' AS record_kind,
             v.changed_fields, v.reason,
             NOT EXISTS (SELECT 1 FROM public.records r
                         WHERE r.organization_id = v.organization_id AND r.id = v.record_id)
               AS deleted,
             NULL::text AS event_id, NULL::text AS kind, NULL::uuid AS subject_id,
             NULL::text AS role, NULL::text AS site_id, NULL::text AS scope,
             NULL::uuid AS invitation_id, NULL::text AS version_to, NULL::text AS version_from,
             NULL::integer AS file_count, NULL::bigint AS byte_count, NULL::jsonb AS detail
      FROM public.record_versions v
      WHERE ${wantRecords}::boolean
        AND v.organization_id = ${organizationId}::uuid
        AND (${recordSites === null}::boolean
             OR EXISTS (SELECT 1 FROM public.records r
                        WHERE r.organization_id = v.organization_id AND r.id = v.record_id
                          AND r.site_id = ANY (${recordSites ?? []}::uuid[])))
        AND (${actor}::text IS NULL OR v.actor = 'user:' || ${actor}::text)
        AND (${filter.recordId ?? null}::uuid IS NULL OR v.record_id = ${filter.recordId ?? null}::uuid)
        AND (${from}::timestamptz IS NULL OR v.recorded_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR v.recorded_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      SELECT 'people', e.occurred_at, 'e' || e.id::text,
             'user:' || e.actor_id::text, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             e.id::text, e.kind, e.subject_id, e.role, e.site_id::text,
             e.scope_record_id::text, e.invitation_id, NULL, NULL, NULL, NULL, NULL
      FROM public.people_events e
      WHERE ${wantPeople}::boolean
        AND e.organization_id = ${organizationId}::uuid
        AND (${peopleSites === null}::boolean
             OR (e.kind IN ('role_granted', 'role_revoked') AND e.role <> 'site_manager'
                 AND e.site_id = ANY (${peopleSites ?? []}::uuid[])))
        AND (${actor}::uuid IS NULL OR e.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR e.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR e.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Changes to the server itself (T-060a): no organization's, so only
      -- for system managers (scope.system).
      SELECT 'system', s.occurred_at, 's' || s.id::text,
             CASE WHEN s.actor_id IS NOT NULL THEN 'user:' || s.actor_id::text
                  WHEN s.source IN ('timer', 'lease', 'automatic') THEN s.source
                  ELSE 'command_line' END,
             NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             s.id::text, s.kind, NULL, NULL, NULL, NULL, NULL, s.version, s.from_version,
             -- A key loss's count of set-ups travels in file_count (S-034g).
             coalesce(s.file_count, s.factor_count), s.byte_count, NULL
      FROM public.system_events s
      WHERE ${wantSystem}::boolean
        AND (${actor}::uuid IS NULL OR s.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR s.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR s.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Definitions made or changed (S-064, D-117): the organization's for
      -- whole-organization viewers, a site's (its name, its theme settings:
      -- S-073) for those who see its records, the System settings and
      -- installed themes for system managers.
      SELECT 'definition', d.occurred_at, 'd' || d.id::text,
             coalesce(d.actor, 'command_line'), NULL, NULL, d.action,
             coalesce(d.after ->> 'name', d.after ->> 'label',
                      d.after #>> '{definition,name}', d.after #>> '{definition,label}',
                      d.after #>> '{theme,name}', d.before ->> 'name'),
             NULL, NULL, NULL, NULL, d.id::text, d.subject, NULL, NULL,
             CASE WHEN d.subject IN ('site', 'site_theme') THEN d.subject_key END,
             NULL, NULL, NULL, NULL, NULL,
             NULL, jsonb_build_object('key', d.subject_key, 'before', d.before, 'after', d.after)
      FROM public.definition_events d
      WHERE ${filter.recordId === undefined}::boolean
        AND ((${wantRecords}::boolean AND d.organization_id = ${organizationId}::uuid
              AND (${recordSites === null}::boolean
                   OR (d.subject IN ('site', 'site_theme')
                       AND d.subject_key = ANY (${recordSites ?? []}::text[]))))
             OR (${wantSystem}::boolean AND d.organization_id IS NULL))
        AND (${actor}::text IS NULL OR d.actor = 'user:' || ${actor}::text)
        AND (${from}::timestamptz IS NULL OR d.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR d.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Read-only API keys made and revoked (S-356), from the keys' own rows
      -- (never deleted, migration 0382): the organization's, for system
      -- managers only (scope.system). The name and hint, never the hash.
      SELECT 'api_key', k.at, k.key, 'user:' || k.actor_id::text,
             NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             k.id::text, k.kind, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             jsonb_build_object('name', k.name, 'hint', k.hint)
      FROM (
        SELECT a.created_at AS at, 'y' || a.id::text || ':m' AS key, a.created_by AS actor_id,
               a.id, 'made' AS kind, a.name, a.hint
        FROM public.api_keys a
        WHERE ${wantSystem}::boolean AND a.organization_id = ${organizationId}::uuid
        UNION ALL
        SELECT a.revoked_at, 'y' || a.id::text || ':r', a.revoked_by, a.id, 'revoked', a.name,
               a.hint
        FROM public.api_keys a
        WHERE ${wantSystem}::boolean AND a.organization_id = ${organizationId}::uuid
          AND a.revoked_at IS NOT NULL
      ) AS k
      WHERE (${actor}::uuid IS NULL OR k.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR k.at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR k.at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Sync keys made and revoked (S-360), from the keys' own rows (never
      -- deleted, migration 0395): the organization's, for system managers
      -- only (scope.system). The name and hint, never the hash.
      SELECT 'sync_key', k.at, k.key, 'user:' || k.actor_id::text,
             NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             k.id::text, k.kind, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             jsonb_build_object('name', k.name, 'hint', k.hint)
      FROM (
        SELECT a.created_at AS at, 'z' || a.id::text || ':m' AS key, a.created_by AS actor_id,
               a.id, 'made' AS kind, a.name, a.hint
        FROM public.sync_keys a
        WHERE ${wantSystem}::boolean AND a.organization_id = ${organizationId}::uuid
        UNION ALL
        SELECT a.revoked_at, 'z' || a.id::text || ':r', a.revoked_by, a.id, 'revoked', a.name,
               a.hint
        FROM public.sync_keys a
        WHERE ${wantSystem}::boolean AND a.organization_id = ${organizationId}::uuid
          AND a.revoked_at IS NOT NULL
      ) AS k
      WHERE (${actor}::uuid IS NULL OR k.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR k.at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR k.at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Two-step sign-in reset by the person's own emailed link (S-422,
      -- D-414), from the links' own rows (never deleted, 0567): for system
      -- managers only (scope.system), for this organization's people and
      -- system managers. Never the token or its hash.
      SELECT 'two_step_reset', l.used_at, 'l' || l.id::text, 'user:' || l.user_id::text,
             NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             l.id::text, 'lost_code_link', l.user_id, NULL, NULL, NULL, NULL, NULL, NULL,
             NULL, NULL, NULL
      FROM public.second_step_lost_code_links l
      WHERE ${wantSystem}::boolean AND l.used_at IS NOT NULL
        AND (EXISTS (SELECT 1 FROM public.organization_members m
                     WHERE m.organization_id = ${organizationId}::uuid AND m.user_id = l.user_id)
             OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = l.user_id AND u.system_admin))
        AND (${actor}::uuid IS NULL OR l.user_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR l.used_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR l.used_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Files attached and removed (M-002), scoped like record versions.
      SELECT 'file', f.occurred_at, 'f' || f.id::text, f.actor, f.record_id::text, NULL,
             f.kind, r.title, r.kind, NULL, NULL, r.id IS NULL, f.id::text, f.kind, NULL, NULL,
             NULL, NULL, NULL, NULL, NULL, NULL, f.byte_size,
             jsonb_build_object('fileId', f.file_id)
      FROM public.stored_file_events f
      LEFT JOIN public.records r ON r.organization_id = f.organization_id AND r.id = f.record_id
      WHERE ${wantRecords}::boolean
        AND f.organization_id = ${organizationId}::uuid
        AND f.kind IN ('attached', 'removed')
        AND (${recordSites === null}::boolean OR r.site_id = ANY (${recordSites ?? []}::uuid[]))
        AND (${actor}::text IS NULL OR f.actor = 'user:' || ${actor}::text)
        AND (${filter.recordId ?? null}::uuid IS NULL OR f.record_id = ${filter.recordId ?? null}::uuid)
        AND (${from}::timestamptz IS NULL OR f.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR f.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Sign-in pictures chosen, their credit changed or taken away (S-420,
      -- D-409; 0437's log): system managers only (scope.system), who alone
      -- choose them; the asset's title as now.
      SELECT 'sign_in_picture', e.occurred_at, 'q' || e.id::text, 'user:' || e.actor_id::text,
             e.record_id::text, NULL, NULL, r.title, r.kind, NULL, NULL, r.id IS NULL,
             e.id::text, e.action, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
      FROM public.sign_in_picture_events e
      LEFT JOIN public.records r ON r.organization_id = e.organization_id AND r.id = e.record_id
      WHERE ${wantSystem}::boolean
        AND e.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR e.actor_id = ${actor}::uuid)
        AND (${filter.recordId ?? null}::uuid IS NULL OR e.record_id = ${filter.recordId ?? null}::uuid)
        AND (${from}::timestamptz IS NULL OR e.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR e.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- A digital asset hidden from the public or shown again (T-132b,
      -- D-391), scoped like file events.
      SELECT 'hidden_asset', u.occurred_at, 'u' || u.id::text, 'user:' || u.actor_id::text,
             u.record_id::text, NULL, NULL, r.title, r.kind, NULL, NULL, r.id IS NULL,
             u.id::text, u.action, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL
      FROM public.hidden_asset_events u
      LEFT JOIN public.records r ON r.organization_id = u.organization_id AND r.id = u.record_id
      WHERE ${wantRecords}::boolean
        AND u.organization_id = ${organizationId}::uuid
        AND (${recordSites === null}::boolean OR r.site_id = ANY (${recordSites ?? []}::uuid[]))
        AND (${actor}::uuid IS NULL OR u.actor_id = ${actor}::uuid)
        AND (${filter.recordId ?? null}::uuid IS NULL OR u.record_id = ${filter.recordId ?? null}::uuid)
        AND (${from}::timestamptz IS NULL OR u.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR u.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- A picture's adjustments set or reset (S-437b5, D-430), scoped like
      -- file events: the file and the recipe it set (null for a reset).
      SELECT 'image_adjustment', u.occurred_at, 'i' || u.id::text, 'user:' || u.actor_id::text,
             u.record_id::text, NULL, NULL, r.title, r.kind, NULL, NULL, r.id IS NULL,
             u.id::text, CASE WHEN u.recipe IS NULL THEN 'reset' ELSE 'set' END,
             NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             jsonb_build_object('fileId', u.file_id::text, 'recipe', u.recipe)
      FROM public.image_adjustment_events u
      LEFT JOIN public.records r ON r.organization_id = u.organization_id AND r.id = u.record_id
      WHERE ${wantRecords}::boolean
        AND u.organization_id = ${organizationId}::uuid
        AND (${recordSites === null}::boolean OR r.site_id = ANY (${recordSites ?? []}::uuid[]))
        AND (${actor}::uuid IS NULL OR u.actor_id = ${actor}::uuid)
        AND (${filter.recordId ?? null}::uuid IS NULL OR u.record_id = ${filter.recordId ?? null}::uuid)
        AND (${from}::timestamptz IS NULL OR u.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR u.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- A recording's track changes (S-361, D-363), scoped like file events.
      SELECT 'track', t.occurred_at, 't' || lpad(t.id::text, 20, '0'), t.actor,
             t.record_id::text, NULL, t.kind, r.title, r.kind, NULL, NULL, r.id IS NULL,
             t.id::text, t.kind, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             jsonb_build_object('fileId', t.file_id, 'trackId', t.track_id,
                                'trackKind', t.track_kind, 'language', t.language,
                                'label', t.label)
      FROM public.recording_track_events t
      LEFT JOIN public.records r ON r.organization_id = t.organization_id AND r.id = t.record_id
      WHERE ${wantRecords}::boolean
        AND t.organization_id = ${organizationId}::uuid
        AND (${recordSites === null}::boolean OR r.site_id = ANY (${recordSites ?? []}::uuid[]))
        AND (${actor}::text IS NULL OR t.actor = 'user:' || ${actor}::text)
        AND (${filter.recordId ?? null}::uuid IS NULL OR t.record_id = ${filter.recordId ?? null}::uuid)
        AND (${from}::timestamptz IS NULL OR t.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR t.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- A page's text changes (S-394, D-440), scoped like file events.
      SELECT 'page_text', pt.occurred_at, 'x' || lpad(pt.id::text, 20, '0'), pt.actor,
             pt.record_id::text, NULL, pt.kind, r.title, r.kind, NULL, NULL, r.id IS NULL,
             pt.id::text, pt.kind, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             jsonb_build_object('fileId', pt.file_id, 'page', pt.page, 'source', pt.source,
                                'public', pt.public, 'length', pt.length)
      FROM public.file_text_events pt
      LEFT JOIN public.records r ON r.organization_id = pt.organization_id AND r.id = pt.record_id
      WHERE ${wantRecords}::boolean
        AND pt.organization_id = ${organizationId}::uuid
        AND (${recordSites === null}::boolean OR r.site_id = ANY (${recordSites ?? []}::uuid[]))
        AND (${actor}::text IS NULL OR pt.actor = 'user:' || ${actor}::text)
        AND (${filter.recordId ?? null}::uuid IS NULL OR pt.record_id = ${filter.recordId ?? null}::uuid)
        AND (${from}::timestamptz IS NULL OR pt.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR pt.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Every unread file's text asked for at once (S-619, 0822): a site's
      -- for those who see its records, all of them for whole-organization viewers.
      SELECT 'page_text_all', q.occurred_at, 'xa' || lpad(q.id::text, 20, '0'),
             'user:' || q.requested_by::text, NULL, NULL, NULL, s.name, NULL, NULL, NULL, NULL,
             q.id::text, NULL, NULL, NULL, q.site_id::text, NULL, NULL, NULL, NULL, NULL, NULL,
             jsonb_build_object('files', q.files, 'stopped', q.stopped)
      FROM public.file_text_requests q
      LEFT JOIN public.sites s ON s.organization_id = q.organization_id AND s.id = q.site_id
      WHERE ${wantRecords && filter.recordId === undefined}::boolean
        AND q.organization_id = ${organizationId}::uuid
        AND (${recordSites === null}::boolean OR q.site_id = ANY (${recordSites ?? []}::uuid[]))
        AND (${actor}::uuid IS NULL OR q.requested_by = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR q.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR q.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Held file changes asked for (S-112, D-200; holds are S-082's,
      -- D-181), scoped like file events: by the asset's site, and only for
      -- whole-organization viewers once the asset is gone.
      SELECT 'file_hold', h.proposed_at, 'o' || h.id::text || ':a', h.proposed_by,
             h.record_id::text, NULL, h.change, r.title, r.kind, NULL, NULL, r.id IS NULL,
             h.id::text, 'asked', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             jsonb_build_object('fileId', h.file_id, 'fileName', f.original_name)
      FROM public.stored_file_holds h
      LEFT JOIN public.records r ON r.organization_id = h.organization_id AND r.id = h.record_id
      LEFT JOIN public.stored_files f
        ON f.organization_id = h.organization_id AND f.id = h.file_id AND f.record_id = h.record_id
      WHERE ${wantRecords}::boolean
        AND h.organization_id = ${organizationId}::uuid
        AND (${recordSites === null}::boolean OR r.site_id = ANY (${recordSites ?? []}::uuid[]))
        AND (${actor}::text IS NULL OR h.proposed_by = 'user:' || ${actor}::text)
        AND (${filter.recordId ?? null}::uuid IS NULL OR h.record_id = ${filter.recordId ?? null}::uuid)
        AND (${from}::timestamptz IS NULL OR h.proposed_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR h.proposed_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Their decisions (S-112): approved, rejected, withdrawn, or closed by
      -- the database when the asset was deleted (no person: automatic).
      SELECT 'file_hold', h.decided_at, 'o' || h.id::text || ':d',
             coalesce(h.decided_by, 'automatic'),
             h.record_id::text, NULL, h.change, r.title, r.kind, NULL, h.decision_reason,
             r.id IS NULL, h.id::text, h.state, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             NULL, jsonb_build_object('fileId', h.file_id, 'fileName', f.original_name)
      FROM public.stored_file_holds h
      LEFT JOIN public.records r ON r.organization_id = h.organization_id AND r.id = h.record_id
      LEFT JOIN public.stored_files f
        ON f.organization_id = h.organization_id AND f.id = h.file_id AND f.record_id = h.record_id
      WHERE ${wantRecords}::boolean
        AND h.organization_id = ${organizationId}::uuid
        AND h.decided_at IS NOT NULL
        AND (${recordSites === null}::boolean OR r.site_id = ANY (${recordSites ?? []}::uuid[]))
        AND (${actor}::text IS NULL OR h.decided_by = 'user:' || ${actor}::text)
        AND (${filter.recordId ?? null}::uuid IS NULL OR h.record_id = ${filter.recordId ?? null}::uuid)
        AND (${from}::timestamptz IS NULL OR h.decided_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR h.decided_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Moves to a storage location (T-018d), scoped like record versions.
      SELECT 'move', m.recorded_at, 'm' || m.id::text, 'user:' || m.recorded_by::text,
             m.record_id::text, NULL, NULL, r.title, r.kind, NULL, NULL, r.id IS NULL,
             m.id::text, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             jsonb_build_object('locationId', m.location_id, 'locationName',
                                l.definition ->> 'name')
      FROM public.storage_moves m
      LEFT JOIN public.records r ON r.organization_id = m.organization_id AND r.id = m.record_id
      LEFT JOIN public.storage_locations l
        ON l.organization_id = m.organization_id AND l.id = m.location_id
      WHERE ${wantRecords}::boolean
        AND m.organization_id = ${organizationId}::uuid
        AND (${recordSites === null}::boolean OR r.site_id = ANY (${recordSites ?? []}::uuid[]))
        AND (${actor}::uuid IS NULL OR m.recorded_by = ${actor}::uuid)
        AND (${filter.recordId ?? null}::uuid IS NULL OR m.record_id = ${filter.recordId ?? null}::uuid)
        AND (${from}::timestamptz IS NULL OR m.recorded_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR m.recorded_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Accession saves (T-018c): only with scope.accessions (donors.view on
      -- every site), and only the number (the donor stays on its own page).
      SELECT 'accession', a.saved_at,
             'a' || a.accession_id::text || ':' || lpad(a.version::text, 10, '0'),
             'user:' || a.saved_by::text, NULL, a.version, NULL, NULL, NULL, NULL, NULL, NULL,
             a.accession_id::text, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             jsonb_build_object('number', a.definition #>> '{number,value}')
      FROM public.accession_versions a
      WHERE ${scope.accessions === true && filter.recordId === undefined}::boolean
        AND a.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR a.saved_by = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR a.saved_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR a.saved_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Deed scans attached and removed (S-095b1): the same rule as accession
      -- saves (scope.accessions), and only the accession's number: never the
      -- file's name, its hash or the donor. The log outlives the accession.
      SELECT 'deed_scan', c.occurred_at, 'c' || c.id::text, c.actor,
             NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             c.id::text, c.kind, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, c.byte_size,
             jsonb_build_object('fileId', c.file_id, 'accessionId', c.accession_id,
                                'number', acc.definition #>> '{number,value}')
      FROM public.accession_file_events c
      LEFT JOIN public.accessions acc
        ON acc.organization_id = c.organization_id AND acc.id = c.accession_id
      WHERE ${scope.accessions === true && filter.recordId === undefined}::boolean
        AND c.organization_id = ${organizationId}::uuid
        AND c.kind IN ('attached', 'removed')
        AND (${actor}::text IS NULL OR c.actor = 'user:' || ${actor}::text)
        AND (${from}::timestamptz IS NULL OR c.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR c.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Deed status and signing-day changes (T-066c's log; S-095b2): the same
      -- rule as accession saves (scope.accessions), so on a two-site
      -- accession only someone with donors.view on every site sees who
      -- recorded it. Only the accession's number, never the donor. A new
      -- accession with no deed yet is no line (its save already is one).
      SELECT 'deed', g.recorded_at, 'g' || g.id::text, 'user:' || g.recorded_by::text,
             NULL, g.accession_version, NULL, NULL, NULL, NULL, NULL, NULL,
             g.id::text, g.to_status, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             jsonb_build_object('accessionId', g.accession_id,
                                'number', acc.definition #>> '{number,value}',
                                'from', g.from_status,
                                'signedOn', to_char(g.signed_on, 'YYYY-MM-DD'))
      FROM public.accession_deed_events g
      LEFT JOIN public.accessions acc
        ON acc.organization_id = g.organization_id AND acc.id = g.accession_id
      WHERE ${scope.accessions === true && filter.recordId === undefined}::boolean
        AND g.organization_id = ${organizationId}::uuid
        AND NOT (g.from_status IS NULL AND g.to_status = 'missing')
        AND (${actor}::uuid IS NULL OR g.recorded_by = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR g.recorded_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR g.recorded_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- A share's steps (T-041c, S-036b), for those who see the record
      -- itself (its home organization, and its home site in their scope;
      -- shares between two sites of one organization included), with its
      -- title; and (S-070) for the managers of the site it was offered to,
      -- as D-094 shows them its offers, with no title and never a deleted
      -- or moved record's share (0043). Someone of another organization is
      -- never named or given by ID: other_organization (D-019). One paged part
      -- (S-066) for all three steps: the receiving side reads shares by
      -- target, so the per-step home indexes wouldn't serve it.
      SELECT 'share', step.at, 'h' || sh.id::text || ':' || step.part, who.actor,
             sh.record_id::text, NULL, NULL,
             CASE WHEN home.sees THEN r.title END, CASE WHEN home.sees THEN r.kind END,
             NULL, NULL, home.sees AND r.id IS NULL,
             sh.id::text, step.kind, NULL, NULL, sh.target_site_id::text, NULL, NULL, NULL,
             NULL, NULL, NULL, NULL
      FROM public.record_shares sh
      LEFT JOIN public.records r ON r.organization_id = sh.organization_id AND r.id = sh.record_id
      CROSS JOIN LATERAL (VALUES
        ('o', 'offered', sh.offered_at, sh.offered_by),
        ('d', CASE WHEN sh.state = 'declined' THEN 'declined' ELSE 'accepted' END,
         sh.decided_at, sh.decided_by),
        ('e', sh.state, sh.ended_at, sh.ended_by)
      ) AS step (part, kind, at, by_id)
      CROSS JOIN LATERAL (SELECT coalesce(
        ${wantRecords}::boolean AND sh.organization_id = ${organizationId}::uuid
          AND (${recordSites === null}::boolean OR r.site_id = ANY (${recordSites ?? []}::uuid[])),
        false) AS sees) AS home
      -- The receiving side: only while the record exists and isn't the
      -- receiving site's own (moved there since), as its manager's own
      -- lists show it (shares.ts, sharesIntoSite): an open offer only
      -- while its record is published at home. The share's state alone
      -- doesn't say so: 0043 marks only shares still open when the record
      -- goes, and one declined, withdrawn or removed before keeps its state.
      CROSS JOIN LATERAL (SELECT
        sh.target_organization_id = ${organizationId}::uuid
          AND sh.state NOT IN ('deleted', 'moved')
          AND r.id IS NOT NULL
          AND NOT (sh.organization_id = sh.target_organization_id
                   AND r.site_id IS NOT DISTINCT FROM sh.target_site_id)
          AND (sh.state <> 'offered' OR (r.workflow_state = 'published' AND r.site_id IS NOT NULL))
          AND (${scope.receivedShares === "all"}::boolean
               OR sh.target_site_id = ANY (${receivedSites}::uuid[]))
        AS sees) AS received
      -- Who: never someone of another organization (D-019). And between two
      -- sites of one organization, someone who sees only the receiving site
      -- is given the home site's people (who offered, who withdrew) as
      -- other_site, never by name or ID: a site manager sees only people
      -- with a role on their own sites (T-064). System managers are named
      -- everywhere, as in the rest of the trail.
      CROSS JOIN LATERAL (SELECT CASE
        WHEN step.by_id IS NULL THEN 'automatic'
        WHEN sh.organization_id <> sh.target_organization_id THEN
          CASE WHEN EXISTS (SELECT 1 FROM names n WHERE n.id = step.by_id)
               THEN 'user:' || step.by_id::text ELSE 'other_organization' END
        WHEN home.sees
          OR step.part = 'd' OR (step.part = 'e' AND sh.state = 'removed')
          OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = step.by_id AND u.system_admin)
          THEN 'user:' || step.by_id::text
        ELSE 'other_site' END AS actor) AS who
      WHERE step.at IS NOT NULL
        AND (sh.organization_id = ${organizationId}::uuid
             OR sh.target_organization_id = ${organizationId}::uuid)
        AND (home.sees OR received.sees)
        AND (${actor}::text IS NULL OR who.actor = 'user:' || ${actor}::text)
        AND (${filter.recordId ?? null}::uuid IS NULL OR sh.record_id = ${filter.recordId ?? null}::uuid)
        AND (${from}::timestamptz IS NULL OR step.at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR step.at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Virus scan events (S-072, D-124): infected verdicts, rescans and
      -- releases (with their reasons), for system managers only
      -- (scope.scans). Clean and failed results are routine: counted in
      -- System settings, not listed. With a record filter, the events of
      -- the contents its files hold (rescans of every file are left out).
      SELECT 'scan', e.occurred_at, 'v' || e.id::text, e.actor, held.record_id, NULL, NULL,
             held.title, NULL, NULL, e.reason, NULL, e.id::text, e.kind, NULL, NULL, NULL, NULL,
             NULL, NULL, NULL, e.queued, NULL,
             jsonb_build_object('sha256', e.sha256, 'signature', e.signature,
                                'fileName', held.original_name,
                                'files', coalesce(held.n, 0),
                                -- Deed scans and site logos are scanned too
                                -- (stored_contents): counted, never named here.
                                'deedFiles', (SELECT count(*)::integer FROM public.accession_files a
                                              WHERE a.organization_id = e.organization_id
                                                AND a.sha256 = e.sha256),
                                'siteLogos', (SELECT count(*)::integer FROM public.site_logos l
                                              WHERE l.organization_id = e.organization_id
                                                AND l.sha256 = e.sha256))
      FROM public.file_scan_events e
      LEFT JOIN LATERAL (
        SELECT f.record_id::text AS record_id, r.title, f.original_name,
               (count(*) OVER ())::integer AS n
        FROM public.stored_files f
        LEFT JOIN public.records r ON r.organization_id = f.organization_id AND r.id = f.record_id
        WHERE f.organization_id = e.organization_id AND f.sha256 = e.sha256
        -- With a record filter, that record's own file first.
        ORDER BY (f.record_id IS NOT DISTINCT FROM ${filter.recordId ?? null}::uuid) DESC,
          f.created_at, f.id
        LIMIT 1) held ON true
      WHERE ${scope.scans === true}::boolean
        AND e.organization_id = ${organizationId}::uuid
        AND e.kind IN ('infected', 'rescan', 'released')
        AND (${actor}::text IS NULL OR e.actor = 'user:' || ${actor}::text)
        AND (${filter.recordId ?? null}::uuid IS NULL
             OR EXISTS (SELECT 1 FROM public.stored_files f
                        WHERE f.organization_id = e.organization_id AND f.sha256 = e.sha256
                          AND f.record_id = ${filter.recordId ?? null}::uuid))
        AND (${from}::timestamptz IS NULL OR e.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR e.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Site passwords (T-019d3, D-128): set, removed, a wrong try, an
      -- unlock. For whole-organization viewers only; never the password.
      SELECT 'site_password', p.occurred_at, 'p' || p.id::text, 'user:' || p.actor_id::text,
             NULL, p.password_version, NULL, NULL, NULL, NULL, NULL, NULL,
             p.id::text, p.kind, NULL, NULL, p.site_id::text, NULL, NULL, NULL, NULL, NULL,
             NULL, NULL
      FROM public.site_password_events p
      WHERE ${wantRecords && recordSites === null && filter.recordId === undefined}::boolean
        AND p.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR p.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR p.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR p.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- A site's public access set (T-080f4, D-152), for whole-organization viewers.
      SELECT 'site_public_access', g.occurred_at, 'g' || g.id::text, 'user:' || g.actor_id::text,
             NULL, g.version, NULL, NULL, NULL, NULL, NULL, NULL,
             g.id::text, g.access, NULL, NULL, g.site_id::text, NULL, NULL, NULL, NULL, NULL,
             NULL, NULL
      FROM public.site_public_access_events g
      WHERE ${wantRecords && recordSites === null && filter.recordId === undefined}::boolean
        AND g.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR g.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR g.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR g.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- "Powered by Oculus" turned on or off (T-108, D-218), for whole-organization viewers.
      SELECT 'site_footer_credit', w.occurred_at, 'w' || w.id::text, 'user:' || w.actor_id::text,
             NULL, w.version, NULL, NULL, NULL, NULL, NULL, NULL,
             w.id::text, CASE WHEN w.shown THEN 'shown' ELSE 'hidden' END, NULL, NULL,
             w.site_id::text, NULL, NULL, NULL, NULL, NULL,
             NULL, NULL
      FROM public.site_footer_credit_events w
      WHERE ${wantRecords && recordSites === null && filter.recordId === undefined}::boolean
        AND w.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR w.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR w.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR w.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- A site's languages changed (T-139a4b, D-611), for whole-organization viewers.
      SELECT 'site_languages', l.occurred_at, 'sl' || l.id::text, 'user:' || l.actor_id::text,
             NULL, l.version, NULL, NULL, NULL, l.offered, NULL, NULL,
             l.id::text, l.default_language, NULL, NULL,
             l.site_id::text, NULL, NULL, NULL, NULL, NULL,
             NULL, NULL
      FROM public.site_language_events l
      WHERE ${wantRecords && recordSites === null && filter.recordId === undefined}::boolean
        AND l.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR l.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR l.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR l.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Visitor groups and cultural protocols (T-172f, D-502): a group's or
      -- protocol's own lines for whole-organization viewers; a record put
      -- under one or taken off, scoped like file events. The name at the
      -- time travels in title, the record's title now in role.
      SELECT 'cultural_protocol', e.occurred_at, 'cp' || e.id::text, 'user:' || e.actor_id::text,
             e.record_id::text, NULL, NULL, e.subject_name, NULL, NULL, NULL, NULL,
             e.id::text, e.action, NULL, r.title, e.site_id::text, NULL, NULL, NULL, NULL,
             NULL, NULL, NULL
      FROM public.cultural_protocol_events e
      LEFT JOIN public.records r ON r.organization_id = e.organization_id AND r.id = e.record_id
      WHERE ${wantRecords}::boolean
        AND e.organization_id = ${organizationId}::uuid
        AND (CASE WHEN e.record_id IS NULL
                  THEN ${recordSites === null && filter.recordId === undefined}::boolean
                  ELSE (${recordSites === null}::boolean
                        OR r.site_id = ANY (${recordSites ?? []}::uuid[]))
                       AND (${filter.recordId ?? null}::uuid IS NULL
                            OR e.record_id = ${filter.recordId ?? null}::uuid)
             END)
        AND (${actor}::uuid IS NULL OR e.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR e.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR e.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Visitors' sign-in with Google or Microsoft (S-655, 0811): as the
      -- lines below, the provider's name in the group's place.
      SELECT 'cultural_protocol', e.occurred_at, 'vp' || e.id::text,
             'user:' || e.actor_id::text,
             NULL, NULL, NULL, initcap(e.provider), NULL, NULL, NULL, NULL,
             e.id::text, e.action, NULL, NULL, e.site_id::text, NULL, NULL, NULL, NULL,
             NULL, NULL, NULL
      FROM public.visitor_provider_events e
      WHERE ${wantRecords && recordSites === null && filter.recordId === undefined}::boolean
        AND e.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR e.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR e.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR e.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- The public's sign-in turned on or off, and visitor groups' members
      -- (T-172c, 0660): as a group's own lines. A steward's change, or a
      -- member's leaving, is a visitor's: no person on the staff, and no
      -- address (a member is named only on the group's own screen).
      SELECT 'cultural_protocol', e.occurred_at, 'vg' || e.id::text,
             coalesce('user:' || e.actor_id::text, 'visitor'),
             NULL, NULL, NULL, e.group_name, NULL, NULL, NULL, NULL,
             e.id::text, e.action, NULL, NULL, e.site_id::text, NULL, NULL, NULL, NULL,
             NULL, NULL, NULL
      FROM public.visitor_group_events e
      WHERE ${wantRecords && recordSites === null && filter.recordId === undefined}::boolean
        AND e.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR e.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR e.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR e.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- A record's TK and BC Labels set (S-509, T-173a; 0572), scoped like
      -- file events: how many it carries after the change travels in kind,
      -- the record's title now in role.
      SELECT 'record_labels', e.occurred_at, 'lb' || e.id::text, 'user:' || e.actor_id::text,
             e.record_id::text, NULL, NULL, NULL, NULL, NULL, NULL, NULL,
             e.id::text, jsonb_array_length(e.labels)::text, NULL, r.title, NULL, NULL, NULL,
             NULL, NULL, NULL, NULL, NULL
      FROM public.record_label_events e
      LEFT JOIN public.records r ON r.organization_id = e.organization_id AND r.id = e.record_id
      WHERE ${wantRecords}::boolean
        AND e.organization_id = ${organizationId}::uuid
        AND (${recordSites === null}::boolean OR r.site_id = ANY (${recordSites ?? []}::uuid[]))
        AND (${filter.recordId ?? null}::uuid IS NULL
             OR e.record_id = ${filter.recordId ?? null}::uuid)
        AND (${actor}::uuid IS NULL OR e.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR e.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR e.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Community records and their invitations (T-174, D-661; 0665), scoped
      -- like file events: who it is credited to travels in title, the
      -- record's title now in role.
      SELECT 'community_record', e.occurred_at, 'cr' || e.id::text,
             coalesce('user:' || e.actor_id::text, 'system:community-record'),
             e.record_id::text, NULL, NULL, e.credit, NULL, NULL, NULL, NULL,
             e.id::text, e.action, NULL, r.title, NULL, NULL, NULL,
             NULL, NULL, NULL, NULL, NULL
      FROM public.community_record_events e
      LEFT JOIN public.records r ON r.organization_id = e.organization_id AND r.id = e.record_id
      WHERE ${wantRecords}::boolean
        AND e.organization_id = ${organizationId}::uuid
        AND (${recordSites === null}::boolean OR r.site_id = ANY (${recordSites ?? []}::uuid[]))
        AND (${filter.recordId ?? null}::uuid IS NULL
             OR e.record_id = ${filter.recordId ?? null}::uuid)
        AND (${actor}::uuid IS NULL OR e.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR e.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR e.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- A site's Advanced design turned on or off (T-131f, D-247), for whole-organization viewers.
      SELECT 'site_advanced_design', w.occurred_at, 'ad' || w.id::text, 'user:' || w.actor_id::text,
             NULL, w.version, NULL, NULL, NULL, NULL, NULL, NULL,
             w.id::text, CASE WHEN w.enabled THEN 'enabled' ELSE 'disabled' END, NULL, NULL,
             w.site_id::text, NULL, NULL, NULL, NULL, NULL,
             NULL, NULL
      FROM public.site_advanced_design_events w
      WHERE ${wantRecords && recordSites === null && filter.recordId === undefined}::boolean
        AND w.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR w.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR w.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR w.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- A site's rights choices changed (T-112, D-223), for whole-organization viewers.
      SELECT 'site_rights_choices', v.occurred_at, 'rc' || v.id::text, 'user:' || v.actor_id::text,
             NULL, v.version, NULL, NULL, NULL, NULL, NULL, NULL,
             v.id::text, cardinality(v.hidden)::text, NULL, NULL,
             v.site_id::text, NULL, NULL, NULL, NULL, NULL,
             NULL, NULL
      FROM public.site_rights_choice_events v
      WHERE ${wantRecords && recordSites === null && filter.recordId === undefined}::boolean
        AND v.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR v.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR v.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR v.occurred_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- Profiles for the people one works with (S-3170, D-1500; 1500), for
      -- whole-organization viewers: the name now in title, the one before in role.
      SELECT 'staff_profile', n.recorded_at, 'sp' || n.id::text, 'user:' || n.actor_id::text,
             NULL, NULL, NULL, w.display_name, NULL, NULL, NULL, NULL,
             n.id::text, n.action, NULL, n.former_name,
             NULL, NULL, NULL, NULL, NULL, NULL,
             NULL, NULL
      FROM public.staff_profile_events n JOIN public.users w ON w.id = n.user_id
      WHERE ${wantRecords && recordSites === null && filter.recordId === undefined}::boolean
        AND n.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR n.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR n.recorded_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR n.recorded_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- A site's public people (T-201, D-730; 0824), for whole-organization
      -- viewers: the profile's name then travels in title.
      SELECT 'personnel', n.recorded_at, 'pn' || n.id::text, 'user:' || n.actor_id::text,
             NULL, NULL, NULL, n.name, NULL, NULL, NULL, NULL,
             n.id::text, n.action, NULL, NULL,
             n.site_id::text, NULL, NULL, NULL, NULL, NULL,
             NULL, NULL
      FROM public.personnel_events n
      WHERE ${wantRecords && recordSites === null && filter.recordId === undefined}::boolean
        AND n.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR n.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR n.recorded_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR n.recorded_at < ${to}::timestamptz)
      `)}
      UNION ALL
      ${paged(sql`
      -- The organization's own roles made, changed and deleted (T-041a,
      -- D-121; T-041g2): for system managers only, who alone manage them.
      -- The label travels in title, the permissions in changed_fields, the
      -- role's key in role, the role its holders were moved to in
      -- version_to and the count of grants in file_count.
      SELECT 'custom_role', c.occurred_at, 'k' || c.id::text, 'user:' || c.actor_id::text,
             NULL, NULL, NULL, c.label, NULL, c.permissions, NULL, NULL,
             c.id::text, c.kind, NULL, c.role_key, NULL, NULL, NULL, c.moved_to, NULL,
             c.grants, NULL, NULL
      FROM public.custom_role_events c
      WHERE ${wantSystem}::boolean
        AND c.organization_id = ${organizationId}::uuid
        AND (${actor}::uuid IS NULL OR c.actor_id = ${actor}::uuid)
        AND (${from}::timestamptz IS NULL OR c.occurred_at >= ${from}::timestamptz)
        AND (${to}::timestamptz IS NULL OR c.occurred_at < ${to}::timestamptz)
      `)}
    )
    SELECT x.type, to_char(x.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at,
           to_char(x.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '_' || x.key
             AS position,
           x.actor, an.display_name AS actor_name, x.record_id, x.version, x.action, x.title,
           x.record_kind, x.changed_fields, x.reason, x.deleted, x.event_id, x.kind,
           x.subject_id::text AS subject_id, sn.display_name AS subject_name, x.role,
           x.site_id, x.scope, i.email AS invited_email, x.version_to, x.version_from,
           x.file_count, x.byte_count::float8 AS byte_count, x.detail
    FROM entries x
    LEFT JOIN names an ON 'user:' || an.id::text = x.actor
    LEFT JOIN names sn ON sn.id = x.subject_id
    LEFT JOIN public.invitations i
      ON i.organization_id = ${organizationId}::uuid AND i.id = x.invitation_id
    WHERE (${cursorAt}::text IS NULL
           OR (x.at, x.key) < ((${cursorAt}::timestamp AT TIME ZONE 'UTC'), ${cursorKey}::text))
    ORDER BY x.at DESC, x.key DESC
    LIMIT ${limit + 1}`);
  const page = rows.slice(0, limit);
  const adjustments = page.some((r) => r.type === "image_adjustment")
    ? await import("@oculus/core/image-adjustments")
    : undefined;
  const entries: AuditEntry[] = page.map((r) => {
    const special = auditEntryOf(r, adjustments);
    if (special !== undefined) return special;
    return r.type === "system"
      ? Object.freeze({
          type: "system" as const,
          at: r.at,
          actor: r.actor,
          actorName: r.actor_name,
          eventId: r.event_id ?? "",
          kind: (r.kind ?? "update_installed") as SystemEventKind,
          version: r.version_to ?? "",
          fromVersion: r.version_from,
          files: r.kind === "second_factors_key_lost" ? null : r.file_count,
          bytes: r.byte_count,
          factors: r.kind === "second_factors_key_lost" ? r.file_count : null,
        })
      : r.type === "record"
        ? Object.freeze({
            type: "record" as const,
            at: r.at,
            actor: r.actor,
            actorName: r.actor_name,
            recordId: r.record_id ?? "",
            version: r.version ?? 0,
            action: r.action ?? "",
            title: r.title,
            kind: r.record_kind,
            changedFields: Object.freeze([...(r.changed_fields ?? [])]),
            reason: r.reason,
            deleted: r.deleted === true,
          })
        : Object.freeze({
            type: "people" as const,
            at: r.at,
            actor: r.actor,
            actorName: r.actor_name,
            eventId: r.event_id ?? "",
            kind: (r.kind ?? "invited") as PeopleEventKind,
            subjectId: r.subject_id,
            subjectName: r.subject_name,
            role: r.role,
            siteId: r.site_id,
            scope: r.scope,
            invitedEmail: r.invited_email,
          });
  });
  const last = page.at(-1);
  return Object.freeze({
    entries: Object.freeze(entries),
    next: rows.length > limit && last !== undefined ? last.position : null,
  });
}

// ---------------------------------------------------------------------------
// Requests to demote or disable a system manager (T-150b, D-330; migration
// 0339). One system manager asks; another confirms with a second step
// (`confirmSystemManagerRemovalWithSecondStep`, second-factor.ts), which
// makes the change; or someone cancels. The database checks who may ask,
// cancel and confirm for every writer. Install-wide, as system managers
// are (D-019): the list is shown to system managers only. Here rather than
// in a module of its own: one-request mode's start-up budget.

/** What the writer needs on 0339's table, beyond SELECT: asked, then confirmed or cancelled once. */
export const SYSTEM_MANAGER_REMOVAL_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    system_manager_removals: Object.freeze(["INSERT", "UPDATE"]),
    // S-290 (0428): requests to make a system manager, asked then confirmed or cancelled once.
    system_manager_grant_requests: Object.freeze(["INSERT", "UPDATE"]),
  });

/** How long a request stays open (0339). */
export const REMOVAL_OPEN_DAYS = 7;

export const REMOVAL_ACTIONS = Object.freeze(["demote", "disable"] as const);
export type RemovalAction = (typeof REMOVAL_ACTIONS)[number];

export interface OpenRemoval {
  readonly id: string;
  readonly userId: UserId;
  readonly userName: string;
  readonly userEmail: string;
  readonly action: RemovalAction;
  readonly requestedBy: UserId;
  readonly requestedByName: string;
  readonly requestedAt: string;
  readonly expiresAt: string;
}

function removalRefused<T>(code: string, message: string): Validated<T> {
  return { ok: false, issues: [issue([], code, message)] };
}

/**
 * Asks for `userId` to be demoted or disabled, by `requestedBy` (an active
 * system manager; the caller has checked the recent sign-in). One open
 * request per person and action (`already_asked`).
 */
export async function insertRemovalRequest(
  tx: Queryable,
  requestedBy: UserId,
  userId: UserId,
  action: RemovalAction,
): Promise<Validated<{ readonly id: string }>> {
  const id = randomUUID();
  try {
    // A request left past its seven days is closed first, so it never
    // blocks asking again (S-1612, as for making one below): it is no
    // longer listed, so nobody could cancel it.
    await tx.execute(sql`
      UPDATE public.system_manager_removals
      SET cancelled_by = ${requestedBy}::uuid, cancelled_at = now()
      WHERE user_id = ${userId}::uuid AND action = ${action}
        AND confirmed_at IS NULL AND cancelled_at IS NULL
        AND requested_at <= now() - make_interval(days => ${REMOVAL_OPEN_DAYS})`);
    await tx.execute(sql`
      INSERT INTO public.system_manager_removals (id, user_id, action, requested_by)
      VALUES (${id}::uuid, ${userId}::uuid, ${action}, ${requestedBy}::uuid)`);
    return { ok: true, value: Object.freeze({ id }) };
  } catch (error) {
    const lost = constraintOf(error);
    if (lost === "system_manager_removals_open") {
      return removalRefused(
        "already_asked",
        "This has been asked for already and waits for a confirmation.",
      );
    }
    if (lost === "system_manager_removals_subject") {
      return removalRefused(
        "cannot_remove",
        action === "demote"
          ? "Only a system manager can stop being one, and the first account always is one."
          : "Only an active system manager is disabled this way.",
      );
    }
    if (lost === "system_manager_removals_by") {
      return removalRefused("not_permitted", "Only an active system manager may ask for this.");
    }
    throw error;
  }
}

/** Cancels an open request; `unknown_removal` when there is no open one. */
export async function cancelRemovalRequest(
  tx: Queryable,
  removalId: string,
  cancelledBy: UserId,
): Promise<Validated<{ readonly userId: UserId; readonly action: RemovalAction }>> {
  if (!isUserId(removalId)) return removalRefused("unknown_removal", "There is no such request.");
  const own = await tx.rows<{ mine: boolean }>(sql`
    SELECT user_id = ${cancelledBy}::uuid AND requested_by <> ${cancelledBy}::uuid AS mine
    FROM public.system_manager_removals WHERE id = ${removalId}::uuid`);
  if (own[0]?.mine === true) {
    return removalRefused(
      "not_permitted",
      "Another system manager asked for this about you, so another must cancel it.",
    );
  }
  const rows = await tx.rows<{ user_id: UserId; action: RemovalAction }>(sql`
    UPDATE public.system_manager_removals
    SET cancelled_by = ${cancelledBy}::uuid, cancelled_at = now()
    WHERE id = ${removalId}::uuid AND confirmed_at IS NULL AND cancelled_at IS NULL
    RETURNING user_id::text AS user_id, action`);
  const row = rows[0];
  if (row === undefined) return removalRefused("unknown_removal", "There is no such open request.");
  return { ok: true, value: Object.freeze({ userId: row.user_id, action: row.action }) };
}

/** The open requests, oldest first (at most 100; there are rarely more than a few). */
export async function listOpenRemovals(q: Queryable): Promise<readonly OpenRemoval[]> {
  const rows = await q.rows<{
    id: string;
    user_id: UserId;
    user_name: string;
    user_email: string;
    action: RemovalAction;
    requested_by: UserId;
    requested_by_name: string;
    requested_at: string;
    expires_at: string;
  }>(sql`
    SELECT r.id::text AS id, r.user_id::text AS user_id, u.display_name AS user_name,
           u.email AS user_email, r.action, r.requested_by::text AS requested_by,
           a.display_name AS requested_by_name,
           to_char(r.requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS requested_at,
           to_char((r.requested_at + make_interval(days => ${REMOVAL_OPEN_DAYS}))
                   AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at
    FROM public.system_manager_removals r
    JOIN public.users u ON u.id = r.user_id
    JOIN public.users a ON a.id = r.requested_by
    WHERE r.confirmed_at IS NULL AND r.cancelled_at IS NULL
      AND r.requested_at > now() - make_interval(days => ${REMOVAL_OPEN_DAYS})
    ORDER BY r.requested_at, r.id
    LIMIT 100`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        userId: r.user_id,
        userName: r.user_name,
        userEmail: r.user_email,
        action: r.action,
        requestedBy: r.requested_by,
        requestedByName: r.requested_by_name,
        requestedAt: r.requested_at,
        expiresAt: r.expires_at,
      }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Requests to make a system manager (S-290, D-388; migration 0428). While
// another active system manager than the maker exists, one asks and a
// different one confirms (`makeSystemManagerWithSecondStep` confirms the
// open request in the transaction that makes them one); the only active
// system manager still makes a second alone.

export interface OpenGrantRequest {
  readonly id: string;
  readonly userId: UserId;
  readonly userName: string;
  readonly userEmail: string;
  readonly requestedBy: UserId;
  readonly requestedByName: string;
  readonly requestedAt: string;
  readonly expiresAt: string;
}

/** Whether an active system manager other than `userId` exists (then making one takes two). */
export async function anotherSystemManager(q: Queryable, userId: UserId): Promise<boolean> {
  const rows = await q.rows<{ other: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM public.users
                   WHERE system_admin AND disabled_at IS NULL AND id <> ${userId}::uuid) AS other`);
  return rows[0]?.other === true;
}

/** Asks for `userId` to be made a system manager; `already_asked` while one is open. */
export async function insertGrantRequest(
  tx: Queryable,
  requestedBy: UserId,
  userId: UserId,
): Promise<Validated<{ readonly id: string }>> {
  const id = randomUUID();
  try {
    // A request left past its seven days is closed first, so it never
    // blocks asking again (the review: the open index still counted it).
    await tx.execute(sql`
      UPDATE public.system_manager_grant_requests
      SET cancelled_by = ${requestedBy}::uuid, cancelled_at = now()
      WHERE user_id = ${userId}::uuid AND confirmed_at IS NULL AND cancelled_at IS NULL
        AND requested_at <= now() - make_interval(days => ${REMOVAL_OPEN_DAYS})`);
    await tx.execute(sql`
      INSERT INTO public.system_manager_grant_requests (id, user_id, requested_by)
      VALUES (${id}::uuid, ${userId}::uuid, ${requestedBy}::uuid)`);
    return { ok: true, value: Object.freeze({ id }) };
  } catch (error) {
    const lost = constraintOf(error);
    if (lost === "system_manager_grant_requests_open") {
      return removalRefused(
        "already_asked",
        "This has been asked for already and waits for a confirmation.",
      );
    }
    if (lost === "system_manager_grant_requests_subject") {
      return removalRefused(
        "cannot_make_system_manager",
        "Only an active account that isn't a system manager yet can be made one.",
      );
    }
    if (lost === "system_manager_grant_requests_by") {
      return removalRefused("not_permitted", "Only an active system manager may ask for this.");
    }
    throw error;
  }
}

/** Cancels an open request to make a system manager; `unknown_removal` when there is none. */
export async function cancelGrantRequest(
  tx: Queryable,
  requestId: string,
  cancelledBy: UserId,
): Promise<Validated<{ readonly userId: UserId }>> {
  if (!isUserId(requestId)) return removalRefused("unknown_removal", "There is no such request.");
  const rows = await tx.rows<{ user_id: UserId }>(sql`
    UPDATE public.system_manager_grant_requests
    SET cancelled_by = ${cancelledBy}::uuid, cancelled_at = now()
    WHERE id = ${requestId}::uuid AND confirmed_at IS NULL AND cancelled_at IS NULL
    RETURNING user_id::text AS user_id`);
  const row = rows[0];
  if (row === undefined) return removalRefused("unknown_removal", "There is no such open request.");
  return { ok: true, value: Object.freeze({ userId: row.user_id }) };
}

/** The open requests to make a system manager, oldest first (at most 100). */
export async function listOpenGrantRequests(q: Queryable): Promise<readonly OpenGrantRequest[]> {
  const rows = await q.rows<{
    id: string;
    user_id: UserId;
    user_name: string;
    user_email: string;
    requested_by: UserId;
    requested_by_name: string;
    requested_at: string;
    expires_at: string;
  }>(sql`
    SELECT r.id::text AS id, r.user_id::text AS user_id, u.display_name AS user_name,
           u.email AS user_email, r.requested_by::text AS requested_by,
           a.display_name AS requested_by_name,
           to_char(r.requested_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS requested_at,
           to_char((r.requested_at + make_interval(days => ${REMOVAL_OPEN_DAYS}))
                   AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at
    FROM public.system_manager_grant_requests r
    JOIN public.users u ON u.id = r.user_id
    JOIN public.users a ON a.id = r.requested_by
    WHERE r.confirmed_at IS NULL AND r.cancelled_at IS NULL
      AND r.requested_at > now() - make_interval(days => ${REMOVAL_OPEN_DAYS})
    ORDER BY r.requested_at, r.id
    LIMIT 100`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        userId: r.user_id,
        userName: r.user_name,
        userEmail: r.user_email,
        requestedBy: r.requested_by,
        requestedByName: r.requested_by_name,
        requestedAt: r.requested_at,
        expiresAt: r.expires_at,
      }),
    ),
  );
}

/** The addresses of every active system manager, for S-290's notices. */
export async function systemManagerAddresses(q: Queryable): Promise<readonly string[]> {
  const rows = await q.rows<{ email: string }>(sql`
    SELECT email FROM public.users WHERE system_admin AND disabled_at IS NULL ORDER BY email`);
  return Object.freeze(rows.map((r) => r.email));
}

// ---------------------------------------------------------------------------
// API keys (T-162b1, D-350; migration 0382). Here, beside the people's
// credentials, so one-request mode loads no module more (D-273).

/** An API key as staff see it: never its secret or hash. */
export interface ApiKeyRow {
  readonly id: string;
  readonly name: string;
  readonly hint: string;
  readonly rateScale: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly revokedBy: string | null;
  readonly revokedAt: string | null;
}

/** A key the public routes may accept: its hash, organization and scale. */
export interface ActiveApiKey {
  readonly id: string;
  readonly organizationId: string;
  readonly keyHash: string;
  readonly rateScale: number;
}

/** The most keys one organization keeps, revoked ones included. */
export const MAX_API_KEYS = 200;

const API_KEY_COLUMNS = sql`id::text AS id, name, hint, rate_scale AS "rateScale",
  created_by::text AS "createdBy",
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "createdAt",
  revoked_by::text AS "revokedBy",
  to_char(revoked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "revokedAt"`;

/** The organization's keys, newest first (at most `MAX_API_KEYS`). */
export async function listApiKeys(
  db: Queryable,
  organizationId: OrganizationId,
): Promise<readonly ApiKeyRow[]> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<ApiKeyRow>(sql`
    SELECT ${API_KEY_COLUMNS} FROM public.api_keys
    WHERE organization_id = ${organizationId}::uuid
    ORDER BY created_at DESC, id
    LIMIT ${MAX_API_KEYS}::integer`);
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}

/** Saves a new key (its hash only). False when the organization has `MAX_API_KEYS` already. */
export async function insertApiKey(
  db: Queryable,
  key: {
    readonly organizationId: OrganizationId;
    readonly id: string;
    readonly name: string;
    readonly keyHash: string;
    readonly hint: string;
    readonly rateScale: number;
    readonly createdBy: string;
  },
): Promise<ApiKeyRow | undefined> {
  const [count] = await db.rows<{ n: number }>(sql`
    SELECT count(*)::integer AS n FROM public.api_keys
    WHERE organization_id = ${key.organizationId}::uuid`);
  if ((count?.n ?? 0) >= MAX_API_KEYS) return undefined;
  const [row] = await db.rows<ApiKeyRow>(sql`
    INSERT INTO public.api_keys
      (organization_id, id, name, key_hash, hint, rate_scale, created_by)
    VALUES (${key.organizationId}::uuid, ${key.id}::uuid, ${key.name}, ${key.keyHash},
            ${key.hint}, ${key.rateScale}, ${key.createdBy}::uuid)
    RETURNING ${API_KEY_COLUMNS}`);
  if (row === undefined) throw new Error("the key was not saved");
  return Object.freeze({ ...row });
}

/** Revokes the organization's key; undefined when there is no such key, or it is revoked already. */
export async function revokeApiKey(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  userId: string,
): Promise<ApiKeyRow | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(id)) return undefined;
  const [row] = await db.rows<ApiKeyRow>(sql`
    UPDATE public.api_keys SET revoked_by = ${userId}::uuid, revoked_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${id}::uuid AND revoked_at IS NULL
    RETURNING ${API_KEY_COLUMNS}`);
  return row === undefined ? undefined : Object.freeze({ ...row });
}

/** Every key not revoked, of every organization (the public routes' book, D-350). */
export async function readActiveApiKeys(db: Queryable): Promise<readonly ActiveApiKey[]> {
  const rows = await db.rows<ActiveApiKey>(sql`
    SELECT id::text AS id, organization_id::text AS "organizationId", key_hash AS "keyHash",
           rate_scale AS "rateScale"
    FROM public.api_keys WHERE revoked_at IS NULL
    ORDER BY created_at DESC, id
    LIMIT 100000`);
  return Object.freeze(rows.map((r) => Object.freeze({ ...r })));
}
