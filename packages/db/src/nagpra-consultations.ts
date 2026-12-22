/**
 * NAGPRA consulting parties and the record of consultation in storage
 * (T-171d1, D-635; migration 0625). Nothing here decides who may do what:
 * the service does, after core's checks (`@oculus/core/nagpra`). Loaded
 * through `@oculus/db/on-demand`, never at start-up.
 */
import { randomUUID } from "node:crypto";
import {
  isOrganizationId,
  isRecordId,
  isUserId,
  type OrganizationId,
  type RecordId,
  type UserId,
} from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** At most this many consulting parties on one summary or inventory. */
export const MAX_NAGPRA_PARTIES = 200;
/** At most this many consultations kept for one summary or inventory. */
export const MAX_NAGPRA_CONSULTATIONS = 1_000;

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export interface StoredNagpraParty {
  readonly recordId: RecordId;
  /** The agent's name now; null once its record is gone or out of the document's site. */
  readonly title: string | null;
  /** person, family or organization; null as the title is. */
  readonly agentType: string | null;
  readonly kind: "indian_tribe" | "native_hawaiian_organization" | "lineal_descendant";
  readonly addedBy: string;
  readonly addedAt: string;
}

export interface NagpraConsultationFields {
  readonly heldOn: string;
  readonly method: string;
  readonly subject: string;
  readonly parties: readonly string[];
  readonly present: string;
  readonly proof: string;
  readonly receivedOn: string | null;
  readonly responseDays: number | null;
  readonly responseDueOn: string | null;
  readonly outcome: "pending" | "concurrence" | "disagreement" | "nonresponse";
  readonly notes: string;
}

export interface StoredNagpraConsultation extends NagpraConsultationFields {
  readonly id: string;
  readonly version: number;
  readonly recordedBy: string;
  readonly recordedAt: string;
  readonly changedBy: string;
  readonly changedAt: string;
}

function ids(organizationId: OrganizationId, documentId: string): void {
  if (!isOrganizationId(organizationId) || !UUID_V4.test(documentId)) {
    throw new TypeError("not an ID");
  }
}

/** A document's consulting parties, by name, with each agent's name now. */
export async function readNagpraParties(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
): Promise<readonly StoredNagpraParty[]> {
  ids(organizationId, documentId);
  const rows = await db.rows<{
    record_id: string;
    title: string | null;
    agent_type: string | null;
    kind: StoredNagpraParty["kind"];
    added_by: string;
    added_at: string;
  }>(sql`
    SELECT p.record_id::text AS record_id,
           CASE WHEN r.site_id IS NULL OR r.site_id = d.site_id THEN r.title END AS title,
           CASE WHEN r.site_id IS NULL OR r.site_id = d.site_id THEN r.agent_type END
             AS agent_type,
           p.kind, p.added_by::text AS added_by,
           to_char(p.added_at AT TIME ZONE 'UTC', ${ISO}) AS added_at
    FROM public.nagpra_document_parties p
    JOIN public.nagpra_documents d
      ON d.organization_id = p.organization_id AND d.id = p.document_id
    LEFT JOIN public.records r ON r.organization_id = p.organization_id AND r.id = p.record_id
    WHERE p.organization_id = ${organizationId}::uuid AND p.document_id = ${documentId}::uuid
    ORDER BY lower(coalesce(CASE WHEN r.site_id IS NULL OR r.site_id = d.site_id
                                 THEN r.title END, '')), p.record_id`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        recordId: r.record_id as RecordId,
        title: r.title,
        agentType: r.agent_type,
        kind: r.kind,
        addedBy: r.added_by,
        addedAt: r.added_at,
      }),
    ),
  );
}

