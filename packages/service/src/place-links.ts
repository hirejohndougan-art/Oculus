/**
 * Which places each record links to, set beside the places its own words
 * name (T-210d), so a person can review the links before a staff-only place
 * field is made public. Loaded with `import()` when asked for, so start-up
 * doesn't carry it. Reads only; everything here is for staff.
 *
 * A place is named when its name (its title without the part in brackets, or
 * one of its other names) stands as whole words in the record's title or
 * public fields, whatever the capitals and accents. Where one name holds
 * another ("Dickinson State Bank" in "First Dickinson State Bank"), only the
 * longer counts there. It is a help for a reader, not a decision: two
 * churches of one name are both offered.
 */
import {
  PLACE_CERTAINTY_KEY,
  isRecordId,
  type FieldTemplate,
  type JsonValue,
  type OrganizationId,
  type SiteId,
} from "@oculus/core";
import { readTemplate, sql, type Queryable } from "@oculus/db";

/** Records looked at in one call. */
export const PLACE_LINK_PAGE = 100;

/**
 * - `unlinked`: its words name a place it isn't linked to;
 * - `unsure`: it links to a building or spot its words don't name;
 * - `ready`: every building or spot it links to is named in its words;
 * - `broad`: it links only to towns, streets or areas;
 * - `none`: no place linked, none named.
 */
export type PlaceLinkGroup = "unlinked" | "unsure" | "ready" | "broad" | "none";

export interface LinkedPlace {
  readonly recordId: string;
  readonly title: string;
  /** The record's own words name it. */
  readonly named: boolean;
  /** A town, street or area: other places are in it, or it is marked so. */
  readonly area: boolean;
}

export interface PlaceLinkRow {
  readonly recordId: string;
  readonly title: string;
  readonly version: number;
  readonly state: string;
  readonly group: PlaceLinkGroup;
  readonly linked: readonly LinkedPlace[];
  readonly missing: readonly { readonly recordId: string; readonly title: string }[];
}

export interface PlaceLinkPage {
  readonly records: readonly PlaceLinkRow[];
  /** Pass as `after` for the next records; left out on the last page. */
  readonly next?: string;
}

/** A place as the matching needs it. */
export interface NamedPlace {
  readonly id: string;
  readonly title: string;
  readonly names: readonly string[];
  readonly area: boolean;
}

