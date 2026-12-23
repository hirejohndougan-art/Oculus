/**
 * NAGPRA repatriation requests and their steps in storage (T-171e, D-655;
 * migration 0655), and the days of an inventory's notice of inventory
 * completion. Nothing here decides who may do what, or whether a step may
 * come now: the service does, after core's checks
 * (`@oculus/core/nagpra-requests`). Loaded through `@oculus/db/on-demand`,
 * never at start-up.
 */
import { randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isSiteId,
  isUserId,
  type OrganizationId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** At most this many requests kept for one summary or inventory. */
export const MAX_NAGPRA_REQUESTS = 500;

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export interface NagpraRequestFields {
  readonly receivedOn: string;
  readonly parties: readonly string[];
  readonly records: readonly string[];
  readonly support: string;
  readonly sensitive: string;
  readonly notes: string;
}

export interface StoredNagpraStep {
  readonly id: string;
  readonly seq: number;
  readonly kind: string;
  readonly outcome: string | null;
  readonly doneOn: string;
  readonly resolvedOn: string | null;
  readonly text: string;
  readonly lateReason: string;
  /** The object exit a transfer made. */
  readonly exitId: string | null;
  readonly recordedBy: string;
  readonly recordedAt: string;
  /** Set once it was taken back; it then counts for nothing. */
  readonly takenBackBy: string | null;
  readonly takenBackAt: string | null;
  readonly takenBackReason: string | null;
}

export interface StoredNagpraRequest extends NagpraRequestFields {
  readonly id: string;
  readonly documentId: string;
  /** Its document, as its days need it. */
  readonly document: {
    readonly siteId: SiteId;
    readonly title: string;
    readonly kind: "summary" | "inventory";
    readonly situation: string;
    readonly situationOn: string | null;
    readonly noticePublishedOn: string | null;
  };
  readonly version: number;
  readonly recordedBy: string;
  readonly recordedAt: string;
  readonly changedBy: string;
  readonly changedAt: string;
  /** Every step, in order, those taken back included. */
  readonly steps: readonly StoredNagpraStep[];
}

function ids(organizationId: OrganizationId, ...uuids: readonly string[]): void {
  if (!isOrganizationId(organizationId) || !uuids.every((id) => UUID_V4.test(id))) {
    throw new TypeError("not an ID");
  }
}

/** One change at a time to a site's requests: they compete across its summaries and inventories. */
export async function lockNagpraRequests(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
): Promise<void> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId)) throw new TypeError("not an ID");
  await db.rows(
    sql`SELECT pg_advisory_xact_lock(655, hashtext(${organizationId} || ' ' || ${siteId}))`,
  );
}

