/**
 * Reading finding aids for EAD exports (T-059b, D-120).
 *
 * - `readPublicFindingAid`: a public host's "Download EAD". The units below
 *   the top unit that are public on the site (reached only through such
 *   units) are listed on the server's **staff** connection, never the
 *   public reader's, as OAI-PMH's lists are (D-095, D-105: a listing
 *   function for the public reader would hand it the IDs of published units
 *   that public output holds back, and `public_record_snapshot` returns
 *   their staff values to anyone who has an ID; review of T-059b, 2026-11-30).
 *   Nothing listed leaves the server as it is: each unit is then read
 *   through the public reader exactly as `readPublicRecord` reads one record
 *   (`publicRecordIn`, all in one Repeatable Read snapshot), and only the
 *   values its public view holds **and its template's Dublin Core mapping
 *   maps** are used (D-096: the mapping decides which public values go out),
 *   links by their address only, as public output gives them. A unit that
 *   read refuses (held back by a deed or an access restriction, no Dublin
 *   Core mapping, anything else) is left out with everything below it. The
 *   top unit refused, or the tree too big, answers like an unknown record.
 * - `findingAidUnitIds`: the staff side's list of archival units below a
 *   unit on the same site (the service reads and checks each one).
 */
import {
  EAC_RELATION_FIELDS,
  findingAidFromUnits,
  isOrganizationId,
  isRecordId,
  isSiteId,
  type EadExport,
  type EadSettings,
  type EadExportField,
  type EadExportUnit,
  type Issue,
  type JsonValue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type Validated,
  ARCHIVAL_LEVELS,
  type ArchivalLevel,
  type AgentType,
  type FieldTemplate,
} from "@oculus/core";
import type { Database, Queryable } from "./client.js";
import { readEadSettings } from "./ead-settings.js";
import { sql } from "./sql.js";
import {
  MAX_PUBLIC_READ_TIME_LIMIT_MS,
  PUBLIC_READ_TIME_LIMIT_MS,
  publicRecordIn,
  type PublicRecordRead,
} from "./workflow.js";

/** The most units a public finding aid holds (the listing stops counting past it). */
export const MAX_PUBLIC_FINDING_AID_UNITS = 1_000;

/** The most units a staff finding aid holds. */
export const MAX_STAFF_FINDING_AID_UNITS = 2_000;

const NOT_AVAILABLE: readonly Issue[] = Object.freeze([
  Object.freeze({ path: [], code: "not_available", message: "No such public finding aid." }),
]);

export interface PublicFindingAidOptions {
  /**
   * The server's staff connection: only the list of candidate units' IDs is
   * read through it (`listPublicFindingAidUnits`), never a record's value;
   * and the organization's EAD settings (S-071b), which every export carries.
   */
  readonly staffDb: Database;
  /** The public URL records are published under, as `readPublicRecord` takes it. */
  readonly baseUrl: string;
  /** Each statement's time limit (S-037); `PUBLIC_READ_TIME_LIMIT_MS` by default. */
  readonly timeLimitMs?: number;
  /** The whole read's time limit, in milliseconds (`PUBLIC_FINDING_AID_DEADLINE_MS` by default). */
  readonly deadlineMs?: number;
  /** The clock (tests). */
  readonly clock?: () => number;
  /** The top unit alone, for a collection-level MARC record (T-135a). */
  readonly topOnly?: boolean;
}

/** How long one public finding aid may take to read, in all (T-059b review). */
export const PUBLIC_FINDING_AID_DEADLINE_MS = 20_000;

interface UnitRow {
  readonly id: string;
  readonly parentId: string | null;
  readonly level: string;
}

function isLevel(level: unknown): level is ArchivalLevel {
  return (ARCHIVAL_LEVELS as readonly unknown[]).includes(level);
}

/** A public finding aid with the organization's EAD settings for its header (`withEadSettings`). */
export interface PublicFindingAid extends EadExport {
  readonly settings: EadSettings;
}

/**
 * The public finding aid of `rootId` on a site, as `findingAidFromUnits`
 * makes it for the public: only what that site shows. Refused
 * (`not_available`) for anything a public visitor shouldn't tell apart from
 * an unknown record, and `too_many_units` past
 * `MAX_PUBLIC_FINDING_AID_UNITS`.
 */
