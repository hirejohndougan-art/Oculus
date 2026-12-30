/**
 * The Sites screen (S-3340, S-3350, D-1505, D-1506; John, 2026-12-29):
 * system managers see every site of the organization, a site manager their
 * own, those in the trash included, so either can put one back.
 *
 * **Deleting.** A site manager asks; a system manager approves, or deletes
 * one without a second yes. Then the site is in the trash: closed to its
 * visitors and to everyone but system managers at once, whole, for at least
 * 30 days, and put back by either. Asked for, approved and put there only
 * while nothing outside it depends on it (`siteDeletionBlocks`), checked at
 * each step: a loan not closed, a thing shown on or offered to another site,
 * a record another site's records name, a gift with another site's things,
 * a place on the portal, or no other site left open.
 *
 * **Nothing is erased**, not after the 30 days either: a site in the trash
 * keeps every row and file until erasing is built and asked for.
 *
 * Who manages a site is read from the roles as given (`is_site_manager`), not
 * from the access of the moment, which leaves out sites in the trash.
 */
import { isSiteId, issue, type OrganizationId, type SiteId, type UserId } from "@oculus/core";
import { readPublicAccess, readSite, writePublicAccess, type Queryable } from "@oculus/db";
import {
  SITE_TRASH_DAYS,
  askForSiteDeletion,
  isActiveManagerOfAll,
  isSiteManager,
  listManagedSites,
  lockSiteForDeletion,
  moveSiteDeletion,
  openSiteDeletion,
  siteDeletionBlocks,
  type ManagedSite,
  type SiteDeletionBlocks,
} from "@oculus/db/on-demand";
import { actorUser, notPermitted } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import { isAssistantRequest } from "./assistant.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

export interface ManagedSites {
  readonly systemManager: boolean;
  /** Whether the person may make a site. */
  readonly mayCreate: boolean;
  readonly trashDays: number;
  readonly sites: readonly ManagedSite[];
}

export interface ManagedSiteOperations {
  managedSites(context: unknown): Promise<ServiceResult<ManagedSites>>;
  /** What keeps the site from being deleted now (its managers and system managers). */
  siteDeletionBlocks(context: unknown, siteId: unknown): Promise<ServiceResult<SiteDeletionBlocks>>;
  /**
   * `{ name, reason }`: asks for the site to be deleted, its name typed to be
   * sure. A system manager's goes to the trash at once.
   */
  askSiteDeletion(
    context: unknown,
    siteId: unknown,
    input: unknown,
  ): Promise<ServiceResult<ManagedSites>>;
  /** A system manager's answer: to the trash, or no. */
  answerSiteDeletion(
    context: unknown,
    siteId: unknown,
    approve: unknown,
  ): Promise<ServiceResult<ManagedSites>>;
  /** Takes the request back. */
  cancelSiteDeletion(context: unknown, siteId: unknown): Promise<ServiceResult<ManagedSites>>;
  /** Puts a site in the trash back as it was. */
  restoreSite(context: unknown, siteId: unknown): Promise<ServiceResult<ManagedSites>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}
const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const NOT_ASKED = (): ServiceRefusal =>
  refusal(["siteId"], "not_asked", "Nobody is asking for this site to be deleted any more.");

const many = (n: number, one: string, more: string) =>
  n === 1 ? `1 ${one}` : `${String(n)} ${more}`;