/** Every request on the summaries and inventories of `sites`, oldest received first, with its steps. */
export async function readNagpraRequests(
  db: Queryable,
  organizationId: OrganizationId,
  sites: "all" | readonly SiteId[],
): Promise<readonly StoredNagpraRequest[]> {
  ids(organizationId);
  if (sites !== "all") {
    if (sites.length === 0) return Object.freeze([]);
    if (!sites.every(isSiteId)) throw new TypeError("not an ID");
  }
  const rows = await db.rows<{
    id: string;
    document_id: string;
    site_id: string;
    title: string;
    kind: "summary" | "inventory";
    situation: string;
    situation_on: string | null;
    notice_published_on: string | null;
    received_on: string;
    parties: string[];
    records: string[];
    support: string;
    sensitive: string;
    notes: string;
    version: number;
    recorded_by: string;
    recorded_at: string;
    changed_by: string;
    changed_at: string;
  }>(sql`
    SELECT r.id::text AS id, r.document_id::text AS document_id, d.site_id::text AS site_id,
           d.title, d.kind, d.situation, to_char(d.situation_on, 'YYYY-MM-DD') AS situation_on,
           to_char(d.notice_published_on, 'YYYY-MM-DD') AS notice_published_on,
           to_char(r.received_on, 'YYYY-MM-DD') AS received_on,
           r.parties::text[] AS parties, r.records::text[] AS records,
           r.support, r.sensitive, r.notes, r.version,
           r.recorded_by::text AS recorded_by,
           to_char(r.recorded_at AT TIME ZONE 'UTC', ${ISO}) AS recorded_at,
           r.changed_by::text AS changed_by,
           to_char(r.changed_at AT TIME ZONE 'UTC', ${ISO}) AS changed_at
    FROM public.nagpra_requests r
    JOIN public.nagpra_documents d
      ON d.organization_id = r.organization_id AND d.id = r.document_id
    WHERE r.organization_id = ${organizationId}::uuid
      ${sites === "all" ? sql`` : sql`AND d.site_id = ANY (${[...sites]}::uuid[])`}
    ORDER BY r.received_on, r.recorded_at, r.id`);
  if (rows.length === 0) return Object.freeze([]);
  const steps = new Map<string, StoredNagpraStep[]>();
  for (const s of await db.rows<{
    request_id: string;
    id: string;
    seq: number;
    kind: string;
    outcome: string | null;
    done_on: string;
    resolved_on: string | null;
    text: string;
    late_reason: string;
    exit_id: string | null;
    recorded_by: string;
    recorded_at: string;
    taken_back_by: string | null;
    taken_back_at: string | null;
    taken_back_reason: string | null;
  }>(sql`
    SELECT request_id::text AS request_id, id::text AS id, seq, kind, outcome,
           to_char(done_on, 'YYYY-MM-DD') AS done_on,
           to_char(resolved_on, 'YYYY-MM-DD') AS resolved_on, text, late_reason,
           exit_id::text AS exit_id, recorded_by::text AS recorded_by,
           to_char(recorded_at AT TIME ZONE 'UTC', ${ISO}) AS recorded_at,
           taken_back_by::text AS taken_back_by,
           to_char(taken_back_at AT TIME ZONE 'UTC', ${ISO}) AS taken_back_at,
           taken_back_reason
    FROM public.nagpra_request_steps
    WHERE organization_id = ${organizationId}::uuid
      AND request_id = ANY (${rows.map((r) => r.id)}::uuid[])
    ORDER BY request_id, seq`)) {
    const list = steps.get(s.request_id) ?? [];
    list.push(
      Object.freeze({
        id: s.id,
        seq: s.seq,
        kind: s.kind,
        outcome: s.outcome,
        doneOn: s.done_on,
        resolvedOn: s.resolved_on,
        text: s.text,
        lateReason: s.late_reason,
        exitId: s.exit_id,
        recordedBy: s.recorded_by,
        recordedAt: s.recorded_at,
        takenBackBy: s.taken_back_by,
        takenBackAt: s.taken_back_at,
        takenBackReason: s.taken_back_reason,
      }),
    );
    steps.set(s.request_id, list);
  }
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        documentId: r.document_id,
        document: Object.freeze({
          siteId: r.site_id as SiteId,
          title: r.title,
          kind: r.kind,
          situation: r.situation,
          situationOn: r.situation_on,
          noticePublishedOn: r.notice_published_on,
        }),
        receivedOn: r.received_on,
        parties: Object.freeze([...r.parties]),
        records: Object.freeze([...r.records]),
        support: r.support,
        sensitive: r.sensitive,
        notes: r.notes,
        version: r.version,
        recordedBy: r.recorded_by,
        recordedAt: r.recorded_at,
        changedBy: r.changed_by,
        changedAt: r.changed_at,
        steps: Object.freeze(steps.get(r.id) ?? []),
      }),
    ),
  );
}

