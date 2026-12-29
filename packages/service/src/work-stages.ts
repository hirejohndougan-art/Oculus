/**
 * Custom working stages (T-193, D-470), beside D-075's publishing states and
 * never in place of them: a move never publishes, withdraws or sends a
 * record for review, and nothing here reads or writes its state.
 *
 * **Stage sets** are the organization's definitions: anyone with
 * `records.view` reads them (with how many records of the sites they see
 * whole wait in each stage, the dashboard's counts); only those who may
 * change templates and record types (`catalog.definitions`, system
 * managers, D-072) save or delete them. A stage that still holds records
 * can't be taken out of a set, nor a set that holds any deleted or pointed
 * at other records.
 *
 * **Moving a record** (`moveRecordStage`): the person must see it. Entering
 * the first stage needs `records.edit` on it. Moving on from a stage, back,
 * or out of stages needs one of the stage's roles held at the record's home
 * site (a role only shared into it never counts), or `records.edit` there
 * when the stage names none; system managers may always. Moving forward
 * runs the checks of every stage passed (core `planStageMove`), refused
 * with each missing field or image named, values never quoted. The caller
 * names the stage it saw (`from`), so two people moving one record at once
 * can't both win. Every move is in the change log (0549's events).
 *
 * **Queues** list a set's records waiting in chosen stages, on the sites the
 * person sees whole; `mine` keeps the stages the person may move on from.
 * **Batch moves** take a saved set's records (T-147a) through the same
 * checks, one by one, reporting each refusal.
 *
 * STAFF ONLY.
 */