export async function readPublicFindingAid(
  db: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  rootId: RecordId,
  options: PublicFindingAidOptions,
): Promise<Validated<PublicFindingAid>> {
  if (!isOrganizationId(organizationId) || !isSiteId(siteId) || !isRecordId(rootId)) {
    return { ok: false, issues: NOT_AVAILABLE };
  }
  const timeLimitMs = options.timeLimitMs ?? PUBLIC_READ_TIME_LIMIT_MS;
  if (
    typeof options.baseUrl !== "string" ||
    !Number.isInteger(timeLimitMs) ||
    timeLimitMs < 1 ||
    timeLimitMs > MAX_PUBLIC_READ_TIME_LIMIT_MS
  ) {
    return {
      ok: false,
      issues: [{ path: [], code: "invalid_options", message: "Give { baseUrl, timeLimitMs? }." }],
    };
  }
  const listed = await listPublicFindingAidUnits(
    options.staffDb,
    organizationId,
    siteId,
    rootId,
    timeLimitMs,
    options.topOnly === true ? 0 : 64,
  );
  if (listed === null) return { ok: false, issues: NOT_AVAILABLE };
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    if (listed.tooMany === true) {
      return {
        ok: false,
        issues: [
          {
            path: [],
            code: "too_many_units",
            message: `A public finding aid holds at most ${String(MAX_PUBLIC_FINDING_AID_UNITS)} units.`,
          },
        ],
      };
    }
    const listedRows = Array.isArray(listed.units) ? listed.units : [];
    const rows = options.topOnly === true ? listedRows.filter((r) => r.id === rootId) : listedRows;
    const units: EadExportUnit[] = [];
    const clock = options.clock ?? Date.now;
    const until = clock() + (options.deadlineMs ?? PUBLIC_FINDING_AID_DEADLINE_MS);
    // Units read and kept: nothing below a unit left out is read at all.
    const kept = new Set<string>();
    // Place titles each kept unit's public output gives (inherited ones too).
    const placeTitles = new Map<string, ReadonlySet<string>>();
    for (const row of rows) {
      const left = until - clock();
      if (left <= 0) {
        return {
          ok: false,
          issues: [
            { path: [], code: "timeout", message: "The finding aid took too long to read." },
          ],
        };
      }
      if (!isRecordId(row.id) || !isLevel(row.level)) continue;
      const parentId = row.id === rootId ? undefined : row.parentId;
      if (parentId !== undefined && (parentId === null || !kept.has(parentId))) continue;
      // Every statement from here on stops by the deadline, too.
      const limit = Math.max(1, Math.min(timeLimitMs, Math.ceil(left)));
      await tx.execute(
        sql`SELECT pg_catalog.set_config('statement_timeout', ${String(limit)}, true)`,
      );
      // Exactly the read a public record page makes, in this snapshot.
      const read = await publicRecordIn(
        tx,
        organizationId,
        siteId,
        row.id,
        options.baseUrl,
        undefined,
      );
      if (!read.ok) {
        if (row.id === rootId) return { ok: false, issues: NOT_AVAILABLE };
        continue;
      }
      const { view, template, mapping } = read.value;
      const defs = new Map(template.fields.map((d) => [d.key, d]));
      const mapped = mappedFields(mapping);
      const fields: EadExportField[] = [];
      for (const entry of view.entries) {
        // Own values only, but the top unit's inherited ones too: the tree
        // carries what the units below inherit, and nothing carries the top's.
        if (!entry.own && row.id !== rootId) continue;
        const def = defs.get(entry.key);
        if (def?.visibility !== "public" || !mapped.has(entry.key)) continue;
        fields.push({
          key: entry.key,
          label: def.label,
          kind: def.kind,
          value: def.kind === "link" ? linksByAddress(entry.value) : entry.value,
          staffOnly: false,
          ...(def.options === undefined ? {} : { options: def.options }),
          ...(def.subfields === undefined ? {} : { subfields: def.subfields }),
        });
      }
      // S-375: a public link to a place published on this site, as `geogname`.
      const linked = publishedPlaceTitles(read.value, options.baseUrl);
      placeTitles.set(row.id, new Set(linked));
      const inheritedTitles = parentId === undefined ? undefined : placeTitles.get(parentId);
      const ownLinked =
        row.id === rootId ? linked : linked.filter((t) => inheritedTitles?.has(t) !== true);
      const linkField = placeLinkField(template.fields, mapped, mapping);
      if (linkField !== undefined && ownLinked.length > 0) {
        fields.push({
          key: linkField.key,
          label: linkField.label,
          kind: "record_link",
          value: ownLinked.map((label) => ({ label })),
          staffOnly: false,
          publishedPlaceLink: true,
        });
      }
      kept.add(row.id);
      units.push({
        id: row.id,
        ...(parentId === undefined ? {} : { parentId: parentId as RecordId }),
        level: row.level,
        title: view.title,
        fields,
      });
    }
    const made = findingAidFromUnits(rootId, units, { audience: "public", fileId: rootId });
    return made.ok
      ? { ok: true, value: { ...made.value, settings: listed.settings ?? {} } }
      : { ok: false, issues: NOT_AVAILABLE };
  });
}

/**
 * The titles of the places a unit's public output links to as Dublin Core
 * `spatial` (S-375): the public output writes such a link only for a record
 * published on this site, vouched for by the record link checker, so a draft,
 * staff-only or other site's place is never among them.
 */
