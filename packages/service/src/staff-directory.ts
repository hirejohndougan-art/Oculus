/**
 * The people who sign in, for each other (S-3170, D-1500; core:
 * `@oculus/core/staff-profile`; db: staff-profiles.ts). Loaded on first use.
 *
 * **Who sees it.** Everyone who signs in to the organization sees everyone
 * else who does: name, photo, roles, and what they wrote about themselves
 * (John, 2026-12-29, for the People page; it amends D-084, whose people
 * screens stay the managers'). A contact its owner keeps for system managers
 * is empty for anyone else, and nothing says it was kept back. The address
 * someone signs in with is never here: only the one they chose to give.
 *
 * **Who changes it.** Each person their own; a system manager anyone's.
 * Nobody else, a site manager included. A change of name changes the
 * account's name everywhere, with the old one in the log.
 */
import { randomUUID } from "node:crypto";
import {
  ROLE_LABELS,
  isUserId,
  issue,
  validateDisplayName,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  EMPTY_STAFF_PROFILE,
  checkStaffProfile,
  isStaffPhoto,
  staffProfileFor,
  type StaffProfile,
} from "@oculus/core/staff-profile";
import { loadAccess, sql, type Queryable } from "@oculus/db";
import {
  insertStaffProfileEvent,
  listStaffDirectory,
  lockStaffProfile,
  readStaffPhoto,
  readStaffProfile,
  renamePerson,
  saveStaffPhoto,
  saveStaffProfile,
  type DirectoryRow,
} from "@oculus/db/on-demand";
import { actorUser, notPermitted, type Refusal } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface DirectoryPerson {
  readonly userId: string;
  readonly displayName: string;
  readonly systemManager: boolean;
  /** Each role's name, with its site's ID (null: every site). */
  readonly roles: readonly {
    readonly role: string;
    readonly label: string;
    readonly siteId: string | null;
  }[];
  readonly profile: StaffProfile;
  /** Changes with the photo; null when there is none. */
  readonly photo: string | null;
}

export interface StaffDirectory {
  readonly people: readonly DirectoryPerson[];
  readonly sites: readonly { readonly siteId: string; readonly name: string }[];
  readonly truncated: boolean;
}

/** A profile to change, whole, with the version to change it from (0: none yet). */
export interface EditableStaffProfile extends DirectoryPerson {
  readonly filled: boolean;
  readonly version: number;
}

