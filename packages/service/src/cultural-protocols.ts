/**
 * Visitor groups and cultural protocols through the service (T-172a,
 * D-502; core: `@oculus/core/cultural-protocols`; storage: migration 0553).
 *
 * **Who.**
 * - A site's *groups and protocols* are listed, made, changed and removed
 *   by those holding `site.settings` on the site (its managers). Another
 *   organization's site, or one the person can't manage, answers
 *   `unknown_site`, like a missing one. Changing a protocol that records
 *   are under so that it hides less (to open, from named groups to any of
 *   the site's, another group named, or a time of year taken away or
 *   changed) also takes `records.publish` for the whole site: it puts those
 *   records before the public, or visitors who couldn't see them (S-1760).
 * - The *protocols to choose from* are also listed for anyone who may edit
 *   or publish records on the site.
 * - Putting a record that has none *under a protocol* takes being able to
 *   edit or publish it: it only ever takes something off the public.
 *   *Changing or taking away* a record's protocol takes `records.publish`
 *   where the record is, and the deployment's `mayChangePublicOutput`, as
 *   publishing does. The protocol must be of the record's home site.
 * - *Reading* a record's protocol takes being able to see the record.
 *
 * A community record (T-174) under a protocol counts as a record under it:
 * the same permission to hide less, and it keeps the protocol in use. Its
 * own protocol is set by `community-records.ts`.
 *
 * A group a protocol names, or a protocol a record is under, can't be
 * removed (`in_use`). Every change is logged with who and when.
 */
import {
  isRecordId,
  isSiteId,
  issue,
  permits,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  MAX_CULTURAL_PROTOCOLS,
  MAX_VISITOR_GROUPS,
  PROTOCOL_ACCESS,
  validateCulturalProtocol,
  validateVisitorGroup,
  type CulturalProtocolInput,
} from "@oculus/core/cultural-protocols";
import { lockRecord, readRecordPlace, siteOfOrganization, type Queryable } from "@oculus/db";
import {
  CULTURAL_PROTOCOL_NAME_TAKEN,
  RECORD_PROTOCOL_OTHER_SITE,
  VISITOR_GROUP_NAME_TAKEN,
  countCulturalProtocols,
  countVisitorGroups,
  deleteCulturalProtocol,
  deleteVisitorGroup,
  listCulturalProtocols,
  recordsWithCommunityProtocol,
  listProtocolRecords,
  listVisitorGroups,
  lockCulturalProtocol,
  readRecordProtocol,
  writeCulturalProtocol,
  writeRecordProtocol,
  writeVisitorGroup,
  type StoredCulturalProtocol,
  type StoredVisitorGroup,
} from "@oculus/db/on-demand";
import { RecordAccess, editPermissions, noSuchRecord, readAccess } from "./access.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** The protocol a record is under, and what the person may do. */
export interface RecordProtocolView {
  readonly recordId: RecordId;
  readonly protocol: {
    readonly id: string;
    readonly name: string;
    readonly access: "open" | "group" | "strict";
  } | null;
  /** When it was put under it (UTC). */
  readonly setAt: string | null;
  /** Whether the person may put it under a protocol while it has none. */
  readonly canSet: boolean;
  /** Whether the person may change or take away its protocol. */
  readonly canChange: boolean;
}