/** Why a site can't be deleted now, in words, or nothing. */
export function deletionRefusals(b: SiteDeletionBlocks): ServiceRefusal | undefined {
  const issues = [
    ...(b.last
      ? [issue(["siteId"], "last_site", "It is the only site this organization has open.")]
      : []),
    ...(b.loans > 0
      ? [
          issue(
            ["siteId"],
            "loans_open",
            `${many(b.loans, "loan has", "loans have")} something of this site on it. Close every loan first.`,
          ),
        ]
      : []),
    ...(b.shared > 0
      ? [
          issue(
            ["siteId"],
            "shared_elsewhere",
            `${many(b.shared, "record is", "records are")} shown on another site, or offered to one. Stop sharing them first.`,
          ),
        ]
      : []),
    ...(b.named > 0
      ? [
          issue(
            ["siteId"],
            "used_elsewhere",
            `${many(b.named, "record is", "records are")} used by another site's records (a person, a place or a collection). Move them to that site first.`,
          ),
        ]
      : []),
    ...(b.gifts > 0
      ? [
          issue(
            ["siteId"],
            "gifts_elsewhere",
            `${many(b.gifts, "gift has", "gifts have")} its donor here and another site's things in it. Move the donor to that site first.`,
          ),
        ]
      : []),
    ...(b.portal
      ? [issue(["siteId"], "on_portal", "It is on the shared portal. Take it off there first.")]
      : []),
  ];
  return issues.length === 0 ? undefined : { ok: false, issues };
}

