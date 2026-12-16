/**
 * Nomenclature 4.0's terms in the database (S-558a, D-588, migration 0587, built as 0585):
 * loaded whole from the organization's downloaded file, and searched for the
 * object name picker with each term's category, class and sub-class. Loaded
 * with `import("@oculus/db/on-demand")` when used, never at start-up.
 */
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** A term the picker offers, with where it sits. */
export interface NomenclatureMatch {
  readonly id: number;
  readonly uri: string;
  readonly label: string;
  readonly level: string;
  readonly category: string | null;
  readonly className: string | null;
  readonly subClass: string | null;
}

/** What is loaded: the last load, or nothing yet. */
export interface NomenclatureStatus {
  readonly termCount: number;
  readonly loadedAt: string | null;
  readonly source: string | null;
}

/** The most matches one search returns. */
export const MAX_NOMENCLATURE_MATCHES = 50;

const URI_BASE = "https://nomenclature.info/nom/";

/**
 * Replaces every term with `terms` (already read by core's
 * `readNomenclatureFile`), in one transaction the caller opened, and logs
 * the load. Run as the database owner (the writer role may only read).
 */
export async function replaceNomenclature(
  db: Queryable,
  terms: readonly {
    readonly id: number;
    readonly label: string;
    readonly parent: number | null;
    readonly level: string;
  }[],
  source: string,
): Promise<number> {
  await db.execute(sql`SET CONSTRAINTS ALL DEFERRED`);
  await db.execute(sql`DELETE FROM public.nomenclature_terms`);
  const CHUNK = 2000;
  for (let i = 0; i < terms.length; i += CHUNK) {
    const part = terms.slice(i, i + CHUNK);
    await db.execute(sql`
      INSERT INTO public.nomenclature_terms (id, label, parent_id, level)
      SELECT id, label, parent_id, level
      FROM unnest(${part.map((t) => t.id)}::integer[], ${part.map((t) => t.label)}::text[],
                  ${part.map((t) => t.parent)}::integer[], ${part.map((t) => t.level)}::text[])
        AS t(id, label, parent_id, level)`);
  }
  await db.execute(sql`
    INSERT INTO public.nomenclature_loads (source, term_count)
    VALUES (${source.slice(0, 200) || "file"}, ${terms.length})`);
  return terms.length;
}

/** How many terms are loaded, and from which file when. */
export async function nomenclatureStatus(db: Queryable): Promise<NomenclatureStatus> {
  const [row] = await db.rows<{ n: number; loaded_at: string | null; source: string | null }>(sql`
    SELECT (SELECT count(*)::integer FROM public.nomenclature_terms) AS n,
           to_char(l.loaded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS loaded_at,
           l.source
    FROM (SELECT 1) AS one
    LEFT JOIN LATERAL (SELECT loaded_at, source FROM public.nomenclature_loads
                       ORDER BY loaded_at DESC LIMIT 1) AS l ON true`);
  return Object.freeze({
    termCount: row?.n ?? 0,
    loadedAt: row?.loaded_at ?? null,
    source: row?.source ?? null,
  });
}

/**
 * The terms whose label holds every word of `query` (any case, in any
 * order: "water jar" finds "Jar, Water"), primary and lower terms first,
 * then those whose label starts with the query, then shorter labels; each
 * with its category, class and sub-class. Empty for a query with no words.
 */
export async function searchNomenclature(
  db: Queryable,
  query: string,
  limit = 25,
): Promise<readonly NomenclatureMatch[]> {
  const words = query
    .toLowerCase()
    .split(/[\s,;]+/)
    .filter((w) => w !== "")
    .slice(0, 8)
    .map((w) => `%${w.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
  if (words.length === 0) return [];
  const n = Math.min(Math.max(Math.trunc(limit), 1), MAX_NOMENCLATURE_MATCHES);
  const first = query
    .trim()
    .toLowerCase()
    .replace(/[\\%_]/g, (c) => `\\${c}`);
  const rows = await db.rows<{
    id: number;
    label: string;
    level: string;
    category: string | null;
    class_name: string | null;
    sub_class: string | null;
  }>(sql`
    WITH RECURSIVE found AS (
      SELECT t.id, t.label, t.level FROM public.nomenclature_terms t
      WHERE lower(t.label) LIKE ALL (${words}::text[])
      ORDER BY (t.level IN ('category', 'class', 'sub-class')),
               (lower(t.label) LIKE ${`${first}%`}) DESC, length(t.label), t.label, t.id
      LIMIT ${n}
    ),
    up AS (
      SELECT f.id AS term, p.id, p.label, p.level, p.parent_id, 0 AS depth
      FROM found f JOIN public.nomenclature_terms p ON p.id = f.id
      UNION ALL
      SELECT u.term, p.id, p.label, p.level, p.parent_id, u.depth + 1
      FROM up u JOIN public.nomenclature_terms p ON p.id = u.parent_id
      WHERE u.depth < 8
    )
    SELECT f.id, f.label, f.level,
           (SELECT label FROM up WHERE up.term = f.id AND up.level = 'category' LIMIT 1) AS category,
           (SELECT label FROM up WHERE up.term = f.id AND up.level = 'class' LIMIT 1) AS class_name,
           (SELECT label FROM up WHERE up.term = f.id AND up.level = 'sub-class' LIMIT 1) AS sub_class
    FROM found f
    ORDER BY (f.level IN ('category', 'class', 'sub-class')),
             (lower(f.label) LIKE ${`${first}%`}) DESC, length(f.label), f.label, f.id`);
  return rows.map((r) =>
    Object.freeze({
      id: r.id,
      uri: `${URI_BASE}${String(r.id)}`,
      label: r.label,
      level: r.level,
      category: r.category,
      className: r.class_name,
      subClass: r.sub_class,
    }),
  );
}