/** Adds a consulting party, or changes its kind. */
export async function saveNagpraParty(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  recordId: RecordId,
  kind: StoredNagpraParty["kind"],
  actor: UserId,
): Promise<void> {
  ids(organizationId, documentId);
  if (!isRecordId(recordId) || !isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    INSERT INTO public.nagpra_document_parties
      (organization_id, document_id, record_id, kind, added_by)
    VALUES (${organizationId}::uuid, ${documentId}::uuid, ${recordId}::uuid, ${kind},
            ${actor}::uuid)
    ON CONFLICT (organization_id, document_id, record_id) DO UPDATE SET kind = EXCLUDED.kind`);
}

/** Takes a consulting party off; returns whether there was one. */
export async function deleteNagpraParty(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  recordId: RecordId,
): Promise<boolean> {
  ids(organizationId, documentId);
  if (!isRecordId(recordId)) throw new TypeError("not an ID");
  const rows = await db.rows(sql`
    DELETE FROM public.nagpra_document_parties
    WHERE organization_id = ${organizationId}::uuid AND document_id = ${documentId}::uuid
      AND record_id = ${recordId}::uuid
    RETURNING 1`);
  return rows.length === 1;
}

interface ConsultationRow {
  id: string;
  held_on: string;
  method: string;
  subject: string;
  parties: string[];
  present: string;
  proof: string;
  received_on: string | null;
  response_days: number | null;
  response_due_on: string | null;
  outcome: StoredNagpraConsultation["outcome"];
  notes: string;
  version: number;
  recorded_by: string;
  recorded_at: string;
  changed_by: string;
  changed_at: string;
}

function consultationSelect(where: ReturnType<typeof sql>, tail: ReturnType<typeof sql>) {
  return sql`
    SELECT id::text AS id, to_char(held_on, 'YYYY-MM-DD') AS held_on, method, subject,
           parties::text[] AS parties, present, proof,
           to_char(received_on, 'YYYY-MM-DD') AS received_on, response_days,
           to_char(response_due_on, 'YYYY-MM-DD') AS response_due_on, outcome, notes,
           version, recorded_by::text AS recorded_by,
           to_char(recorded_at AT TIME ZONE 'UTC', ${ISO}) AS recorded_at,
           changed_by::text AS changed_by,
           to_char(changed_at AT TIME ZONE 'UTC', ${ISO}) AS changed_at
    FROM public.nagpra_consultations
    WHERE ${where}
    ${tail}`;
}

function consultationOf(r: ConsultationRow): StoredNagpraConsultation {
  return Object.freeze({
    id: r.id,
    heldOn: r.held_on,
    method: r.method,
    subject: r.subject,
    parties: Object.freeze([...r.parties]),
    present: r.present,
    proof: r.proof,
    receivedOn: r.received_on,
    responseDays: r.response_days,
    responseDueOn: r.response_due_on,
    outcome: r.outcome,
    notes: r.notes,
    version: r.version,
    recordedBy: r.recorded_by,
    recordedAt: r.recorded_at,
    changedBy: r.changed_by,
    changedAt: r.changed_at,
  });
}

/** A document's consultations, newest first, at most `MAX_NAGPRA_CONSULTATIONS`. */
export async function readNagpraConsultations(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
): Promise<readonly StoredNagpraConsultation[]> {
  ids(organizationId, documentId);
  const rows = await db.rows<ConsultationRow>(
    consultationSelect(
      sql`organization_id = ${organizationId}::uuid AND document_id = ${documentId}::uuid`,
      sql`ORDER BY held_on DESC, recorded_at DESC, id LIMIT ${MAX_NAGPRA_CONSULTATIONS}`,
    ),
  );
  return Object.freeze(rows.map(consultationOf));
}

/** One consultation of a document, or undefined; `lock` takes it `FOR UPDATE`. */
export async function readNagpraConsultation(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  consultationId: string,
  options: { readonly lock?: boolean } = {},
): Promise<StoredNagpraConsultation | undefined> {
  ids(organizationId, documentId);
  if (!UUID_V4.test(consultationId)) return undefined;
  const [row] = await db.rows<ConsultationRow>(
    consultationSelect(
      sql`organization_id = ${organizationId}::uuid AND document_id = ${documentId}::uuid
          AND id = ${consultationId}::uuid`,
      options.lock === true ? sql`FOR UPDATE` : sql``,
    ),
  );
  return row === undefined ? undefined : consultationOf(row);
}

/** Records a consultation (checked by the service); returns its ID. */
export async function insertNagpraConsultation(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  fields: NagpraConsultationFields,
  actor: UserId,
): Promise<string> {
  ids(organizationId, documentId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const id = randomUUID();
  await db.execute(sql`
    INSERT INTO public.nagpra_consultations
      (organization_id, id, document_id, held_on, method, subject, parties, present, proof,
       received_on, response_days, response_due_on, outcome, notes, recorded_by, changed_by)
    VALUES (${organizationId}::uuid, ${id}::uuid, ${documentId}::uuid, ${fields.heldOn}::date,
            ${fields.method}, ${fields.subject}, ${[...fields.parties]}::uuid[],
            ${fields.present}, ${fields.proof}, ${fields.receivedOn}::date,
            ${fields.responseDays}::int, ${fields.responseDueOn}::date, ${fields.outcome},
            ${fields.notes}, ${actor}::uuid, ${actor}::uuid)`);
  return id;
}

/** Replaces a consultation's fields and moves its version on. */
export async function updateNagpraConsultation(
  db: Queryable,
  organizationId: OrganizationId,
  documentId: string,
  consultationId: string,
  fields: NagpraConsultationFields,
  actor: UserId,
): Promise<void> {
  ids(organizationId, documentId);
  if (!UUID_V4.test(consultationId) || !isUserId(actor)) throw new TypeError("not an ID");
  await db.execute(sql`
    UPDATE public.nagpra_consultations
    SET held_on = ${fields.heldOn}::date, method = ${fields.method}, subject = ${fields.subject},
        parties = ${[...fields.parties]}::uuid[], present = ${fields.present},
        proof = ${fields.proof}, received_on = ${fields.receivedOn}::date,
        response_days = ${fields.responseDays}::int,
        response_due_on = ${fields.responseDueOn}::date, outcome = ${fields.outcome},
        notes = ${fields.notes}, version = version + 1, changed_by = ${actor}::uuid,
        changed_at = clock_timestamp()
    WHERE organization_id = ${organizationId}::uuid AND document_id = ${documentId}::uuid
      AND id = ${consultationId}::uuid`);
}
