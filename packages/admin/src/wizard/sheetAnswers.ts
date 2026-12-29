/**
 * "Import a spreadsheet", the guided import's answers (T-186): what each
 * step asks, how the answers are kept with the unfinished wizard, and how a
 * check's problems read. The file itself is never kept: only its name, so a
 * wizard picked up later asks for it again and keeps the rest.
 *
 * Pure: no React and no requests here.
 */
import { t } from "../i18n";
import type { FieldTemplate } from "../records/model";
import { fitColumns } from "../sheets/SavedColumns";
import {
  BOX_TARGETS,
  FILES_TARGET,
  NUMBER_TARGET,
  SHEET_LEVELS,
  kindsOf,
  mapsAny,
  type Mapping,
  type Mode,
  type NameChoices,
  type SheetProblem,
} from "../sheets/sheetApi";
import type { WizardStep } from "./model";

/** One column as `POST /api/spreadsheet-imports/columns` gives it. */
export interface SheetColumn {
  readonly heading: string;
  readonly samples: readonly string[];
  readonly target?: string;
  readonly guess?: string;
}

/** One name as `POST /api/spreadsheet-imports/names` gives it. */
export interface NameUse {
  readonly field: string;
  readonly name: string;
  readonly rows: readonly number[];
  readonly count: number;
  readonly state: "matched" | "several" | "new" | "none";
  readonly value?: Readonly<Record<string, unknown>>;
}

export interface SheetAnswers {
  readonly mode: Mode | "";
  readonly templateKey: string;
  readonly kind: string;
  readonly level: string;
  readonly file?: File;
  /** The file's name, kept so the person knows which to choose again. */
  readonly fileName: string;
  /**
   * What each column fills. `source` says which file, template and kind of
   * import they were settled for; other than that, they are fitted again.
   */
  readonly columns: Mapping;
  readonly source: string;
  readonly placeId: string;
  readonly movedOn: string;
  readonly choices: NameChoices;
  /** What the person said of one check, and which: another check asks again. */
  readonly agreed: {
    readonly check: string;
    readonly skipRefused: boolean;
    readonly again: boolean;
    readonly leftOut: readonly number[];
  };
}

const NOTHING_AGREED = Object.freeze({ check: "", skipRefused: false, again: false, leftOut: [] });

export const EMPTY_SHEET: SheetAnswers = Object.freeze({
  mode: "",
  templateKey: "",
  kind: "",
  level: "",
  fileName: "",
  columns: {},
  source: "",
  placeId: "",
  movedOn: "",
  choices: {},
  agreed: NOTHING_AGREED,
});

const fileIds = new WeakMap<File, number>();
let lastFile = 0;
/** A number for a chosen file, the same for as long as it is held: two files may share a name. */
export function fileId(file: File): number {
  const known = fileIds.get(file);
  if (known !== undefined) return known;
  lastFile += 1;
  fileIds.set(file, lastFile);
  return lastFile;
}

/** The template and kind of import the columns are for, whatever the file. */
const shapeOf = (a: SheetAnswers): string => `${a.mode}|${a.templateKey}`;
/** What the columns must have been settled for to be used; "" without a file. */
export const sourceOf = (a: SheetAnswers): string =>
  a.file === undefined ? "" : `${shapeOf(a)}|${String(fileId(a.file))}`;

/**
 * The columns settled for the file just read: the person's own from before
 * when they fit it (the same spreadsheet corrected, or chosen again), else
 * the ones the headings say.
 */
export function settleColumns(
  a: SheetAnswers,
  read: readonly SheetColumn[],
  targets: ReadonlySet<string>,
): SheetAnswers {
  const suggested = Object.fromEntries(
    read.flatMap((c) => (c.target === undefined ? [] : [[c.heading, c.target] as const])),
  );
  const own = a.source.startsWith(`${shapeOf(a)}|`)
    ? fitColumns(
        a.columns,
        read.map((c) => c.heading),
        targets,
      ).mapping
    : {};
  const columns = Object.keys(own).length > 0 ? own : suggested;
  return { ...a, columns, source: sourceOf(a) };
}

/** The columns with `heading` filling `target` ("" to skip it); another column that filled it no longer does. */
export function mapColumn(columns: Mapping, heading: string, target: string): Mapping {
  const rest = Object.entries(columns).filter(([h, to]) => h !== heading && to !== target);
  return Object.fromEntries(target === "" ? rest : [...rest, [heading, target]]);
}

/** The column every import needs: a title for new records, the ID number for changes. */
export const neededTarget = (mode: Mode | ""): string =>
  mode === "update" ? NUMBER_TARGET : "title";

const MATCHED_KINDS: ReadonlySet<string> = new Set(["controlled_term", "place", "record_link"]);