function publishedPlaceTitles(read: PublicRecordRead, baseUrl: string): readonly string[] {
  const spatial: unknown = read.output.jsonLd["dcterms:spatial"];
  const items: readonly unknown[] = Array.isArray(spatial) ? spatial : [spatial];
  const titles: string[] = [];
  for (const item of items) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) continue;
    const id: unknown = (item as Record<string, unknown>)["@id"];
    const label: unknown = (item as Record<string, unknown>)["rdfs:label"];
    if (typeof id !== "string" || !id.startsWith(baseUrl) || typeof label !== "string") continue;
    if (!titles.includes(label)) titles.push(label);
  }
  return titles;
}

/**
 * The public, mapped `record_link` field limited to places that the links
 * come from (the first, for the heading's key and label), or undefined when
 * the template has none: a link to a place is written only from a field made
 * for places and mapped to `spatial`.
 */
function placeLinkField(
  fields: FieldTemplate["fields"],
  mapped: ReadonlySet<string>,
  mapping: unknown,
): { readonly key: string; readonly label: string } | undefined {
  const entries = (mapping as { entries?: unknown } | null | undefined)?.entries;
  if (!Array.isArray(entries)) return undefined;
  const toSpatial = new Set<string>();
  for (const e of entries as unknown[]) {
    const entry = e as { field?: unknown; term?: unknown } | null;
    if (entry?.term === "spatial" && typeof entry.field === "string") toSpatial.add(entry.field);
  }
  return fields.find(
    (f) =>
      f.kind === "record_link" &&
      f.visibility === "public" &&
      mapped.has(f.key) &&
      toSpatial.has(f.key) &&
      f.recordKinds?.length === 1 &&
      f.recordKinds[0] === "place",
  );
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

/** Link values with their address only: public output never gives a link's label. */
function linksByAddress(value: JsonValue): JsonValue {
  const one = (v: JsonValue): JsonValue =>
    v !== null && typeof v === "object" && !Array.isArray(v) && "url" in v
      ? { url: v.url ?? null }
      : v;
  return Array.isArray(value) ? value.map(one) : one(value);
}

/**
 * The archival units public on `siteId` below `rootId` (the top unit first),
 * reached only through such units, on the **staff** connection (see the
 * header): null when the top unit isn't one, `{ tooMany: true }` past
 * `MAX_PUBLIC_FINDING_AID_UNITS`; `maxDepth` 0 lists the top unit alone. Their IDs never leave the server unread:
 * `readPublicFindingAid` reads each through the public reader.
 */
async function listPublicFindingAidUnits(
  staffDb: Database,
  organizationId: OrganizationId,
  siteId: SiteId,
  rootId: RecordId,
  timeLimitMs: number,
  /** How deep below the top unit to walk: 0 for the top unit alone (T-135a's MARC record). */
  maxDepth: number,
): Promise<{ tooMany?: boolean; units?: UnitRow[]; settings?: EadSettings } | null> {
  return staffDb.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
    await tx.execute(
      sql`SELECT pg_catalog.set_config('statement_timeout', ${String(timeLimitMs)}, true)`,
    );
    const rows = await tx.rows<{ id: string; parent_id: string | null; level: string }>(sql`
      -- Units, and the items (objects) filed in them as item-level
      -- components (S-373d, D-373); an object holds nothing.
      WITH RECURSIVE tree(id, parent_id, level, depth) AS (
        SELECT r.id, NULL::uuid, r.level, 0
        FROM public.records r
        WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${rootId}::uuid
          AND r.kind = 'archival_unit' AND r.site_id = ${siteId}::uuid
          AND public.record_public_on_site(r, ${siteId}::uuid)
        UNION ALL
        SELECT c.id, c.parent_id, coalesce(c.level, 'item'), tree.depth + 1
        FROM tree
        JOIN public.records c
          ON c.organization_id = ${organizationId}::uuid AND c.parent_id = tree.id
        WHERE c.kind IN ('archival_unit', 'object') AND c.site_id = ${siteId}::uuid
          AND public.record_public_on_site(c, ${siteId}::uuid)
          AND tree.depth < ${maxDepth}::int
      )
      -- At most one unit more than the limit is walked at all.
      , limited AS (SELECT * FROM tree LIMIT ${MAX_PUBLIC_FINDING_AID_UNITS + 1})
      SELECT id::text, parent_id::text, level FROM limited ORDER BY depth, id`);
    if (rows.length === 0) return null;
    if (rows.length > MAX_PUBLIC_FINDING_AID_UNITS) return { tooMany: true };
    // The organization's EAD settings (S-071b): the header's codes and name,
    // which every export carries; read here because the public reader has
    // no privilege on the organization's row.
    const stored = await readEadSettings(tx, organizationId);
    return {
      units: rows.map((r) => ({ id: r.id, parentId: r.parent_id, level: r.level })),
      settings: stored?.settings ?? {},
    };
  });
}