/** Records a request (checked by the service); returns its ID. */
export async function insertNagpraRequest(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  fields: NagpraRequestFields,
  actor: UserId,
): Promise<string> {
  ids(organizationId, documentId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const id = randomUUID();
  await db.execute(sql`
    INSERT INTO public.nagpra_requests
      (organization_id, id, document_id, received_on, parties, records, support, sensitive,
       notes, recorded_by, changed_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${documentId}::uuid, ${fields.receivedOn}::date,
            ${[...fields.parties]}::uuid[], ${[...fields.records]}::uuid[], ${fields.support},
            ${fields.sensitive}, ${fields.notes}, ${actor}::uuid, ${actor}::uuid)`);
  return id;
}

/** Replaces a request's fields and moves its version on. */
export async function updateNagpraRequest(
  db: Queryable,
  organizationId: OrganizationId,
  requestId: string,
  fields: NagpraRequestFields,
  actor: UserId,
): Promise<void> {
  ids(organizationId, requestId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    UPDATE public.nagpra_requests
    SET received_on = ${fields.receivedOn}::date, parties = ${[...fields.parties]}::uuid[],
        records = ${[...fields.records]}::uuid[], support = ${fields.support},
        sensitive = ${fields.sensitive}, notes = ${fields.notes},
        version = version + 1, changed_by = ${actor}::uuid, changed_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${requestId}::uuid`);
}

/** Moves a request's version on (a step recorded or taken back). */
export async function touchNagpraRequest(
  db: Queryable,
  organizationId: OrganizationId,
  requestId: string,
  actor: UserId,
): Promise<void> {
  ids(organizationId, requestId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    UPDATE public.nagpra_requests
    SET version = version + 1, changed_by = ${actor}::uuid, changed_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${requestId}::uuid`);
}

/** Records a request's next step (checked by the service); returns its ID. */
export async function insertNagpraStep(
  db: Queryable,
  organizationId: OrganizationId,
  requestId: string,
  step: {
    readonly kind: string;
    readonly outcome: string | null;
    readonly doneOn: string;
    readonly resolvedOn: string | null;
    readonly text: string;
    readonly lateReason: string;
    readonly exitId: string | null;
  },
  actor: UserId,
): Promise<string> {
  ids(organizationId, requestId, ...(step.exitId === null ? [] : [step.exitId]));
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const id = randomUUID();
  await db.execute(sql`
    INSERT INTO public.nagpra_request_steps
      (organization_id, id, request_id, seq, kind, outcome, done_on, resolved_on, text,
       late_reason, exit_id, recorded_by)
    SELECT ${organizationId}::uuid, ${id}::uuid, ${requestId}::uuid,
           (SELECT coalesce(max(seq), 0) + 1 FROM public.nagpra_request_steps
            WHERE organization_id = ${organizationId}::uuid AND request_id = ${requestId}::uuid),
           ${step.kind}, ${step.outcome}, ${step.doneOn}::date, ${step.resolvedOn}::date,
           ${step.text}, ${step.lateReason}, ${step.exitId}::uuid, ${actor}::uuid`);
  return id;
}

/** Takes a step back with a reason; returns whether one that stood was there. */
export async function takeBackNagpraStep(
  db: Queryable,
  organizationId: OrganizationId,
  requestId: string,
  stepId: string,
  reason: string,
  actor: UserId,
): Promise<boolean> {
  ids(organizationId, requestId, stepId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const rows = await db.rows(sql`
    UPDATE public.nagpra_request_steps
    SET taken_back_by = ${actor}::uuid, taken_back_at = clock_timestamp(),
        taken_back_reason = ${reason}
    WHERE organization_id = ${organizationId}::uuid AND request_id = ${requestId}::uuid
      AND id = ${stepId}::uuid AND taken_back_at IS NULL
    RETURNING 1`);
  return rows.length === 1;
}

/** Sets the days of an inventory's notice of inventory completion and moves its version on. */
export async function setNagpraNoticeDays(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  days: {
    readonly submittedOn: string | null;
    readonly returnedOn: string | null;
    readonly publishedOn: string | null;
  },
  actor: UserId,
): Promise<void> {
  ids(organizationId, documentId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    UPDATE public.nagpra_documents
    SET notice_submitted_on = ${days.submittedOn}::date,
        notice_returned_on = ${days.returnedOn}::date,
        notice_published_on = ${days.publishedOn}::date,
        version = version + 1, changed_by = ${actor}::uuid, changed_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND id = ${documentId}::uuid`);
}