export interface StaffDirectoryOperations {
  staffDirectory(context: unknown): Promise<ServiceResult<StaffDirectory>>;
  staffPerson(
    context: unknown,
    userId: unknown,
  ): Promise<ServiceResult<Pick<StaffDirectory, "sites"> & { readonly person: DirectoryPerson }>>;
  staffPhoto(context: unknown, userId: unknown): Promise<ServiceResult<Uint8Array>>;
  /** Their own, or (a system manager) anyone's. */
  staffProfileToEdit(
    context: unknown,
    userId: unknown,
  ): Promise<ServiceResult<EditableStaffProfile>>;
  /** `{ displayName, profile }`; or `{ later: true }`, to stop being asked for one. */
  saveStaffProfileOf(
    context: unknown,
    userId: unknown,
    input: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<EditableStaffProfile>>;
  /** A JPEG as base64, or null to take the photo off. */
  saveStaffPhotoOf(
    context: unknown,
    userId: unknown,
    photo: unknown,
  ): Promise<ServiceResult<EditableStaffProfile>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const UNKNOWN_PERSON = () => refusal(["userId"], "unknown_person", "There is no such person here.");

interface Signed {
  readonly ok: true;
  readonly userId: UserId;
  readonly manager: boolean;
}

/** Anyone whose account is on and who belongs here, with a role or without. */
export async function signedIn(
  tx: Queryable,
  who: { organizationId: OrganizationId; actor: string },
): Promise<Signed | Refusal> {
  const userId = actorUser(who.actor);
  if (userId === undefined) return notPermitted();
  // Read without a lock: a change of one's own name updates the row this would hold.
  const access = await loadAccess(tx, who.organizationId, userId, { lock: false });
  if (access === undefined) return notPermitted();
  if (!access.systemManager) {
    const { people } = await listStaffDirectory(tx, who.organizationId, { userId });
    if (people.length === 0) return notPermitted();
  }
  return { ok: true, userId, manager: access.systemManager };
}

async function namesOf(
  tx: Queryable,
  org: OrganizationId,
): Promise<{
  readonly roles: ReadonlyMap<string, string>;
  readonly sites: readonly { readonly siteId: string; readonly name: string }[];
}> {
  const custom = await tx.rows<{ key: string; label: string }>(sql`
    SELECT key, label FROM public.custom_roles WHERE organization_id = ${org}::uuid`);
  const sites = await tx.rows<{ siteId: SiteId; name: string }>(sql`
    SELECT id::text AS "siteId", name FROM public.sites
    WHERE organization_id = ${org}::uuid ORDER BY lower(name), id`);
  return {
    roles: new Map([
      ...Object.entries(ROLE_LABELS),
      ...custom.map((r) => [r.key, r.label] as const),
    ]),
    sites: Object.freeze(sites.map((s) => Object.freeze({ ...s }))),
  };
}

function profileOf(details: unknown): StaffProfile {
  const profile = checkStaffProfile(details ?? {});
  return profile.ok ? profile.value : EMPTY_STAFF_PROFILE;
}

function personOf(
  row: DirectoryRow,
  roles: ReadonlyMap<string, string>,
  whole: boolean,
): DirectoryPerson {
  return Object.freeze({
    userId: row.userId,
    displayName: row.displayName,
    systemManager: row.systemManager,
    roles: Object.freeze(
      row.roles.map((g) =>
        Object.freeze({ role: g.role, label: roles.get(g.role) ?? g.role, siteId: g.siteId }),
      ),
    ),
    profile: staffProfileFor(profileOf(row.details), whole ? "manager" : "anyone"),
    photo: row.photoMark,
  });
}

export function staffDirectoryOperations(run: Runner): StaffDirectoryOperations {
  async function editable(
    tx: Queryable,
    org: OrganizationId,
    userId: UserId,
  ): Promise<ServiceResult<EditableStaffProfile>> {
    const [row] = (await listStaffDirectory(tx, org, { userId })).people;
    if (row === undefined) return UNKNOWN_PERSON();
    const stored = await readStaffProfile(tx, org, userId);
    const { roles } = await namesOf(tx, org);
    return {
      ok: true,
      value: Object.freeze({
        ...personOf(row, roles, true),
        filled: stored?.filled ?? false,
        version: stored?.version ?? 0,
      }),
    };
  }

  /** Whose profile this person may change: their own, or anyone's here for a system manager. */
  async function mayChange(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    userId: unknown,
  ): Promise<{ ok: true; actor: UserId; userId: UserId; name: string } | ServiceRefusal> {
    const me = await signedIn(tx, who);
    if (!me.ok) return me;
    if (!isUserId(userId)) return UNKNOWN_PERSON();
    if (userId !== me.userId && !me.manager) return notPermitted();
    const [row] = (await listStaffDirectory(tx, who.organizationId, { userId })).people;
    if (row === undefined) return UNKNOWN_PERSON();
    return { ok: true, actor: me.userId, userId, name: row.displayName };
  }

  return {
    staffDirectory(context) {
      return run("staffDirectory", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        const { people, truncated } = await listStaffDirectory(tx, who.organizationId);
        const { roles, sites } = await namesOf(tx, who.organizationId);
        return {
          ok: true,
          value: Object.freeze({
            people: Object.freeze(
              people.map((row) => personOf(row, roles, me.manager || row.userId === me.userId)),
            ),
            sites,
            truncated,
          }),
        };
      });
    },

    staffPerson(context, userId) {
      return run("staffPerson", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        if (!isUserId(userId)) return UNKNOWN_PERSON();
        const [row] = (await listStaffDirectory(tx, who.organizationId, { userId })).people;
        if (row === undefined) return UNKNOWN_PERSON();
        const { roles, sites } = await namesOf(tx, who.organizationId);
        return {
          ok: true,
          value: Object.freeze({
            person: personOf(row, roles, me.manager || row.userId === me.userId),
            sites,
          }),
        };
      });
    },

    staffPhoto(context, userId) {
      return run("staffPhoto", context, async (tx, who) => {
        const me = await signedIn(tx, who);
        if (!me.ok) return me;
        if (!isUserId(userId)) return UNKNOWN_PERSON();
        const [row] = (await listStaffDirectory(tx, who.organizationId, { userId })).people;
        const photo =
          row === undefined ? undefined : await readStaffPhoto(tx, who.organizationId, userId);
        return photo === undefined ? UNKNOWN_PERSON() : { ok: true, value: photo.bytes };
      });
    },

    staffProfileToEdit(context, userId) {
      return run("staffProfileToEdit", context, async (tx, who) => {
        const may = await mayChange(tx, who, userId);
        return may.ok ? editable(tx, who.organizationId, may.userId) : may;
      });
    },

    saveStaffProfileOf(context, userId, input, options) {
      return run(
        "saveStaffProfileOf",
        context,
        async (tx, who): Promise<ServiceResult<EditableStaffProfile>> => {
          const org = who.organizationId;
          const may = await mayChange(tx, who, userId);
          if (!may.ok) return may;
          if (!hasOnly(input, ["displayName", "profile", "later"])) {
            return refusal([], "invalid_request", "Send displayName and profile.");
          }
          await lockStaffProfile(tx, org, may.userId);
          const stored = await readStaffProfile(tx, org, may.userId);
          if ((stored?.version ?? 0) !== own(options, "expectedVersion")) {
            return refusal(
              ["options", "expectedVersion"],
              "version_conflict",
              "Someone else changed this since you opened it: open it again.",
            );
          }
          if (own(input, "later") === true) {
            // Only so the setting-up card stops asking; nothing written before is touched.
            if (stored === undefined) {
              await saveStaffProfile(tx, org, may.userId, EMPTY_STAFF_PROFILE, false, may.actor);
            }
            return editable(tx, org, may.userId);
          }
          const typed = own(input, "displayName");
          const name = validateDisplayName(typeof typed === "string" ? typed.trim() : typed);
          const profile = checkStaffProfile(own(input, "profile"));
          const issues: Issue[] = profile.ok
            ? []
            : profile.issues.map((i) => ({ ...i, path: ["profile", ...i.path] }));
          if (name === undefined) {
            issues.unshift(
              issue(
                ["displayName"],
                "invalid_name",
                "Give a name, on one line, up to 200 letters.",
              ),
            );
          }
          if (!profile.ok || name === undefined) return { ok: false, issues };
          if (name !== may.name) {
            if (!(await renamePerson(tx, may.userId, name))) return UNKNOWN_PERSON();
            await insertStaffProfileEvent(
              tx,
              org,
              may.userId,
              { action: "renamed", formerName: may.name },
              may.actor,
            );
          }
          await saveStaffProfile(tx, org, may.userId, profile.value, true, may.actor);
          await insertStaffProfileEvent(tx, org, may.userId, { action: "changed" }, may.actor);
          return editable(tx, org, may.userId);
        },
      );
    },

    saveStaffPhotoOf(context, userId, photo) {
      return run(
        "saveStaffPhotoOf",
        context,
        async (tx, who): Promise<ServiceResult<EditableStaffProfile>> => {
          const org = who.organizationId;
          const may = await mayChange(tx, who, userId);
          if (!may.ok) return may;
          let bytes: Uint8Array | null = null;
          if (photo !== null) {
            const good = typeof photo === "string" && /^[A-Za-z0-9+/]+={0,2}$/.test(photo);
            bytes = good ? new Uint8Array(Buffer.from(photo, "base64")) : new Uint8Array();
            if (!isStaffPhoto(bytes)) {
              return refusal(["photo"], "invalid_photo", "A photo is a JPEG of at most 300 KB.");
            }
          }
          await lockStaffProfile(tx, org, may.userId);
          await saveStaffPhoto(
            tx,
            org,
            may.userId,
            bytes === null ? null : { bytes, mark: randomUUID() },
            EMPTY_STAFF_PROFILE,
            may.actor,
          );
          await insertStaffProfileEvent(
            tx,
            org,
            may.userId,
            { action: bytes === null ? "photo_removed" : "photo" },
            may.actor,
          );
          return editable(tx, org, may.userId);
        },
      );
    },
  };
}
