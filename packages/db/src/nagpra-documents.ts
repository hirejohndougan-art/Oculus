/**
 * NAGPRA summaries and inventories in storage (T-171c1, D-607; migration
 * 0619). Nothing here decides who may do what: the service does, after
 * core's checks (`@oculus/core/nagpra`). Loaded through
 * `@oculus/db/on-demand`, never at start-up.
 */
import { randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isRecordId,
  isSiteId,
  isUserId,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** At most this many summaries and inventories listed at once. */
export const MAX_NAGPRA_DOCUMENTS_LISTED = 500;
/** At most this many changes of one document read back at once. */
export const MAX_NAGPRA_DOCUMENT_HISTORY = 200;
/** At most this many extensions of one document. */
export const MAX_NAGPRA_EXTENSIONS = 50;

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export interface NagpraDocumentFields {
  readonly title: string;
  readonly situation: string;
  readonly situationOn: string | null;
  readonly dueOn: string;
  readonly dueSource: "worked_out" | "staff" | "extension";
  readonly description: string;
  readonly location: string;
  readonly acquisition: string;
  readonly hazards: string;
  readonly other: string;
  readonly completedOn: string | null;
}

export interface StoredNagpraDocument extends NagpraDocumentFields {
  readonly id: string;
  readonly siteId: SiteId;
  readonly kind: "summary" | "inventory";
  /** An inventory's notice of inventory completion (T-171e, 0655): submitted, returned, published. */
  readonly noticeSubmittedOn: string | null;
  readonly noticeReturnedOn: string | null;
  readonly noticePublishedOn: string | null;
  readonly version: number;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly changedBy: string;
  readonly changedAt: string;
  /** How many entries it has. */
  readonly items: number;
  /** How many extensions wait for an answer. */
  readonly extensionsWaiting: number;
}

export interface StoredNagpraDocumentItem {
  readonly recordId: RecordId;
  /** The record's title now; null when it has been deleted or moved to another site (out of the document's sight). */
  readonly title: string | null;
  /** The record's NAGPRA category now; null when it is no longer marked (or gone). */
  readonly category: string | null;
  readonly individuals: number | null;
  readonly objects: number;
  readonly determination: string | null;
  readonly note: string;
  readonly addedBy: string;
  readonly addedAt: string;
}

export interface StoredNagpraExtension {
  readonly id: string;
  readonly requestedOn: string;
  readonly agreedBy: readonly string[];
  readonly plan: string;
  readonly funding: string;
  readonly dueBefore: string;
  readonly outcome: "requested" | "granted" | "denied";
  readonly decidedOn: string | null;
  readonly newDueOn: string | null;
  readonly recordedBy: string;
  readonly recordedAt: string;
  readonly decidedBy: string | null;
}

export interface StoredNagpraDocumentEvent {
  readonly id: string;
  readonly at: string;
  readonly actor: string;
  /** The name of who did it. */
  readonly actorName: string;
  readonly action: string;
  readonly detail: Readonly<Record<string, unknown>>;
}

function org(organizationId: OrganizationId): void {
  if (!isOrganizationId(organizationId)) throw new TypeError("not an ID");
}

function docIds(organizationId: OrganizationId, documentId: string): void {
  org(organizationId);
  if (!UUID_V4.test(documentId)) throw new TypeError("not an ID");
}

interface DocumentRow {
  id: string;
  site_id: string;
  kind: "summary" | "inventory";
  title: string;
  situation: string;
  situation_on: string | null;
  due_on: string;
  due_source: "worked_out" | "staff" | "extension";
  description: string;
  location: string;
  acquisition: string;
  hazards: string;
  other: string;
  completed_on: string | null;
  notice_submitted_on: string | null;
  notice_returned_on: string | null;
  notice_published_on: string | null;
  version: number;
  created_by: string;
  created_at: string;
  changed_by: string;
  changed_at: string;
  items: number;
  extensions_waiting: number;
}

function documentSelect(where: ReturnType<typeof sql>, tail: ReturnType<typeof sql>) {
  return sql`
    SELECT d.id::text AS id, d.site_id::text AS site_id, d.kind, d.title, d.situation,
           to_char(d.situation_on, 'YYYY-MM-DD') AS situation_on,
           to_char(d.due_on, 'YYYY-MM-DD') AS due_on, d.due_source,
           d.description, d.location, d.acquisition, d.hazards, d.other,
           to_char(d.completed_on, 'YYYY-MM-DD') AS completed_on,
           to_char(d.notice_submitted_on, 'YYYY-MM-DD') AS notice_submitted_on,
           to_char(d.notice_returned_on, 'YYYY-MM-DD') AS notice_returned_on,
           to_char(d.notice_published_on, 'YYYY-MM-DD') AS notice_published_on, d.version,
           d.created_by::text AS created_by,
           to_char(d.created_at AT TIME ZONE 'UTC', ${ISO}) AS created_at,
           d.changed_by::text AS changed_by,
           to_char(d.changed_at AT TIME ZONE 'UTC', ${ISO}) AS changed_at,
           (SELECT count(*)::int FROM public.nagpra_document_items i
            WHERE i.organization_id = d.organization_id AND i.document_id = d.id) AS items,
           (SELECT count(*)::int FROM public.nagpra_document_extensions x
            WHERE x.organization_id = d.organization_id AND x.document_id = d.id
              AND x.outcome = 'requested') AS extensions_waiting
    FROM public.nagpra_documents d
    WHERE ${where}
    ${tail}`;
}

function documentOf(r: DocumentRow): StoredNagpraDocument {
  return Object.freeze({
    id: r.id,
    siteId: r.site_id as SiteId,
    kind: r.kind,
    title: r.title,
    situation: r.situation,
    situationOn: r.situation_on,
    dueOn: r.due_on,
    dueSource: r.due_source,
    description: r.description,
    location: r.location,
    acquisition: r.acquisition,
    hazards: r.hazards,
    other: r.other,
    completedOn: r.completed_on,
    noticeSubmittedOn: r.notice_submitted_on,
    noticeReturnedOn: r.notice_returned_on,
    noticePublishedOn: r.notice_published_on,
    version: r.version,
    createdBy: r.created_by,
    createdAt: r.created_at,
    changedBy: r.changed_by,
    changedAt: r.changed_at,
    items: r.items,
    extensionsWaiting: r.extensions_waiting,
  });
}

/** The summaries and inventories of `sites` ("all", or a list), soonest deadline first. */
export async function listNagpraDocuments(
  db: Queryable,
  organizationId: OrganizationId,
  sites: "all" | readonly SiteId[],
): Promise<readonly StoredNagpraDocument[]> {
  org(organizationId);
  if (sites !== "all" && (sites.length === 0 || !sites.every(isSiteId))) {
    if (sites.length === 0) return [];
    throw new TypeError("not an ID");
  }
  const where =
    sites === "all"
      ? sql`d.organization_id = ${organizationId}::uuid`
      : sql`d.organization_id = ${organizationId}::uuid AND d.site_id = ANY (${[...sites]}::uuid[])`;
  const rows = await db.rows<DocumentRow>(
    documentSelect(
      where,
      sql`ORDER BY (d.completed_on IS NOT NULL), d.due_on, d.created_at, d.id
          LIMIT ${MAX_NAGPRA_DOCUMENTS_LISTED}`,
    ),
  );
  return Object.freeze(rows.map(documentOf));
}

/** One summary or inventory, or undefined; `lock` takes it `FOR UPDATE` first. */
export async function readNagpraDocument(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredNagpraDocument | undefined> {
  if (!UUID_V4.test(documentId)) return undefined;
  docIds(organizationId, documentId);
  if (options.lock === true) {
    const locked = await db.rows(sql`
      SELECT 1 FROM public.nagpra_documents
      WHERE organization_id = ${organizationId}::uuid AND id = ${documentId}::uuid
      FOR UPDATE`);
    if (locked.length === 0) return undefined;
  }
  const [row] = await db.rows<DocumentRow>(
    documentSelect(
      sql`d.organization_id = ${organizationId}::uuid AND d.id = ${documentId}::uuid`,
      sql``,
    ),
  );
  return row === undefined ? undefined : documentOf(row);
}

/** Writes a new summary or inventory (checked by the service); returns its ID. */
export async function insertNagpraDocument(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  kind: "summary" | "inventory",
  fields: NagpraDocumentFields,
  actor: UserId,
): Promise<string> {
  org(organizationId);
  if (!isSiteId(siteId) || !isUserId(actor)) throw new TypeError("not an ID");
  const id = randomUUID();
  await db.execute(sql`
    INSERT INTO public.nagpra_documents
      (organization_id, id, site_id, kind, title, situation, situation_on, due_on, due_source,
       description, location, acquisition, hazards, other, completed_on, created_by, changed_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${siteId}::uuid, ${kind}, ${fields.title},
            ${fields.situation}, ${fields.situationOn}::date, ${fields.dueOn}::date,
            ${fields.dueSource}, ${fields.description}, ${fields.location},
            ${fields.acquisition}, ${fields.hazards}, ${fields.other},
            ${fields.completedOn}::date, ${actor}::uuid, ${actor}::uuid)`);
  return id;
}

/** Replaces a document's own fields and moves its version on. */
export async function updateNagpraDocument(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  fields: NagpraDocumentFields,
  actor: UserId,
): Promise<void> {
  docIds(organizationId, documentId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    UPDATE public.nagpra_documents
    SET title = ${fields.title}, situation = ${fields.situation},
        situation_on = ${fields.situationOn}::date, due_on = ${fields.dueOn}::date,
        due_source = ${fields.dueSource}, description = ${fields.description},
        location = ${fields.location}, acquisition = ${fields.acquisition},
        hazards = ${fields.hazards}, other = ${fields.other},
        completed_on = ${fields.completedOn}::date,
        version = version + 1, changed_by = ${actor}::uuid, changed_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${documentId}::uuid`);
}

/** Moves a document's version on (an entry or extension changed). */
export async function touchNagpraDocument(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  actor: UserId,
): Promise<void> {
  docIds(organizationId, documentId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    UPDATE public.nagpra_documents
    SET version = version + 1, changed_by = ${actor}::uuid, changed_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${documentId}::uuid`);
}

/** A document's entries, by title then record ID, with each record's title and mark now. */
export async function readNagpraDocumentItems(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
): Promise<readonly StoredNagpraDocumentItem[]> {
  docIds(organizationId, documentId);
  const rows = await db.rows<{
    record_id: string;
    title: string | null;
    category: string | null;
    individuals: number | null;
    objects: number;
    determination: string | null;
    note: string;
    added_by: string;
    added_at: string;
  }>(sql`
    SELECT i.record_id::text AS record_id,
           CASE WHEN r.site_id = d.site_id THEN r.title END AS title,
           CASE WHEN r.site_id = d.site_id THEN m.category END AS category,
           i.individuals, i.objects,
           i.determination, i.note, i.added_by::text AS added_by,
           to_char(i.added_at AT TIME ZONE 'UTC', ${ISO}) AS added_at
    FROM public.nagpra_document_items i
    JOIN public.nagpra_documents d
      ON d.organization_id = i.organization_id AND d.id = i.document_id
    LEFT JOIN public.records r ON r.organization_id = i.organization_id AND r.id = i.record_id
    LEFT JOIN public.record_nagpra_marks m
      ON m.organization_id = i.organization_id AND m.record_id = i.record_id
    WHERE i.organization_id = ${organizationId}::uuid AND i.document_id = ${documentId}::uuid
    ORDER BY lower(coalesce(CASE WHEN r.site_id = d.site_id THEN r.title END, '')), i.record_id`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        recordId: r.record_id as RecordId,
        title: r.title,
        category: r.category,
        individuals: r.individuals,
        objects: r.objects,
        determination: r.determination,
        note: r.note,
        addedBy: r.added_by,
        addedAt: r.added_at,
      }),
    ),
  );
}

