/**
 * Roles, sites and System settings through the service (T-041, D-072,
 * D-019, D-025, D-036).
 *
 * - **Granting and revoking roles.** System managers grant any built-in role
 *   in any organization, on one site or on every site of it, for the whole
 *   catalog or for one unit's subtree. Site managers grant and revoke roles
 *   below site manager on the sites they manage (`site.people`), one site at
 *   a time; only system managers appoint site managers or grant a role on
 *   every site (D-025: system managers decide which sites each person can
 *   use). The person must be a member of the organization; another
 *   organization's member and an unknown person get the same
 *   `unknown_person`. `siteId` and `scope` must be given, as `null` for
 *   every site or the whole catalog, so leaving one out never widens a
 *   grant. A role change first checks the actor and the person without
 *   locks, then locks both user rows `FOR NO KEY UPDATE` in ID order
 *   (`lockPeopleForRoleChange`; one row when they are the same person) and
 *   checks again: writes in flight that checked the person's roles finish
 *   before it, every write after it sees it, two changes naming the same
 *   two people wait for each other instead of deadlocking, and nobody's row
 *   is locked for a person who isn't a member.
 * - **Sites and System settings** are system managers' only (D-019):
 *   creating and renaming sites, and reading or changing System settings.
 *   Everyone else is refused before anything is read.
 * - **The sites a person sees** (`listMySites`): every site for a system
 *   manager, else the sites they hold a role on, in any organization they
 *   belong to (the site selector, T-045).
 *
 * Every refusal is one of a few fixed messages naming no person, site or
 * record.
 */
import { randomUUID } from "node:crypto";
import {
  BUILT_IN_ROLES,
  ROLE_PERMISSIONS,
  grantPermissions,
  isBuiltInRole,
  isCustomRoleKey,
  isOrganizationId,
  isRecordId,
  isSiteId,
  isUserId,
  issue,
  newRecordId,
  newSiteId,
  pathSiteNameIssue,
  suggestPathSiteName,
  mayManageRole,
  permits,
  validateEadSettings,
  type Access,
  type OrganizationId,
  type RecordId,
  type ExhibitGrant,
  type RoleGrant,
  type Site,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  DEFAULT_ASSIGNMENT_PAGE,
  MAX_ASSIGNMENT_PAGE,
  deleteRoleAssignment,
  insertPeopleEvent,
  insertRoleAssignment,
  insertSite,
  listStoredPathSites,
  storedPathSiteNames,
  writeSitePublicPath,
  isAssignmentCursor,
  isMember,
  listRoleAssignments,
  lockPeopleForRoleChange,
  lockRecord,
  memberGrants,
  readRecordPlace,
  readCustomRole,
  readRoleAssignment,
  readSite,
  readOrganizationTimeZone,
  readApprovalStep,
  writeApprovalStep,
  type ApprovalStep,
  readEadSettings,
  writeEadSettings,
  type StoredEadSettings,
  readSystemSettings as readStoredSettings,
  renameSite as renameStoredSite,
  sitesForPerson,
  writeOrganizationTimeZone,
  writePublicAccess,
  writeSystemSettings,
  type Queryable,
  type RoleAssignment,
  type RoleAssignmentPage,
  type SiteChoice,
  type StoredSystemSettings,
  pagesDraftDocument,
  writeDesignDraft,
} from "@oculus/db";
import { RecordAccess, actorUser, notPermitted, readAccess, readExhibitAccess } from "./access.js";
import { isAssistantRequest } from "./assistant.js";
import type { ServiceContext, ServiceResult } from "./service.js";

/** Runs one operation in its transaction (service.ts's `run`). */
export type Runner = <T>(
  operation: string,
  context: unknown,
  work: (
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ) => Promise<ServiceResult<T>>,
) => Promise<ServiceResult<T>>;

/** A role to grant. */
export interface RoleRequest {
  /** A member of the session's organization. */
  readonly userId: string;
  /** A built-in role, or one of the organization's custom roles (T-041a). */
  readonly role: string;
  /** One site of the organization, or `null` for every site (system managers only). */
  readonly siteId: string | null;
  /** An archival unit whose subtree it covers, or `null` for the whole catalog. */
  readonly scope: string | null;
}

/** What `myAccess` returns: the actor's own roles, for the screens. */
export interface MyAccess {
  readonly systemManager: boolean;
  readonly grants: readonly RoleGrant[];
  /** The exhibits they may edit and nothing else of those sites (T-207f). */
  readonly exhibits?: readonly ExhibitGrant[];
}

