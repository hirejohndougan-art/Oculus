/**
 * Membership levels and memberships through the service (T-142b, D-338;
 * core: memberships.ts; db: memberships.ts). Loaded when first used (D-273).
 *
 * **Who.** Levels are the organization's definitions: anyone holding
 * `donors.view` for the whole catalog somewhere reads them; only system
 * managers make or change them (as templates and vocabularies, D-072). A
 * level's dues are an amount of money: left out for anyone without
 * `finances.view` for the whole catalog somewhere (D-338).
 *
 * An agent's memberships are read with `donors.view` and saved with
 * `donors.edit`, scoped as the donor register's contact details are
 * (S-059a): the agent's home site, or a site of a record named by an
 * accession the agent is the source of, must be one where the person holds
 * the permission for the whole catalog. An agent out of reach, another
 * organization's, a record that isn't an agent, and a malformed ID all
 * answer alike (`unknown_member` when listing, `unknown_agent` when
 * saving); a membership out of reach answers as a missing one
 * (`unknown_membership`).
 *
 * A new membership names a level that is offered (not retired); a saved one
 * may keep the retired level it has. Its member never changes. Memberships
 * are never deleted: one that ended is lapsed or cancelled.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import {
  MAX_AGENT_MEMBERSHIPS,
  MAX_MEMBERSHIP_LEVELS,
  isLevelKey,
  isMembershipId,
  isRecordId,
  issue,
  levelWithoutDues,
  newMembershipId,
  validateMembership,
  validateMembershipLevel,
  type Access,
  type Membership,
  type MembershipLevel,
  type Money,
  type OrganizationId,
  type RecordId,
  type RolePermission,
} from "@oculus/core";
import {
  readDonorContact,
  readRecordPlace,
  recordsNamedWithSource,
  sitesBelow,
  sql,
  type Queryable,
} from "@oculus/db";
import {
  agentsReachedFrom,
  countMembershipLevels,
  countMemberships,
  MAX_DUE_MEMBERSHIPS,
  insertMembership,
  insertReminderBatch,
  lastReminded,
  readReminderBatches,
  MAX_MAILING_LIST,
  mailingListRows,
  membershipsDue,
  membershipRoster,
  MAX_ROSTER_MEMBERSHIPS,
  lockAgentMemberships,
  lockMembershipLevels,
  readMembership,
  readMembershipHistory,
  readMembershipLevels,
  readMemberships,
  saveMembershipLevel,
  updateMembership,
  type ListPart,
  type StoredMembership,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { donorSites, holdsDonorPermission } from "./accessions.js";
import { hasOnly, own, type Runner } from "./admin.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A level as staff see it: the dues only for those who may see amounts. */
export interface MembershipLevelView {
  readonly level: MembershipLevel;
  readonly version: number;
  readonly updatedAt: string;
}