/** The choice for a name, or undefined when the person made none. */
export function choiceOf(
  choices: NameChoices,
  field: string,
  name: string,
): Readonly<Record<string, string>> | null | undefined {
  return choices[field]?.find(([n]) => n === name)?.[1];
}

/** The choices with one made, or taken back (`undefined`). */
export function choose(
  choices: NameChoices,
  field: string,
  name: string,
  value: Readonly<Record<string, string>> | null | undefined,
): NameChoices {
  const rest = (choices[field] ?? []).filter(([n]) => n !== name);
  return { ...choices, [field]: value === undefined ? rest : [...rest, [name, value] as const] };
}

/** Labels close to a name: the same words in another order, a word more or less, or a slip of the pen. */
export function closeLabels(name: string, labels: readonly string[], most = 3): readonly string[] {
  const words = (text: string) =>
    text
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w !== "");
  const own = words(name);
  if (own.length === 0) return [];
  return labels
    .map((label) => {
      const theirs = words(label);
      const both = own.filter((w) => theirs.includes(w)).length;
      const share = both / Math.max(own.length, theirs.length, 1);
      const typed = slips(own.join(" "), theirs.join(" "));
      return { label, score: typed <= 2 && own.join("").length > 4 ? 1 - typed / 10 : share };
    })
    .filter((l) => l.score >= 0.5)
    .sort((x, y) => y.score - x.score)
    .slice(0, most)
    .map((l) => l.label);
}

/** How many letters differ between two short texts (Levenshtein), 3 for "more than two". */
function slips(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2 || a.length > 100) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(
        Math.min(
          (row[j] ?? 0) + 1,
          (next[j - 1] ?? 0) + 1,
          (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
        ),
      );
    }
    row = next;
  }
  return Math.min(row[b.length] ?? 3, 3);
}

function step(key: string, required = true): WizardStep {
  return Object.freeze({
    key,
    question: t(`admin.sheet_wizard.step.${key}`),
    why: t(`admin.sheet_wizard.why.${key}`),
    required,
    allowNotSure: false,
  });
}

/** The questions for the answers so far: only the ones this import needs. */
export function sheetSteps(
  a: SheetAnswers,
  templates: readonly { readonly key: string; readonly template: FieldTemplate }[],
): readonly WizardStep[] {
  const template = templates.find((x) => x.key === a.templateKey)?.template;
  const kinds = kindsOf(template);
  const filled = new Set(Object.values(a.columns));
  const names = (template?.fields ?? []).some(
    (f) => filled.has(f.key) && MATCHED_KINDS.has(f.kind),
  );
  return [
    step("mode"),
    ...(templates.length > 1 ? [step("template")] : []),
    ...(kinds.length > 1 ? [step("kind")] : []),
    ...(a.kind === "archival_unit" && a.mode !== "update" ? [step("level")] : []),
    step("file"),
    step("columns"),
    ...(mapsAny(a.columns, BOX_TARGETS) ? [step("boxes")] : []),
    ...(names ? [step("names", false)] : []),
    ...(a.mode === "update" ? [step("changes")] : [step("preview", false), step("check")]),
  ];
}

/** The answers with a template chosen, and its kind of record when it has only one. */
export function withTemplate(
  a: SheetAnswers,
  key: string,
  template: FieldTemplate | undefined,
): SheetAnswers {
  const kinds = kindsOf(template);
  const kind = kinds.length === 1 ? (kinds[0] ?? "") : kinds.includes(a.kind) ? a.kind : "";
  return { ...a, templateKey: key, kind, ...(key === a.templateKey ? {} : { choices: {} }) };
}

const isText = (value: unknown): value is string => typeof value === "string";
const textMap = (value: unknown): value is Record<string, string> =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every(isText);

/** Longer than this as JSON, the answers for names aren't kept with the unfinished wizard. */
const MOST_CHOICES = 120_000;

/** The answers as the unfinished wizard keeps them: never the file, nor what was said of a check. */
export function encodeSheet(a: SheetAnswers): Readonly<Record<string, unknown>> {
  return {
    mode: a.mode,
    templateKey: a.templateKey,
    kind: a.kind,
    level: a.level,
    fileName: a.fileName,
    columns: a.columns,
    shape: a.source === "" ? "" : shapeOf(a),
    placeId: a.placeId,
    movedOn: a.movedOn,
    choices: JSON.stringify(a.choices).length > MOST_CHOICES ? {} : a.choices,
  };
}

