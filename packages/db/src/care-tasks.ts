/**
 * Recurring care in storage (S-555, D-670; migration 0680). Nothing here
 * decides who may do what: the service does, after core's checks
 * (`@oculus/core/care-tasks`). Every read names one organization. Loaded
 * through `@oculus/db/on-demand`, never at start-up.
 *
 * STAFF ONLY: nothing here may reach a public reply.
 */
import type { CareTaskFields } from "@oculus/core/care-tasks";
import { isOrganizationId, isRecordId, isUserId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The most tasks one listing reads, the soonest due first. */
export const MAX_CARE_TASKS_LISTED = 2_000;
/** The most times done one task's history reads, the latest first. */
export const MAX_CARE_DONE_LISTED = 500;
/** The most things one batch of care reminders names. */
export const MAX_CARE_REMINDER_ITEMS = 100;

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

export interface StoredCareTask extends CareTaskFields {
  readonly id: string;
  /** What it is for: a record, or a storage place (a container is one). */
  readonly recordId: string | null;
  readonly locationId: string | null;
  /** The record's home site now, or the site that looks after the place. */
  readonly siteId: string | null;
  readonly recordTitle: string | null;
  readonly assigneeName: string | null;
  readonly lastDone: string | null;
  readonly version: number;
}

interface TaskRow {
  id: string;
  record_id: string | null;
  location_id: string | null;
  site_id: string | null;
  title: string | null;
  what: string;
  instructions: string;
  every_months: number;
  next_due: string;
  assignee_id: string | null;
  assignee_name: string | null;
  stopped: boolean;
  last_done: string | null;
  version: number;
}

const SELECT_TASK = sql`
  SELECT c.id::text AS id, c.record_id::text AS record_id, c.location_id::text AS location_id,
    coalesce(r.site_id, c.site_id)::text AS site_id, r.title, c.what, c.instructions,
    c.every_months, to_char(c.next_due, 'YYYY-MM-DD') AS next_due,
    c.assignee_id::text AS assignee_id, u.display_name AS assignee_name, c.stopped,
    (SELECT to_char(max(d.done_on), 'YYYY-MM-DD') FROM public.care_done d
     WHERE d.organization_id = c.organization_id AND d.task_id = c.id) AS last_done,
    c.version
  FROM public.care_tasks c
  LEFT JOIN public.records r ON r.organization_id = c.organization_id AND r.id = c.record_id
  LEFT JOIN public.users u ON u.id = c.assignee_id`;

function taskOf(row: TaskRow): StoredCareTask {
  return Object.freeze({
    id: row.id,
    recordId: row.record_id,
    locationId: row.location_id,
    siteId: row.site_id,
    recordTitle: row.title,
    what: row.what,
    instructions: row.instructions,
    everyMonths: row.every_months,
    nextDue: row.next_due,
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_name,
    stopped: row.stopped,
    lastDone: row.last_done,
    version: row.version,
  });
}

export interface CareTaskFilter {
  /** The sites whose tasks to read; none reads nothing. */
  readonly sites: "all" | readonly string[];
  readonly recordId?: string;
  readonly locationId?: string;
  /** Only tasks not stopped and due on or before this day. */
  readonly dueBy?: string;
}

/** The organization's care tasks, the soonest due first, stopped ones last. */
export async function listCareTasks(
  db: Queryable,
  organizationId: OrganizationId,
  filter: CareTaskFilter,
): Promise<{ readonly tasks: readonly StoredCareTask[]; readonly more: boolean }> {
  const { sites, recordId, locationId, dueBy } = filter;
  const none = Object.freeze({ tasks: Object.freeze([]), more: false });
  if (!isOrganizationId(organizationId)) return none;
  if (sites !== "all" && (sites.length === 0 || !sites.every((s) => isRecordId(s)))) return none;
  if (recordId !== undefined && !isRecordId(recordId)) return none;
  if (locationId !== undefined && !isRecordId(locationId)) return none;
  const rows = await db.rows<TaskRow>(sql`
    ${SELECT_TASK}
    WHERE c.organization_id = ${organizationId}::uuid
      AND (${sites === "all"}::boolean
           OR coalesce(r.site_id, c.site_id) = ANY (${sites === "all" ? [] : [...sites]}::uuid[]))
      AND (${recordId ?? null}::uuid IS NULL OR c.record_id = ${recordId ?? null}::uuid)
      AND (${locationId ?? null}::uuid IS NULL OR c.location_id = ${locationId ?? null}::uuid)
      AND (${dueBy ?? null}::date IS NULL
           OR (NOT c.stopped AND c.next_due <= ${dueBy ?? null}::date))
    ORDER BY c.stopped, c.next_due, c.what, c.id
    LIMIT ${MAX_CARE_TASKS_LISTED + 1}::integer`);
  return Object.freeze({
    tasks: Object.freeze(rows.slice(0, MAX_CARE_TASKS_LISTED).map(taskOf)),
    more: rows.length > MAX_CARE_TASKS_LISTED,
  });
}

/** One care task, or `undefined`; `lock` holds it until the transaction ends. */
export async function readCareTask(
  db: Queryable,
  organizationId: OrganizationId,
  taskId: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredCareTask | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(taskId)) return undefined;
  const [row] = await db.rows<TaskRow>(sql`
    ${SELECT_TASK}
    WHERE c.organization_id = ${organizationId}::uuid AND c.id = ${taskId}::uuid
    ${options.lock === true ? sql`FOR UPDATE OF c` : sql``}`);
  return row === undefined ? undefined : taskOf(row);
}