export interface AdminOperations {
  /** The actor's own system manager flag and grants in the session's organization. */
  myAccess(context: ServiceContext): Promise<ServiceResult<MyAccess>>;
  /** The sites the actor may open (D-019): all for a system manager. */
  listMySites(context: ServiceContext): Promise<ServiceResult<readonly SiteChoice[]>>;
  /**
   * Grants a role (module header for who may). **Internal** (T-048, D-084):
   * no fresh re-entry check and no change-log line; routes and screens use
   * `grantPersonRole` (people.ts). Kept for set-up code and tests.
   */
  grantRole(context: ServiceContext, request: unknown): Promise<ServiceResult<RoleAssignment>>;
  /**
   * Revokes a role assignment by its ID. **Internal** (T-048, D-084): routes
   * use `revokePersonRole` (people.ts), which checks a fresh re-entry and logs.
   */
  revokeRole(
    context: ServiceContext,
    assignmentId: string,
  ): Promise<ServiceResult<{ readonly revoked: string }>>;
  /**
   * The organization's role assignments the actor may manage, oldest first,
   * a page at a time: all for a system manager; for a site manager, those on
   * the sites they manage (not those on every site, which only system
   * managers change). `options.after` is the previous page's `next`;
   * `options.limit` 1 to 1000 (default 200).
   */
  listRoleAssignments(
    context: ServiceContext,
    options?: unknown,
  ): Promise<ServiceResult<RoleAssignmentPage>>;
  /**
   * Makes a site (system managers): in `organizationId`, or the session's
   * organization. `publicPath` is its public path name on shared hosting
   * (D-230, D-289): a name, `null` for none, or left out to have one
   * suggested from the site's name (S-197).
   */
  createSite(
    context: ServiceContext,
    request: unknown,
    options?: PathSiteOptions,
  ): Promise<ServiceResult<Site & { readonly publicPath: string | null }>>;
  /**
   * Gives a site its public path name, or takes it away (`null`), for
   * system managers (S-197, D-289). The old name keeps sending old links on.
   */
  setSitePublicPath(
    context: ServiceContext,
    request: unknown,
    options?: PathSiteOptions,
  ): Promise<ServiceResult<SitePublicPath>>;
  /** Every site's public path name, for system managers (S-197). */
  listSitePublicPaths(context: ServiceContext): Promise<ServiceResult<readonly SitePublicPath[]>>;
  /** Renames a site (system managers). */
  renameSite(context: ServiceContext, request: unknown): Promise<ServiceResult<Site>>;
  /** System settings (system managers). */
  readSystemSettings(context: ServiceContext): Promise<ServiceResult<StoredSystemSettings>>;
  /** Replaces System settings (system managers), from `expectedVersion` (0 before the first change). */
  changeSystemSettings(
    context: ServiceContext,
    settings: unknown,
    options: unknown,
  ): Promise<ServiceResult<StoredSystemSettings>>;
  /**
   * The session's organization's time zone and its local day (T-034e,
   * D-103): anyone with access to the organization may read it.
   */
  /** The organization's approval step (T-035a, D-137): anyone in it may read it. */
  readApprovalStep(context: ServiceContext): Promise<ServiceResult<ApprovalStep>>;
  /** Turns the approval step on or off: system managers only, in the change log. */
  changeApprovalStep(
    context: ServiceContext,
    required: unknown,
  ): Promise<ServiceResult<ApprovalStep>>;
  readOrganizationTimeZone(
    context: ServiceContext,
  ): Promise<ServiceResult<{ timeZone: string; today: string }>>;
  /** Sets the session's organization's time zone (system managers, D-072). */
  changeOrganizationTimeZone(
    context: ServiceContext,
    timeZone: unknown,
  ): Promise<ServiceResult<{ timeZone: string; today: string }>>;
  /**
   * The session's organization's EAD settings (S-071b): its agency and
   * country codes, its name in EAD files and the language of its
   * descriptions, with their version (system managers).
   */
  readEadSettings(context: ServiceContext): Promise<ServiceResult<StoredEadSettings>>;
  /**
   * Replaces them (system managers), from `expectedVersion` (0 before the
   * first change), checked by core's `validateEadSettings`; every change is
   * in the change log. Every later export's header carries them.
   */
  changeEadSettings(
    context: ServiceContext,
    settings: unknown,
    options: unknown,
  ): Promise<ServiceResult<StoredEadSettings>>;
}

