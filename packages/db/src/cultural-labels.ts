/**
 * TK and BC Labels and Notices on records in storage (T-173a; migration
 * 0572). A record's list, in the order it shows them, replaced whole; every
 * change logged with the list as it was made. Nothing here decides who may
 * change what: the service does, after core's checks
 * (`@oculus/core/cultural-labels`). Loaded through `@oculus/db/on-demand`,
 * never at start-up.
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

/** The writer's grants on 0572's tables, kept in roles.ts so start-up never loads this file. */
export { CULTURAL_LABEL_TABLE_PRIVILEGES } from "./roles.js";

/** At most this many changes of one record's Labels read back at once. */
export const MAX_LABEL_HISTORY = 100;

export interface StoredCulturalLabel {
  readonly code: string;
  readonly community: string;
  readonly text: string;
  readonly language: string | null;
  readonly projectId: string | null;
}

export interface StoredRecordLabels {
  readonly labels: readonly StoredCulturalLabel[];
  /** When the list was last set, or null when the record has none. */
  readonly setAt: string | null;
}

export interface StoredLabelChange {
  readonly id: string;
  readonly at: string;
  readonly actor: string;
  readonly labels: readonly StoredCulturalLabel[];
}

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';

function ids(organizationId: OrganizationId, recordId: RecordId): void {
  if (!isOrganizationId(organizationId) || !isRecordId(recordId)) {
    throw new TypeError("not an ID");
  }
}

function key(l: StoredCulturalLabel): string {
  return JSON.stringify([l.code, l.community, l.text, l.language, l.projectId]);
}

function sameList(a: readonly StoredCulturalLabel[], b: readonly StoredCulturalLabel[]): boolean {
  return a.length === b.length && a.map(key).join("\n") === b.map(key).join("\n");
}

/** A record's Labels and Notices, in the order it shows them. */
export async function readRecordLabels(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
): Promise<StoredRecordLabels> {
  ids(organizationId, recordId);
  const rows = await db.rows<{
    code: string;
    community: string;
    label_text: string;
    language: string | null;
    project_id: string | null;
    set_at: string;
  }>(sql`
    SELECT code, community, label_text, language, project_id,
           to_char(set_at AT TIME ZONE 'UTC', ${ISO}) AS set_at
    FROM public.record_cultural_labels
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    ORDER BY position`);
  return Object.freeze({
    labels: Object.freeze(
      rows.map((r) =>
        Object.freeze({
          code: r.code,
          community: r.community,
          text: r.label_text,
          language: r.language,
          projectId: r.project_id,
        }),
      ),
    ),
    setAt: rows.reduce<string | null>(
      (most, r) => (most === null || r.set_at > most ? r.set_at : most),
      null,
    ),
  });
}

/**
 * Replaces a record's Labels and Notices with `labels` (already checked by
 * core), logging the change. False when the list is the same as before:
 * nothing is written or logged.
 */
export async function writeRecordLabels(
  tx: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  labels: readonly StoredCulturalLabel[],
  actor: UserId,
): Promise<boolean> {
  ids(organizationId, recordId);
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const before = await readRecordLabels(tx, organizationId, recordId);
  if (sameList(before.labels, labels)) return false;
  await tx.execute(sql`
    DELETE FROM public.record_cultural_labels
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid`);
  if (labels.length > 0) {
    await tx.execute(sql`
      INSERT INTO public.record_cultural_labels
        (organization_id, record_id, position, code, community, label_text, language,
         project_id, set_by)
      SELECT ${organizationId}::uuid, ${recordId}::uuid, (l.ord - 1)::smallint, l.code,
             l.community, l.label_text, l.language, l.project_id, ${actor}::uuid
      FROM unnest(${labels.map((l) => l.code)}::text[],
                  ${labels.map((l) => l.community)}::text[],
                  ${labels.map((l) => l.text)}::text[],
                  ${labels.map((l) => l.language)}::text[],
                  ${labels.map((l) => l.projectId)}::text[])
             WITH ORDINALITY AS l(code, community, label_text, language, project_id, ord)`);
  }
  await tx.execute(sql`
    INSERT INTO public.record_label_events (organization_id, id, record_id, labels, actor_id)
    VALUES (${organizationId}::uuid, ${randomUUID()}::uuid, ${recordId}::uuid,
            ${JSON.stringify(
              labels.map((l) => ({
                code: l.code,
                community: l.community,
                text: l.text,
                language: l.language,
                projectId: l.projectId,
              })),
            )}::jsonb, ${actor}::uuid)`);
  return true;
}

function storedLabel(value: unknown): StoredCulturalLabel | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
  const v = value as Record<string, unknown>;
  const text = (x: unknown): string => (typeof x === "string" ? x : "");
  const maybe = (x: unknown): string | null => (typeof x === "string" ? x : null);
  if (typeof v.code !== "string") return undefined;
  return Object.freeze({
    code: v.code,
    community: text(v.community),
    text: text(v.text),
    language: maybe(v.language),
    projectId: maybe(v.projectId),
  });
}

/** The changes of a record's Labels, newest first, with the list each made. */
export async function readRecordLabelHistory(
  db: Queryable,
  organizationId: OrganizationId,
  recordId: RecordId,
  limit = MAX_LABEL_HISTORY,
): Promise<readonly StoredLabelChange[]> {
  ids(organizationId, recordId);
  const most = Math.max(1, Math.min(MAX_LABEL_HISTORY, Math.trunc(limit)));
  const rows = await db.rows<{ id: string; at: string; actor: string; labels: unknown }>(sql`
    SELECT id::text AS id, to_char(occurred_at AT TIME ZONE 'UTC', ${ISO}) AS at,
           actor_id::text AS actor, labels
    FROM public.record_label_events
    WHERE organization_id = ${organizationId}::uuid AND record_id = ${recordId}::uuid
    ORDER BY occurred_at DESC, id DESC
    LIMIT ${most}`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        at: r.at,
        actor: r.actor,
        labels: Object.freeze(
          (Array.isArray(r.labels) ? r.labels : [])
            .map(storedLabel)
            .filter((l): l is StoredCulturalLabel => l !== undefined),
        ),
      }),
    ),
  );
}