/** One entry's details, or undefined when the document doesn't list the record. */
export async function readNagpraDocumentItem(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  recordId: RecordId,
): Promise<
  | {
      readonly individuals: number | null;
      readonly objects: number;
      readonly determination: string | null;
      readonly note: string;
    }
  | undefined
> {
  docIds(organizationId, documentId);
  if (!isRecordId(recordId)) throw new TypeError("not an ID");
  const [row] = await db.rows<{
    individuals: number | null;
    objects: number;
    determination: string | null;
    note: string;
  }>(sql`
    SELECT individuals, objects, determination, note FROM public.nagpra_document_items
    WHERE organization_id = ${organizationId}::uuid AND document_id = ${documentId}::uuid
      AND record_id = ${recordId}::uuid`);
  return row === undefined ? undefined : Object.freeze({ ...row });
}

/** Adds an entry, or changes the one there. */
export async function saveNagpraDocumentItem(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  recordId: RecordId,
  item: {
    readonly individuals: number | null;
    readonly objects: number;
    readonly determination: string | null;
    readonly note: string;
  },
  actor: UserId,
): Promise<void> {
  docIds(organizationId, documentId);
  if (!isRecordId(recordId) || !isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    INSERT INTO public.nagpra_document_items
      (organization_id, document_id, record_id, individuals, objects, determination, note,
       added_by)
    VALUES (${organizationId}::uuid, ${documentId}::uuid, ${recordId}::uuid,
            ${item.individuals}::int, ${item.objects}::int, ${item.determination}, ${item.note},
            ${actor}::uuid)
    ON CONFLICT (organization_id, document_id, record_id) DO UPDATE
      SET individuals = EXCLUDED.individuals, objects = EXCLUDED.objects,
          determination = EXCLUDED.determination, note = EXCLUDED.note`);
}

/** Takes an entry off; returns whether there was one. */
export async function deleteNagpraDocumentItem(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  recordId: RecordId,
): Promise<boolean> {
  docIds(organizationId, documentId);
  if (!isRecordId(recordId)) throw new TypeError("not an ID");
  const rows = await db.rows(sql`
    DELETE FROM public.nagpra_document_items
    WHERE organization_id = ${organizationId}::uuid AND document_id = ${documentId}::uuid
      AND record_id = ${recordId}::uuid
    RETURNING 1`);
  return rows.length === 1;
}

/** A document's extensions, oldest asked first. */
export async function readNagpraExtensions(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
): Promise<readonly StoredNagpraExtension[]> {
  docIds(organizationId, documentId);
  const rows = await db.rows<{
    id: string;
    requested_on: string;
    agreed_by: string[];
    plan: string;
    funding: string;
    due_before: string;
    outcome: "requested" | "granted" | "denied";
    decided_on: string | null;
    new_due_on: string | null;
    recorded_by: string;
    recorded_at: string;
    decided_by: string | null;
  }>(sql`
    SELECT id::text AS id, to_char(requested_on, 'YYYY-MM-DD') AS requested_on, agreed_by,
           plan, funding, to_char(due_before, 'YYYY-MM-DD') AS due_before, outcome,
           to_char(decided_on, 'YYYY-MM-DD') AS decided_on,
           to_char(new_due_on, 'YYYY-MM-DD') AS new_due_on,
           recorded_by::text AS recorded_by,
           to_char(recorded_at AT TIME ZONE 'UTC', ${ISO}) AS recorded_at,
           decided_by::text AS decided_by
    FROM public.nagpra_document_extensions
    WHERE organization_id = ${organizationId}::uuid AND document_id = ${documentId}::uuid
    ORDER BY requested_on, recorded_at, id`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        requestedOn: r.requested_on,
        agreedBy: Object.freeze([...r.agreed_by]),
        plan: r.plan,
        funding: r.funding,
        dueBefore: r.due_before,
        outcome: r.outcome,
        decidedOn: r.decided_on,
        newDueOn: r.new_due_on,
        recordedBy: r.recorded_by,
        recordedAt: r.recorded_at,
        decidedBy: r.decided_by,
      }),
    ),
  );
}

/** Records an extension asked for; returns its ID. */
export async function insertNagpraExtension(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  extension: {
    readonly requestedOn: string;
    readonly agreedBy: readonly string[];
    readonly plan: string;
    readonly funding: string;
    readonly dueBefore: string;
  },
  actor: UserId,
): Promise<string> {
  docIds(organizationId, documentId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const id = randomUUID();
  await db.execute(sql`
    INSERT INTO public.nagpra_document_extensions
      (organization_id, id, document_id, requested_on, agreed_by, plan, funding, due_before,
       recorded_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${documentId}::uuid,
            ${extension.requestedOn}::date, ${[...extension.agreedBy]}::text[], ${extension.plan},
            ${extension.funding}, ${extension.dueBefore}::date, ${actor}::uuid)`);
  return id;
}

/**
 * Decides an extension still waiting: granted (with its new deadline) or
 * denied. Returns false when there is no such extension waiting.
 */
export async function decideNagpraExtension(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  extensionId: string,
  decision: {
    readonly outcome: "granted" | "denied";
    readonly decidedOn: string;
    readonly newDueOn: string | null;
  },
  actor: UserId,
): Promise<boolean> {
  docIds(organizationId, documentId);
  if (!UUID_V4.test(extensionId) || !isUserId(actor)) throw new TypeError("not an ID");
  const rows = await db.rows(sql`
    UPDATE public.nagpra_document_extensions
    SET outcome = ${decision.outcome}, decided_on = ${decision.decidedOn}::date,
        new_due_on = ${decision.newDueOn}::date, decided_by = ${actor}::uuid
    WHERE organization_id = ${organizationId}::uuid AND document_id = ${documentId}::uuid
      AND id = ${extensionId}::uuid AND outcome = 'requested'
    RETURNING 1`);
  return rows.length === 1;
}

/** Logs a change of a document. */
export async function logNagpraDocumentEvent(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  action:
    | "created"
    | "changed"
    | "item_added"
    | "item_changed"
    | "item_removed"
    | "extension_requested"
    | "extension_decided"
    | "party_added"
    | "party_changed"
    | "party_removed"
    | "consultation_recorded"
    | "consultation_changed"
    | "consultation_file_added"
    | "consultation_file_removed"
    | "notice_changed"
    | "request_recorded"
    | "request_changed"
    | "request_step_recorded"
    | "request_step_taken_back",
  detail: Readonly<Record<string, unknown>>,
  actor: UserId,
): Promise<void> {
  docIds(organizationId, documentId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    INSERT INTO public.nagpra_document_events
      (organization_id, id, document_id, actor_id, action, detail)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${documentId}::uuid,
            ${actor}::uuid, ${action}, ${JSON.stringify(detail)}::jsonb)`);
}

/** A document's changes, newest first, at most `MAX_NAGPRA_DOCUMENT_HISTORY`. */
export async function readNagpraDocumentEvents(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
): Promise<readonly StoredNagpraDocumentEvent[]> {
  docIds(organizationId, documentId);
  const rows = await db.rows<{
    id: string;
    at: string;
    actor: string;
    actorName: string;
    action: string;
    detail: Record<string, unknown>;
  }>(sql`
    SELECT e.id::text AS id, to_char(e.occurred_at AT TIME ZONE 'UTC', ${ISO}) AS at,
           e.actor_id::text AS actor, u.display_name AS "actorName", e.action, e.detail
    FROM public.nagpra_document_events e JOIN public.users u ON u.id = e.actor_id
    WHERE e.organization_id = ${organizationId}::uuid AND e.document_id = ${documentId}::uuid
    ORDER BY e.occurred_at DESC, e.id DESC
    LIMIT ${MAX_NAGPRA_DOCUMENT_HISTORY}`);
  return Object.freeze(
    rows.map((r) => Object.freeze({ ...r, detail: Object.freeze({ ...r.detail }) })),
  );
}
