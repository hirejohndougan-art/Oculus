/**
 * A site's visitors through the service (T-172c, D-658; storage:
 * `@oculus/db`'s visitor-accounts.ts, migration 0660): whether the public
 * may sign in on the site, and who is in its visitor groups.
 *
 * **Who.** Only those holding `site.settings` on the site (its managers), as
 * for its groups (D-502): another organization's site, or one the person
 * can't manage, answers `unknown_site`, like a missing one. Visitors are not
 * staff: being in a group, or its steward, gives no permission here, and
 * nothing here can be called for a visitor.
 *
 * A member is added by their email address. Whether that address ever
 * signed in, here or on another site, is never said.
 */
import {
  isRecordId,
  isSiteId,
  issue,
  normalizeEmail,
  permits,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { siteOfOrganization, type Queryable } from "@oculus/db";
import {
  MAX_GROUP_MEMBERS,
  addGroupMember,
  listGroupMembers,
  readVisitorSignIn,
  removeGroupMember,
  writeGroupSteward,
  writeVisitorSignIn,
  type VisitorGroupMember,
} from "@oculus/db/on-demand";
import { readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface VisitorSignInView {
  /** Whether the public may sign in on the site. */
  readonly on: boolean;
}

export interface VisitorMemberOperations {
  /** Whether the public may sign in on a site (its managers). */
  visitorSignIn(context: unknown, siteId: unknown): Promise<ServiceResult<VisitorSignInView>>;
  /** Turns it on or off (`{ on }`); off signs every visitor of the site out. */
  setVisitorSignIn(
    context: unknown,
    siteId: unknown,
    request: unknown,
  ): Promise<ServiceResult<VisitorSignInView>>;
  /** A visitor group's members. */
  listVisitorGroupMembers(
    context: unknown,
    siteId: unknown,
    groupId: unknown,
  ): Promise<ServiceResult<readonly VisitorGroupMember[]>>;
  /** Puts an address in a group (`{ email }`); returns the group's members. */
  addVisitorGroupMember(
    context: unknown,
    siteId: unknown,
    groupId: unknown,
    request: unknown,
  ): Promise<ServiceResult<readonly VisitorGroupMember[]>>;
  /** Makes a member a steward of the group, or ends it (`{ steward }`). */
  changeVisitorGroupMember(
    context: unknown,
    siteId: unknown,
    groupId: unknown,
    visitorId: unknown,
    request: unknown,
  ): Promise<ServiceResult<readonly VisitorGroupMember[]>>;
  /** Takes a member out of a group. */
  removeVisitorGroupMember(
    context: unknown,
    siteId: unknown,
    groupId: unknown,
    visitorId: unknown,
  ): Promise<ServiceResult<readonly VisitorGroupMember[]>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNKNOWN_GROUP = (): ServiceRefusal =>
  refusal(["groupId"], "unknown_group", "This site has no such visitor group.");
const UNKNOWN_MEMBER = (): ServiceRefusal =>
  refusal(["visitorId"], "unknown_member", "The group has no such member.");

interface Who {
  readonly organizationId: OrganizationId;
  readonly actor: string;
}

/** The site, if it is the organization's and the person manages it. */
async function managed(
  tx: Queryable,
  who: Who,
  siteId: unknown,
): Promise<{ ok: true; siteId: SiteId; userId: UserId } | ServiceRefusal> {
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

export function visitorMemberOperations(run: Runner): VisitorMemberOperations {
  async function membersOf(
    tx: Queryable,
    who: Who,
    siteId: SiteId,
    groupId: string,
  ): Promise<ServiceResult<readonly VisitorGroupMember[]>> {
    const members = await listGroupMembers(tx, who.organizationId, siteId, groupId);
    return members === undefined ? UNKNOWN_GROUP() : { ok: true, value: members };
  }

  return {
    visitorSignIn(context, siteId) {
      return run("visitorSignIn", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        const on = await readVisitorSignIn(tx, who.organizationId, site.siteId);
        return { ok: true, value: Object.freeze({ on }) };
      });
    },

    setVisitorSignIn(context, siteId, request) {
      return run("setVisitorSignIn", context, async (tx, who) => {
        const on = own(request, "on");
        if (!hasOnly(request, ["on"]) || typeof on !== "boolean") {
          return refusal(["on"], "invalid_request", "Give { on } as true or false.");
        }
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        await writeVisitorSignIn(tx, who.organizationId, site.siteId, on, site.userId);
        return { ok: true, value: Object.freeze({ on }) };
      });
    },

    listVisitorGroupMembers(context, siteId, groupId) {
      return run("listVisitorGroupMembers", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        if (!isRecordId(groupId)) return UNKNOWN_GROUP();
        return membersOf(tx, who, site.siteId, groupId);
      });
    },

    addVisitorGroupMember(context, siteId, groupId, request) {
      return run("addVisitorGroupMember", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        if (!isRecordId(groupId)) return UNKNOWN_GROUP();
        const typed = own(request, "email");
        const email = normalizeEmail(typeof typed === "string" ? typed.trim() : typed);
        if (!hasOnly(request, ["email"]) || email === undefined) {
          return refusal(["email"], "invalid_email", "Give the member's email address.");
        }
        const done = await addGroupMember(tx, who.organizationId, site.siteId, groupId, email, {
          user: site.userId,
        });
        if (done === "missing") return UNKNOWN_GROUP();
        if (done === "already") {
          return refusal(["email"], "already_member", "That address is in the group already.");
        }
        if (done === "full") {
          return refusal(
            [],
            "too_many_members",
            `A visitor group has at most ${MAX_GROUP_MEMBERS.toLocaleString("en-US")} members.`,
          );
        }
        return membersOf(tx, who, site.siteId, groupId);
      });
    },

    changeVisitorGroupMember(context, siteId, groupId, visitorId, request) {
      return run("changeVisitorGroupMember", context, async (tx, who) => {
        const steward = own(request, "steward");
        if (!hasOnly(request, ["steward"]) || typeof steward !== "boolean") {
          return refusal(["steward"], "invalid_request", "Give { steward } as true or false.");
        }
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        if (!isRecordId(groupId)) return UNKNOWN_GROUP();
        if (!isRecordId(visitorId)) return UNKNOWN_MEMBER();
        const done = await writeGroupSteward(
          tx,
          who.organizationId,
          site.siteId,
          groupId,
          visitorId,
          steward,
          site.userId,
        );
        if (done === "missing") return UNKNOWN_GROUP();
        if (done === "no_member") return UNKNOWN_MEMBER();
        return membersOf(tx, who, site.siteId, groupId);
      });
    },

    removeVisitorGroupMember(context, siteId, groupId, visitorId) {
      return run("removeVisitorGroupMember", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        if (!isRecordId(groupId)) return UNKNOWN_GROUP();
        if (!isRecordId(visitorId)) return UNKNOWN_MEMBER();
        const done = await removeGroupMember(
          tx,
          who.organizationId,
          site.siteId,
          groupId,
          visitorId,
          { user: site.userId },
        );
        if (done === "missing") return UNKNOWN_GROUP();
        if (done === "no_member") return UNKNOWN_MEMBER();
        return membersOf(tx, who, site.siteId, groupId);
      });
    },
  };
}
