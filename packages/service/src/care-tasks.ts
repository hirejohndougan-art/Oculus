/**
 * Recurring care through the service (S-555, D-670; core:
 * `@oculus/core/care-tasks`; db: care-tasks.ts). Loaded on first use.
 *
 * **Where.** A task on an object or archival unit is its home site's; one on
 * a storage place or container (every site's, D-115) is the site's that
 * looks after it, named when it is made.
 *
 * **Who.** Reading a site's tasks takes `records.view` for its whole
 * catalog; making, changing and doing them takes `records.edit` there, as a
 * condition check does (D-118). A task, record or site out of reach answers
 * like a missing one. Who does a task is chosen from the people who may.
 *
 * **Done** (`careTaskDone`), in one transaction: the day it was done is
 * kept, what the person chose to write goes on the record (a routine
 * condition check, or a finished treatment, which takes `records.publish`
 * as approving any treatment does, D-466), and the next date is set, counted
 * from the day it was done. Nothing done is ever changed or deleted.
 *
 * **Reminders** go to the person a task names, or to everyone who may do it
 * when it names nobody, as policies' do (D-469): a person sends them, and
 * the same task again only a week later. A record's planned condition check
 * (S-632) is reminded of the same way, by its record, naming nobody.
 *
 * STAFF ONLY: nothing here is ever public.
 */