/** Words as they are compared: no accents, capitals or marks, one space between. */
export function comparable(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/['’‘`]/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const MIN_NAME = 5;

/** The names a place goes by: its title and other names, without a last part in brackets. */
export function placeNames(title: string, others: readonly string[]): string[] {
  const names = [title, ...others]
    .map((n) => comparable(n.replace(/\s*\([^()]*\)\s*$/u, "")))
    .filter((n) => n.length >= MIN_NAME);
  return [...new Set(names)];
}

/** The IDs of the places `text` names; a name inside a longer one named there doesn't count. */
export function placesNamed(text: string, places: readonly NamedPlace[]): Set<string> {
  const words = ` ${comparable(text)} `;
  const spans: { from: number; to: number; id: string }[] = [];
  for (const place of places) {
    for (const name of place.names) {
      const wanted = ` ${name} `;
      for (let at = words.indexOf(wanted); at !== -1; at = words.indexOf(wanted, at + 1)) {
        spans.push({ from: at, to: at + wanted.length, id: place.id });
      }
    }
  }
  return new Set(
    spans
      .filter(
        (s) =>
          !spans.some((o) => o.from <= s.from && o.to >= s.to && o.to - o.from > s.to - s.from),
      )
      .map((s) => s.id),
  );
}

/** Every piece of text in a value, links' labels left out. */
function wordsOf(value: JsonValue | undefined): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap((v) => wordsOf(v as JsonValue));
  return [];
}

function linksOf(value: JsonValue | undefined): string[] {
  if (Array.isArray(value)) return value.flatMap((v) => linksOf(v as JsonValue));
  if (typeof value !== "object" || value === null) return [];
  const id = (value as Readonly<Record<string, unknown>>).recordId;
  return typeof id === "string" && isRecordId(id) ? [id] : [];
}

/** One record's links and names, set side by side. */
export function placeLinkGroup(
  linked: readonly LinkedPlace[],
  missing: readonly unknown[],
): PlaceLinkGroup {
  if (missing.length > 0) return "unlinked";
  const spots = linked.filter((p) => !p.area);
  if (spots.some((p) => !p.named)) return "unsure";
  if (spots.length > 0) return "ready";
  return linked.length > 0 ? "broad" : "none";
}

/** A site's items and units, a page at a time in ID order. The caller has checked access. */
export async function readPlaceLinks(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  after: string | undefined,
): Promise<PlaceLinkPage> {
  const placeRows = await tx.rows<{
    id: string;
    title: string;
    fields: Record<string, JsonValue>;
  }>(sql`
    SELECT id::text AS id, title, fields FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND kind = 'place'
    ORDER BY id LIMIT 10000`);
  const larger = new Set(
    placeRows.flatMap((p) =>
      Object.values(p.fields)
        .flatMap(linksOf)
        .filter((id) => id !== p.id),
    ),
  );
  const places: NamedPlace[] = placeRows.map((p) => ({
    id: p.id,
    title: p.title,
    names: placeNames(p.title, [
      ...wordsOf(p.fields.variant_names),
      ...wordsOf(p.fields.alternate_names),
    ]),
    area: larger.has(p.id) || p.fields[PLACE_CERTAINTY_KEY] === "area",
  }));
  const byId = new Map(places.map((p) => [p.id, p]));
  const rows = await tx.rows<{
    id: string;
    title: string;
    template_key: string;
    version: number;
    state: string;
    fields: Record<string, JsonValue>;
  }>(sql`
    SELECT id::text AS id, title, template_key, version, workflow_state AS state, fields
    FROM public.records
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND kind IN ('object', 'archival_unit')
      AND id > ${after ?? "00000000-0000-0000-0000-000000000000"}::uuid
    ORDER BY id LIMIT ${PLACE_LINK_PAGE + 1}::integer`);
  const templates = new Map<string, FieldTemplate | undefined>();
  const records: PlaceLinkRow[] = [];
  for (const row of rows.slice(0, PLACE_LINK_PAGE)) {
    if (!templates.has(row.template_key)) {
      const stored = await readTemplate(tx, organizationId, row.template_key);
      templates.set(row.template_key, stored?.ok === true ? stored.value.template : undefined);
    }
    const fields = templates.get(row.template_key)?.fields ?? [];
    const words = fields
      .filter((f) => f.visibility === "public")
      .flatMap((f) => wordsOf(row.fields[f.key]));
    const named = new Set<string>();
    // Field by field, so no name is found across two of them.
    for (const text of [row.title, ...words]) {
      for (const id of placesNamed(text, places)) named.add(id);
    }
    const ids = new Set(
      fields.filter((f) => f.kind === "record_link").flatMap((f) => linksOf(row.fields[f.key])),
    );
    const linked = [...ids].flatMap((id): LinkedPlace[] => {
      const place = byId.get(id);
      return place === undefined
        ? []
        : [{ recordId: id, title: place.title, named: named.has(id), area: place.area }];
    });
    const missing = places
      .filter((p) => !p.area && named.has(p.id) && !ids.has(p.id))
      .map((p) => ({ recordId: p.id, title: p.title }));
    records.push({
      recordId: row.id,
      title: row.title,
      version: row.version,
      state: row.state,
      group: placeLinkGroup(linked, missing),
      linked,
      missing,
    });
  }
  const last = records.at(-1)?.recordId;
  return {
    records,
    ...(rows.length > PLACE_LINK_PAGE && last !== undefined ? { next: last } : {}),
  };
}