export function managedSiteOperations(run: Runner): ManagedSiteOperations {
  interface Person {
    readonly ok: true;
    readonly userId: UserId;
    readonly system: boolean;
  }
  async function person(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
  ): Promise<Person | ServiceRefusal> {
    if (await isAssistantRequest(tx)) {
      return refusal(
        [],
        "not_through_assistant",
        "Claude can't delete a site. A person does that.",
      );
    }
    const userId = actorUser(who.actor);
    if (userId === undefined) return notPermitted();
    const system = await isActiveManagerOfAll(tx, userId);
    if (!system && !(await isSiteManager(tx, who.organizationId, userId, null))) {
      return notPermitted();
    }
    return { ok: true, userId, system };
  }

  async function screen(
    tx: Queryable,
    organizationId: OrganizationId,
    me: Person,
  ): Promise<ServiceResult<ManagedSites>> {
    const sites = await listManagedSites(tx, organizationId, me.userId);
    return {
      ok: true,
      value: Object.freeze({
        systemManager: me.system,
        // Someone whose every site is in the trash manages none that is open.
        mayCreate: me.system || sites.some((s) => s.manages && s.deletion?.state !== "trash"),
        trashDays: SITE_TRASH_DAYS,
        sites: Object.freeze(sites.filter((s) => me.system || s.manages)),
      }),
    };
  }

  /** The site under its lock, for someone who manages it; anything else is a missing one. */
  async function managed(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
  ): Promise<{ readonly ok: true; readonly me: Person; readonly siteId: SiteId } | ServiceRefusal> {
    const me = await person(tx, who);
    if (!me.ok) return me;
    if (
      !isSiteId(siteId) ||
      !(me.system || (await isSiteManager(tx, who.organizationId, me.userId, siteId))) ||
      !(await lockSiteForDeletion(tx, who.organizationId, siteId))
    ) {
      return UNKNOWN_SITE();
    }
    return { ok: true, me, siteId };
  }

  /** Into the trash: closed to visitors now, with what it was kept to put back. */
  async function toTrash(
    tx: Queryable,
    organizationId: OrganizationId,
    siteId: SiteId,
    deletionId: string,
    by: UserId,
  ): Promise<ServiceRefusal | undefined> {
    const blocked = deletionRefusals(await siteDeletionBlocks(tx, organizationId, siteId));
    if (blocked !== undefined) return blocked;
    const access = await readPublicAccess(tx, organizationId, siteId);
    if (access === undefined) return UNKNOWN_SITE();
    await moveSiteDeletion(tx, organizationId, deletionId, by, {
      state: "trash",
      accessBefore: access.access,
    });
    if (access.access === "restricted") return undefined;
    const closed = await writePublicAccess(
      tx,
      organizationId,
      siteId,
      "restricted",
      access.version,
      by,
    );
    return closed.ok ? undefined : { ok: false, issues: closed.issues };
  }

  return {
    managedSites(context) {
      return run("managedSites", context, async (tx, who) => {
        const me = await person(tx, who);
        return me.ok ? screen(tx, who.organizationId, me) : me;
      });
    },

    siteDeletionBlocks(context, siteId) {
      return run("siteDeletionBlocks", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        return { ok: true, value: await siteDeletionBlocks(tx, who.organizationId, site.siteId) };
      });
    },

    askSiteDeletion(context, siteId, input) {
      return run("askSiteDeletion", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        const org = who.organizationId;
        if (!hasOnly(input, ["name", "reason"])) {
          return refusal([], "invalid_request", "Send the site's name and why.");
        }
        const stored = await readSite(tx, org, site.siteId);
        const typed = own(input, "name");
        if (typeof typed !== "string" || typed.trim() !== stored?.name) {
          return refusal(["name"], "name_differs", "Type the site's name exactly as it is.");
        }
        const why = own(input, "reason");
        const reason =
          typeof why === "string" ? why.normalize("NFC").replace(/\r\n?/g, "\n").trim() : "";
        // eslint-disable-next-line no-control-regex
        const control = /[\u0000-\u0008\u000b-\u001f\u007f]/.test(reason);
        if (reason === "" || reason.length > 1000 || control) {
          return refusal(["reason"], "invalid_reason", "Say why, in at most 1,000 characters.");
        }
        if ((await openSiteDeletion(tx, org, site.siteId)) !== undefined) {
          return refusal(["siteId"], "already_asked", "That has been asked for already.");
        }
        const blocked = deletionRefusals(await siteDeletionBlocks(tx, org, site.siteId));
        if (blocked !== undefined) return blocked;
        const id = await askForSiteDeletion(tx, org, site.siteId, site.me.userId, reason);
        if (site.me.system) {
          const refused = await toTrash(tx, org, site.siteId, id, site.me.userId);
          if (refused !== undefined) return refused;
        }
        return screen(tx, org, site.me);
      });
    },

    answerSiteDeletion(context, siteId, approve) {
      return run("answerSiteDeletion", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        if (!site.me.system) return notPermitted();
        if (typeof approve !== "boolean") {
          return refusal(["approve"], "invalid_request", "The answer is true or false.");
        }
        const open = await openSiteDeletion(tx, who.organizationId, site.siteId);
        if (open?.state !== "asked") return NOT_ASKED();
        if (approve) {
          const refused = await toTrash(
            tx,
            who.organizationId,
            site.siteId,
            open.id,
            site.me.userId,
          );
          if (refused !== undefined) return refused;
        } else {
          await moveSiteDeletion(tx, who.organizationId, open.id, site.me.userId, {
            state: "refused",
          });
        }
        return screen(tx, who.organizationId, site.me);
      });
    },

    cancelSiteDeletion(context, siteId) {
      return run("cancelSiteDeletion", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        const open = await openSiteDeletion(tx, who.organizationId, site.siteId);
        if (open?.state !== "asked") return NOT_ASKED();
        await moveSiteDeletion(tx, who.organizationId, open.id, site.me.userId, {
          state: "cancelled",
        });
        return screen(tx, who.organizationId, site.me);
      });
    },

    restoreSite(context, siteId) {
      return run("restoreSite", context, async (tx, who) => {
        const site = await managed(tx, who, siteId);
        if (!site.ok) return site;
        const org = who.organizationId;
        const open = await openSiteDeletion(tx, org, site.siteId);
        if (open?.state !== "trash") {
          return refusal(["siteId"], "not_in_trash", "This site isn't in the trash.");
        }
        await moveSiteDeletion(tx, org, open.id, site.me.userId, { state: "restored" });
        const before = open.accessBefore ?? "restricted";
        const now = await readPublicAccess(tx, org, site.siteId);
        if (now !== undefined && now.access !== before) {
          const back = await writePublicAccess(
            tx,
            org,
            site.siteId,
            before,
            now.version,
            site.me.userId,
          );
          if (!back.ok) return { ok: false, issues: back.issues };
        }
        return screen(tx, org, site.me);
      });
    },
  };
}