import {
  createConditionCheck,
  holdsForWholeCatalog,
  indexConditionChecks,
  isRecordId,
  issue,
  newRecordId,
  withConditionCheck,
  type Access,
  type Issue,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import {
  CARE_SOON_DAYS,
  CARE_TASK_KEYS,
  MAX_CARE_TEXT,
  careState,
  careText,
  checkCareTask,
  cutText,
  daysAfter,
  isCareDay,
  nextDueAfter,
  type CareState,
  type CareTaskFields,
} from "@oculus/core/care-tasks";
import { newTreatmentId, validateTreatment } from "@oculus/core/treatments";
import {
  insertConditionCheck,
  listMembers,
  loadAccess,
  lockStorage,
  readConditionChecks,
  readRecordPlace,
  readSite,
  sql,
  storageNow,
  type Queryable,
} from "@oculus/db";
import {
  MAX_CARE_REMINDER_ITEMS,
  insertCareDone,
  insertCareReminders,
  insertCareTask,
  insertTreatmentVersion,
  lastCareReminders,
  listCareTasks,
  listPlannedChecks,
  readCareDone,
  readCareTask,
  updateCareTask,
  type StoredCareDone,
  type StoredCareTask,
} from "@oculus/db/on-demand";
import { NOT_PERMITTED_MESSAGE, readAccess } from "./access.js";
import { hasOnly, own } from "./admin.js";
import type { SiteRunner } from "./authorities.js";
import { readPlaces, type Places } from "./place-labels.js";
import type { ServiceRefusal, ServiceResult } from "./service.js";

/** One task as staff see it. */
export interface CareTaskView extends CareTaskFields {
  readonly id: string;
  readonly recordId: string | null;
  readonly locationId: string | null;
  readonly siteId: string;
  /** The record's title, or the place's whole name. */
  readonly targetLabel: string;
  readonly assigneeName: string | null;
  readonly lastDone: string | null;
  /** Null for a stopped task. */
  readonly state: CareState | null;
  /** The task names this person. */
  readonly mine: boolean;
  /** This person may change it and mark it done. */
  readonly mayEdit: boolean;
  /** When staff were last emailed about it. */
  readonly remindedAt: string | null;
  /** Pass it as `expectedVersion` with a change. */
  readonly version: number;
}

export interface CareTaskList {
  readonly tasks: readonly CareTaskView[];
  readonly more: boolean;
  /** The organization's day the list was read. */
  readonly today: string;
  /** Whether this person may add a task where they asked (a site, a record's site). */
  readonly mayAdd: boolean;
}

/** Someone a task can name. */
export interface CarePerson {
  readonly userId: string;
  readonly name: string;
}

/** One line of a reminder: what is due, on what, and when. */
export interface CareReminderLine {
  readonly itemId: string;
  readonly what: string;
  readonly target: string;
  readonly dueOn: string;
}

export type CareReminderSkip = "not_found" | "not_due" | "recently_reminded" | "no_recipient";

export interface CareReminderPlan {
  readonly organizationName: string;
  readonly recipients: readonly {
    readonly email: string;
    readonly lines: readonly CareReminderLine[];
  }[];
  readonly skipped: readonly { readonly itemId: string; readonly why: CareReminderSkip }[];
}

export interface CareTaskOperations {
  /**
   * The tasks of every site the person may read, or of one site
   * (`{ siteId }`), record (`{ recordId }`) or place (`{ locationId }`);
   * `{ due: true }` only those overdue or due soon.
   */
  listCareTasks(context: unknown, query?: unknown): Promise<ServiceResult<CareTaskList>>;
  /** One task and every time it was done, the latest first. */
  readCareTask(
    context: unknown,
    taskId: unknown,
  ): Promise<
    ServiceResult<{ readonly task: CareTaskView; readonly done: readonly StoredCareDone[] }>
  >;
  /** Makes a task on a record (`recordId`), or on a place for a site (`locationId`, `siteId`). */
  addCareTask(context: unknown, input: unknown): Promise<ServiceResult<CareTaskView>>;
  /** Changes a task still at `expectedVersion`; `stopped` true stops it. */
  changeCareTask(
    context: unknown,
    taskId: unknown,
    input: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<CareTaskView>>;
  /**
   * Marks a task done: `{ doneOn, note?, condition? | treatment? }`, a
   * `condition` writing a routine condition check of the record and
   * `treatment: true` a finished treatment.
   */
  careTaskDone(
    context: unknown,
    taskId: unknown,
    input: unknown,
    expectedVersion: unknown,
  ): Promise<ServiceResult<CareTaskView>>;
  /** The people a site's tasks can name: those who may do them. */
  careStaff(context: unknown, siteId: unknown): Promise<ServiceResult<readonly CarePerson[]>>;
  /** Who reminders of `itemIds` go to; nothing is sent or recorded here. */
  careReminderPlan(context: unknown, itemIds: unknown): Promise<ServiceResult<CareReminderPlan>>;
  /** Records that reminders of `itemIds` went to `recipients` people. */
  recordCareReminders(
    context: unknown,
    itemIds: unknown,
    recipients: unknown,
  ): Promise<ServiceResult<true>>;
}

/** The same thing is reminded of again only this many days later (as policies, D-469). */
export const REMIND_CARE_AGAIN_DAYS = 7;

function refusal(path: (string | number)[], code: string, message: string): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

const NOT_PERMITTED = (): ServiceRefusal => refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
const UNKNOWN_TASK = (): ServiceRefusal =>
  refusal(["taskId"], "unknown_care_task", "There is no such care task here.");
const UNKNOWN_RECORD = (): ServiceRefusal =>
  refusal(["recordId"], "unknown_record", "There is no such object or unit here.");
const UNKNOWN_SITE = (): ServiceRefusal =>
  refusal(["siteId"], "unknown_site", "There is no such site.");
const UNKNOWN_PLACE = (): ServiceRefusal =>
  refusal(["locationId"], "unknown_location", "There is no such storage place.");
const STALE = (): ServiceRefusal =>
  refusal(
    ["expectedVersion"],
    "version_conflict",
    "Someone else changed this care task since you opened it: open it again.",
  );

export const mayViewSite = (access: Access, site: string | null): boolean =>
  access.systemManager ||
  (site !== null && holdsForWholeCatalog(access, "records.view", site as SiteId));
export const mayEditSite = (access: Access, site: string | null): boolean =>
  access.systemManager ||
  (site !== null && holdsForWholeCatalog(access, "records.edit", site as SiteId));

/** The organization's day, `YYYY-MM-DD`. */
export async function organizationDay(tx: Queryable, org: OrganizationId): Promise<string> {
  const [row] = await tx.rows<{ today: string }>(
    sql`SELECT public.organization_local_day(${org}::uuid) AS today`,
  );
  return row?.today ?? "";
}

/**
 * The home site of an object or archival unit the person may view, or a
 * refusal: `not_permitted` when they may view but not edit it and `need`
 * is `edit`.
 */
export async function careRecordSite(
  tx: Queryable,
  org: OrganizationId,
  access: Access,
  recordId: unknown,
  need: "view" | "edit",
): Promise<
  { readonly ok: true; readonly recordId: string; readonly siteId: string } | ServiceRefusal
> {
  if (!isRecordId(recordId)) return UNKNOWN_RECORD();
  const place = await readRecordPlace(tx, org, recordId);
  if (place === undefined || (place.kind !== "object" && place.kind !== "archival_unit")) {
    return UNKNOWN_RECORD();
  }
  if (place.siteId === null || !mayViewSite(access, place.siteId)) return UNKNOWN_RECORD();
  if (need === "edit" && !mayEditSite(access, place.siteId)) return NOT_PERMITTED();
  return { ok: true, recordId, siteId: place.siteId };
}

/** Every site of the organization whose care the person may read. */
export async function readableSites(
  tx: Queryable,
  org: OrganizationId,
  access: Access,
): Promise<"all" | string[]> {
  if (access.systemManager) return "all";
  const rows = await tx.rows<{ id: string }>(
    sql`SELECT id::text AS id FROM public.sites WHERE organization_id = ${org}::uuid`,
  );
  return rows.map((r) => r.id).filter((id) => mayViewSite(access, id));
}

/**
 * Writes a condition check of a record the person may edit (D-118's rules),
 * in their name unless `checkedBy` gives another; its ID, or why not.
 */
export async function writeConditionCheck(
  tx: Queryable,
  org: OrganizationId,
  userId: string,
  recordId: string,
  given: {
    readonly condition: unknown;
    readonly reason: "routine" | "damage";
    readonly checkedOn: unknown;
    readonly checkedBy?: string;
    readonly fitToMove?: unknown;
    readonly note: string;
  },
): Promise<{ readonly ok: true; readonly id: string } | ServiceRefusal> {
  const [person] = await tx.rows<{ name: string }>(
    sql`SELECT display_name AS name FROM public.users WHERE id = ${userId}::uuid`,
  );
  await lockStorage(tx, org);
  const now = new Date(await storageNow(tx));
  const made = createConditionCheck(
    {
      organizationId: org,
      recordId,
      checkedOn: given.checkedOn,
      checkedBy: given.checkedBy ?? (person?.name ?? "").trim().slice(0, 200),
      condition: given.condition,
      reason: given.reason,
      ...(given.fitToMove === undefined ? {} : { fitToMove: given.fitToMove }),
      ...(given.note === "" ? {} : { note: given.note }),
    } as never,
    now,
  );
  if (!made.ok) return { ok: false, issues: made.issues };
  const log = indexConditionChecks(org, await readConditionChecks(tx, org, [made.value.recordId]));
  if (!log.ok) {
    return refusal(["checks"], "unreadable_checks", "The stored checks can't be read now.");
  }
  const next = withConditionCheck(log.value, made.value, now);
  if (!next.ok) return { ok: false, issues: next.issues };
  const saved = await insertConditionCheck(
    tx,
    org,
    made.value.id,
    made.value,
    userId,
    made.value.recordedAt,
  );
  return saved.ok ? { ok: true, id: made.value.id } : UNKNOWN_RECORD();
}

/** The organization's staff who may sign in, with their access. */
export async function staffOf(
  tx: Queryable,
  org: OrganizationId,
): Promise<{ userId: string; name: string; email: string; access: Access }[]> {
  const out = [];
  for (const member of (await listMembers(tx, org)).members) {
    if (member.disabled) continue;
    const access = await loadAccess(tx, org, member.userId, { lock: false });
    if (access === undefined || (!access.systemManager && access.grants.length === 0)) continue;
    out.push({ userId: member.userId, name: member.displayName, email: member.email, access });
  }
  return out;
}

const DONE_KEYS = ["doneOn", "note", "condition", "treatment"];

export function careTaskOperations(run: SiteRunner): CareTaskOperations {
  async function viewsOf(
    tx: Queryable,
    org: OrganizationId,
    who: { readonly access: Access; readonly userId: string },
    stored: readonly StoredCareTask[],
    today: string,
  ): Promise<CareTaskView[]> {
    let places: Places | undefined;
    if (stored.some((s) => s.locationId !== null)) places = await readPlaces(tx, org);
    const reminded = await lastCareReminders(
      tx,
      org,
      stored.map((s) => s.id),
    );
    return stored.map((s) =>
      Object.freeze({
        id: s.id,
        recordId: s.recordId,
        locationId: s.locationId,
        siteId: s.siteId ?? "",
        targetLabel:
          s.locationId === null ? (s.recordTitle ?? "") : (places?.label(s.locationId) ?? ""),
        what: s.what,
        instructions: s.instructions,
        everyMonths: s.everyMonths,
        nextDue: s.nextDue,
        assigneeId: s.assigneeId,
        assigneeName: s.assigneeName,
        stopped: s.stopped,
        lastDone: s.lastDone,
        state: s.stopped ? null : careState(s.nextDue, today),
        mine: s.assigneeId === who.userId,
        mayEdit: mayEditSite(who.access, s.siteId),
        remindedAt: reminded.get(s.id) ?? null,
        version: s.version,
      }),
    );
  }

  /** Whether `userId` may be named on a task of the site. */
  async function mayBeNamed(
    tx: Queryable,
    org: OrganizationId,
    siteId: string,
    userId: string,
  ): Promise<boolean> {
    return (await staffOf(tx, org)).some(
      (p) => p.userId === userId && mayEditSite(p.access, siteId),
    );
  }

  const UNKNOWN_PERSON = (): ServiceRefusal =>
    refusal(
      ["assigneeId"],
      "unknown_person",
      "Choose someone who may edit this site's records, or nobody.",
    );

  /** The task and the person's access, when they may read it (and edit it). */
  async function taskFor(
    tx: Queryable,
    org: OrganizationId,
    actor: string,
    taskId: unknown,
    need: "view" | "edit",
  ): Promise<{ ok: true; task: StoredCareTask; access: Access; userId: string } | ServiceRefusal> {
    const access = await readAccess(tx, org, actor);
    if (!access.ok) return access;
    if (typeof taskId !== "string") return UNKNOWN_TASK();
    const task = await readCareTask(tx, org, taskId, { lock: need === "edit" });
    if (task === undefined || !mayViewSite(access.value, task.siteId)) return UNKNOWN_TASK();
    if (need === "edit" && !mayEditSite(access.value, task.siteId)) return NOT_PERMITTED();
    return { ok: true, task, access: access.value, userId: access.userId };
  }

  async function oneView(
    tx: Queryable,
    org: OrganizationId,
    who: { readonly access: Access; readonly userId: string },
    taskId: string,
  ): Promise<ServiceResult<CareTaskView>> {
    const stored = await readCareTask(tx, org, taskId);
    const [view] =
      stored === undefined
        ? []
        : await viewsOf(tx, org, who, [stored], await organizationDay(tx, org));
    if (view === undefined) throw new Error("A care task doesn't read back.");
    return { ok: true, value: view };
  }

  /** Writes a finished treatment of the record, through its steps (D-466), its ID or why not. */
  async function treatmentOf(
    tx: Queryable,
    org: OrganizationId,
    userId: string,
    recordId: string,
    given: { taskId: string; what: string; doneOn: string; note: string; today: string },
  ): Promise<{ ok: true; id: string } | ServiceRefusal> {
    // Named as the care task's, so its one person who may publish signs it
    // off alone (S-634, D-694; the database checks the task is this record's).
    const proposed = {
      id: newTreatmentId(),
      organizationId: org,
      recordId,
      careTaskId: given.taskId,
      status: "proposed",
      proposedOn: given.doneOn,
      proposedBy: userId,
      proposal: given.what,
    };
    const approved = {
      ...proposed,
      status: "approved",
      approval: { by: userId, on: given.doneOn },
    };
    const completed = {
      ...approved,
      status: "completed",
      startedOn: given.doneOn,
      completedOn: given.doneOn,
      ...(given.note === "" ? {} : { methods: given.note }),
    };
    for (const [i, step] of [proposed, approved, completed].entries()) {
      const valid = validateTreatment(step, given.today);
      if (!valid.ok) return { ok: false, issues: valid.issues };
      const saved = await insertTreatmentVersion(tx, valid.value, i + 1, userId);
      if (!saved.ok) return UNKNOWN_RECORD();
    }
    return { ok: true, id: proposed.id };
  }

  /** The items a reminder names that the person may remind of, with their lines and sites. */
  function reminderIds(itemIds: unknown): string[] | undefined {
    if (
      !Array.isArray(itemIds) ||
      itemIds.length < 1 ||
      itemIds.length > MAX_CARE_REMINDER_ITEMS ||
      new Set(itemIds).size !== itemIds.length ||
      !itemIds.every((i) => isRecordId(i))
    ) {
      return undefined;
    }
    return itemIds;
  }
  const BAD_LIST = (): ServiceRefusal =>
    refusal(
      ["itemIds"],
      "invalid_list",
      `Give 1 to ${String(MAX_CARE_REMINDER_ITEMS)} different care tasks.`,
    );

  return {
    listCareTasks(context, query) {
      return run("listCareTasks", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const q = query ?? {};
        if (!hasOnly(q, ["siteId", "recordId", "locationId", "due"])) {
          return refusal(["query"], "invalid_query", "Ask by siteId, recordId, locationId or due.");
        }
        const [siteId, recordId, locationId, due] = ["siteId", "recordId", "locationId", "due"].map(
          (k) => own(q, k),
        );
        if (due !== undefined && typeof due !== "boolean") {
          return refusal(["due"], "invalid_query", "due is true or false.");
        }
        let sites = await readableSites(tx, org, access.value);
        let mayAdd = false;
        if (siteId !== undefined) {
          if (!isRecordId(siteId) || !mayViewSite(access.value, siteId)) return UNKNOWN_SITE();
          if ((await readSite(tx, org, siteId as unknown as SiteId)) === undefined) {
            return UNKNOWN_SITE();
          }
          sites = [siteId];
          mayAdd = mayEditSite(access.value, siteId);
        }
        if (recordId !== undefined) {
          const record = await careRecordSite(tx, org, access.value, recordId, "view");
          if (!record.ok) return record;
          mayAdd = mayEditSite(access.value, record.siteId);
        }
        if (sites !== "all" && sites.length === 0) return NOT_PERMITTED();
        if (locationId !== undefined) {
          if (typeof locationId !== "string" || !isRecordId(locationId)) return UNKNOWN_PLACE();
          if ((await readPlaces(tx, org)).label(locationId) === undefined) return UNKNOWN_PLACE();
          // For one of the sites they may edit, chosen when it is made.
          const all = await tx.rows<{ id: string }>(
            sql`SELECT id::text AS id FROM public.sites WHERE organization_id = ${org}::uuid`,
          );
          mayAdd = all.some(({ id }) => mayEditSite(access.value, id));
        }
        const today = await organizationDay(tx, org);
        const read = await listCareTasks(tx, org, {
          sites,
          ...(typeof recordId === "string" ? { recordId } : {}),
          ...(typeof locationId === "string" ? { locationId } : {}),
          ...(due === true ? { dueBy: daysAfter(today, CARE_SOON_DAYS) } : {}),
        });
        const tasks = await viewsOf(
          tx,
          org,
          { access: access.value, userId: access.userId },
          read.tasks,
          today,
        );
        return {
          ok: true,
          value: Object.freeze({ tasks: Object.freeze(tasks), more: read.more, today, mayAdd }),
        };
      });
    },

    readCareTask(context, taskId) {
      return run("readCareTask", context, async (tx, who) => {
        const found = await taskFor(tx, who.organizationId, who.actor, taskId, "view");
        if (!found.ok) return found;
        const view = await oneView(tx, who.organizationId, found, found.task.id);
        if (!view.ok) return view;
        const done = await readCareDone(tx, who.organizationId, found.task.id);
        return { ok: true, value: Object.freeze({ task: view.value, done }) };
      });
    },

    addCareTask(context, input) {
      return run("addCareTask", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const keys = [...CARE_TASK_KEYS, "recordId", "locationId", "siteId"];
        if (!hasOnly(input, keys)) {
          return refusal(
            ["task"],
            "invalid_request",
            `A care task is given as ${keys.join(", ")}.`,
          );
        }
        const recordId = own(input, "recordId");
        const locationId = own(input, "locationId");
        const siteId = own(input, "siteId");
        if ((recordId === undefined) === (locationId === undefined)) {
          return refusal(
            ["recordId"],
            "one_target",
            "A care task is for one record, or for one storage place.",
          );
        }
        let site: string;
        if (recordId !== undefined) {
          if (siteId !== undefined) {
            return refusal(["siteId"], "not_allowed", "A record's care is its own site's.");
          }
          const record = await careRecordSite(tx, org, access.value, recordId, "edit");
          if (!record.ok) return record;
          site = record.siteId;
        } else {
          if (!isRecordId(siteId) || !mayViewSite(access.value, siteId)) return UNKNOWN_SITE();
          if ((await readSite(tx, org, siteId as unknown as SiteId)) === undefined) {
            return UNKNOWN_SITE();
          }
          if (!mayEditSite(access.value, siteId)) return NOT_PERMITTED();
          if (
            typeof locationId !== "string" ||
            (await readPlaces(tx, org)).label(locationId) === undefined
          ) {
            return UNKNOWN_PLACE();
          }
          site = siteId;
        }
        const fields = checkCareTask(input as Readonly<Record<string, unknown>>);
        if (!fields.ok) return { ok: false, issues: fields.issues };
        const { assigneeId } = fields.value;
        if (assigneeId !== null && !(await mayBeNamed(tx, org, site, assigneeId))) {
          return UNKNOWN_PERSON();
        }
        const id = newRecordId();
        await insertCareTask(
          tx,
          {
            ...fields.value,
            id,
            organizationId: org,
            recordId: typeof recordId === "string" ? recordId : null,
            locationId: typeof locationId === "string" ? locationId : null,
            siteId: typeof locationId === "string" ? site : null,
          },
          access.userId,
        );
        return oneView(tx, org, { access: access.value, userId: access.userId }, id);
      });
    },

    changeCareTask(context, taskId, input, expectedVersion) {
      return run("changeCareTask", context, async (tx, who) => {
        const org = who.organizationId;
        const found = await taskFor(tx, org, who.actor, taskId, "edit");
        if (!found.ok) return found;
        if (!hasOnly(input, CARE_TASK_KEYS)) {
          return refusal(
            ["task"],
            "invalid_request",
            `A care task is changed by ${CARE_TASK_KEYS.join(", ")}.`,
          );
        }
        if (found.task.version !== expectedVersion) return STALE();
        const fields = checkCareTask(input as Readonly<Record<string, unknown>>);
        if (!fields.ok) return { ok: false, issues: fields.issues };
        const { assigneeId } = fields.value;
        if (
          assigneeId !== null &&
          assigneeId !== found.task.assigneeId &&
          !(await mayBeNamed(tx, org, found.task.siteId ?? "", assigneeId))
        ) {
          return UNKNOWN_PERSON();
        }
        const saved = await updateCareTask(
          tx,
          org,
          found.task.id,
          found.task.version,
          fields.value,
          found.userId,
        );
        if (!saved) return STALE();
        return oneView(tx, org, found, found.task.id);
      });
    },

    careTaskDone(context, taskId, input, expectedVersion) {
      return run("careTaskDone", context, async (tx, who) => {
        const org = who.organizationId;
        const found = await taskFor(tx, org, who.actor, taskId, "edit");
        if (!found.ok) return found;
        const { task } = found;
        if (!hasOnly(input, DONE_KEYS)) {
          return refusal(["done"], "invalid_request", `Done is given as ${DONE_KEYS.join(", ")}.`);
        }
        if (task.version !== expectedVersion) return STALE();
        if (task.stopped) {
          return refusal(["taskId"], "stopped", "This care task is stopped: start it again first.");
        }
        const today = await organizationDay(tx, org);
        const doneOn = own(input, "doneOn");
        if (!isCareDay(doneOn) || doneOn > today) {
          return refusal(
            ["doneOn"],
            "invalid_date",
            "The day it was done is today or earlier, written YYYY-MM-DD.",
          );
        }
        if (task.lastDone !== null && doneOn < task.lastDone) {
          return refusal(
            ["doneOn"],
            "before_last",
            `It was already done on ${task.lastDone}: give that day or a later one.`,
          );
        }
        const issues: Issue[] = [];
        const note = careText(own(input, "note"), "note", "note", MAX_CARE_TEXT, issues);
        if (issues.length > 0) return { ok: false, issues };
        const condition = own(input, "condition");
        const treatment = own(input, "treatment") ?? false;
        if (typeof treatment !== "boolean") {
          return refusal(["treatment"], "invalid_choice", "treatment is true or false.");
        }
        if ((condition !== undefined || treatment) && task.recordId === null) {
          return refusal(
            ["condition"],
            "no_record",
            "Only a record's care writes a condition check or a treatment.",
          );
        }
        if (condition !== undefined && treatment) {
          return refusal(
            ["treatment"],
            "one_entry",
            "Write a condition check or a treatment, not both.",
          );
        }
        let conditionCheckId: string | null = null;
        let treatmentId: string | null = null;
        if (task.recordId !== null && condition !== undefined) {
          const made = await writeConditionCheck(tx, org, found.userId, task.recordId, {
            condition,
            reason: "routine",
            checkedOn: doneOn,
            note: note === "" ? task.what : cutText(`${task.what}\n${note}`, MAX_CARE_TEXT),
          });
          if (!made.ok) return made;
          conditionCheckId = made.id;
        } else if (task.recordId !== null && treatment) {
          const mayApprove =
            found.access.systemManager ||
            (task.siteId !== null &&
              holdsForWholeCatalog(found.access, "records.publish", task.siteId as SiteId));
          if (!mayApprove) {
            return refusal(
              ["treatment"],
              "needs_publish",
              "Writing a finished treatment needs the permission to publish this record. Write a condition check instead.",
            );
          }
          const made = await treatmentOf(tx, org, found.userId, task.recordId, {
            taskId: task.id,
            what: task.what,
            doneOn,
            note,
            today,
          });
          if (!made.ok) return made;
          treatmentId = made.id;
        }
        const nextDue = nextDueAfter(doneOn, task.everyMonths);
        await insertCareDone(
          tx,
          org,
          task.id,
          {
            id: newRecordId(),
            doneOn,
            wasDue: task.nextDue,
            nextDue,
            note,
            conditionCheckId,
            treatmentId,
          },
          found.userId,
        );
        const saved = await updateCareTask(
          tx,
          org,
          task.id,
          task.version,
          {
            what: task.what,
            instructions: task.instructions,
            everyMonths: task.everyMonths,
            nextDue,
            assigneeId: task.assigneeId,
            stopped: false,
          },
          found.userId,
        );
        if (!saved) return STALE();
        return oneView(tx, org, found, task.id);
      });
    },

    careStaff(context, siteId) {
      return run("careStaff", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!isRecordId(siteId) || !mayViewSite(access.value, siteId)) return UNKNOWN_SITE();
        if ((await readSite(tx, org, siteId as unknown as SiteId)) === undefined) {
          return UNKNOWN_SITE();
        }
        // Only those who choose someone are told who there is.
        if (!mayEditSite(access.value, siteId)) return NOT_PERMITTED();
        return {
          ok: true,
          value: Object.freeze(
            (await staffOf(tx, org))
              .filter((p) => mayEditSite(p.access, siteId))
              .map((p) => Object.freeze({ userId: p.userId, name: p.name })),
          ),
        };
      });
    },

    careReminderPlan(context, itemIds) {
      return run("careReminderPlan", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const ids = reminderIds(itemIds);
        if (ids === undefined) return BAD_LIST();
        const today = await organizationDay(tx, org);
        const reminded = await lastCareReminders(tx, org, ids);
        const [clock] = await tx.rows<{ since: string }>(sql`
          SELECT to_char((clock_timestamp() - make_interval(days => ${REMIND_CARE_AGAIN_DAYS}::integer))
                         AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS since`);
        const since = clock?.since ?? "";
        const skipped: { itemId: string; why: CareReminderSkip }[] = [];
        const due: { line: CareReminderLine; site: string; assigneeId: string | null }[] = [];
        const stored = [];
        // Planned condition checks are named by their record (S-632).
        const checks = new Map(
          (await listPlannedChecks(tx, org, { sites: "all", recordIds: ids })).map((c) => [
            c.recordId,
            c,
          ]),
        );
        const wait = (itemId: string, state: CareState | null): boolean => {
          const at = reminded.get(itemId);
          if (state !== "overdue" && state !== "soon") {
            skipped.push({ itemId, why: "not_due" });
          } else if (at !== undefined && at > since) {
            skipped.push({ itemId, why: "recently_reminded" });
          } else {
            return false;
          }
          return true;
        };
        for (const id of ids) {
          const check = checks.get(id);
          if (check !== undefined && mayEditSite(access.value, check.siteId)) {
            if (wait(id, careState(check.nextCheckOn, today))) continue;
            due.push({
              line: Object.freeze({
                itemId: id,
                what: "Condition check",
                target: check.title,
                dueOn: check.nextCheckOn,
              }),
              site: check.siteId ?? "",
              assigneeId: null,
            });
            continue;
          }
          const task = await readCareTask(tx, org, id);
          if (task === undefined || !mayEditSite(access.value, task.siteId)) {
            skipped.push({ itemId: id, why: "not_found" });
          } else {
            stored.push(task);
          }
        }
        for (const v of await viewsOf(
          tx,
          org,
          { access: access.value, userId: access.userId },
          stored,
          today,
        )) {
          if (wait(v.id, v.state)) continue;
          due.push({
            line: Object.freeze({
              itemId: v.id,
              what: v.what,
              target: v.targetLabel,
              dueOn: v.nextDue,
            }),
            site: v.siteId,
            assigneeId: v.assigneeId,
          });
        }
        const byEmail = new Map<string, CareReminderLine[]>();
        const reached = new Set<string>();
        if (due.length > 0) {
          const staff = (await staffOf(tx, org)).filter((p) => p.email !== "");
          for (const d of due) {
            const able = staff.filter((p) => mayEditSite(p.access, d.site));
            // The person it names, or everyone who may do it when it names
            // nobody (or someone who may no longer do it).
            const named = able.filter((p) => p.userId === d.assigneeId);
            for (const p of named.length > 0 ? named : able) {
              const key = p.email.toLowerCase();
              byEmail.set(key, [...(byEmail.get(key) ?? []), d.line]);
              reached.add(d.line.itemId);
            }
          }
        }
        for (const d of due) {
          if (!reached.has(d.line.itemId)) {
            skipped.push({ itemId: d.line.itemId, why: "no_recipient" });
          }
        }
        const [row] = await tx.rows<{ name: string }>(
          sql`SELECT name FROM public.organizations WHERE id = ${org}::uuid`,
        );
        return {
          ok: true,
          value: Object.freeze({
            organizationName: row?.name ?? "",
            recipients: Object.freeze(
              [...byEmail].map(([email, lines]) =>
                Object.freeze({ email, lines: Object.freeze(lines) }),
              ),
            ),
            skipped: Object.freeze(skipped),
          }),
        };
      });
    },

    recordCareReminders(context, itemIds, recipients) {
      return run("recordCareReminders", context, async (tx, who) => {
        const org = who.organizationId;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        const ids = reminderIds(itemIds);
        if (ids === undefined) return BAD_LIST();
        if (
          typeof recipients !== "number" ||
          !Number.isInteger(recipients) ||
          recipients < 1 ||
          recipients > 2_000
        ) {
          return refusal(["recipients"], "invalid_count", "Give how many people, 1 to 2,000.");
        }
        const checks = await listPlannedChecks(tx, org, { sites: "all", recordIds: ids });
        for (const id of ids) {
          const found = checks.find((c) => c.recordId === id) ?? (await readCareTask(tx, org, id));
          if (found === undefined || !mayEditSite(access.value, found.siteId)) {
            return UNKNOWN_TASK();
          }
        }
        await insertCareReminders(tx, org, newRecordId(), access.userId, ids, recipients);
        return { ok: true, value: true as const };
      });
    },
  };
}