/** A membership as staff see it. */
export interface MembershipView {
  readonly membership: Membership;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * The most rows looked through, a part of `PART_ROWS` at a time, for someone
 * whose donor sites aren't every site: who they reach is asked of a whole
 * part at once (S-1952).
 */
const MAX_LOOKED_THROUGH = 20_000;
const PART_ROWS = 500;

/** A membership is reminded again only this many days after its last reminder (S-303). */
export const REMIND_AGAIN_AFTER_DAYS = 7;

/** One membership in the roster (T-143d2), as a report over members shows it. */
export interface RosterMembership {
  readonly membership: Membership;
  readonly agentTitle: string;
  readonly levelName: string;
  /** The level's dues for one term: only for someone with `finances.view` (D-338). */
  readonly dues?: Money;
}

/** Every membership the person reaches, and whether the read stopped short. */
export interface MemberRoster {
  readonly memberships: readonly RosterMembership[];
  readonly complete: boolean;
}

/** Memberships due to renew, and whether there are more than the list holds. */
export interface DueMemberships {
  readonly due: readonly DueMembership[];
  readonly more: boolean;
}

/** A mailing list, and whether there are more people than it holds. */
export interface MailingList {
  readonly people: readonly MailingListRow[];
  readonly more: boolean;
}

/** One person on a mailing list. */
export interface MailingListRow {
  readonly name: string;
  readonly level: string;
  readonly email: string;
  readonly phone: string;
  readonly address: string;
}

/** A membership due to renew, as the reminders list shows it. */
export interface DueMembership {
  readonly membership: Membership;
  readonly agentTitle: string;
  readonly levelName: string;
  readonly hasEmail: boolean;
  /** When a reminder was last sent for it (S-303), if ever. */
  readonly lastRemindedAt?: string;
}

/** Where one reminder goes, or why it doesn't. */
export type ReminderRecipient =
  | {
      readonly membershipId: string;
      readonly email: string;
      readonly levelName: string;
      readonly expiresOn: string;
    }
  | {
      readonly membershipId: string;
      readonly skipped: "not_found" | "not_due" | "no_email" | "recently_reminded";
    };

/** One saved version of a membership. */
export interface MembershipVersion {
  readonly version: number;
  readonly membership: Membership;
  readonly savedBy: string;
  readonly savedAt: string;
}

export interface MembershipOperations {
  /** The organization's levels, by key (dues only with `finances.view`). */
  listMembershipLevels(context: unknown): Promise<ServiceResult<readonly MembershipLevelView[]>>;
  /**
   * Makes a level (`expectedVersion` 0) or changes it (its version): system
   * managers only. `level` is the core level without `organizationId` and
   * `key`, which come from the organization and `key`.
   */
  saveMembershipLevel(
    context: unknown,
    key: unknown,
    level: unknown,
    options?: unknown,
  ): Promise<ServiceResult<MembershipLevelView>>;
  /** An agent's memberships, newest joined first. */
  listMemberships(
    context: unknown,
    agentId: unknown,
  ): Promise<ServiceResult<readonly MembershipView[]>>;
  /**
   * Makes a membership (`membershipId` null, `expectedVersion` 0; the
   * service gives it its ID and organization) or changes one (its version).
   * `membership` is the core membership without `id` and `organizationId`.
   */
  saveMembership(
    context: unknown,
    membershipId: unknown,
    membership: unknown,
    options?: unknown,
  ): Promise<ServiceResult<MembershipView>>;
  /**
   * Active memberships ending within `withinDays` (0 to 366) of the
   * organization's day, soonest first, whose member the person reaches with
   * `donors.view` (T-142g2), with the member's name, the level's and whether
   * a contact email is saved: at most 200, and whether there are more.
   */
  membershipsDue(context: unknown, withinDays: unknown): Promise<ServiceResult<DueMemberships>>;
  /**
   * Who a renewal reminder for each of `membershipIds` (1 to 200) goes to
   * (T-142g2): only memberships whose member the person reaches with
   * `donors.edit`, active, with an end day and a saved email; the rest are
   * named as skipped with why. Sends nothing itself.
   */
  reminderRecipients(
    context: unknown,
    membershipIds: unknown,
  ): Promise<
    ServiceResult<{
      readonly organizationName: string;
      readonly recipients: readonly ReminderRecipient[];
    }>
  >;
  /**
   * A mailing list (T-142h): `members` (active memberships) or `contacts`
   * (saved contact details), each person the person reaches with
   * `donors.view` once, with their saved email, phone and address. Oculus
   * sends nothing: the admin turns it into a CSV. At most 5,000, and
   * whether there are more.
   */
  mailingList(context: unknown, who: unknown): Promise<ServiceResult<MailingList>>;
  /**
   * Records that reminders went to `membershipIds` (1 to 200, each one the
   * person reaches with `donors.edit`), sent by the person now (S-303). The
   * note isn't kept.
   */
  recordReminders(context: unknown, membershipIds: unknown): Promise<ServiceResult<true>>;
  /** The latest batches of reminders: who sent how many, when (S-303). */
  reminderBatches(
    context: unknown,
  ): Promise<
    ServiceResult<
      readonly { readonly sentBy: string; readonly sentAt: string; readonly count: number }[]
    >
  >;
  /**
   * Every membership, whatever its status, whose member the person reaches
   * with `donors.view` (T-143d2, for a report over members), by member,
   * with the member's name and the level's; the level's dues only with
   * `finances.view` (D-338). At most 2,000, and whether that is all.
   */
  memberRoster(context: unknown): Promise<ServiceResult<MemberRoster>>;
  /** A membership's saved versions, oldest first. */
  membershipHistory(
    context: unknown,
    membershipId: unknown,
  ): Promise<ServiceResult<readonly MembershipVersion[]>>;
}

type Refusal = ServiceRefusal;

function refusal(path: (string | number)[], code: string, message: string): Refusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): Refusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_AGENT = (): Refusal =>
  refusal(
    ["membership", "agentId"],
    "unknown_agent",
    "A membership belongs to an agent record you can see.",
  );