/** Stores a new task on a record, or on a place looked after by a site. */
export async function insertCareTask(
  db: Queryable,
  task: CareTaskFields & {
    readonly id: string;
    readonly organizationId: OrganizationId;
    readonly recordId: string | null;
    readonly locationId: string | null;
    readonly siteId: string | null;
  },
  actor: string,
): Promise<void> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    INSERT INTO public.care_tasks (organization_id, id, record_id, location_id, site_id, what,
      instructions, every_months, next_due, assignee_id, stopped, created_by, changed_by)
    VALUES (${task.organizationId}::uuid, ${task.id}::uuid, ${task.recordId}::uuid,
      ${task.locationId}::uuid, ${task.siteId}::uuid, ${task.what}, ${task.instructions},
      ${task.everyMonths}::integer, ${task.nextDue}::date, ${task.assigneeId}::uuid,
      ${task.stopped}, ${actor}::uuid, ${actor}::uuid)`);
}

/** Changes a task still at `expectedVersion`; false when it moved on. */
export async function updateCareTask(
  db: Queryable,
  organizationId: OrganizationId,
  taskId: string,
  expectedVersion: number,
  fields: CareTaskFields,
  actor: string,
): Promise<boolean> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const rows = await db.rows(sql`
    UPDATE public.care_tasks
    SET what = ${fields.what}, instructions = ${fields.instructions},
        every_months = ${fields.everyMonths}::integer, next_due = ${fields.nextDue}::date,
        assignee_id = ${fields.assigneeId}::uuid, stopped = ${fields.stopped},
        version = version + 1, changed_by = ${actor}::uuid
    WHERE organization_id = ${organizationId}::uuid AND id = ${taskId}::uuid
      AND version = ${expectedVersion}::integer
    RETURNING id`);
  return rows.length === 1;
}

export interface CareDone {
  readonly id: string;
  readonly doneOn: string;
  readonly wasDue: string;
  readonly nextDue: string;
  readonly note: string;
  readonly conditionCheckId: string | null;
  readonly treatmentId: string | null;
}

export interface StoredCareDone extends CareDone {
  /** The name of who recorded it. */
  readonly recordedBy: string;
  readonly recordedAt: string;
}

/** Records that a task was done (insert only). */
export async function insertCareDone(
  db: Queryable,
  organizationId: OrganizationId,
  taskId: string,
  done: CareDone,
  actor: string,
): Promise<void> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    INSERT INTO public.care_done (organization_id, id, task_id, done_on, was_due, next_due, note,
      condition_check_id, treatment_id, recorded_by)
    VALUES (${organizationId}::uuid, ${done.id}::uuid, ${taskId}::uuid, ${done.doneOn}::date,
      ${done.wasDue}::date, ${done.nextDue}::date, ${done.note}, ${done.conditionCheckId}::uuid,
      ${done.treatmentId}::uuid, ${actor}::uuid)`);
}

/** Every time a task was done, the latest first. */
export async function readCareDone(
  db: Queryable,
  organizationId: OrganizationId,
  taskId: string,
): Promise<readonly StoredCareDone[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(taskId)) return Object.freeze([]);
  const rows = await db.rows<{
    id: string;
    done_on: string;
    was_due: string;
    next_due: string;
    note: string;
    condition_check_id: string | null;
    treatment_id: string | null;
    recorded_by: string;
    recorded_at: string;
  }>(sql`
    SELECT d.id::text AS id, to_char(d.done_on, 'YYYY-MM-DD') AS done_on,
      to_char(d.was_due, 'YYYY-MM-DD') AS was_due, to_char(d.next_due, 'YYYY-MM-DD') AS next_due,
      d.note, d.condition_check_id::text AS condition_check_id,
      d.treatment_id::text AS treatment_id, u.display_name AS recorded_by,
      to_char(d.recorded_at AT TIME ZONE 'UTC', ${ISO}) AS recorded_at
    FROM public.care_done d JOIN public.users u ON u.id = d.recorded_by
    WHERE d.organization_id = ${organizationId}::uuid AND d.task_id = ${taskId}::uuid
    ORDER BY d.done_on DESC, d.recorded_at DESC, d.id
    LIMIT ${MAX_CARE_DONE_LISTED}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        doneOn: r.done_on,
        wasDue: r.was_due,
        nextDue: r.next_due,
        note: r.note,
        conditionCheckId: r.condition_check_id,
        treatmentId: r.treatment_id,
        recordedBy: r.recorded_by,
        recordedAt: r.recorded_at,
      }),
    ),
  );
}

/** Records a batch of care reminders sent to `recipients` people (insert only). */
export async function insertCareReminders(
  db: Queryable,
  organizationId: OrganizationId,
  id: string,
  actor: string,
  itemIds: readonly string[],
  recipients: number,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO public.care_reminders (organization_id, id, sent_by, item_ids, recipients)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${actor}::uuid, ${[...itemIds]}::uuid[],
      ${recipients}::integer)`);
}

/** When staff were last reminded of each of `itemIds` (those never reminded left out). */
export async function lastCareReminders(
  db: Queryable,
  organizationId: OrganizationId,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const ids = [...new Set(itemIds)].filter((i) => isRecordId(i)).slice(0, MAX_CARE_TASKS_LISTED);
  if (!isOrganizationId(organizationId) || ids.length === 0) return new Map();
  const rows = await db.rows<{ id: string; at: string }>(sql`
    SELECT i.id::text AS id, to_char(max(r.recorded_at) AT TIME ZONE 'UTC', ${ISO}) AS at
    FROM public.care_reminders r CROSS JOIN LATERAL unnest(r.item_ids) AS i(id)
    WHERE r.organization_id = ${organizationId}::uuid AND r.item_ids && ${ids}::uuid[]
      AND i.id = ANY (${ids}::uuid[])
    GROUP BY i.id`);
  return new Map(rows.map((r) => [r.id, r.at]));
}