function refusal<T>(path: (string | number)[], code: string, message: string): ServiceResult<T> {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_PERSON = "There is no such member of this organization.";
const UNKNOWN_SITE = "There is no such site.";
const UNKNOWN_ASSIGNMENT = "There is no such role assignment.";

/** An own data property, never a getter's result or a proxy trap's. */
export function own(input: unknown, key: string): unknown {
  if (typeof input !== "object" || input === null) return undefined;
  try {
    const d = Object.getOwnPropertyDescriptor(input, key);
    return d !== undefined && "value" in d ? (d.value as unknown) : undefined;
  } catch {
    return undefined;
  }
}

/** Only `keys`, as own string keys of a plain object. */
export function hasOnly(input: unknown, keys: readonly string[]): boolean {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return false;
  try {
    const proto: unknown = Object.getPrototypeOf(input);
    if (proto !== Object.prototype && proto !== null) return false;
    return Reflect.ownKeys(input).every((k) => typeof k === "string" && keys.includes(k));
  } catch {
    return false;
  }
}

/** The sites on which `access` may manage people (every site: `"all"`). */
export function managedSites(access: Access): "all" | ReadonlySet<SiteId> {
  if (access.systemManager) return "all";
  const sites = new Set<SiteId>();
  for (const g of access.grants) {
    // Whoever holds `site.people` for the whole site: a site manager, or a
    // custom role that manages people (S-067, D-194).
    if (!grantPermissions(g).includes("site.people") || g.scope !== null) continue;
    if (g.siteId === null) return "all";
    sites.add(g.siteId);
  }
  return sites;
}

/**
 * Whether `access` may grant or revoke this kind of assignment (core's
 * `mayManageRole`): site managers and roles on every site are system
 * managers' (D-025); a custom role that manages people grants only roles
 * holding no more than it does (S-067, D-194). `permissions` is the role's,
 * as stored now (`roleHolds`); `undefined` (no such role) is never managed.
 */
export function mayManage(
  access: Access,
  role: string,
  permissions: readonly string[] | undefined,
  siteId: SiteId | null,
): boolean {
  if (permissions === undefined) return access.systemManager;
  return mayManageRole(access, role, permissions, siteId);
}

/** What a role holds: a built-in role's permissions, or the organization's custom role's; `undefined` for neither. */
export async function roleHolds(
  tx: Queryable,
  org: OrganizationId,
  role: string,
): Promise<readonly string[] | undefined> {
  if (isBuiltInRole(role)) return ROLE_PERMISSIONS[role];
  if (!isCustomRoleKey(role)) return undefined;
  return (await readCustomRole(tx, org, role))?.permissions;
}

interface Who {
  readonly organizationId: OrganizationId;
  readonly actor: string;
}

/**
 * Whether a site manager sees a member with their details (D-084, T-064):
 * the member holds a role on one of the sites the manager manages (`managed`,
 * from `managedSites`; "all" meaning every site of the organization), or a
 * whole-catalog role on every site (`siteId` and `scope` null), which
 * includes the manager's own (John, 2026-11-25; S-042). A role on every site
 * scoped to one unit doesn't count for any site manager (S-050: neither
 * here nor in `listMembers`). The one rule for the people list, a person's page and a grant's target;
 * `listMembers` asks the same in SQL. No managed site: no one.
 */
export function holdsRoleOn(
  grants: readonly { readonly siteId: SiteId | null; readonly scope?: string | null }[],
  managed: "all" | ReadonlySet<SiteId>,
): boolean {
  if (managed !== "all" && managed.size === 0) return false;
  return grants.some((g) =>
    g.siteId === null
      ? g.scope === null || g.scope === undefined
      : managed === "all" || managed.has(g.siteId),
  );
}

/**
 * Whether the actor may already see the member as a grant's target (John,
 * Q-10, T-064): a system manager anyone; a site manager only someone
 * `holdsRoleOn` a site they manage. Anyone else, the role-less included,
 * answers as a missing person: a site manager can't make someone visible by
 * giving them a small role.
 */
async function seenBy(
  tx: Queryable,
  org: OrganizationId,
  access: Access,
  userId: UserId,
): Promise<boolean> {
  if (access.systemManager) return true;
  return holdsRoleOn(await memberGrants(tx, org, userId), managedSites(access));
}

/**
 * Checks the role an invitation is to give (S-473) as `grantRoleIn` checks a
 * grant, before there is a person to give it to: that the inviter may give
 * it on that site now, and that the role, the site and the unit are there.
 * The database checks again when the invitation is accepted.
 */
export async function checkInvitedRole(
  tx: Queryable,
  who: Who,
  request: unknown,
): Promise<ServiceResult<{ role: string; siteId: SiteId | null; scope: RecordId | null }>> {
  const org = who.organizationId;
  if (
    !hasOnly(request, ["role", "siteId", "scope"]) ||
    !Object.hasOwn(request as object, "siteId") ||
    !Object.hasOwn(request as object, "scope")
  ) {
    return refusal(
      ["grant"],
      "invalid_request",
      "The role to give is role, siteId (or null for every site) and scope (or null for the whole catalog).",
    );
  }
  const role = own(request, "role");
  const siteId = own(request, "siteId");
  const scope = own(request, "scope");
  if (siteId !== null && !isSiteId(siteId)) {
    return refusal(["grant", "siteId"], "invalid_id", "A site ID is a lowercase version 4 UUID.");
  }
  if (scope !== null && !isRecordId(scope)) {
    return refusal(["grant", "scope"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
  }
  const access = await readAccess(tx, org, who.actor);
  if (!access.ok) return access;
  if (!mayManage(access.value, "", [], siteId)) return notPermitted();
  const holds =
    typeof role === "string" && (isBuiltInRole(role) || isCustomRoleKey(role))
      ? await roleHolds(tx, org, role)
      : undefined;
  if (typeof role !== "string" || holds === undefined) {
    return refusal(
      ["grant", "role"],
      "unknown_role",
      `A role is one of ${BUILT_IN_ROLES.join(", ")}, or one of the organization's own.`,
    );
  }
  if (!mayManage(access.value, role, holds, siteId)) return notPermitted();
  if ((role === "site_manager" || holds.includes("site.people")) && scope !== null) {
    return refusal(
      ["grant", "scope"],
      "whole_catalog_only",
      "A role that manages people manages a whole site, never one collection.",
    );
  }
  if (siteId !== null && (await readSite(tx, org, siteId)) === undefined) {
    return refusal(["grant", "siteId"], "unknown_site", UNKNOWN_SITE);
  }
  if (scope !== null) {
    const place = await readRecordPlace(tx, org, scope);
    const onSite =
      place !== undefined && (siteId === null ? place.siteId !== null : place.siteId === siteId);
    // Whoever invites views every record of the site: a system manager, or
    // its site manager (S-3330). Anyone else is told nothing about the unit.
    if (
      !onSite ||
      !(
        access.value.systemManager ||
        access.value.grants.some(
          (g) =>
            g.role === "site_manager" &&
            g.scope === null &&
            (g.siteId === null || g.siteId === siteId),
        )
      )
    ) {
      return refusal(["grant", "scope"], "unknown_record", "The organization has no such record.");
    }
    if (place.kind !== "archival_unit") {
      return refusal(
        ["grant", "scope"],
        "not_a_unit",
        "A role is granted for a fonds, series, collection, file or item.",
      );
    }
  }
  return { ok: true, value: Object.freeze({ role, siteId, scope }) };
}

/** Grants a role in the caller's transaction (`grantRole`'s rules; the people service adds its log). */
export async function grantRoleIn(
  tx: Queryable,
  who: Who,
  request: unknown,
): Promise<ServiceResult<RoleAssignment>> {
  const org = who.organizationId;
  if (!hasOnly(request, ["userId", "role", "siteId", "scope"])) {
    return refusal(
      ["request"],
      "invalid_request",
      "A role grant is userId, role, siteId (or null) and scope (or null).",
    );
  }
  if (!Object.hasOwn(request as object, "siteId") || !Object.hasOwn(request as object, "scope")) {
    return refusal(
      ["request"],
      "invalid_request",
      "Name the site and the scope, each null for every site or the whole catalog.",
    );
  }
  const userId = own(request, "userId");
  const role = own(request, "role");
  const siteId = own(request, "siteId");
  const scope = own(request, "scope");
  if (!isUserId(userId)) {
    return refusal(["userId"], "invalid_id", "A person's ID is a lowercase version 4 UUID.");
  }
  // A built-in role, or one of the organization's custom roles (T-041a,
  // D-121): looked up below, once the actor is known, so nobody learns
  // another organization's role names (each organization's are its own).
  if (!isBuiltInRole(role) && !isCustomRoleKey(role)) {
    return refusal(
      ["role"],
      "unknown_role",
      `A role is one of ${BUILT_IN_ROLES.join(", ")}, or one of the organization's own.`,
    );
  }
  if (siteId !== null && !isSiteId(siteId)) {
    return refusal(["siteId"], "invalid_id", "A site ID is a lowercase version 4 UUID.");
  }
  if (scope !== null && !isRecordId(scope)) {
    return refusal(["scope"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
  }
  // A first look without locks: who the actor is and whether the
  // person is a member, before any row is locked.
  const first = await readAccess(tx, org, who.actor, { lock: false });
  if (!first.ok) return first;
  // Whether they may grant roles here at all first (nobody learns another
  // organization's role names), then what this role holds.
  if (!mayManage(first.value, "", [], siteId)) return notPermitted();
  const holds = await roleHolds(tx, org, role);
  if (holds === undefined) {
    return refusal(
      ["role"],
      "unknown_role",
      `A role is one of ${BUILT_IN_ROLES.join(", ")}, or one of the organization's own.`,
    );
  }
  if (!mayManage(first.value, role, holds, siteId)) return notPermitted();
  // Managing people is held for a whole site only (`site.people` counts
  // only from a grant without a scope): a site manager's role, and a
  // custom role that manages people (S-067).
  if ((role === "site_manager" || holds.includes("site.people")) && scope !== null) {
    return refusal(
      ["scope"],
      "whole_catalog_only",
      "A role that manages people manages a whole site, never one collection.",
    );
  }
  if (!(await isMember(tx, org, userId)) || !(await seenBy(tx, org, first.value, userId))) {
    return refusal(["userId"], "unknown_person", UNKNOWN_PERSON);
  }
  // Then both people's rows, in ID order, and the same checks again
  // under the locks: the person's roles change one at a time (after
  // any write in flight that checked them), and the actor's can't
  // change before COMMIT.
  await lockPeopleForRoleChange(tx, [first.userId, userId]);
  const access = await readAccess(tx, org, who.actor);
  if (!access.ok) return access;
  // The role as it stands now: a change of it locks its holders' rows,
  // this actor's among them when it is their own (so it is settled here).
  const holdsNow = await roleHolds(tx, org, role);
  if (!mayManage(access.value, role, holdsNow, siteId)) return notPermitted();
  if (!(await isMember(tx, org, userId)) || !(await seenBy(tx, org, access.value, userId))) {
    return refusal(["userId"], "unknown_person", UNKNOWN_PERSON);
  }
  if (siteId !== null && (await readSite(tx, org, siteId)) === undefined) {
    return refusal(["siteId"], "unknown_site", UNKNOWN_SITE);
  }
  if (scope !== null) {
    // The unit must be on the grant's site (any site of the
    // organization for a grant on every site), for everyone, and one
    // the actor may view. Anything else is answered exactly as a unit
    // that doesn't exist, before its kind is looked at, so the answer
    // says nothing about records the actor can't see (D-074 review).
    // The arrangement lock (for scoped grants) and then the unit's
    // row FOR SHARE hold its site and place until COMMIT.
    const unknownScope = refusal<RoleAssignment>(
      ["scope"],
      "unknown_record",
      "The organization has no such record.",
    );
    const checker = new RecordAccess(tx, org, access.value);
    await checker.settle();
    const locked = await lockRecord(tx, org, scope, "share");
    const place = locked === undefined ? undefined : await readRecordPlace(tx, org, scope);
    if (place === undefined) return unknownScope;
    const onSite = siteId === null ? place.siteId !== null : place.siteId === siteId;
    if (!onSite) return unknownScope;
    if (!access.value.systemManager) {
      const hidden = await checker.onRecord(
        {
          kind: place.kind,
          id: scope,
          parentId: place.parentId,
          represents: place.represents,
          siteId: place.siteId,
        },
        [],
      );
      if (hidden) return unknownScope;
    }
    if (place.kind !== "archival_unit") {
      return refusal(
        ["scope"],
        "not_a_unit",
        "A role is granted for a fonds, series, collection, file or item.",
      );
    }
  }
  return insertRoleAssignment(tx, {
    id: newRecordId(),
    organizationId: org,
    userId,
    role,
    siteId: siteId,
    scope: scope,
    grantedBy: access.userId,
  });
}

/** Revokes a role assignment in the caller's transaction (`revokeRole`'s rules); returns the assignment revoked. */
export async function revokeRoleIn(
  tx: Queryable,
  who: Who,
  assignmentId: string,
): Promise<ServiceResult<RoleAssignment>> {
  const org = who.organizationId;
  if (!isRecordId(assignmentId)) {
    return refusal(
      ["assignmentId"],
      "invalid_id",
      "An assignment ID is a lowercase version 4 UUID.",
    );
  }
  const first = await readAccess(tx, org, who.actor, { lock: false });
  if (!first.ok) return first;
  const unknown = refusal<RoleAssignment>(
    ["assignmentId"],
    "unknown_assignment",
    UNKNOWN_ASSIGNMENT,
  );
  const seen = await readRoleAssignment(tx, org, assignmentId);
  // One the actor can't manage is answered as one that doesn't exist.
  if (
    seen === undefined ||
    !mayManage(first.value, seen.role, await roleHolds(tx, org, seen.role), seen.siteId)
  ) {
    return unknown;
  }
  // Both people's rows in ID order (grantRole), then the checks again.
  await lockPeopleForRoleChange(tx, [first.userId, seen.userId]);
  const access = await readAccess(tx, org, who.actor);
  if (!access.ok) return access;
  const found = await readRoleAssignment(tx, org, assignmentId);
  if (
    found?.userId !== seen.userId ||
    !mayManage(access.value, found.role, await roleHolds(tx, org, found.role), found.siteId)
  ) {
    return unknown;
  }
  if (!(await deleteRoleAssignment(tx, org, assignmentId))) return unknown;
  return { ok: true, value: found };
}

/** A site's public path name (S-197, D-289). */
export interface SitePublicPath {
  readonly organizationId: OrganizationId;
  readonly siteId: SiteId;
  readonly publicPath: string | null;
}

/**
 * Path names the server's own settings file holds (`OCULUS_PATH_SITES`,
 * D-230): they win on a clash, so Oculus never gives one of these names to
 * another site, and a site listed there is changed there.
 */
export interface PathSiteOptions {
  readonly fixed?: readonly { readonly name: string; readonly siteId: string }[];
  /**
   * Whether this install serves sites at a path (behind the PHP front, with
   * a public reader). Only then does a new site get a name suggested from
   * its own when none is asked for; elsewhere sites keep D-052's host of
   * their own and nothing is stored unless asked.
   */
  readonly suggest?: boolean;
  /**
   * Whether a new site starts with the starter page set (S-195, D-303):
   * eight pages, the main and footer menus and a footer, saved as the
   * site's design drafts for a manager to fill in and publish. The staff
   * API and the Claude connector ask for it; left out, a site starts empty.
   */
  readonly starter?: boolean;
}

/** Refused when the settings file lists the site: its address is changed there. */
function fixedSiteRefusal(
  siteId: string,
  fixed: PathSiteOptions["fixed"],
): ServiceResult<never> | undefined {
  const own = fixed?.find((f) => f.siteId === siteId);
  if (own === undefined) return undefined;
  return refusal(
    ["publicPath"],
    "public_path_fixed",
    `This site's public address (/${own.name}/) is set in the server's settings file (OCULUS_PATH_SITES). Change it there, or take it out there first.`,
  );
}

/** The problem with `name` as a path name (core's rules, then the settings file's names). */
function pathNameRefusal(
  name: unknown,
  fixed: PathSiteOptions["fixed"],
): ServiceResult<never> | undefined {
  const bad = pathSiteNameIssue(name, ["publicPath"]);
  if (bad !== undefined) return refusal([...bad.path], bad.code, bad.message);
  if (fixed?.some((f) => f.name === name)) {
    return refusal(
      ["publicPath"],
      "public_path_taken",
      `Another site's public address is already "${String(name)}". Choose another name.`,
    );
  }
  return undefined;
}

export function adminOperations(run: Runner): AdminOperations {
  /** Refused unless the actor is an active system manager. */
  async function systemManager(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<ServiceResult<UserId>> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!permits(access.value, "system.settings", { on: "organization" })) return notPermitted();
    return { ok: true, value: access.userId };
  }

  /**
   * Who may make a site, or rename and address this one (S-3340, D-1505): a
   * system manager; a site manager (the built-in role, for a whole site) one
   * more, and their own. A site out of reach answers as a missing one.
   */
  async function siteKeeper(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    request?: unknown,
  ): Promise<ServiceResult<{ readonly userId: UserId; readonly system: boolean }>> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    const a = access.value;
    if (permits(a, "system.settings", { on: "organization" })) {
      return { ok: true, value: { userId: access.userId, system: true } };
    }
    const keeps = (siteId: SiteId | null): boolean =>
      a.grants.some(
        (g) =>
          g.role === "site_manager" &&
          g.scope === null &&
          grantPermissions(g).includes("site.people") &&
          (siteId === null || g.siteId === null || g.siteId === siteId),
      );
    // A person's own decision, never Claude's: a new site would be outside
    // the sites Claude was given (D-210).
    if (!keeps(null) || (await isAssistantRequest(tx))) return notPermitted();
    if (request !== undefined) {
      const siteId = own(request, "siteId");
      const organizationId = own(request, "organizationId") ?? who.organizationId;
      if (organizationId !== who.organizationId || !isSiteId(siteId) || !keeps(siteId)) {
        return refusal(["siteId"], "unknown_site", UNKNOWN_SITE);
      }
    }
    return { ok: true, value: { userId: access.userId, system: false } };
  }

  return {
    async myAccess(context) {
      return run("myAccess", context, async (tx, who) => {
        const access = await readExhibitAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        return {
          ok: true,
          value: Object.freeze({
            systemManager: access.value.systemManager,
            grants: access.value.grants,
            ...(access.value.exhibits === undefined ? {} : { exhibits: access.value.exhibits }),
          }),
        };
      });
    },

    async listMySites(context) {
      return run("listMySites", context, async (tx, who) => {
        const userId = actorUser(who.actor);
        if (userId === undefined) return notPermitted();
        return { ok: true, value: await sitesForPerson(tx, userId) };
      });
    },

    async grantRole(context, request) {
      return run("grantRole", context, (tx, who) => grantRoleIn(tx, who, request));
    },

    async revokeRole(context, assignmentId) {
      return run("revokeRole", context, async (tx, who) => {
        const revoked = await revokeRoleIn(tx, who, assignmentId);
        return revoked.ok
          ? { ok: true, value: Object.freeze({ revoked: revoked.value.id }) }
          : revoked;
      });
    },

    async listRoleAssignments(context, options) {
      return run("listRoleAssignments", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const sites = managedSites(access.value);
        if (sites !== "all" && sites.size === 0) return notPermitted();
        if (options !== undefined && !hasOnly(options, ["after", "limit"])) {
          return refusal(["options"], "invalid_request", "The options are after and limit.");
        }
        const after = own(options, "after") ?? null;
        if (after !== null && !isAssignmentCursor(after)) {
          return refusal(
            ["options", "after"],
            "invalid_cursor",
            "This is not where a page of role assignments ends.",
          );
        }
        const limit = own(options, "limit") ?? DEFAULT_ASSIGNMENT_PAGE;
        if (
          typeof limit !== "number" ||
          !Number.isInteger(limit) ||
          limit < 1 ||
          limit > MAX_ASSIGNMENT_PAGE
        ) {
          return refusal(
            ["options", "limit"],
            "invalid_limit",
            `A page holds 1 to ${String(MAX_ASSIGNMENT_PAGE)} role assignments.`,
          );
        }
        // A site manager sees the assignments on the sites they manage, and
        // not those on every site: only system managers change those.
        return {
          ok: true,
          value: await listRoleAssignments(tx, who.organizationId, {
            ...(sites === "all" ? {} : { siteIds: [...sites] }),
            // A site manager, even on every site, manages neither site
            // managers nor grants on every site. Someone who manages people
            // through a custom role (S-067) is shown the same and may revoke
            // fewer of them (`mayManage`).
            ...(access.value.systemManager
              ? {}
              : { siteSpecificOnly: true, exceptRole: "site_manager" as const }),
            after,
            limit,
          }),
        };
      });
    },

    async createSite(context, request, options) {
      return run("createSite", context, async (tx, who) => {
        const allowed = await siteKeeper(tx, who);
        if (!allowed.ok) return allowed;
        if (!hasOnly(request, ["organizationId", "name", "publicPath"])) {
          return refusal(
            ["request"],
            "invalid_request",
            "A new site is a name, an organizationId and (if wanted) a publicPath.",
          );
        }
        const organizationId = own(request, "organizationId") ?? who.organizationId;
        if (!isOrganizationId(organizationId)) {
          return refusal(
            ["organizationId"],
            "invalid_organization",
            "An organization ID is a lowercase version 4 UUID.",
          );
        }
        // A site manager's is in the organization they work in, and theirs.
        if (!allowed.value.system && organizationId !== who.organizationId) return notPermitted();
        const id = newSiteId();
        const asked = own(request, "publicPath");
        if (asked !== undefined && asked !== null) {
          const bad = pathNameRefusal(asked, options?.fixed);
          if (bad !== undefined) return bad;
        }
        const made = await insertSite(tx, { id, organizationId, name: own(request, "name") });
        if (!made.ok) return made;
        const { userId, system } = allowed.value;
        const { keepSiteCreation } = await import("@oculus/db/on-demand");
        await keepSiteCreation(tx, organizationId, id, userId);
        if (!system) {
          // Theirs from the start, as given by themselves (1505), and closed
          // to visitors until they open it.
          const given = await insertRoleAssignment(tx, {
            id: newRecordId(),
            organizationId,
            userId,
            role: "site_manager",
            siteId: id,
            scope: null,
            grantedBy: userId,
          });
          if (!given.ok) return given;
          await insertPeopleEvent(tx, {
            id: newRecordId(),
            organizationId,
            actorId: userId,
            subjectId: userId,
            kind: "role_granted",
            role: "site_manager",
            siteId: id,
            scope: null,
          });
          const closed = await writePublicAccess(tx, organizationId, id, "restricted", 0, userId);
          if (!closed.ok) return closed;
        }
        // Left out: a name suggested from the site's, never one in use
        // (current or former) nor one the settings file holds (S-197).
        let publicPath: string | null = null;
        if (asked === undefined && options?.suggest === true) {
          const stored = new Set(await storedPathSiteNames(tx));
          for (const f of options.fixed ?? []) stored.add(f.name);
          publicPath = suggestPathSiteName(made.value.name, (n) => stored.has(n)) ?? null;
        } else if (typeof asked === "string") {
          publicPath = asked;
        }
        if (publicPath !== null) {
          const written = await writeSitePublicPath(
            tx,
            organizationId,
            id,
            publicPath,
            allowed.value.userId,
          );
          if (!written.ok) return written;
        }
        if (options?.starter === true) {
          // Drafts only (D-149): nothing with a placeholder in it is public
          // until a manager publishes it.
          // Loaded on demand: only making a site needs it (S-188's budget).
          const { starterSite } = await import("@oculus/core/starter-site");
          const starter = starterSite(randomUUID);
          const { lockSitePages, saveWholePages } = await import("./site-page-changes.js");
          await lockSitePages(tx, organizationId, id);
          await saveWholePages(tx, organizationId, id, starter.pages, allowed.value.userId);
          const parts = [
            ["pages", pagesDraftDocument(starter.pages)],
            ["menus", starter.menus],
            ["header_footer", starter.headerFooter],
          ] as const;
          for (const [part, document] of parts) {
            const drafted = await writeDesignDraft(
              tx,
              organizationId,
              id,
              part,
              { document, basedOn: 0 },
              0,
              allowed.value.userId,
            );
            if (!drafted.ok) return drafted;
          }
        }
        return { ok: true, value: Object.freeze({ ...made.value, publicPath }) };
      });
    },

    async setSitePublicPath(context, request, options) {
      return run("setSitePublicPath", context, async (tx, who) => {
        const allowed = await siteKeeper(tx, who, request);
        if (!allowed.ok) return allowed;
        if (!hasOnly(request, ["organizationId", "siteId", "publicPath"])) {
          return refusal(
            ["request"],
            "invalid_request",
            "A public address change is siteId, publicPath (a name, or null for none) and (if not the session's) organizationId.",
          );
        }
        const organizationId = own(request, "organizationId") ?? who.organizationId;
        const siteId = own(request, "siteId");
        if (!isOrganizationId(organizationId) || !isSiteId(siteId)) {
          return refusal(["siteId"], "unknown_site", UNKNOWN_SITE);
        }
        if ((await readSite(tx, organizationId, siteId)) === undefined) {
          return refusal(["siteId"], "unknown_site", UNKNOWN_SITE);
        }
        const asked = own(request, "publicPath");
        if (asked === undefined) {
          return refusal(
            ["publicPath"],
            "invalid_request",
            "Say the new name, or null to take the address away.",
          );
        }
        // null takes the address away; a site the settings file lists is
        // changed only there either way.
        const bad =
          fixedSiteRefusal(siteId, options?.fixed) ??
          (asked === null ? undefined : pathNameRefusal(asked, options?.fixed));
        if (bad !== undefined) return bad;
        const written = await writeSitePublicPath(
          tx,
          organizationId,
          siteId,
          typeof asked === "string" ? asked : null,
          allowed.value.userId,
        );
        if (!written.ok) return written;
        return {
          ok: true,
          value: Object.freeze({ organizationId, siteId, publicPath: written.value.name }),
        };
      });
    },

    async listSitePublicPaths(context) {
      return run("listSitePublicPaths", context, async (tx, who) => {
        const allowed = await systemManager(tx, who);
        if (!allowed.ok) return allowed;
        const stored = await listStoredPathSites(tx);
        return {
          ok: true,
          value: Object.freeze(
            stored
              .filter((p) => p.current)
              .map((p) =>
                Object.freeze({
                  organizationId: p.organizationId,
                  siteId: p.siteId,
                  publicPath: p.name,
                }),
              ),
          ),
        };
      });
    },

    async renameSite(context, request) {
      return run("renameSite", context, async (tx, who) => {
        const allowed = await siteKeeper(tx, who, request);
        if (!allowed.ok) return allowed;
        if (!hasOnly(request, ["organizationId", "siteId", "name"])) {
          return refusal(
            ["request"],
            "invalid_request",
            "A rename is siteId, name and (if not the session's) organizationId.",
          );
        }
        const organizationId = own(request, "organizationId") ?? who.organizationId;
        const siteId = own(request, "siteId");
        if (!isOrganizationId(organizationId) || !isSiteId(siteId)) {
          return refusal(["siteId"], "unknown_site", UNKNOWN_SITE);
        }
        return renameStoredSite(tx, organizationId, siteId, own(request, "name"));
      });
    },

    async readSystemSettings(context) {
      return run("readSystemSettings", context, async (tx, who) => {
        const allowed = await systemManager(tx, who);
        if (!allowed.ok) return allowed;
        return readStoredSettings(tx);
      });
    },

    async changeSystemSettings(context, settings, options) {
      return run("changeSystemSettings", context, async (tx, who) => {
        const allowed = await systemManager(tx, who);
        if (!allowed.ok) return allowed;
        if (!hasOnly(options, ["expectedVersion"])) {
          return refusal(["options"], "invalid_request", "The options are expectedVersion only.");
        }
        const expected = own(options, "expectedVersion");
        if (
          typeof expected !== "number" ||
          !Number.isInteger(expected) ||
          expected < 0 ||
          expected >= 2 ** 31 - 1
        ) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Name the version the change started from: 0 before the first change.",
          );
        }
        return writeSystemSettings(tx, settings, expected, allowed.value);
      });
    },

    async readApprovalStep(context) {
      return run("readApprovalStep", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const found = await readApprovalStep(tx, who.organizationId);
        if (found === undefined) return notPermitted();
        // Everyone in the organization reads whether the step is on (the
        // record screens offer Publish by it, S-085b); who changed it last
        // and when are for system managers, as the audit trail's lines of
        // settings are (the time zone's read names nobody either).
        return {
          ok: true,
          value: access.value.systemManager
            ? found
            : { required: found.required, changedBy: null, changedAt: null },
        };
      });
    },

    async changeApprovalStep(context, required) {
      return run("changeApprovalStep", context, async (tx, who) => {
        const allowed = await systemManager(tx, who);
        if (!allowed.ok) return allowed;
        return writeApprovalStep(tx, who.organizationId, required, allowed.value);
      });
    },

    async readOrganizationTimeZone(context) {
      return run("readOrganizationTimeZone", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const found = await readOrganizationTimeZone(tx, who.organizationId);
        if (found === undefined) return notPermitted();
        return { ok: true, value: found };
      });
    },

    async changeOrganizationTimeZone(context, timeZone) {
      return run("changeOrganizationTimeZone", context, async (tx, who) => {
        const allowed = await systemManager(tx, who);
        if (!allowed.ok) return allowed;
        return writeOrganizationTimeZone(tx, who.organizationId, timeZone, allowed.value);
      });
    },

    async readEadSettings(context) {
      return run("readEadSettings", context, async (tx, who) => {
        const allowed = await systemManager(tx, who);
        if (!allowed.ok) return allowed;
        const found = await readEadSettings(tx, who.organizationId);
        if (found === undefined) return notPermitted();
        return { ok: true, value: found };
      });
    },

    async changeEadSettings(context, settings, options) {
      return run("changeEadSettings", context, async (tx, who) => {
        const allowed = await systemManager(tx, who);
        if (!allowed.ok) return allowed;
        if (!hasOnly(options, ["expectedVersion"])) {
          return refusal(["options"], "invalid_request", "The options are expectedVersion only.");
        }
        const expected = own(options, "expectedVersion");
        if (
          typeof expected !== "number" ||
          !Number.isInteger(expected) ||
          expected < 0 ||
          expected >= 2 ** 31 - 1
        ) {
          return refusal(
            ["options", "expectedVersion"],
            "invalid_version",
            "Name the version the change started from: 0 before the first change.",
          );
        }
        const checked = validateEadSettings(settings);
        if (!checked.ok) {
          return {
            ok: false,
            issues: checked.issues.map((i) => ({ ...i, path: ["settings", ...i.path] })),
          };
        }
        return writeEadSettings(tx, who.organizationId, checked.value, expected, allowed.value);
      });
    },
  };
}
