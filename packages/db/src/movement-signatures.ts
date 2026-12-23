/**
 * Entry terms and the signatures on intakes and exits in storage (S-631,
 * D-712; migration 0722). Nothing here decides who may do what: the service
 * does. Every read names one organization. Loaded through
 * `@oculus/db/on-demand`, never at start-up.
 *
 * STAFF ONLY: donor data; nothing here may reach a public reply.
 */
import { isOrganizationId, isRecordId, isUserId, type OrganizationId } from "@oculus/core";
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

const ISO = 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"';
/** The most signatures read of one intake or exit, the newest first. */
export const MAX_MOVEMENT_SIGNATURES = 100;

/** A site's entry terms now, or undefined when it has none. */
export async function readEntryTerms(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
): Promise<{ readonly text: string; readonly version: number } | undefined> {
  if (!isOrganizationId(organizationId) || !isRecordId(siteId)) return undefined;
  const [row] = await db.rows<{ text: string; version: number }>(sql`
    SELECT text, version FROM public.entry_terms
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
    ORDER BY version DESC LIMIT 1`);
  return row === undefined ? undefined : Object.freeze({ ...row });
}

/** Saves the next version of a site's entry terms; false when someone saved that version first. */
export async function insertEntryTerms(
  db: Queryable,
  organizationId: OrganizationId,
  siteId: string,
  version: number,
  text: string,
  actor: string,
): Promise<boolean> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const rows = await db.rows(sql`
    INSERT INTO public.entry_terms (organization_id, site_id, version, text, saved_by)
    VALUES (${organizationId}::uuid, ${siteId}::uuid, ${version}::integer, ${text}, ${actor}::uuid)
    ON CONFLICT DO NOTHING RETURNING version`);
  return rows.length === 1;
}

export interface StoredMovementSignature {
  readonly id: string;
  readonly version: number;
  readonly signerName: string;
  /** Drawn or typed, as core checked it. */
  readonly signature: unknown;
  readonly terms: string;
  readonly digest: string;
  /** The name of who took it. */
  readonly takenBy: string;
  readonly signedAt: string;
}

/** The signatures on one intake or exit, the newest first. */
export async function readMovementSignatures(
  db: Queryable,
  organizationId: OrganizationId,
  kind: "intake" | "exit",
  movementId: string,
): Promise<readonly StoredMovementSignature[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(movementId)) return Object.freeze([]);
  const rows = await db.rows<{
    id: string;
    version: number;
    signer_name: string;
    signature: unknown;
    terms: string;
    digest: string;
    taken_by: string;
    signed_at: string;
  }>(sql`
    SELECT s.id::text AS id, s.version, s.signer_name, s.signature, s.terms, s.digest,
      u.display_name AS taken_by,
      to_char(s.recorded_at AT TIME ZONE 'UTC', ${ISO}) AS signed_at
    FROM public.movement_signatures s JOIN public.users u ON u.id = s.taken_by
    WHERE s.organization_id = ${organizationId}::uuid
      AND ${kind === "intake" ? sql`s.intake_id` : sql`s.exit_id`} = ${movementId}::uuid
    ORDER BY s.recorded_at DESC, s.id LIMIT ${MAX_MOVEMENT_SIGNATURES}::integer`);
  return Object.freeze(
    rows.map((r) =>
      Object.freeze({
        id: r.id,
        version: r.version,
        signerName: r.signer_name,
        signature: r.signature,
        terms: r.terms,
        digest: r.digest,
        takenBy: r.taken_by,
        signedAt: r.signed_at,
      }),
    ),
  );
}

/** Keeps a signature on an intake or exit. */
export async function insertMovementSignature(
  db: Queryable,
  organizationId: OrganizationId,
  signed: {
    readonly id: string;
    readonly kind: "intake" | "exit";
    readonly movementId: string;
    readonly version: number;
    readonly signerName: string;
    readonly signature: unknown;
    readonly terms: string;
    readonly digest: string;
  },
  actor: string,
): Promise<void> {
  if (!isUserId(actor)) throw new TypeError("not an ID");
  const { kind, movementId } = signed;
  await db.execute(sql`
    INSERT INTO public.movement_signatures (organization_id, id, intake_id, exit_id, version,
      signer_name, signature, terms, digest, taken_by)
    VALUES (${organizationId}::uuid, ${signed.id}::uuid,
      ${kind === "intake" ? movementId : null}::uuid, ${kind === "exit" ? movementId : null}::uuid,
      ${signed.version}::integer, ${signed.signerName}, ${JSON.stringify(signed.signature)}::jsonb,
      ${signed.terms}, ${signed.digest}, ${actor}::uuid)`);
}

/** The intakes still here and the exits still away that are due back on or before `dueBy`, by day. */
export async function listReturnsDue(
  db: Queryable,
  organizationId: OrganizationId,
  dueBy: string,
): Promise<
  readonly { readonly kind: "intake" | "exit"; readonly id: string; readonly definition: unknown }[]
> {
  if (!isOrganizationId(organizationId)) return Object.freeze([]);
  const rows = await db.rows<{ kind: "intake" | "exit"; id: string; definition: unknown }>(sql`
    SELECT * FROM (
      SELECT 'intake' AS kind, id::text AS id, definition FROM public.intakes
      WHERE organization_id = ${organizationId}::uuid AND definition ->> 'status' = 'open'
        AND definition ->> 'returnBy' <= ${dueBy}
      UNION ALL
      SELECT 'exit', id::text, definition FROM public.exits
      WHERE organization_id = ${organizationId}::uuid AND definition ->> 'status' = 'done'
        AND definition ->> 'returnBy' <= ${dueBy}) m
    ORDER BY m.definition ->> 'returnBy', m.id LIMIT 1000`);
  return Object.freeze(rows.map((r) => Object.freeze(r)));
}