export interface CulturalProtocolOperations {
  /** A site's visitor groups (its managers). */
  listVisitorGroups(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<readonly StoredVisitorGroup[]>>;
  /** Makes a group (`groupId` null) or changes one; returns the site's groups. */
  saveVisitorGroup(
    context: unknown,
    siteId: unknown,
    groupId: unknown,
    group: unknown,
  ): Promise<ServiceResult<readonly StoredVisitorGroup[]>>;
  /** Removes a group no protocol names. */
  removeVisitorGroup(
    context: unknown,
    siteId: unknown,
    groupId: unknown,
  ): Promise<ServiceResult<{ readonly removed: true }>>;
  /** A site's cultural protocols (its managers, and its records' editors and publishers). */
  listCulturalProtocols(
    context: unknown,
    siteId: unknown,
  ): Promise<ServiceResult<readonly StoredCulturalProtocol[]>>;
  /** Makes a protocol (`protocolId` null) or changes one; returns the site's protocols. */
  saveCulturalProtocol(
    context: unknown,
    siteId: unknown,
    protocolId: unknown,
    protocol: unknown,
  ): Promise<ServiceResult<readonly StoredCulturalProtocol[]>>;
  /** Removes a protocol no record is under. */
  removeCulturalProtocol(
    context: unknown,
    siteId: unknown,
    protocolId: unknown,
  ): Promise<ServiceResult<{ readonly removed: true }>>;
  /** The protocol a record is under. */
  recordProtocol(context: unknown, recordId: unknown): Promise<ServiceResult<RecordProtocolView>>;
  /** Puts a record under a protocol (`{ protocolId }`) or takes it off (`{ protocolId: null }`). */
  setRecordProtocol(
    context: unknown,
    recordId: unknown,
    request: unknown,
  ): Promise<ServiceResult<RecordProtocolView>>;
}

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site here.");
const UNKNOWN_GROUP = (): ServiceRefusal =>
  refusal(["groupId"], "unknown_group", "This site has no such visitor group.");
const UNKNOWN_PROTOCOL = (): ServiceRefusal =>
  refusal(["protocolId"], "unknown_protocol", "This site has no such cultural protocol.");
const NOT_PERMITTED = (): ServiceRefusal =>
  refusal([], "not_permitted", "You don't have permission to do this.");

function constraintOf(error: unknown): unknown {
  return (error as { constraint?: unknown } | null)?.constraint;
}

type Hook = (
  tx: Queryable,
  request: {
    readonly organizationId: OrganizationId;
    readonly actor: string;
    readonly recordId: RecordId;
    readonly change: "publish" | "withdraw";
  },
) => Promise<ServiceRefusal | undefined>;

/**
 * Whether anyone, signed in to one of the site's groups or not (T-172c), may
 * see under `after` what `before` kept from them.
 */
function hidesLess(
  before: StoredCulturalProtocol,
  after: Pick<CulturalProtocolInput, "access" | "groupIds" | "season">,
): boolean {
  if (
    before.season !== null &&
    (before.season.from !== after.season?.from || before.season.to !== after.season.to)
  ) {
    return true;
  }
  if (PROTOCOL_ACCESS.indexOf(after.access) < PROTOCOL_ACCESS.indexOf(before.access)) return true;
  return before.access === "strict" && after.groupIds.some((g) => !before.groupIds.includes(g));
}

export function culturalProtocolOperations(
  run: Runner,
  mayChangePublicOutput?: Hook,
): CulturalProtocolOperations {
  /** The site, if it is the organization's and the person may do this there. */
  async function siteFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    siteId: unknown,
    purpose: "manage" | "choose",
  ): Promise<{ ok: true; siteId: SiteId; userId: UserId; publishes: boolean } | ServiceRefusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!isSiteId(siteId) || !(await siteOfOrganization(tx, who.organizationId, siteId))) {
      return UNKNOWN_SITE();
    }
    const manages = permits(access.value, "site.settings", { on: "site", siteId });
    const target = { on: "catalog" as const, site: siteId };
    const publishes = permits(access.value, "records.publish", target);
    const chooses = manages || publishes || permits(access.value, "records.edit", target);
    // One the person can't manage answers like a missing one.
    if (!(purpose === "manage" ? manages : chooses)) return UNKNOWN_SITE();
    return { ok: true, siteId, userId: access.userId, publishes };
  }

  /** The record under its row lock, and what the person may do with it. */
  async function recordFor(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: unknown,
    mode: "read" | "write",
  ): Promise<
    | {
        ok: true;
        recordId: RecordId;
        siteId: SiteId | null;
        userId: UserId;
        publishes: boolean;
        edits: boolean;
      }
    | ServiceRefusal
  > {
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
    const access = await readAccess(tx, who.organizationId, who.actor, { lock: true });
    if (!access.ok) return access;
    const checker = new RecordAccess(tx, who.organizationId, access.value, mode);
    await checker.settle();
    if (
      (await lockRecord(
        tx,
        who.organizationId,
        recordId,
        mode === "write" ? "no_key_update" : "share",
      )) === undefined
    ) {
      return noSuchRecord();
    }
    const place = await readRecordPlace(tx, who.organizationId, recordId);
    if (place === undefined) return noSuchRecord();
    const position = {
      kind: place.kind,
      id: recordId,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    };
    const seen = await checker.onRecord(position, []);
    if (seen) return seen;
    const publishes = (await checker.onRecord(position, ["records.publish"])) === undefined;
    const edits = (await checker.onRecord(position, [], editPermissions(place.kind))) === undefined;
    return {
      ok: true,
      recordId,
      siteId: place.siteId,
      userId: access.userId,
      publishes,
      edits,
    };
  }

  async function recordView(
    tx: Queryable,
    organizationId: OrganizationId,
    found: { recordId: RecordId; publishes: boolean; edits: boolean },
  ): Promise<RecordProtocolView> {
    const now = await readRecordProtocol(tx, organizationId, found.recordId);
    return Object.freeze({
      recordId: found.recordId,
      protocol:
        now === undefined
          ? null
          : Object.freeze({ id: now.protocolId, name: now.name, access: now.access }),
      setAt: now?.setAt ?? null,
      canSet: found.publishes || found.edits,
      canChange: found.publishes,
    });
  }

  return {
    listVisitorGroups(context, siteId) {
      return run("listVisitorGroups", context, async (tx, who) => {
        const site = await siteFor(tx, who, siteId, "manage");
        if (!site.ok) return site;
        return { ok: true, value: await listVisitorGroups(tx, who.organizationId, site.siteId) };
      });
    },

    saveVisitorGroup(context, siteId, groupId, group) {
      return run("saveVisitorGroup", context, async (tx, who) => {
        const site = await siteFor(tx, who, siteId, "manage");
        if (!site.ok) return site;
        if (groupId !== null && !isRecordId(groupId)) return UNKNOWN_GROUP();
        const checked = validateVisitorGroup(group);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        if (
          groupId === null &&
          (await countVisitorGroups(tx, who.organizationId, site.siteId)) >= MAX_VISITOR_GROUPS
        ) {
          return refusal(
            [],
            "too_many_groups",
            `A site has at most ${String(MAX_VISITOR_GROUPS)} visitor groups.`,
          );
        }
        try {
          const saved = await writeVisitorGroup(
            tx,
            who.organizationId,
            site.siteId,
            groupId ?? undefined,
            checked.value,
            site.userId,
          );
          if (saved === undefined) return UNKNOWN_GROUP();
        } catch (error) {
          if (constraintOf(error) === VISITOR_GROUP_NAME_TAKEN) {
            return refusal(["name"], "name_taken", "This site already has a group by that name.");
          }
          throw error;
        }
        return { ok: true, value: await listVisitorGroups(tx, who.organizationId, site.siteId) };
      });
    },

    removeVisitorGroup(context, siteId, groupId) {
      return run("removeVisitorGroup", context, async (tx, who) => {
        const site = await siteFor(tx, who, siteId, "manage");
        if (!site.ok) return site;
        if (!isRecordId(groupId)) return UNKNOWN_GROUP();
        const done = await deleteVisitorGroup(
          tx,
          who.organizationId,
          site.siteId,
          groupId,
          site.userId,
        );
        if (done === "missing") return UNKNOWN_GROUP();
        if (done === "in_use") {
          return refusal(
            ["groupId"],
            "group_in_use",
            "A protocol names this group. Take it off the protocol first.",
          );
        }
        return { ok: true, value: Object.freeze({ removed: true as const }) };
      });
    },

    listCulturalProtocols(context, siteId) {
      return run("listCulturalProtocols", context, async (tx, who) => {
        const site = await siteFor(tx, who, siteId, "choose");
        if (!site.ok) return site;
        return {
          ok: true,
          value: await listCulturalProtocols(tx, who.organizationId, site.siteId),
        };
      });
    },

    saveCulturalProtocol(context, siteId, protocolId, protocol) {
      return run("saveCulturalProtocol", context, async (tx, who) => {
        const site = await siteFor(tx, who, siteId, "manage");
        if (!site.ok) return site;
        if (protocolId !== null && !isRecordId(protocolId)) return UNKNOWN_PROTOCOL();
        const checked = validateCulturalProtocol(protocol);
        if (!checked.ok) return { ok: false, issues: checked.issues };
        const groups = new Set(
          (await listVisitorGroups(tx, who.organizationId, site.siteId)).map((g) => g.id),
        );
        if (checked.value.groupIds.some((g) => !groups.has(g))) {
          return refusal(["groupIds"], "unknown_group", "This site has no such visitor group.");
        }
        if (protocolId === null) {
          if (
            (await countCulturalProtocols(tx, who.organizationId, site.siteId)) >=
            MAX_CULTURAL_PROTOCOLS
          ) {
            return refusal(
              [],
              "too_many_protocols",
              `A site has at most ${String(MAX_CULTURAL_PROTOCOLS)} cultural protocols.`,
            );
          }
        } else {
          if (
            (await lockCulturalProtocol(tx, who.organizationId, protocolId, "update")) === undefined
          ) {
            return UNKNOWN_PROTOCOL();
          }
          const before = (await listCulturalProtocols(tx, who.organizationId, site.siteId)).find(
            (p) => p.id === protocolId,
          );
          if (before === undefined) return UNKNOWN_PROTOCOL();
          // Community records under it (T-174) are shown again with it too.
          const shows = hidesLess(before, checked.value);
          const under = shows
            ? new Set([
                ...(await listProtocolRecords(tx, who.organizationId, protocolId)),
                ...(await recordsWithCommunityProtocol(tx, who.organizationId, protocolId)),
              ])
            : new Set<RecordId>();
          if (under.size > 0 && !site.publishes) {
            return refusal(
              ["access"],
              "not_permitted",
              "Records are under this protocol, and this change would show them to more people. It takes permission to publish on this site.",
            );
          }
          // It puts every record under it back before the public: asked
          // for each, as publishing it would be (wherever it now is).
          for (const recordId of under) {
            const hook = await mayChangePublicOutput?.(tx, {
              organizationId: who.organizationId,
              actor: who.actor,
              recordId,
              change: "publish",
            });
            if (hook) return hook;
          }
        }
        try {
          const saved = await writeCulturalProtocol(
            tx,
            who.organizationId,
            site.siteId,
            protocolId ?? undefined,
            checked.value,
            site.userId,
          );
          if (saved === undefined) return UNKNOWN_PROTOCOL();
        } catch (error) {
          if (constraintOf(error) === CULTURAL_PROTOCOL_NAME_TAKEN) {
            return refusal(
              ["name"],
              "name_taken",
              "This site already has a protocol by that name.",
            );
          }
          throw error;
        }
        return {
          ok: true,
          value: await listCulturalProtocols(tx, who.organizationId, site.siteId),
        };
      });
    },

    removeCulturalProtocol(context, siteId, protocolId) {
      return run("removeCulturalProtocol", context, async (tx, who) => {
        const site = await siteFor(tx, who, siteId, "manage");
        if (!site.ok) return site;
        if (!isRecordId(protocolId)) return UNKNOWN_PROTOCOL();
        const done = await deleteCulturalProtocol(
          tx,
          who.organizationId,
          site.siteId,
          protocolId,
          site.userId,
        );
        if (done === "missing") return UNKNOWN_PROTOCOL();
        if (done === "in_use") {
          return refusal(
            ["protocolId"],
            "protocol_in_use",
            "Records are under this protocol. Take them off it first.",
          );
        }
        return { ok: true, value: Object.freeze({ removed: true as const }) };
      });
    },

    recordProtocol(context, recordId) {
      return run("recordProtocol", context, async (tx, who) => {
        const found = await recordFor(tx, who, recordId, "read");
        if (!found.ok) return found;
        return { ok: true, value: await recordView(tx, who.organizationId, found) };
      });
    },

    setRecordProtocol(context, recordId, request) {
      return run("setRecordProtocol", context, async (tx, who) => {
        const wanted = own(request, "protocolId");
        if (!hasOnly(request, ["protocolId"]) || (wanted !== null && typeof wanted !== "string")) {
          return refusal(
            ["request"],
            "invalid_request",
            "Give { protocolId } to put a record under a protocol, or { protocolId: null } to take it off.",
          );
        }
        const found = await recordFor(tx, who, recordId, "write");
        if (!found.ok) return found;
        const before = await readRecordProtocol(tx, who.organizationId, found.recordId);
        if ((before?.protocolId ?? null) === wanted) {
          return { ok: true, value: await recordView(tx, who.organizationId, found) };
        }
        if (before === undefined ? !(found.publishes || found.edits) : !found.publishes) {
          return NOT_PERMITTED();
        }
        if (wanted !== null) {
          const protocol = await lockCulturalProtocol(tx, who.organizationId, wanted);
          if (protocol === undefined) return UNKNOWN_PROTOCOL();
          if (found.siteId === null || protocol.siteId !== found.siteId) {
            return refusal(
              ["protocolId"],
              "other_site",
              "A record is put under a protocol of its own site.",
            );
          }
        }
        if (before !== undefined) {
          const hook = await mayChangePublicOutput?.(tx, {
            organizationId: who.organizationId,
            actor: who.actor,
            recordId: found.recordId,
            change: "publish",
          });
          if (hook) return hook;
        }
        try {
          await writeRecordProtocol(tx, who.organizationId, found.recordId, wanted, found.userId);
        } catch (error) {
          if (constraintOf(error) === RECORD_PROTOCOL_OTHER_SITE) {
            return refusal(
              ["protocolId"],
              "other_site",
              "A record is put under a protocol of its own site.",
            );
          }
          throw error;
        }
        return { ok: true, value: await recordView(tx, who.organizationId, found) };
      });
    },
  };
}