const UNKNOWN_MEMBERSHIP = (): Refusal =>
  refusal(["membershipId"], "unknown_membership", "There is no such membership here.");
const BAD_VERSION = (): Refusal =>
  refusal(
    ["options", "expectedVersion"],
    "invalid_version",
    "Give the version you edited (a whole number; 0 for a new one) as expectedVersion.",
  );

const LEVEL_INPUT_KEYS = ["label", "description", "dues", "months", "retired"] as const;
const MEMBERSHIP_INPUT_KEYS = [
  "agentId",
  "levelKey",
  "joinedOn",
  "renewedOn",
  "expiresOn",
  "status",
  "note",
] as const;

function expectedOf(options: unknown): number | undefined {
  const value = own(options, "expectedVersion");
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

/** Whether someone may see amounts of money anywhere: `finances.view` for the whole catalog somewhere. */
function seesAmounts(access: Access): boolean {
  return holdsDonorPermission(access, "finances.view");
}

/**
 * Whether `agentId` is one of the organization's agents within the
 * person's reach for `permission` (S-059a's rule for contact details). Gifts (T-142c) use it too.
 */
export async function reaches(
  tx: Queryable,
  org: OrganizationId,
  access: Access,
  permission: RolePermission,
  agentId: unknown,
): Promise<boolean> {
  if (typeof agentId !== "string" || !isRecordId(agentId)) return false;
  const place = await readRecordPlace(tx, org, agentId);
  if (place?.kind !== "agent") return false;
  const sites = donorSites(access, permission);
  if (sites === "all") return true;
  if (sites.size === 0) return false;
  const named = [agentId, ...(await recordsNamedWithSource(tx, org, agentId))];
  for (const site of await sitesBelow(tx, org, named)) {
    if (site !== null && sites.has(site)) return true;
  }
  return false;
}

/**
 * The first `most` rows of a list whose agent the person reaches with
 * `permission`, and whether there are more. Someone who reaches every site
 * reads it once; anyone else a part at a time, so a list is never cut
 * before the rows they may see are found (S-1952).
 */
async function reachedRows<T>(
  tx: Queryable,
  org: OrganizationId,
  access: Access,
  permission: RolePermission,
  most: number,
  read: (part: ListPart) => Promise<readonly T[]>,
  agentOf: (row: T) => string,
): Promise<{ readonly rows: readonly T[]; readonly more: boolean }> {
  const sites = donorSites(access, permission);
  if (sites === "all") {
    const rows = await read({ limit: most + 1 });
    return { rows: rows.slice(0, most), more: rows.length > most };
  }
  const out: T[] = [];
  const within = [...sites];
  for (let offset = 0; offset < MAX_LOOKED_THROUGH; offset += PART_ROWS) {
    const rows = await read({ offset, limit: PART_ROWS });
    const reached = await agentsReachedFrom(tx, org, rows.map(agentOf), within);
    for (const row of rows) if (reached.has(agentOf(row))) out.push(row);
    if (out.length > most) return { rows: out.slice(0, most), more: true };
    if (rows.length < PART_ROWS) return { rows: out, more: false };
  }
  return { rows: out, more: true };
}

export function membershipOperations(run: Runner): MembershipOperations {
  async function accessOf(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    permission: RolePermission,
  ): Promise<{ ok: true; access: Access; userId: string } | Refusal> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    if (!holdsDonorPermission(access.value, permission)) return NOT_PERMITTED();
    return { ok: true, access: access.value, userId: access.userId };
  }

  function levelView(
    stored: { definition: unknown; version: number; updatedAt: string },
    amounts: boolean,
  ): MembershipLevelView {
    const level = stored.definition as MembershipLevel;
    return Object.freeze({
      level: amounts ? level : levelWithoutDues(level),
      version: stored.version,
      updatedAt: stored.updatedAt,
    });
  }

  function membershipView(stored: StoredMembership): MembershipView {
    return Object.freeze({
      membership: stored.definition as Membership,
      version: stored.version,
      createdAt: stored.createdAt,
      updatedAt: stored.updatedAt,
    });
  }

  return {
    async listMembershipLevels(context) {
      return run("listMembershipLevels", context, async (tx, who) => {
        const may = await accessOf(tx, who, "donors.view");
        if (!may.ok) return may;
        const amounts = seesAmounts(may.access);
        const levels = await readMembershipLevels(tx, who.organizationId);
        return { ok: true, value: Object.freeze(levels.map((l) => levelView(l, amounts))) };
      });
    },

    async saveMembershipLevel(context, key, level, options) {
      return run("saveMembershipLevel", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!access.value.systemManager) return NOT_PERMITTED();
        const expected = expectedOf(options);
        if (expected === undefined) return BAD_VERSION();
        if (!isLevelKey(key)) {
          return refusal(
            ["key"],
            "invalid_key",
            "A level's key is 1 to 40 lower case letters, digits and underscores, starting with a letter.",
          );
        }
        if (!hasOnly(level, LEVEL_INPUT_KEYS)) {
          return refusal(
            ["level"],
            "invalid_request",
            `A level is ${LEVEL_INPUT_KEYS.join(", ")}.`,
          );
        }
        const candidate: Record<string, unknown> = { organizationId: who.organizationId, key };
        for (const k of LEVEL_INPUT_KEYS) {
          const value = own(level, k);
          if (value !== undefined) candidate[k] = value;
        }
        const checked = validateMembershipLevel(candidate);
        if (!checked.ok) return checked;
        if (expected === 0) await lockMembershipLevels(tx, who.organizationId);
        if (
          expected === 0 &&
          (await countMembershipLevels(tx, who.organizationId)) >= MAX_MEMBERSHIP_LEVELS
        ) {
          return refusal(
            ["key"],
            "too_many",
            `An organization keeps at most ${String(MAX_MEMBERSHIP_LEVELS)} levels: retire one and change it instead.`,
          );
        }
        const saved = await saveMembershipLevel(tx, checked.value, access.userId, expected);
        if (!saved.ok) {
          return refusal(
            ["options", "expectedVersion"],
            "version_conflict",
            expected === 0
              ? "There is already a level with this key. Read the levels again."
              : "The level was changed by someone else since you opened it. Read it again.",
          );
        }
        return { ok: true, value: levelView(saved.value, true) };
      });
    },

    async listMemberships(context, agentId) {
      return run("listMemberships", context, async (tx, who) => {
        const may = await accessOf(tx, who, "donors.view");
        if (!may.ok) return may;
        if (!(await reaches(tx, who.organizationId, may.access, "donors.view", agentId))) {
          // As a missing record: the API answers 404.
          return refusal(["agentId"], "unknown_member", "There is no such agent here.");
        }
        const rows = await readMemberships(tx, who.organizationId, agentId as RecordId);
        return { ok: true, value: Object.freeze(rows.map(membershipView)) };
      });
    },

    async saveMembership(context, membershipId, input, options) {
      return run("saveMembership", context, async (tx, who) => {
        const may = await accessOf(tx, who, "donors.edit");
        if (!may.ok) return may;
        const expected = expectedOf(options);
        if (expected === undefined) return BAD_VERSION();
        if (!hasOnly(input, MEMBERSHIP_INPUT_KEYS)) {
          return refusal(
            ["membership"],
            "invalid_request",
            `A membership is ${MEMBERSHIP_INPUT_KEYS.join(", ")}.`,
          );
        }
        const making = membershipId === null;
        if (making !== (expected === 0)) return BAD_VERSION();
        let before: StoredMembership | undefined;
        if (!making) {
          if (typeof membershipId !== "string" || !isMembershipId(membershipId)) {
            return UNKNOWN_MEMBERSHIP();
          }
          before = await readMembership(tx, who.organizationId, membershipId);
          if (before === undefined) return UNKNOWN_MEMBERSHIP();
          const was = before.definition as Membership;
          // One out of reach is missing to them, even to change.
          if (!(await reaches(tx, who.organizationId, may.access, "donors.edit", was.agentId))) {
            return UNKNOWN_MEMBERSHIP();
          }
          if (own(input, "agentId") !== was.agentId) {
            return refusal(
              ["membership", "agentId"],
              "member_changed",
              "A membership's member never changes: make a new membership instead.",
            );
          }
        }
        const agentId = own(input, "agentId");
        if (!(await reaches(tx, who.organizationId, may.access, "donors.edit", agentId))) {
          return UNKNOWN_AGENT();
        }
        const candidate: Record<string, unknown> = {
          id: making ? newMembershipId() : membershipId,
          organizationId: who.organizationId,
        };
        for (const k of MEMBERSHIP_INPUT_KEYS) {
          const value = own(input, k);
          if (value !== undefined) candidate[k] = value;
        }
        const checked = validateMembership(candidate);
        if (!checked.ok) return checked;
        const levels = await readMembershipLevels(tx, who.organizationId);
        const level = levels
          .map((l) => l.definition as MembershipLevel)
          .find((l) => l.key === checked.value.levelKey);
        const keeps =
          before !== undefined &&
          (before.definition as Membership).levelKey === checked.value.levelKey;
        if (level === undefined || (level.retired === true && !keeps)) {
          return refusal(
            ["membership", "levelKey"],
            "unknown_level",
            "Choose one of the levels your organization offers.",
          );
        }
        if (making) {
          await lockAgentMemberships(tx, who.organizationId, checked.value.agentId);
          const count = await countMemberships(tx, who.organizationId, checked.value.agentId);
          if (count >= MAX_AGENT_MEMBERSHIPS) {
            return refusal(
              ["membership", "agentId"],
              "too_many",
              `An agent keeps at most ${String(MAX_AGENT_MEMBERSHIPS)} memberships: change one instead.`,
            );
          }
        }
        const saved = making
          ? await insertMembership(tx, checked.value, may.userId)
          : await updateMembership(tx, checked.value, may.userId, expected);
        if (!saved.ok) {
          return saved.code === "missing_agent"
            ? UNKNOWN_AGENT()
            : saved.code === "missing_level"
              ? refusal(
                  ["membership", "levelKey"],
                  "unknown_level",
                  "Choose one of the levels your organization offers.",
                )
              : refusal(
                  ["options", "expectedVersion"],
                  "version_conflict",
                  "The membership was changed by someone else since you opened it. Read it again.",
                );
        }
        return { ok: true, value: membershipView(saved.value) };
      });
    },

    async membershipHistory(context, membershipId) {
      return run("membershipHistory", context, async (tx, who) => {
        const may = await accessOf(tx, who, "donors.view");
        if (!may.ok) return may;
        if (typeof membershipId !== "string" || !isMembershipId(membershipId)) {
          return UNKNOWN_MEMBERSHIP();
        }
        const row = await readMembership(tx, who.organizationId, membershipId);
        if (row === undefined) return UNKNOWN_MEMBERSHIP();
        const agentId = (row.definition as Membership).agentId;
        if (!(await reaches(tx, who.organizationId, may.access, "donors.view", agentId))) {
          return UNKNOWN_MEMBERSHIP();
        }
        const versions = await readMembershipHistory(tx, who.organizationId, membershipId);
        return {
          ok: true,
          value: Object.freeze(
            versions.map((v) =>
              Object.freeze({
                version: v.version,
                membership: v.definition as Membership,
                savedBy: v.savedBy,
                savedAt: v.savedAt,
              }),
            ),
          ),
        };
      });
    },

    async membershipsDue(context, withinDays) {
      return run("membershipsDue", context, async (tx, who) => {
        const may = await accessOf(tx, who, "donors.view");
        if (!may.ok) return may;
        if (
          typeof withinDays !== "number" ||
          !Number.isInteger(withinDays) ||
          withinDays < 0 ||
          withinDays > 366
        ) {
          return refusal(["withinDays"], "invalid_days", "withinDays is 0 to 366.");
        }
        const [row] = await tx.rows<{ until: string | null }>(sql`
          SELECT to_char(public.organization_local_day(${who.organizationId}::uuid)::date
                         + ${withinDays}::integer, 'YYYY-MM-DD') AS until`);
        const until =
          row?.until ?? new Date(Date.now() + withinDays * 86_400_000).toISOString().slice(0, 10);
        const levels = new Map(
          (await readMembershipLevels(tx, who.organizationId)).map((l) => {
            const level = l.definition as MembershipLevel;
            return [level.key, level.label] as const;
          }),
        );
        const due: DueMembership[] = [];
        const { rows, more } = await reachedRows(
          tx,
          who.organizationId,
          may.access,
          "donors.view",
          MAX_DUE_MEMBERSHIPS,
          (part) => membershipsDue(tx, who.organizationId, until, part),
          (row) => (row.definition as Membership).agentId,
        );
        const reminded = await lastReminded(
          tx,
          who.organizationId,
          rows.map((r) => (r.definition as Membership).id),
        );
        // Read together (S-1467).
        const emails = new Set(
          (
            await tx.rows<{ agent_id: string }>(sql`
              SELECT agent_id::text AS agent_id FROM public.donor_contacts
              WHERE organization_id = ${who.organizationId}::uuid
                AND agent_id = ANY (${rows.map((r) => (r.definition as Membership).agentId)}::uuid[])
                AND coalesce(definition ->> 'email', '') <> ''`)
          ).map((r) => r.agent_id),
        );
        for (const m of rows) {
          const membership = m.definition as Membership;
          due.push(
            Object.freeze({
              membership,
              agentTitle: m.agentTitle,
              levelName: levels.get(membership.levelKey) ?? membership.levelKey,
              hasEmail: emails.has(membership.agentId),
              ...((at) => (at === undefined ? {} : { lastRemindedAt: at }))(
                reminded.get(membership.id),
              ),
            }),
          );
        }
        return { ok: true, value: Object.freeze({ due: Object.freeze(due), more }) };
      });
    },

    async reminderRecipients(context, membershipIds) {
      return run("reminderRecipients", context, async (tx, who) => {
        const may = await accessOf(tx, who, "donors.edit");
        if (!may.ok) return may;
        if (
          !Array.isArray(membershipIds) ||
          membershipIds.length < 1 ||
          membershipIds.length > MAX_DUE_MEMBERSHIPS ||
          new Set(membershipIds).size !== membershipIds.length
        ) {
          return refusal(
            ["membershipIds"],
            "invalid_list",
            `Give 1 to ${String(MAX_DUE_MEMBERSHIPS)} different membership IDs.`,
          );
        }
        const levels = new Map(
          (await readMembershipLevels(tx, who.organizationId)).map((l) => {
            const level = l.definition as MembershipLevel;
            return [level.key, level.label] as const;
          }),
        );
        const out: ReminderRecipient[] = [];
        const reminded = await lastReminded(
          tx,
          who.organizationId,
          (membershipIds as unknown[]).filter((m): m is string => typeof m === "string"),
        );
        const weekAgo = new Date(Date.now() - REMIND_AGAIN_AFTER_DAYS * 86_400_000).toISOString();
        for (const id of membershipIds as unknown[]) {
          const membershipId = typeof id === "string" ? id : "";
          const row = isMembershipId(id)
            ? await readMembership(tx, who.organizationId, id)
            : undefined;
          const membership = row?.definition as Membership | undefined;
          if (
            membership === undefined ||
            !(await reaches(tx, who.organizationId, may.access, "donors.edit", membership.agentId))
          ) {
            out.push({ membershipId, skipped: "not_found" });
            continue;
          }
          if (membership.status !== "active" || membership.expiresOn === undefined) {
            out.push({ membershipId, skipped: "not_due" });
            continue;
          }
          const last = reminded.get(membershipId);
          if (last !== undefined && last > weekAgo) {
            out.push({ membershipId, skipped: "recently_reminded" });
            continue;
          }
          const contact = await readDonorContact(tx, who.organizationId, membership.agentId);
          const email = (contact?.definition as { email?: unknown } | undefined)?.email;
          if (typeof email !== "string" || email === "") {
            out.push({ membershipId, skipped: "no_email" });
            continue;
          }
          out.push({
            membershipId,
            email,
            levelName: levels.get(membership.levelKey) ?? membership.levelKey,
            expiresOn: membership.expiresOn,
          });
        }
        const [org] = await tx.rows<{ name: string }>(sql`
          SELECT name FROM public.organizations WHERE id = ${who.organizationId}::uuid`);
        return {
          ok: true,
          value: Object.freeze({
            organizationName: org?.name ?? "Your historical society",
            recipients: Object.freeze(out),
          }),
        };
      });
    },

    async mailingList(context, who) {
      return run("mailingList", context, async (tx, actor) => {
        const may = await accessOf(tx, actor, "donors.view");
        if (!may.ok) return may;
        if (who !== "members" && who !== "contacts") {
          return refusal(["who"], "invalid_list", 'who is "members" or "contacts".');
        }
        const levels = new Map(
          (await readMembershipLevels(tx, actor.organizationId)).map((l) => {
            const level = l.definition as MembershipLevel;
            return [level.key, level.label] as const;
          }),
        );
        const { rows, more } = await reachedRows(
          tx,
          actor.organizationId,
          may.access,
          "donors.view",
          MAX_MAILING_LIST,
          (part) => mailingListRows(tx, actor.organizationId, who, part),
          (row) => row.agentId,
        );
        const out: MailingListRow[] = [];
        for (const row of rows) {
          const contact = (row.contact ?? {}) as {
            email?: unknown;
            phone?: unknown;
            address?: unknown;
          };
          const text = (v: unknown) => (typeof v === "string" ? v : "");
          out.push(
            Object.freeze({
              name: row.title,
              level: row.levelKey === "" ? "" : (levels.get(row.levelKey) ?? row.levelKey),
              email: text(contact.email),
              phone: text(contact.phone),
              address: text(contact.address),
            }),
          );
        }
        return { ok: true, value: Object.freeze({ people: Object.freeze(out), more }) };
      });
    },

    async memberRoster(context) {
      return run("memberRoster", context, async (tx, actor) => {
        const may = await accessOf(tx, actor, "donors.view");
        if (!may.ok) return may;
        const amounts = seesAmounts(may.access);
        const levels = new Map(
          (await readMembershipLevels(tx, actor.organizationId)).map((l) => {
            const level = l.definition as MembershipLevel;
            return [level.key, level] as const;
          }),
        );
        const { rows, more } = await reachedRows(
          tx,
          actor.organizationId,
          may.access,
          "donors.view",
          MAX_ROSTER_MEMBERSHIPS,
          (part) => membershipRoster(tx, actor.organizationId, part),
          (row) => (row.definition as Membership).agentId,
        );
        const out: RosterMembership[] = [];
        for (const row of rows) {
          const membership = row.definition as Membership;
          const level = levels.get(membership.levelKey);
          out.push(
            Object.freeze({
              membership,
              agentTitle: row.agentTitle,
              levelName: level?.label ?? membership.levelKey,
              ...(amounts && level?.dues !== undefined ? { dues: level.dues } : {}),
            }),
          );
        }
        return {
          ok: true,
          value: Object.freeze({ memberships: Object.freeze(out), complete: !more }),
        };
      });
    },

    async recordReminders(context, membershipIds) {
      return run("recordReminders", context, async (tx, who) => {
        const may = await accessOf(tx, who, "donors.edit");
        if (!may.ok) return may;
        if (
          !Array.isArray(membershipIds) ||
          membershipIds.length < 1 ||
          membershipIds.length > MAX_DUE_MEMBERSHIPS ||
          new Set(membershipIds).size !== membershipIds.length ||
          !membershipIds.every((m) => isMembershipId(m))
        ) {
          return refusal(
            ["membershipIds"],
            "invalid_list",
            `Give 1 to ${String(MAX_DUE_MEMBERSHIPS)} different membership IDs.`,
          );
        }
        for (const id of membershipIds as string[]) {
          const row = await readMembership(tx, who.organizationId, id);
          const membership = row?.definition as Membership | undefined;
          if (
            membership === undefined ||
            !(await reaches(tx, who.organizationId, may.access, "donors.edit", membership.agentId))
          ) {
            return refusal(
              ["membershipIds"],
              "unknown_membership",
              "There is no such membership here.",
            );
          }
        }
        await insertReminderBatch(
          tx,
          who.organizationId,
          newMembershipId(),
          may.userId,
          membershipIds,
        );
        return { ok: true, value: true as const };
      });
    },

    async reminderBatches(context) {
      return run("reminderBatches", context, async (tx, who) => {
        const may = await accessOf(tx, who, "donors.view");
        if (!may.ok) return may;
        return { ok: true, value: await readReminderBatches(tx, who.organizationId) };
      });
    },
  };
}
