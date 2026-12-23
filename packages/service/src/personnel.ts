/**
 * The people a site names in public, through the service (T-201, D-730;
 * core: `@oculus/core/personnel`; db: personnel.ts). Loaded on first use.
 *
 * **Who.** A site's managers (`site.settings` on it, system managers
 * included) keep its groups and everyone's profile. A person whose profile
 * is linked to their account keeps their own: its words, which fields show,
 * and whether it shows at all; never their group, the order, whose account
 * it is, a new photo, or a profile a manager has turned off. A site out of
 * reach answers `unknown_site`, like a missing one.
 *
 * **Not a role.** Marking someone gives no access and reads none: no
 * permission check anywhere looks at a profile.
 *
 * **What the public sees** is worked out by the database (0824) from
 * `listed` and `show`, at each reading, so turning something off takes it
 * off the site at once. Nothing is copied from an account into a profile
 * here, not even an email address: a manager's screen may offer the name.
 */
import { randomUUID } from "node:crypto";
import {
  isRecordId,
  isSiteId,
  issue,
  permits,
  type Issue,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import {
  MAX_PERSONNEL_PROFILES,
  checkPersonnelProfile,
  checkPersonnelTypes,
  personnelTypesOf,
  profileSlug,
  type PersonnelProfile,
  type PersonnelType,
} from "@oculus/core/personnel";
import { mediaNotOnSite, readSite, siteOfOrganization, type Queryable } from "@oculus/db";
import {
  deletePersonnelProfile,
  insertPersonnelEvent,
  insertPersonnelProfile,
  listPersonnelProfiles,
  lockSitePersonnel,
  orderPersonnelProfiles,
  readPersonnelTypes,
  sitesWithProfileOf,
  updatePersonnelProfile,
  writePersonnelTypes,
  type PersonnelAction,
  type StoredPersonnelProfile,
} from "@oculus/db/on-demand";
import { readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import { memberVisibleTo } from "./people.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A profile as staff see it: everything in it, shown or not. */
export interface PersonnelProfileView {
  readonly id: string;
  /** Its page is `/profiles/<slug>` while it is listed. */
  readonly slug: string;
  readonly type: string;
  /** The account it is linked to and that account's name, or null. */
  readonly userId: string | null;
  readonly userName: string | null;
  /** Whether the site shows it at all. */
  readonly listed: boolean;
  readonly profile: PersonnelProfile;
  /** Pass it as `expectedVersion` when saving or removing it. */
  readonly version: number;
}

export interface SitePersonnelView {
  readonly types: readonly PersonnelType[];
  /** 0 while the site has the groups it began with; pass it when saving them. */
  readonly typesVersion: number;
  readonly people: readonly PersonnelProfileView[];
}

/** A person's own profile on one site. */
export interface OwnPersonnelProfile extends PersonnelProfileView {
  readonly siteId: string;
  readonly siteName: string;
  /** Their group's name. */
  readonly typeName: string;
}

export interface PersonnelOperations {
  /** A site's groups and people, in their order. */
  sitePersonnel(context: unknown, siteId: unknown): Promise<ServiceResult<SitePersonnelView>>;
  /**
   * Marks someone (`profileId` null, `expectedVersion` 0) or changes them:
   * `{ type, userId?, listed?, profile }`. A new one is listed unless said
   * otherwise, with every field off until turned on in `profile.show`.
   */
  savePersonnelProfile(
    context: unknown,
    siteId: unknown,
    profileId: unknown,
    input: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<PersonnelProfileView>>;
  /** Unmarks someone: their profile is deleted. */
  removePersonnelProfile(
    context: unknown,
    siteId: unknown,
    profileId: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<{ readonly removed: true }>>;
  /** Saves the site's groups, in the order they show; one with people in it can't be left out. */
  savePersonnelTypes(
    context: unknown,
    siteId: unknown,
    types: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<SitePersonnelView>>;
  /** Puts the site's people in order: every profile's ID, once. */
  orderPersonnel(
    context: unknown,
    siteId: unknown,
    profileIds: unknown,
  ): Promise<ServiceResult<SitePersonnelView>>;
  /** The signed-in person's own profiles, on every site that has one. */
  myPersonnelProfiles(context: unknown): Promise<ServiceResult<readonly OwnPersonnelProfile[]>>;
  /** Saves their own: `{ listed, profile }`. */
  saveMyPersonnelProfile(
    context: unknown,
    siteId: unknown,
    input: unknown,
    options: { readonly expectedVersion: unknown },
  ): Promise<ServiceResult<OwnPersonnelProfile>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const UNKNOWN_SITE = () => refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNKNOWN_PROFILE = () =>
  refusal(["profileId"], "unknown_profile", "This site has no such profile.");
const CONFLICT = () =>
  refusal(
    ["options", "expectedVersion"],
    "version_conflict",
    "Someone else changed this since you opened it: open it again.",
  );

/** The version a change started from, or undefined when it isn't one. */
function versionOf(options: unknown): number | undefined {
  const value = own(options, "expectedVersion");
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}
const BAD_VERSION = () =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the version you started from (0 for a new one) as expectedVersion.",
  );

function viewOf(stored: StoredPersonnelProfile): PersonnelProfileView | undefined {
  const profile = checkPersonnelProfile(stored.details);
  if (!profile.ok) return undefined;
  const { id, slug, type, userId, userName, listed, version } = stored;
  return Object.freeze({
    id,
    slug,
    type,
    userId,
    userName,
    listed,
    profile: profile.value,
    version,
  });
}
const UNREADABLE = () =>
  refusal(["profile"], "unreadable_profile", "A stored profile can't be read now.");

export function personnelOperations(run: Runner): PersonnelOperations {
  interface Who {
    organizationId: OrganizationId;
    actor: string;
  }

  async function managedSite(
    tx: Queryable,
    who: Who,
    siteId: unknown,
  ): Promise<{ ok: true; siteId: SiteId; userId: string } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (
      !isSiteId(siteId) ||
      !(await siteOfOrganization(tx, who.organizationId, siteId)) ||
      !permits(access.value, "site.settings", { on: "site", siteId })
    ) {
      return UNKNOWN_SITE();
    }
    return { ok: true, siteId, userId: access.userId };
  }

  async function wholeView(
    tx: Queryable,
    org: OrganizationId,
    siteId: SiteId,
  ): Promise<ServiceResult<SitePersonnelView>> {
    const stored = await readPersonnelTypes(tx, org, siteId);
    const people: PersonnelProfileView[] = [];
    for (const row of await listPersonnelProfiles(tx, org, siteId)) {
      const view = viewOf(row);
      if (view === undefined) return UNREADABLE();
      people.push(view);
    }
    return {
      ok: true,
      value: Object.freeze({
        types: personnelTypesOf(stored.types),
        typesVersion: stored.version,
        people: Object.freeze(people),
      }),
    };
  }

  /**
   * The profile sent, checked, with its photo one of the site's images. A
   * photo that was already there and has since been taken out of the site's
   * media goes from the profile rather than stopping the save.
   */
  async function checkedProfile(
    tx: Queryable,
    org: OrganizationId,
    siteId: SiteId,
    input: unknown,
    before: PersonnelProfile | undefined,
  ): Promise<{ ok: true; value: PersonnelProfile } | ServiceRefusal> {
    const profile = checkPersonnelProfile(input);
    if (!profile.ok) {
      const issues: Issue[] = profile.issues.map((i) => ({ ...i, path: ["profile", ...i.path] }));
      return { ok: false, issues };
    }
    const photo = profile.value.photoMediaId;
    if (photo === null || (await mediaNotOnSite(tx, org, siteId, [photo])).length === 0) {
      return profile;
    }
    if (photo !== before?.photoMediaId) {
      return refusal(
        ["profile", "photoMediaId"],
        "unknown_photo",
        "Choose one of this site's images.",
      );
    }
    const show = profile.value.show.filter((f) => f !== "photo");
    return { ok: true, value: Object.freeze({ ...profile.value, photoMediaId: null, show }) };
  }

  /** Saves a profile that is there, with its address from its name now, and logs what changed. */
  async function change(
    tx: Queryable,
    org: OrganizationId,
    siteId: SiteId,
    before: PersonnelProfileView,
    next: Pick<PersonnelProfileView, "type" | "userId" | "listed" | "profile">,
    expected: number,
    actor: string,
  ): Promise<ServiceResult<PersonnelProfileView>> {
    const all = await listPersonnelProfiles(tx, org, siteId);
    const taken = new Set(all.filter((p) => p.id !== before.id).map((p) => p.slug));
    const slug =
      next.profile.name === before.profile.name
        ? before.slug
        : profileSlug(next.profile.name, taken);
    const saved = await updatePersonnelProfile(
      tx,
      org,
      siteId,
      { id: before.id, slug, ...next, details: next.profile },
      expected,
      actor,
    );
    if (!saved) return CONFLICT();
    const same =
      next.type === before.type &&
      next.userId === before.userId &&
      JSON.stringify(next.profile) === JSON.stringify(before.profile);
    const actions: PersonnelAction[] = [];
    if (next.listed !== before.listed) actions.push(next.listed ? "listed" : "unlisted");
    if (!same || actions.length === 0) actions.push("changed");
    for (const action of actions) {
      await insertPersonnelEvent(
        tx,
        org,
        siteId,
        { action, profileId: before.id, name: next.profile.name },
        actor,
      );
    }
    return readBack(tx, org, siteId, before.id);
  }

  async function readBack(
    tx: Queryable,
    org: OrganizationId,
    siteId: SiteId,
    id: string,
  ): Promise<ServiceResult<PersonnelProfileView>> {
    const row = (await listPersonnelProfiles(tx, org, siteId)).find((p) => p.id === id);
    const view = row === undefined ? undefined : viewOf(row);
    return view === undefined ? UNREADABLE() : { ok: true, value: view };
  }

  async function ownProfile(
    tx: Queryable,
    org: OrganizationId,
    userId: string,
    siteId: SiteId,
  ): Promise<OwnPersonnelProfile | undefined> {
    const [row] = await listPersonnelProfiles(tx, org, siteId, { userId });
    const view = row === undefined ? undefined : viewOf(row);
    if (view === undefined) return undefined;
    const types = personnelTypesOf((await readPersonnelTypes(tx, org, siteId)).types);
    return Object.freeze({
      ...view,
      siteId,
      siteName: (await readSite(tx, org, siteId))?.name ?? "",
      typeName: types.find((t) => t.key === view.type)?.name ?? "",
    });
  }

  return {
    sitePersonnel(context, siteId) {
      return run("sitePersonnel", context, async (tx, who) => {
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        return wholeView(tx, who.organizationId, site.siteId);
      });
    },

    savePersonnelProfile(context, siteId, profileId, input, options) {
      return run(
        "savePersonnelProfile",
        context,
        async (tx, who): Promise<ServiceResult<PersonnelProfileView>> => {
          const org = who.organizationId;
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const expected = versionOf(options);
          if (expected === undefined) return BAD_VERSION();
          if (!hasOnly(input, ["type", "userId", "listed", "profile"])) {
            return refusal([], "invalid_request", "Send type, userId, listed and profile.");
          }
          await lockSitePersonnel(tx, org, site.siteId);
          const all = await listPersonnelProfiles(tx, org, site.siteId);
          const isNew = profileId === null || profileId === undefined;
          const row = isNew ? undefined : all.find((p) => p.id === profileId);
          if (!isNew && row === undefined) return UNKNOWN_PROFILE();
          const before = row === undefined ? undefined : viewOf(row);
          if (row !== undefined && before === undefined) return UNREADABLE();
          if ((before?.version ?? 0) !== expected) return CONFLICT();

          const types = personnelTypesOf((await readPersonnelTypes(tx, org, site.siteId)).types);
          const type = types.find((t) => t.key === own(input, "type"));
          if (type === undefined) {
            return refusal(["type"], "unknown_type", "Choose one of the site's groups.");
          }
          const listed = own(input, "listed") ?? before?.listed ?? true;
          if (typeof listed !== "boolean") {
            return refusal(["listed"], "invalid_choice", "It is shown (true) or not (false).");
          }
          const given = own(input, "userId");
          const linked = before?.userId ?? null;
          let userId = given === undefined ? linked : null;
          if (given !== undefined && given !== null) {
            // An account already linked stays, whoever may see it.
            const member =
              given === linked ? { userId: linked } : await memberVisibleTo(tx, who, given);
            if (member === undefined) {
              return refusal(["userId"], "unknown_person", "There is no such person here.");
            }
            userId = member.userId;
          }
          if (userId !== null && all.some((p) => p.userId === userId && p.id !== before?.id)) {
            return refusal(
              ["userId"],
              "already_marked",
              "This person already has a profile on this site.",
            );
          }
          const profile = await checkedProfile(
            tx,
            org,
            site.siteId,
            own(input, "profile"),
            before?.profile,
          );
          if (!profile.ok) return profile;
          const next = { type: type.key, userId, listed, profile: profile.value };
          if (before !== undefined) {
            return change(tx, org, site.siteId, before, next, expected, site.userId);
          }
          if (all.length >= MAX_PERSONNEL_PROFILES) {
            return refusal(
              [],
              "too_many",
              `A site has at most ${String(MAX_PERSONNEL_PROFILES)} profiles.`,
            );
          }
          const id = randomUUID();
          await insertPersonnelProfile(
            tx,
            org,
            site.siteId,
            {
              id,
              slug: profileSlug(profile.value.name, new Set(all.map((p) => p.slug))),
              ...next,
              details: profile.value,
            },
            site.userId,
          );
          await insertPersonnelEvent(
            tx,
            org,
            site.siteId,
            { action: "marked", profileId: id, name: profile.value.name },
            site.userId,
          );
          return readBack(tx, org, site.siteId, id);
        },
      );
    },

    removePersonnelProfile(context, siteId, profileId, options) {
      return run(
        "removePersonnelProfile",
        context,
        async (tx, who): Promise<ServiceResult<{ readonly removed: true }>> => {
          const org = who.organizationId;
          const site = await managedSite(tx, who, siteId);
          if (!site.ok) return site;
          const expected = versionOf(options);
          if (expected === undefined) return BAD_VERSION();
          const row = isRecordId(profileId)
            ? (await listPersonnelProfiles(tx, org, site.siteId)).find((p) => p.id === profileId)
            : undefined;
          if (row === undefined) return UNKNOWN_PROFILE();
          if (!(await deletePersonnelProfile(tx, org, site.siteId, row.id, expected))) {
            return CONFLICT();
          }
          await insertPersonnelEvent(
            tx,
            org,
            site.siteId,
            { action: "unmarked", profileId: row.id, name: viewOf(row)?.profile.name ?? "" },
            site.userId,
          );
          return { ok: true, value: Object.freeze({ removed: true as const }) };
        },
      );
    },

    savePersonnelTypes(context, siteId, types, options) {
      return run("savePersonnelTypes", context, async (tx, who) => {
        const org = who.organizationId;
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        const expected = versionOf(options);
        if (expected === undefined) return BAD_VERSION();
        const next = checkPersonnelTypes(types);
        if (!next.ok) return { ok: false, issues: next.issues };
        await lockSitePersonnel(tx, org, site.siteId);
        const stored = await readPersonnelTypes(tx, org, site.siteId);
        if (stored.version !== expected) return CONFLICT();
        const kept = new Set(next.value.map((t) => t.key));
        const people = await listPersonnelProfiles(tx, org, site.siteId);
        const missing = personnelTypesOf(stored.types).find(
          (t) => !kept.has(t.key) && people.some((p) => p.type === t.key),
        );
        if (missing !== undefined) {
          return refusal(
            ["types"],
            "type_in_use",
            `${missing.plural} still has people in it: move them to another group first.`,
          );
        }
        await writePersonnelTypes(tx, org, site.siteId, next.value, site.userId);
        await insertPersonnelEvent(
          tx,
          org,
          site.siteId,
          { action: "groups", profileId: null, name: "" },
          site.userId,
        );
        return wholeView(tx, org, site.siteId);
      });
    },

    orderPersonnel(context, siteId, profileIds) {
      return run("orderPersonnel", context, async (tx, who) => {
        const org = who.organizationId;
        const site = await managedSite(tx, who, siteId);
        if (!site.ok) return site;
        await lockSitePersonnel(tx, org, site.siteId);
        const there = (await listPersonnelProfiles(tx, org, site.siteId)).map((p) => p.id);
        const ids: unknown[] = Array.isArray(profileIds) ? profileIds : [];
        if (ids.length !== there.length || !there.every((id) => ids.includes(id))) {
          return refusal(
            ["profileIds"],
            "invalid_order",
            "Give every profile of the site once, in the order they show.",
          );
        }
        await orderPersonnelProfiles(tx, org, site.siteId, ids as string[]);
        await insertPersonnelEvent(
          tx,
          org,
          site.siteId,
          { action: "order", profileId: null, name: "" },
          site.userId,
        );
        return wholeView(tx, org, site.siteId);
      });
    },

    myPersonnelProfiles(context) {
      return run("myPersonnelProfiles", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const out: OwnPersonnelProfile[] = [];
        for (const siteId of await sitesWithProfileOf(tx, who.organizationId, access.userId)) {
          const profile = await ownProfile(tx, who.organizationId, access.userId, siteId);
          if (profile !== undefined) out.push(profile);
        }
        return { ok: true, value: Object.freeze(out) };
      });
    },

    saveMyPersonnelProfile(context, siteId, input, options) {
      return run(
        "saveMyPersonnelProfile",
        context,
        async (tx, who): Promise<ServiceResult<OwnPersonnelProfile>> => {
          const org = who.organizationId;
          const access = await readAccess(tx, org, who.actor);
          if (!access.ok) return access;
          if (!isSiteId(siteId)) return UNKNOWN_SITE();
          const expected = versionOf(options);
          if (expected === undefined) return BAD_VERSION();
          await lockSitePersonnel(tx, org, siteId);
          const before = await ownProfile(tx, org, access.userId, siteId);
          // A site with no profile of theirs answers like a missing one.
          if (before === undefined) return UNKNOWN_SITE();
          if (before.version !== expected) return CONFLICT();
          if (!hasOnly(input, ["listed", "profile"])) {
            return refusal([], "invalid_request", "Send listed and profile.");
          }
          const listed = own(input, "listed") ?? before.listed;
          if (typeof listed !== "boolean") {
            return refusal(["listed"], "invalid_choice", "It is shown (true) or not (false).");
          }
          if (listed && !before.listed) {
            return refusal(["listed"], "manager_only", "A site manager turns a profile back on.");
          }
          const profile = await checkedProfile(
            tx,
            org,
            siteId,
            own(input, "profile"),
            before.profile,
          );
          if (!profile.ok) return profile;
          const photo = profile.value.photoMediaId;
          if (photo !== null && photo !== before.profile.photoMediaId) {
            return refusal(
              ["profile", "photoMediaId"],
              "manager_only",
              "A site manager adds or changes a photo.",
            );
          }
          const saved = await change(
            tx,
            org,
            siteId,
            before,
            { type: before.type, userId: before.userId, listed, profile: profile.value },
            expected,
            access.userId,
          );
          if (!saved.ok) return saved;
          const after = await ownProfile(tx, org, access.userId, siteId);
          return after === undefined ? UNREADABLE() : { ok: true, value: after };
        },
      );
    },
  };
}