/** Stored answers read back, or undefined when they aren't this wizard's. */
export function decodeSheet(stored: unknown): SheetAnswers | undefined {
  if (typeof stored !== "object" || stored === null) return undefined;
  const s = stored as Readonly<Record<string, unknown>>;
  const { mode, columns, choices } = s;
  const texts = ["templateKey", "kind", "level", "fileName", "shape", "placeId", "movedOn"];
  if (texts.some((key) => !isText(s[key]))) return undefined;
  if ((mode !== "" && mode !== "create" && mode !== "update") || !textMap(columns))
    return undefined;
  if (typeof choices !== "object" || choices === null || Array.isArray(choices)) return undefined;
  const fits = Object.values(choices as Record<string, unknown>).every(
    (list) =>
      Array.isArray(list) &&
      (list as unknown[]).every(
        (c) =>
          Array.isArray(c) && c.length === 2 && isText(c[0]) && (c[1] === null || textMap(c[1])),
      ),
  );
  const level = s.level as string;
  if (!fits || (level !== "" && !(SHEET_LEVELS as readonly string[]).includes(level))) {
    return undefined;
  }
  return {
    ...EMPTY_SHEET,
    mode,
    templateKey: s.templateKey as string,
    kind: s.kind as string,
    level,
    fileName: s.fileName as string,
    columns,
    // Settled for a file that isn't here any more: fitted to the one chosen next.
    source: s.shape === "" ? "" : `${s.shape as string}|`,
    placeId: s.placeId as string,
    movedOn: s.movedOn as string,
    choices: choices as NameChoices,
  };
}

/** One problem shared by some rows, and what to do about it. */
export interface ProblemGroup {
  readonly message: string;
  readonly column?: string;
  readonly rows: readonly number[];
  /** What to change in the spreadsheet, when that can put it right. */
  readonly fix?: string;
}

/** What to do about a problem, from what it is about. */
export function fixFor(
  problem: SheetProblem,
  template: FieldTemplate | undefined,
): string | undefined {
  const { about, column } = problem;
  const target = about.split(":")[0];
  if (about === "title") return t("admin.sheet_wizard.fix.title");
  if (about === NUMBER_TARGET) return t("admin.sheet_wizard.fix.number");
  if (about === FILES_TARGET) return t("admin.sheet_wizard.fix.files");
  if (target === "position") return t("admin.sheet_wizard.fix.position");
  if (target === "container") return t("admin.sheet_wizard.fix.box");
  const field = template?.fields.find((f) => f.key === about);
  if (field === undefined) return undefined;
  if (column === undefined) return t("admin.sheet_wizard.fix.no_column", { label: field.label });
  switch (field.kind) {
    case "list":
      return t("admin.sheet_wizard.fix.list", {
        choices: (field.options ?? []).map((o) => o.label).join(", "),
      });
    case "date":
      return t("admin.sheet_wizard.fix.date");
    case "controlled_term":
    case "place":
    case "record_link":
      return t("admin.sheet_wizard.fix.name");
    default:
      return t("admin.sheet_wizard.fix.cell");
  }
}

/** The refused rows' problems, the same one said once with all its rows, the most common first. */
export function groupProblems(
  rows: readonly {
    readonly row: number;
    readonly status: string;
    readonly problems: readonly string[];
    readonly details?: readonly SheetProblem[];
  }[],
  template: FieldTemplate | undefined,
): readonly ProblemGroup[] {
  const groups = new Map<string, { problem: SheetProblem; rows: number[] }>();
  for (const row of rows) {
    if (row.status !== "refused") continue;
    // A problem the server gave no column for is about the record.
    // Two columns may have the same words said of them: each is told (S-1848).
    const details = row.details ?? [];
    const told = new Set(details.map((d) => d.message));
    const all = [
      ...row.problems.filter((m) => !told.has(m)).map((m) => ({ message: m, about: "record" })),
      ...details,
    ];
    for (const problem of all) {
      const key = JSON.stringify([problem.message, problem.about]);
      const group = groups.get(key);
      if (group === undefined) groups.set(key, { problem, rows: [row.row] });
      else if (group.rows.at(-1) !== row.row) group.rows.push(row.row);
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.rows.length - a.rows.length)
    .map(({ problem, rows: at }) => {
      const fix = fixFor(problem, template);
      return {
        message: problem.message,
        rows: at,
        ...(problem.column === undefined ? {} : { column: problem.column }),
        ...(fix === undefined ? {} : { fix }),
      };
    });
}

/** "Row 3", "Rows 3, 5 and 9", "Rows 3, 5, 9 and 20 more". */
export function rowsText(rows: readonly number[], count = rows.length): string {
  const first = rows.slice(0, 5);
  if (count === 1) return t("sheet.row", { row: first[0] ?? 0 });
  return count > first.length
    ? t("admin.sheet_wizard.rows_more", { rows: first.join(", "), more: count - first.length })
    : t("admin.sheet_wizard.rows", { rows: first.join(", ") });
}