/** An archival unit (or an item filed in one, D-373) below a finding aid's top unit, for the staff export. */
export interface FindingAidUnitRow {
  readonly id: RecordId;
  readonly parentId?: RecordId;
  readonly depth: number;
}

/**
 * The archival units below `rootId` (the top unit first) on the top unit's
 * own site, through units of that site only, at most `limit` + 1 rows so the
 * caller can tell "too many". Nothing is checked for the person here: the
 * service checks each unit. Run inside the caller's transaction.
 */
export async function findingAidUnitIds(
  tx: Queryable,
  organizationId: OrganizationId,
  rootId: RecordId,
  limit: number = MAX_STAFF_FINDING_AID_UNITS,
): Promise<readonly FindingAidUnitRow[]> {
  if (!isOrganizationId(organizationId) || !isRecordId(rootId)) return [];
  const max = Math.max(1, Math.min(MAX_STAFF_FINDING_AID_UNITS, Math.floor(limit))) + 1;
  const rows = await tx.rows<{ id: string; parent_id: string | null; depth: number }>(sql`
    WITH RECURSIVE tree(id, parent_id, site_id, depth) AS (
      SELECT r.id, NULL::uuid, r.site_id, 0 FROM public.records r
      WHERE r.organization_id = ${organizationId}::uuid AND r.id = ${rootId}::uuid
        AND r.kind = 'archival_unit'
      UNION ALL
      SELECT c.id, c.parent_id, c.site_id, tree.depth + 1
      FROM tree JOIN public.records c
        ON c.organization_id = ${organizationId}::uuid AND c.parent_id = tree.id
      WHERE c.kind IN ('archival_unit', 'object') AND c.site_id IS NOT DISTINCT FROM tree.site_id
        AND tree.depth < 64
    )
    SELECT id::text, parent_id::text, depth FROM tree ORDER BY depth, id LIMIT ${max}`);
  return rows
    .filter((r) => isRecordId(r.id) && (r.parent_id === null || isRecordId(r.parent_id)))
    .map((r) => ({
      id: r.id as RecordId,
      ...(r.parent_id === null ? {} : { parentId: r.parent_id as RecordId }),
      depth: r.depth,
    }));
}

// ---------------------------------------------------------------------------
// Public EAC-CPF agents (kept in this module so one-request start-up loads no
// more modules, budgets).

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
/** The most related agents one public file names (each is one public read). */
export const MAX_PUBLIC_EAC_RELATIONS = 20;
/** How long one public EAC-CPF read may take in all. */
export const PUBLIC_AGENT_DEADLINE_MS = 10_000;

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
    const read = await publicRecordIn(
      tx,
      organizationId,
      siteId,
      recordId,
      options.baseUrl,
      undefined,
    );
    const agentType = read.ok ? read.value.agentType : undefined;
    if (!read.ok || read.value.view.kind !== "agent" || agentType === undefined) return undefined;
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
    // Every public field mapped to each term: a term a relationship field
    // shares with any other field can't say which link is which (the review).
    const fieldsOnTerm = new Map<string, string[]>();
    for (const [field, term] of terms) {
      if (defs.get(field)?.visibility !== "public") continue;
      fieldsOnTerm.set(term, [...(fieldsOnTerm.get(term) ?? []), field]);
    }
    const byTerm = new Map<string, string[]>();
    for (const field of EAC_RELATION_FIELDS) {
      const term = terms.get(field);
      if (term === undefined || defs.get(field)?.visibility !== "public") continue;
      byTerm.set(term, fieldsOnTerm.get(term) ?? [field]);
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
      const only =
        relationFields.length === 1 &&
        (EAC_RELATION_FIELDS as readonly string[]).includes(relationFields[0] ?? "")
          ? relationFields[0]
          : undefined;
      if (only === undefined) {
        partial = true;
        continue;
      }
      for (const id of new Set(ids)) linked.push({ id, field: only });
    }
    const related = new Map<string, string>();
    const relations: Record<string, { recordId: string }[]> = {};
    // One deadline for the whole read, as the public finding aid's (each
    // statement's limit lowered to the time left).
    const until = Date.now() + PUBLIC_AGENT_DEADLINE_MS;
    for (const { id, field } of linked.slice(0, MAX_PUBLIC_EAC_RELATIONS)) {
      const left = until - Date.now();
      if (left <= 0) {
        partial = true;
        break;
      }
      await tx.execute(
        sql`SELECT pg_catalog.set_config('statement_timeout', ${String(Math.max(1, Math.min(timeLimitMs, Math.ceil(left))))}, true)`,
      );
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