import {
  holdsAnywhere,
  isRecordId,
  issue,
  permits,
  type Access,
  type Issue,
  type OrganizationId,
  type RecordId,
  type RolePermission,
  type SiteId,
  type UserId,
} from "@oculus/core";
import {
  MAX_STAGE_NOTE,
  MAX_STAGE_SETS,
  planStageMove,
  removedStageKeys,
  sameStageTarget,
  stageCheckIssues,
  stageSetFor,
  validateStageSet,
  type StageSetDefinition,
} from "@oculus/core/work-stages";
import type { Queryable } from "@oculus/db";
import {
  deleteStageSet,
  insertStageSet,
  listStageSets,
  readRecordSet,
  readStageSet,
  recordStageFacts,
  recordStageHistory,
  recordsInStages,
  setRecordStage,
  stageCounts,
  stageQueue,
  updateStageSet,
  type StageEvent,
  type StageQueueEntry,
  type StoredStageSet,
} from "@oculus/db/on-demand";
import { RecordAccess, noSuchRecord, notPermitted, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import { readOptions, readPage, sitesFor, type SiteRunner } from "./authorities.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** A stage set as read, with how many records of the reader's sites wait in each stage. */
export interface StageSetView {
  readonly id: string;
  readonly version: number;
  readonly updatedAt: string;
  readonly definition: StageSetDefinition;
  /** Per stage key, records on the sites the reader sees whole. */
  readonly counts: Readonly<Record<string, number>>;
}

/** A record's stage, the set it uses, and its last moves. */
export interface RecordStageView {
  /** The set the record's kind and type use now, if any. */
  readonly set: { readonly id: string; readonly definition: StageSetDefinition } | null;
  readonly stage: {
    readonly setId: string;
    readonly key: string;
    readonly enteredAt: string;
  } | null;
  /** The stages this person may move it to now (checks aside), and whether out of stages. */
  readonly canMoveTo: readonly string[];
  readonly canLeave: boolean;
  readonly history: readonly StageEvent[];
}

export interface StageQueue {
  readonly records: readonly StageQueueEntry[];
  readonly next?: string;
}

export interface BatchStageResult {
  readonly moved: number;
  readonly refused: readonly { readonly id: string; readonly issues: readonly Issue[] }[];
  /** Records of the set the reader may not see, or deleted since: not moved, not named. */
  readonly hidden: number;
  readonly next?: string;
}

export interface WorkStageOperations {
  listStageSets(context: unknown): Promise<ServiceResult<readonly StageSetView[]>>;
  /** `{ definition, expectedVersion }`: new (`expectedVersion` 0) or the next version. */
  saveStageSet(context: unknown, id: unknown, input: unknown): Promise<ServiceResult<StageSetView>>;
  deleteStageSet(
    context: unknown,
    id: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<null>>;
  recordStage(context: unknown, recordId: unknown): Promise<ServiceResult<RecordStageView>>;
  /** `{ from, to, note? }`: the stage seen (`null`: none) and the one wanted (`null`: out). */
  moveRecordStage(
    context: unknown,
    recordId: unknown,
    input: unknown,
  ): Promise<ServiceResult<RecordStageView>>;
  /** `options`: `stages` (keys; default all), `mine`, `after`, `limit`. */
  stageQueue(
    context: unknown,
    setId: unknown,
    options?: unknown,
  ): Promise<ServiceResult<StageQueue>>;
  /** `{ to, note?, after? }`: up to 100 of a saved set's records a call. */
  batchMoveStage(
    context: unknown,
    recordSetId: unknown,
    input: unknown,
  ): Promise<ServiceResult<BatchStageResult>>;
}

/** The most records one batch call moves. */
export const BATCH_STAGE_LIMIT = 100;
const HISTORY_LIMIT = 50;

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const MISSING_SET = (): ServiceRefusal =>
  refusal(["id"], "unknown_stage_set", "There is no such stage set.");

/** A stored set's definition, as core accepts it (a row changed by hand reads as none). */
function definitionOf(set: StoredStageSet): StageSetDefinition | undefined {
  const checked = validateStageSet(set.definition);
  return checked.ok ? checked.value : undefined;
}

interface UsableSet {
  readonly id: string;
  readonly version: number;
  readonly updatedAt: string;
  readonly definition: StageSetDefinition;
}

async function usableSets(tx: Queryable, org: OrganizationId): Promise<readonly UsableSet[]> {
  const out: UsableSet[] = [];
  for (const s of await listStageSets(tx, org)) {
    const definition = definitionOf(s);
    if (definition !== undefined) {
      out.push({ id: s.id, version: s.version, updatedAt: s.updatedAt, definition });
    }
  }
  return out;
}

/** Only the grants whose role is one of `roles`, each allowed to view and edit and nothing else. */
function withRoles(access: Access, roles: readonly string[]): Access {
  const allowed: readonly RolePermission[] = ["records.view", "records.edit"];
  return {
    organizationId: access.organizationId,
    systemManager: false,
    grants: access.grants
      .filter((g) => roles.includes(g.role))
      .map((g) => ({ ...g, permissions: allowed })),
  };
}

/**
 * Whether the person may move a record on from a stage naming `movers`.
 * `mode` is the caller's (`RecordAccess`): one that only looks must say
 * `"read"` here too, or two people with a part of the catalog, looking at
 * once, each hold the shared lock the other's exclusive one waits for (S-1972).
 */
async function mayMoveFrom(
  tx: Queryable,
  org: OrganizationId,
  access: Access,
  recordId: RecordId,
  movers: readonly string[] | undefined,
  mode: "read" | "write",
): Promise<boolean> {
  if (access.systemManager) return true;
  if (movers === undefined || movers.length === 0) {
    const edit = await new RecordAccess(tx, org, access, mode).allowsUnlocked(recordId, [
      "records.edit",
    ]);
    return edit?.allowed === true;
  }
  // records.edit never reaches a record through a share (D-074), so a role
  // held only on a site the record is shared into doesn't count.
  const byRole = await new RecordAccess(tx, org, withRoles(access, movers), mode).allowsUnlocked(
    recordId,
    ["records.edit"],
  );
  return byRole?.allowed === true;
}

function noteOf(value: unknown): ServiceResult<string | null> {
  if (value === undefined) return { ok: true, value: null };
  if (
    typeof value !== "string" ||
    value.trim() === "" ||
    value.length > MAX_STAGE_NOTE ||
    /[^\P{Cc}\t\n\r]/u.test(value)
  ) {
    return refusal(
      ["note"],
      "invalid_note",
      "A note is text of at most 1,000 characters; leave it out when there is none.",
    );
  }
  return { ok: true, value };
}

function stageTarget(value: unknown, path: string): ServiceResult<string | null> {
  if (value === null) return { ok: true, value: null };
  if (typeof value === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(value)) {
    return { ok: true, value };
  }
  return refusal([path], "invalid_stage", `${path} is a stage key, or null for none.`);
}

export function workStageOperations(run: SiteRunner): WorkStageOperations {
  async function view(
    tx: Queryable,
    org: OrganizationId,
    set: UsableSet,
    sites: "all" | readonly SiteId[],
  ): Promise<StageSetView> {
    const counts = await stageCounts(tx, org, set.id, sites);
    return Object.freeze({
      id: set.id,
      version: set.version,
      updatedAt: set.updatedAt,
      definition: set.definition,
      counts: Object.freeze(
        Object.fromEntries(set.definition.stages.map((s) => [s.key, counts.get(s.key) ?? 0])),
      ),
    });
  }

  /** The record's stage view for this person, or a refusal when they can't see it. */
  async function recordView(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    recordId: RecordId,
  ): Promise<ServiceResult<RecordStageView>> {
    const seen = await new RecordAccess(tx, org, access, "read").allowsUnlocked(recordId, []);
    if (seen?.allowed !== true) return noSuchRecord();
    const facts = await recordStageFacts(tx, org, recordId, { lock: false });
    if (facts === undefined) return noSuchRecord();
    const sets = await usableSets(tx, org);
    const current = stageSetFor(sets, facts.kind, facts.recordType);
    const inSet = facts.stage === null ? undefined : sets.find((s) => s.id === facts.stage?.setId);
    const canMoveTo: string[] = [];
    let canLeave = false;
    if (facts.stage === null) {
      if (
        current !== undefined &&
        (await mayMoveFrom(tx, org, access, recordId, undefined, "read"))
      ) {
        canMoveTo.push(...current.definition.stages.map((s) => s.key));
      }
    } else {
      const from = inSet?.definition.stages.find((s) => s.key === facts.stage?.key);
      const allowed = await mayMoveFrom(tx, org, access, recordId, from?.movers, "read");
      if (allowed) {
        canLeave = true;
        if (inSet !== undefined && inSet.id === current?.id && from !== undefined) {
          canMoveTo.push(
            ...inSet.definition.stages.map((s) => s.key).filter((k) => k !== from.key),
          );
        }
      }
    }
    return {
      ok: true,
      value: Object.freeze({
        set:
          current === undefined
            ? null
            : Object.freeze({ id: current.id, definition: current.definition }),
        stage: facts.stage,
        canMoveTo: Object.freeze(canMoveTo),
        canLeave,
        history: await recordStageHistory(tx, org, recordId, HISTORY_LIMIT),
      }),
    };
  }

  /**
   * Moves one record, all checks made; `from` is the stage the caller saw
   * (`undefined`: whatever it is now, for batch moves).
   */
  async function moveOne(
    tx: Queryable,
    org: OrganizationId,
    access: Access,
    user: UserId,
    recordId: RecordId,
    from: string | null | undefined,
    to: string | null,
    note: string | null,
    sets: readonly UsableSet[],
  ): Promise<ServiceResult<null>> {
    const seen = await new RecordAccess(tx, org, access).allowsUnlocked(recordId, []);
    if (seen?.allowed !== true) return noSuchRecord();
    const facts = await recordStageFacts(tx, org, recordId);
    if (facts === undefined) return noSuchRecord();
    const now = facts.stage?.key ?? null;
    if (from !== undefined && from !== now) {
      return refusal(
        ["from"],
        "stage_changed",
        "Someone moved this record since you looked. Open it again.",
      );
    }
    const current = stageSetFor(sets, facts.kind, facts.recordType);
    let set: UsableSet | undefined;
    if (facts.stage === null) {
      if (current === undefined) {
        return refusal(["to"], "no_stage_set", "No stage set applies to this kind of record.");
      }
      set = current;
    } else {
      set = sets.find((s) => s.id === facts.stage?.setId);
      if (to !== null && (set === undefined || set.id !== current?.id)) {
        return refusal(
          ["to"],
          "set_not_applies",
          "The record's stage set no longer applies to it. Take it out of stages first.",
        );
      }
    }
    if (set === undefined) {
      // Leaving a stage of a set that is gone or unreadable: allowed with edit rights.
      if (!(await mayMoveFrom(tx, org, access, recordId, undefined, "write")))
        return notPermitted();
      await setRecordStage(tx, {
        organizationId: org,
        recordId,
        setId: facts.stage?.setId ?? "",
        from: now,
        to: null,
        actorId: user,
        note,
      });
      return { ok: true, value: null };
    }
    const plan = planStageMove(set.definition, now, to);
    if (!plan.ok) {
      if (plan.issue.path[0] === "from" && to === null) {
        // A stage dropped from the set while the record was in it can always be left.
        if (!(await mayMoveFrom(tx, org, access, recordId, undefined, "write")))
          return notPermitted();
      } else return { ok: false, issues: [plan.issue] };
    } else if (!(await mayMoveFrom(tx, org, access, recordId, plan.from?.movers, "write"))) {
      return notPermitted();
    } else {
      const failing = stageCheckIssues(plan.checks, facts);
      if (failing.length > 0) return { ok: false, issues: failing };
    }
    await setRecordStage(tx, {
      organizationId: org,
      recordId,
      setId: set.id,
      from: now,
      to,
      actorId: user,
      note,
    });
    return { ok: true, value: null };
  }

  return {
    async listStageSets(context) {
      return run("listStageSets", context, async (tx, who) => {
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        const sets = await usableSets(tx, who.organizationId);
        const views: StageSetView[] = [];
        for (const s of sets) views.push(await view(tx, who.organizationId, s, sites.value));
        return { ok: true, value: Object.freeze(views) };
      });
    },

    async saveStageSet(context, id, input) {
      return run("saveStageSet", context, async (tx, who): Promise<ServiceResult<StageSetView>> => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!permits(access.value, "catalog.definitions", { on: "organization" })) {
          return notPermitted();
        }
        if (typeof id !== "string" || !isRecordId(id)) {
          return refusal(["id"], "invalid_id", "A stage set ID is a lowercase version 4 UUID.");
        }
        if (!hasOnly(input, ["definition", "expectedVersion"])) {
          return refusal([], "invalid_input", "Send { definition, expectedVersion }.");
        }
        const checked = validateStageSet(own(input, "definition"));
        if (!checked.ok) {
          return {
            ok: false,
            issues: checked.issues.map((i) => ({ ...i, path: ["definition", ...i.path] })),
          };
        }
        const definition = checked.value;
        const expected = own(input, "expectedVersion");
        if (
          typeof expected !== "number" ||
          !Number.isInteger(expected) ||
          expected < 0 ||
          expected >= 2 ** 31 - 1
        ) {
          return refusal(
            ["expectedVersion"],
            "invalid_version",
            "Name the version you started from: 0 for a new stage set.",
          );
        }
        const org = who.organizationId;
        const taken = (): ServiceRefusal =>
          refusal(
            ["definition", "appliesTo"],
            "target_taken",
            "Another stage set applies to this kind and record type already.",
          );
        const existing = await readStageSet(tx, org, id, { lock: true });
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        if (existing === undefined) {
          if (expected !== 0) return MISSING_SET();
          if ((await listStageSets(tx, org)).length >= MAX_STAGE_SETS) {
            return refusal(
              ["id"],
              "too_many_sets",
              `An organization keeps at most ${String(MAX_STAGE_SETS)} stage sets.`,
            );
          }
          const made = await insertStageSet(tx, {
            organizationId: org,
            id,
            kind: definition.appliesTo.kind,
            recordType: definition.appliesTo.recordType ?? null,
            definition,
            updatedBy: access.userId,
          });
          if (made === undefined) return taken();
          return {
            ok: true,
            value: await view(tx, org, { ...made, definition }, sites.value),
          };
        }
        if (existing.version !== expected) {
          return refusal(
            ["expectedVersion"],
            "version_conflict",
            "The stage set was saved since you opened it.",
          );
        }
        const before = definitionOf(existing);
        if (before !== undefined) {
          const dropped = removedStageKeys(before, definition);
          if (dropped.length > 0 && (await recordsInStages(tx, org, id, dropped)) > 0) {
            return refusal(
              ["definition", "stages"],
              "stage_in_use",
              "Records are still in a stage you took out. Move them to another stage first.",
            );
          }
          if (
            !sameStageTarget(before.appliesTo, definition.appliesTo) &&
            (await recordsInStages(tx, org, id, "any")) > 0
          ) {
            return refusal(
              ["definition", "appliesTo"],
              "set_in_use",
              "Records are in this stage set. Take them out of stages before changing what it applies to.",
            );
          }
        }
        const saved = await updateStageSet(tx, org, id, {
          kind: definition.appliesTo.kind,
          recordType: definition.appliesTo.recordType ?? null,
          definition,
          version: expected,
          updatedBy: access.userId,
        });
        if (saved === undefined) return taken();
        return { ok: true, value: await view(tx, org, { ...saved, definition }, sites.value) };
      });
    },

    async deleteStageSet(context, id, expectedVersion) {
      return run("deleteStageSet", context, async (tx, who): Promise<ServiceResult<null>> => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!permits(access.value, "catalog.definitions", { on: "organization" })) {
          return notPermitted();
        }
        if (typeof id !== "string" || !isRecordId(id)) return MISSING_SET();
        const existing = await readStageSet(tx, who.organizationId, id, { lock: true });
        if (existing === undefined) return MISSING_SET();
        if (existing.version !== expectedVersion) {
          return refusal(
            ["expectedVersion"],
            "version_conflict",
            "The stage set was saved since you opened it.",
          );
        }
        if ((await recordsInStages(tx, who.organizationId, id, "any")) > 0) {
          return refusal(
            ["id"],
            "set_in_use",
            "Records are in this stage set. Take them out of stages first.",
          );
        }
        await deleteStageSet(tx, who.organizationId, id);
        return { ok: true, value: null };
      });
    },

    async recordStage(context, recordId) {
      return run("recordStage", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (typeof recordId !== "string" || !isRecordId(recordId)) return noSuchRecord();
        return recordView(tx, who.organizationId, access.value, recordId);
      });
    },

    async moveRecordStage(context, recordId, input) {
      return run("moveRecordStage", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (typeof recordId !== "string" || !isRecordId(recordId)) return noSuchRecord();
        if (!hasOnly(input, ["from", "to", "note"])) {
          return refusal([], "invalid_input", "Send { from, to, note? }.");
        }
        const from = stageTarget(own(input, "from"), "from");
        if (!from.ok) return from;
        const to = stageTarget(own(input, "to"), "to");
        if (!to.ok) return to;
        const note = noteOf(own(input, "note"));
        if (!note.ok) return note;
        const sets = await usableSets(tx, who.organizationId);
        const moved = await moveOne(
          tx,
          who.organizationId,
          access.value,
          access.userId,
          recordId,
          from.value,
          to.value,
          note.value,
          sets,
        );
        if (!moved.ok) return moved;
        return recordView(tx, who.organizationId, access.value, recordId);
      });
    },

    async stageQueue(context, setId, options) {
      return run("stageQueue", context, async (tx, who): Promise<ServiceResult<StageQueue>> => {
        const opts = readOptions(options, ["stages", "mine", "after", "limit"]);
        if (!opts.ok) return opts;
        const page = readPage(opts.value);
        if (!page.ok) return page;
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        const sites = await sitesFor(tx, who);
        if (!sites.ok) return sites;
        if (typeof setId !== "string" || !isRecordId(setId)) return MISSING_SET();
        const stored = await readStageSet(tx, who.organizationId, setId);
        const definition = stored === undefined ? undefined : definitionOf(stored);
        if (definition === undefined) return MISSING_SET();
        let keys = definition.stages.map((s) => s.key);
        const wanted = own(opts.value, "stages");
        if (wanted !== undefined) {
          if (
            !Array.isArray(wanted) ||
            wanted.length > keys.length ||
            !wanted.every((k) => typeof k === "string" && keys.includes(k))
          ) {
            return refusal(["stages"], "invalid_stages", "stages lists keys of this set's stages.");
          }
          keys = keys.filter((k) => (wanted as unknown[]).includes(k));
        }
        const mine = own(opts.value, "mine");
        if (mine !== undefined && typeof mine !== "boolean") {
          return refusal(["mine"], "invalid_mine", "mine is true or false.");
        }
        if (mine === true && !access.value.systemManager) {
          const roles = new Set(access.value.grants.map((g) => g.role));
          const edits = holdsAnywhere(access.value, "records.edit");
          keys = keys.filter((k) => {
            const stage = definition.stages.find((s) => s.key === k);
            if (stage === undefined) return false;
            return stage.movers.length === 0 ? edits : stage.movers.some((m) => roles.has(m));
          });
        }
        const rows = await stageQueue(tx, who.organizationId, setId, keys, sites.value, {
          offset: page.value.offset,
          limit: page.value.limit,
        });
        const more = rows.length > page.value.limit;
        return {
          ok: true,
          value: Object.freeze({
            records: Object.freeze(rows.slice(0, page.value.limit)),
            ...(more ? { next: String(page.value.offset + page.value.limit) } : {}),
          }),
        };
      });
    },

    async batchMoveStage(context, recordSetId, input) {
      return run(
        "batchMoveStage",
        context,
        async (tx, who): Promise<ServiceResult<BatchStageResult>> => {
          const access = await readAccess(tx, who.organizationId, who.actor);
          if (!access.ok) return access;
          const sites = await sitesFor(tx, who);
          if (!sites.ok) return sites;
          if (!hasOnly(input, ["to", "note", "after"])) {
            return refusal([], "invalid_input", "Send { to, note?, after? }.");
          }
          const to = stageTarget(own(input, "to"), "to");
          if (!to.ok) return to;
          const note = noteOf(own(input, "note"));
          if (!note.ok) return note;
          const page = readPage({
            ...(own(input, "after") === undefined ? {} : { after: own(input, "after") }),
            limit: BATCH_STAGE_LIMIT,
          });
          if (!page.ok) return page;
          const missingSet = (): ServiceRefusal =>
            refusal(["id"], "unknown_set", "There is no such set.");
          if (typeof recordSetId !== "string" || !isRecordId(recordSetId)) return missingSet();
          const saved = await readRecordSet(tx, who.organizationId, recordSetId);
          const visible =
            saved !== undefined &&
            (saved.ownerId === access.userId ||
              (saved.sharedSiteId !== null &&
                (sites.value === "all" || sites.value.includes(saved.sharedSiteId as SiteId))));
          if (!visible) return missingSet();
          const ids = (saved.definition as { recordIds?: unknown }).recordIds;
          const all = Array.isArray(ids) ? ids.filter((i): i is RecordId => isRecordId(i)) : [];
          const slice = all.slice(page.value.offset, page.value.offset + BATCH_STAGE_LIMIT);
          const sets = await usableSets(tx, who.organizationId);
          let moved = 0;
          let hidden = 0;
          const refused: { id: string; issues: readonly Issue[] }[] = [];
          for (const id of slice) {
            const result = await moveOne(
              tx,
              who.organizationId,
              access.value,
              access.userId,
              id,
              undefined,
              to.value,
              note.value,
              sets,
            );
            if (result.ok) moved += 1;
            else if (result.issues.some((i) => i.code === "unknown_record")) hidden += 1;
            else if (result.issues.some((i) => i.code === "no_change")) continue;
            else refused.push({ id, issues: result.issues });
          }
          const end = page.value.offset + slice.length;
          return {
            ok: true,
            value: Object.freeze({
              moved,
              refused: Object.freeze(refused),
              hidden,
              ...(end < all.length ? { next: String(end) } : {}),
            }),
          };
        },
      );
    },
  };
}
