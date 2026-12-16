/**
 * Nomenclature 4.0 for Museum Cataloging as a hierarchy (S-558a, D-588):
 * category, class, sub-class, then primary, secondary and tertiary terms.
 * Nomenclature is released by AASLH and CHIN under CC BY 4.0, so Oculus may
 * load and show it with its attribution (`NOMENCLATURE_ATTRIBUTION`).
 *
 * The terms come from a file the organization downloads and loads once
 * (`npm run nomenclature:load`), read here: a CSV (or tab- or
 * semicolon-separated) table with the columns `id` (the term's Nomenclature
 * number, as in `https://nomenclature.info/nom/<id>`), `label` (its
 * English preferred term), `parent` (the number of the term above it; empty
 * for a category) and `level` (`category`, `class`, `sub-class`, `primary`,
 * `secondary` or `tertiary`). Every term's parent must be in the file, at a
 * level above it (a class under a category, a sub-class under a class, a
 * primary term under a class or sub-class, a secondary term under a primary
 * one, a tertiary under a secondary). Its own entry point
 * (`@oculus/core/nomenclature`), so start-up never loads it.
 */
import { issue, type Issue, type Validated } from "./issues.js";
import { parseCsv } from "./spreadsheet-import.js";

export const NOMENCLATURE_LEVELS = [
  "category",
  "class",
  "sub-class",
  "primary",
  "secondary",
  "tertiary",
] as const;
export type NomenclatureLevel = (typeof NOMENCLATURE_LEVELS)[number];

/** Nomenclature's own address for a term (T-009a's canonical form). */
export const NOMENCLATURE_URI_BASE = "https://nomenclature.info/nom/";

/** The attribution CC BY 4.0 asks for, shown beside the picker. */
export const NOMENCLATURE_ATTRIBUTION =
  "Nomenclature for Museum Cataloging, AASLH and the Canadian Heritage Information Network (CHIN), CC BY 4.0, nomenclature.info";

/** The most terms a file may hold (Nomenclature 4.0 has about 15,000). */
export const MAX_NOMENCLATURE_TERMS = 50_000;

export interface NomenclatureTerm {
  readonly id: number;
  readonly label: string;
  readonly parent: number | null;
  readonly level: NomenclatureLevel;
}

/** The levels a term of each level may sit under. */
const PARENT_LEVELS: Readonly<Record<NomenclatureLevel, readonly NomenclatureLevel[]>> = {
  category: [],
  class: ["category"],
  "sub-class": ["class"],
  primary: ["class", "sub-class"],
  secondary: ["primary"],
  tertiary: ["secondary"],
};

const NUMBER = /^[1-9][0-9]{0,8}$/;
/** The most problems one read reports. */
const MAX_PROBLEMS = 50;

/**
 * Reads a Nomenclature file (module header): every term, in file order, or
 * the first problems found (row numbers as in the sheet, 1 the header).
 */
export function readNomenclatureFile(text: unknown): Validated<readonly NomenclatureTerm[]> {
  const table = parseCsv(text, {
    maxChars: 8_000_000,
    maxRows: MAX_NOMENCLATURE_TERMS,
    maxColumns: 20,
    maxCellChars: 500,
  });
  if (!table.ok) return table;
  const header = table.value.header.map((h) => h.toLowerCase());
  const col = (name: string): number => header.indexOf(name);
  const missing = ["id", "label", "parent", "level"].filter((name) => col(name) < 0);
  if (missing.length > 0) {
    return {
      ok: false,
      issues: [
        issue(
          ["header"],
          "missing_columns",
          `The file needs the columns id, label, parent and level; missing: ${missing.join(", ")}.`,
        ),
      ],
    };
  }
  const problems: Issue[] = [];
  const add = (row: number, code: string, message: string): void => {
    if (problems.length < MAX_PROBLEMS) problems.push(issue([row], code, message));
  };
  const terms: NomenclatureTerm[] = [];
  const rowOf = new Map<number, number>();
  table.value.rows.forEach((cells, i) => {
    const row = table.value.rowNumbers[i] ?? i + 2;
    const id = (cells[col("id")] ?? "").trim();
    const label = (cells[col("label")] ?? "").trim().replace(/\s+/g, " ");
    const parent = (cells[col("parent")] ?? "").trim();
    const level = (cells[col("level")] ?? "").trim().toLowerCase().replace(/[ _]/g, "-");
    if (!NUMBER.test(id)) {
      add(row, "invalid_id", "The id is the term's Nomenclature number, such as 1090.");
      return;
    }
    if (label === "" || label.length > 500) {
      add(row, "invalid_label", "The label is the term, up to 500 characters.");
      return;
    }
    if (parent !== "" && !NUMBER.test(parent)) {
      add(row, "invalid_parent", "The parent is the number of the term above, or empty.");
      return;
    }
    if (!(NOMENCLATURE_LEVELS as readonly string[]).includes(level)) {
      add(
        row,
        "invalid_level",
        "The level is category, class, sub-class, primary, secondary or tertiary.",
      );
      return;
    }
    const n = Number(id);
    if (rowOf.has(n)) {
      add(row, "repeated_id", `Term ${id} is in the file twice.`);
      return;
    }
    rowOf.set(n, row);
    terms.push({
      id: n,
      label,
      parent: parent === "" ? null : Number(parent),
      level: level as NomenclatureLevel,
    });
  });
  const byId = new Map(terms.map((t) => [t.id, t]));
  for (const t of terms) {
    const row = rowOf.get(t.id) ?? 0;
    const allowed = PARENT_LEVELS[t.level];
    if (t.parent === null) {
      if (allowed.length > 0) add(row, "parent_required", `A ${t.level} term sits under another.`);
      continue;
    }
    const above = byId.get(t.parent);
    if (above === undefined) {
      add(
        row,
        "unknown_parent",
        `Term ${String(t.parent)}, named as the parent, isn't in the file.`,
      );
    } else if (!allowed.includes(above.level)) {
      add(row, "wrong_parent_level", `A ${t.level} term can't sit under a ${above.level}.`);
    }
  }
  if (terms.length === 0 && problems.length === 0) {
    add(1, "no_terms", "The file holds no terms.");
  }
  if (problems.length > 0) return { ok: false, issues: problems };
  return { ok: true, value: Object.freeze(terms) };
}
