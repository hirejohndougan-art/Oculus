/**
 * A published agent for its public EAC-CPF file (T-136c2, D-328), read as
 * its public page reads it: through the public reader, in one Repeatable
 * Read, read-only snapshot, nothing staff-only.
 *
 * - The agent must be public on the site (`public_records_naming`, which
 *   also gives its kind and agent type); anything else is `undefined`, as
 *   an unknown record is.
 * - Its values: only fields its template marks public **and** its Dublin
 *   Core mapping maps (what its public output holds, D-096, as the public
 *   finding aid takes them), its own values only.
 * - Related people, families and organizations: the public view holds no
 *   record links (D-045), so they are the links the public output itself
 *   gives (its JSON-LD's `@id`, `baseUrl` + ID, only for records public
 *   and safe to link), read back from the term a public relationship field is
 *   mapped to, and named only when each is a public agent here (read
 *   through the public reader), at most `MAX_PUBLIC_EAC_RELATIONS`. Two
 *   relationship fields mapped to one term can't be told apart, so neither
 *   is given (`partial`), never a wrong kind of relationship.
 */
import {
  EAC_RELATION_FIELDS,
  isOrganizationId,
  isRecordId,
  isSiteId,
  type AgentType,
  type FieldTemplate,
  type OrganizationId,
  type RecordId,
  type SiteId,
} from "@oculus/core";
import type { Database } from "./client.js";
import { sql } from "./sql.js";
import {
  MAX_PUBLIC_READ_TIME_LIMIT_MS,
  PUBLIC_READ_TIME_LIMIT_MS,
  publicRecordIn,
} from "./workflow.js";

/** The most related agents one public file names (each is one public read). */
export const MAX_PUBLIC_EAC_RELATIONS = 50;

export interface PublicAgent {
  readonly id: RecordId;
  readonly title: string;
  readonly agentType: AgentType;
  readonly template: FieldTemplate;
  /** Public, mapped fields only. */
  readonly fields: Readonly<Record<string, unknown>>;
  /** Titles of the related agents public on the site, by record ID. */
  readonly related: ReadonlyMap<string, string>;
  /** True when more related agents were linked than were read. */
  readonly partial: boolean;
}

/** The field keys a (validated) Dublin Core mapping maps. */
function mappedFields(mapping: unknown): ReadonlySet<string> {
  const keys = new Set<string>();
  const entries = (mapping as { entries?: unknown } | null | undefined)?.entries;
  if (!Array.isArray(entries)) return keys;
  for (const e of entries as unknown[]) {
    const key = (e as { field?: unknown } | null)?.field;
    if (typeof key === "string") keys.add(key);
  }
  return keys;
}

/** The Dublin Core term each mapped field goes to. */
function termsOf(mapping: unknown): ReadonlyMap<string, string> {
  const terms = new Map<string, string>();
  const entries = (mapping as { entries?: unknown } | null | undefined)?.entries;
  if (!Array.isArray(entries)) return terms;
  for (const e of entries as unknown[]) {
    const field = (e as { field?: unknown } | null)?.field;
    const term = (e as { term?: unknown } | null)?.term;
    if (typeof field === "string" && typeof term === "string") terms.set(field, term);
  }
  return terms;
}

/** The agent public on `siteId`, as its public EAC-CPF file may give it, or `undefined`. */
export async function readPublicAgent(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  recordId: RecordId,
  options: { readonly baseUrl: string; readonly timeLimitMs?: number },
): Promise<PublicAgent | undefined> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(recordId)) {
    return undefined;
  }
  const timeLimitMs = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS
  ) {
    throw new RangeError("Not a time limit.");
  }
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    // Its kind and agent type, only while it is public here (0153). The page
    // of linking records is asked for empty: only the first part is used.
    const [naming] = await tx.rows<{ naming: Record<string, unknown> | null }>(sql`
      SELECT public.public_records_naming(${organizationId}::uuid, ${siteId}::uuid,
        ${recordId}::uuid, 0, 0) AS naming`);
    const kind = naming?.naming?.kind;
    const agentType = naming?.naming?.agentType;
    if (
      kind !== "agent" ||
      (agentType !== "person" && agentType !== "organization" && agentType !== "family")
    ) {
      return undefined;
    }
    const read = await publicRecordIn(
      tx,
      organizationId,
      siteId,
      recordId,
      options.baseUrl,
      undefined,
    );
    if (!read.ok || read.value.view.kind !== "agent") return undefined;
    const { view, template, mapping } = read.value;
    const defs = new Map(template.fields.map((d) => [d.key, d]));
    const mapped = mappedFields(mapping);
    const fields: Record<string, unknown> = {};
    for (const entry of view.entries) {
      if (!entry.own) continue;
      const def = defs.get(entry.key);
      if (def?.visibility !== "public" || !mapped.has(entry.key)) continue;
      fields[entry.key] = entry.value;
    }
    const terms = termsOf(mapping);
    const byTerm = new Map<string, string[]>();
    for (const field of EAC_RELATION_FIELDS) {
      const term = terms.get(field);
      if (term === undefined || defs.get(field)?.visibility !== "public") continue;
      byTerm.set(term, [...(byTerm.get(term) ?? []), field]);
    }
    // The links public output gives (JSON-LD's `{"@id"}` of each linked record).
    const jsonLd = read.value.output.jsonLd as Readonly<Record<string, unknown>>;
    const linksOf = (term: string): string[] => {
      const v = jsonLd[`dcterms:${term}`];
      return (Array.isArray(v) ? (v as unknown[]) : [v])
        .map((x) => (x as { "@id"?: unknown } | null | undefined)?.["@id"])
        .filter((u): u is string => typeof u === "string");
    };
    const linked: { id: string; field: string }[] = [];
    let partial = false;
    for (const [term, relationFields] of byTerm) {
      const ids = linksOf(term)
        .filter((u) => u.startsWith(options.baseUrl))
        .map((u) => u.slice(options.baseUrl.length))
        .filter((id) => isRecordId(id) && id !== recordId);
      if (ids.length === 0) continue;
      const only = relationFields.length === 1 ? relationFields[0] : undefined;
      if (only === undefined) {
        partial = true;
        continue;
      }
      for (const id of ids) linked.push({ id, field: only });
    }
    const related = new Map<string, string>();
    const relations: Record<string, { recordId: string }[]> = {};
    for (const { id, field } of linked.slice(0, MAX_PUBLIC_EAC_RELATIONS)) {
      const other = await publicRecordIn(
        tx,
        organizationId,
        siteId,
        id as RecordId,
        options.baseUrl,
        undefined,
      );
      if (!other.ok || other.value.view.kind !== "agent") continue;
      related.set(id, other.value.view.title);
      relations[field] = [...(relations[field] ?? []), { recordId: id }];
    }
    if (linked.length > MAX_PUBLIC_EAC_RELATIONS) partial = true;
    // The relationships as agentToEacCpf reads them (links to records it names).
    Object.assign(fields, relations);
    return Object.freeze({
      id: recordId,
      title: view.title,
      agentType,
      template,
      fields: Object.freeze(fields),
      related,
      partial,
    });
  });
}
