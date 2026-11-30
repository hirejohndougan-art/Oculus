/**
 * What this release's migrations make in `public` (S-055), so setup can tell
 * a migrated, still empty Oculus database from one someone else has added to.
 *
 * S-031 already refuses a database with things the migrations never make
 * (other schemas, extensions, operators …), but a table, function or trigger
 * of someone else's in `public` (a trigger on `users` that copies each new
 * password hash, say) still let setup write the first system manager into
 * it. `madeByMigrations` reads the applied migration files and lists the
 * tables, views, sequences, types, functions and triggers they create;
 * `foreignPublicObjects` then names everything in `public` that isn't on that
 * list, or that the migrations would never leave as it is:
 *
 * - a table, view, sequence (other than one a column owns) or type whose
 *   name no applied migration creates; any foreign table;
 * - a function or procedure whose name no applied migration creates, whose
 *   language isn't plpgsql or sql, or whose body, `SECURITY DEFINER` flag or
 *   `SET` options aren't what the last applied migration that makes a
 *   function of that name gives it (so a replaced body counts, and so does
 *   an earlier migration's body a later one replaced); any aggregate or
 *   window function;
 * - a trigger no applied migration creates on that table with that function
 *   (a `DROP TRIGGER` in a later file takes it off the list), or one whose
 *   timing, events, row or statement level, `UPDATE OF` column count,
 *   arguments or `WHEN` condition differ from the migration's, or
 *   that is disabled or set to fire only for replication;
 * - any rule (other than a view's own) and any row security policy: the
 *   migrations make neither.
 *
 * It reads names from the SQL text, so it is deliberately simple: names are
 * matched as written (`public.name` or `name`, optionally double-quoted),
 * with comments, string constants and function bodies set aside first
 * (`scanSql`). It never runs anything the files say. It does not follow
 * `ALTER … RENAME` or `ALTER FUNCTION`: a migration that uses one needs this
 * reader taught first (the "every prefix" test in first-setup.test.ts fails
 * until then).
 *
 * Not compared (S-080): constraints, column defaults and generated columns,
 * added columns, indexes, owners and grants, row security switched on with
 * no policy, a view's text, and rows already in
 * tables other than `users` and `organizations`.
 */
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** A function as an applied migration last left it. */
export interface MadeFunction {
  /** Its body as PostgreSQL stores it (`prosrc`); undefined if none could be read. */
  body: string | undefined;
  /** `SECURITY DEFINER`. */
  definer: boolean;
  /** Its `SET name = value` options, normalized (`normalConfig`) and sorted. */
  config: string[];
}

/** A trigger as an applied migration last made it. */
export interface MadeTrigger {
  /** Its function's name. */
  fn: string;
  /** `pg_trigger.tgtype`: row 1, before 2, insert 4, delete 8, update 16, truncate 32, instead 64. */
  type: number;
  /** Its `WHEN` condition, made comparable (`normalWhen`); empty if it has none. */
  when: string;
  /** How many columns `UPDATE OF` names. */
  columns: number;
  /** The arguments handed to its function. */
  args: string[];
}

/** What the applied migrations leave in `public`, by kind. */
export interface MigrationObjects {
  tables: Set<string>;
  views: Set<string>;
  sequences: Set<string>;
  types: Set<string>;
  /** Function name → how the last applied migration that makes it leaves it. */
  functions: Map<string, MadeFunction>;
  /** `table/trigger` → the trigger. */
  triggers: Map<string, MadeTrigger>;
}

const NAME = String.raw`(?:public\.)?(?:"([a-z_][a-z0-9_$]*)"|([a-z_][a-z0-9_$]*))`;

function pattern(body: string): RegExp {
  return new RegExp(body.replaceAll("NAME", NAME), "gi");
}

const KINDS = ["tables", "views", "sequences", "types"] as const;

const CREATE = {
  tables: pattern(String.raw`\bCREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?NAME`),
  views: pattern(
    String.raw`\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?NAME`,
  ),
  sequences: pattern(String.raw`\bCREATE\s+SEQUENCE\s+(?:IF\s+NOT\s+EXISTS\s+)?NAME`),
  types: pattern(String.raw`\bCREATE\s+(?:TYPE|DOMAIN)\s+NAME`),
} as const;

const DROP = {
  tables: pattern(String.raw`\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?NAME`),
  views: pattern(String.raw`\bDROP\s+(?:MATERIALIZED\s+)?VIEW\s+(?:IF\s+EXISTS\s+)?NAME`),
  sequences: pattern(String.raw`\bDROP\s+SEQUENCE\s+(?:IF\s+EXISTS\s+)?NAME`),
  types: pattern(String.raw`\bDROP\s+(?:TYPE|DOMAIN)\s+(?:IF\s+EXISTS\s+)?NAME`),
} as const;

const TRIGGER = pattern(
  String.raw`\b(?:(CREATE)\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+NAME[^;]*?\bON\s+NAME[^;]*?\bEXECUTE\s+(?:FUNCTION|PROCEDURE)\s+NAME|(DROP)\s+TRIGGER\s+(?:IF\s+EXISTS\s+)?NAME\s+ON\s+NAME)`,
);

const FUNCTION = pattern(
  String.raw`\b(?:(CREATE)\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\s+NAME|(DROP)\s+(?:FUNCTION|PROCEDURE)\s+(?:IF\s+EXISTS\s+)?NAME)`,
);

/** A string constant in SQL text: where it is (quotes included) and what it holds. */
export interface SqlString {
  start: number;
  end: number;
  value: string;
}

/**
 * SQL text split into code and strings. `code` is the text, the same
 * length, with every comment and every string constant (single-quoted or
 * dollar-quoted, quotes included) turned to spaces, so a name or a `;` found
 * in it is never inside a comment, a string or a function body. `strings`
 * lists the constants in order. The body of a `DO` block is read as SQL of
 * its own (what it creates counts), and double-quoted names are kept.
 */
export function scanSql(text: string): { code: string; strings: SqlString[] } {
  const strings: SqlString[] = [];
  const code = scanInto(text, 0, strings);
  return { code, strings };
}

const DOLLAR_TAG = /\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/y;
const WORD_CHAR = /[A-Za-z0-9_$]/;

function scanInto(text: string, offset: number, strings: SqlString[]): string {
  let out = "";
  let i = 0;
  const blank = (to: number): void => {
    out += text.slice(i, to).replace(/[^\n]/g, " ");
    i = to;
  };
  while (i < text.length) {
    const c = text.charAt(i);
    const next = text.charAt(i + 1);
    if (c === "-" && next === "-") {
      const end = text.indexOf("\n", i);
      blank(end < 0 ? text.length : end);
    } else if (c === "/" && next === "*") {
      // Block comments nest.
      let depth = 1;
      let j = i + 2;
      while (j < text.length && depth > 0) {
        if (text.startsWith("/*", j)) {
          depth += 1;
          j += 2;
        } else if (text.startsWith("*/", j)) {
          depth -= 1;
          j += 2;
        } else j += 1;
      }
      blank(j);
    } else if (c === '"') {
      const end = text.indexOf('"', i + 1);
      const stop = end < 0 ? text.length : end + 1;
      out += text.slice(i, stop);
      i = stop;
    } else if (c === "'") {
      // An E'…' string also escapes with a backslash.
      const escapes = /^[eE]$/.test(text.charAt(i - 1)) && !WORD_CHAR.test(text.charAt(i - 2));
      let value = "";
      let j = i + 1;
      for (;;) {
        if (j >= text.length) break;
        const d = text.charAt(j);
        if (escapes && d === "\\") {
          value += text.slice(j, j + 2);
          j += 2;
        } else if (d === "'") {
          if (text.charAt(j + 1) !== "'") break;
          value += "'";
          j += 2;
        } else {
          value += d;
          j += 1;
        }
      }
      const stop = Math.min(j + 1, text.length);
      strings.push({ start: offset + i, end: offset + stop, value });
      blank(stop);
    } else if (c === "$" && !WORD_CHAR.test(text.charAt(i - 1))) {
      DOLLAR_TAG.lastIndex = i;
      const tag = DOLLAR_TAG.exec(text)?.[0];
      const close = tag === undefined ? -1 : text.indexOf(tag, i + tag.length);
      if (tag === undefined || close < 0) {
        out += c;
        i += 1;
        continue;
      }
      const start = i + tag.length;
      const stop = close + tag.length;
      if (/\bDO\s*$/i.test(out)) {
        blank(start);
        out += scanInto(text.slice(start, close), offset + start, strings);
        i = close;
        blank(stop);
      } else {
        strings.push({ start: offset + i, end: offset + stop, value: text.slice(start, close) });
        blank(stop);
      }
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

function nameOf(quoted: string | undefined, plain: string | undefined): string {
  return quoted ?? (plain ?? "").toLowerCase();
}

/** A `SET` option as written or as `proconfig` holds it, made comparable. */
export function normalConfig(setting: string): string {
  return setting
    .replace(/\s+TO\s+/i, "=")
    .replace(/[\s'"]/g, "")
    .toLowerCase();
}

const OPTION_END = String.raw`(?=\s+(?:AS|SET|SECURITY|LANGUAGE|RETURNS|STABLE|IMMUTABLE|VOLATILE|STRICT|CALLED|PARALLEL|COST|ROWS|LEAKPROOF|NOT|WINDOW|EXTERNAL|TRANSFORM|SUPPORT|BEGIN|RETURN)\b|\s*$)`;
const SET_OPTION = new RegExp(
  String.raw`\bSET\s+([a-z_][a-z0-9_.]*\s*(?:=|\s+TO\s)\s*[^;]*?)${OPTION_END}`,
  "gi",
);

/** The function whose CREATE statement is `code[from, to)`, read from the code and its strings. */
function functionAt(
  text: string,
  code: string,
  strings: readonly SqlString[],
  from: number,
  to: number,
): MadeFunction {
  const inside = strings.filter((s) => s.start >= from && s.start < to);
  // The body: the first string constant that follows `AS`.
  const body = inside.find((s) => /\bAS\s*$/i.test(code.slice(from, s.start)));
  // The options, with the other constants (a quoted `SET` value) put back.
  let options = code.slice(from, to);
  for (const s of inside) {
    if (s === body) continue;
    options =
      options.slice(0, s.start - from) + text.slice(s.start, s.end) + options.slice(s.end - from);
  }
  return {
    body: body?.value,
    definer: /\bSECURITY\s+DEFINER\b/i.test(options),
    config: [...options.matchAll(SET_OPTION)].map((m) => normalConfig(m[1] ?? "")).sort(),
  };
}

/**
 * A trigger's `WHEN` condition as written or as `pg_get_triggerdef` gives it,
 * made comparable: no spaces, brackets or one-word casts, lower case.
 * PostgreSQL writes a condition back its own way (more brackets, `::text` on
 * constants), so only plain comparisons read the same from both; the "every
 * prefix" test in first-setup.test.ts fails for a condition that doesn't.
 */
export function normalWhen(condition: string): string {
  return condition
    .replace(/::\s*"?[a-z_][a-z0-9_.]*"?(?:\[\])?/gi, "")
    .replace(/[\s()]/g, "")
    .toLowerCase();
}

/** The trigger whose CREATE statement is `code[from, to)`; `argsAt` is just past its function's name. */
function triggerAt(
  text: string,
  code: string,
  strings: readonly SqlString[],
  from: number,
  argsAt: number,
  to: number,
  fn: string,
): MadeTrigger {
  const statement = code.slice(from, to);
  const [events = ""] = statement.split(/\bON\b/i);
  const has = (word: RegExp): boolean => word.test(events);
  const type =
    (/\bFOR\s+(?:EACH\s+)?ROW\b/i.test(statement) ? 1 : 0) |
    (has(/\bBEFORE\b/i) ? 2 : 0) |
    (has(/\bINSERT\b/i) ? 4 : 0) |
    (has(/\bDELETE\b/i) ? 8 : 0) |
    (has(/\bUPDATE\b/i) ? 16 : 0) |
    (has(/\bTRUNCATE\b/i) ? 32 : 0) |
    (has(/\bINSTEAD\s+OF\b/i) ? 64 : 0);
  // `UPDATE OF a, b`: the ON that ends the events may come after the column list.
  const of = /\bUPDATE\s+OF\s+([^;]*?)\s+(?:OR|ON)\b/i.exec(statement);
  const args: string[] = [];
  const open = code.indexOf("(", argsAt);
  const close = code.indexOf(")", argsAt);
  if (open >= 0 && close > open && close < to && code.slice(argsAt, open).trim() === "") {
    let at = open + 1;
    const pieces: [number, number][] = [];
    for (let i = open + 1; i <= close; i += 1) {
      if (i === close || code.charAt(i) === ",") {
        pieces.push([at, i]);
        at = i + 1;
      }
    }
    for (const [start, end] of pieces) {
      const constant = strings.find((s) => s.start >= start && s.end <= end);
      const written = constant?.value ?? text.slice(start, end).trim();
      if (constant !== undefined || written !== "") args.push(written);
    }
  }
  return {
    fn,
    type,
    when: normalWhen(/\bWHEN\b([^]*)\bEXECUTE\b/i.exec(text.slice(from, argsAt))?.[1] ?? ""),
    columns: of === null ? 0 : (of[1] ?? "").split(",").length,
    args,
  };
}

/**
 * Reads what the given migration files (in order) leave in `public`: a
 * later `DROP` takes a name off the list, and a later `CREATE OR REPLACE`
 * replaces what an earlier file said about a function or trigger.
 */
export function madeByMigrations(texts: readonly string[]): MigrationObjects {
  const made: MigrationObjects = {
    tables: new Set(),
    views: new Set(),
    sequences: new Set(),
    types: new Set(),
    functions: new Map(),
    triggers: new Map(),
  };
  for (const text of texts) {
    const { code, strings } = scanSql(text);
    const endOf = (from: number): number => {
      const end = code.indexOf(";", from);
      return end < 0 ? code.length : end;
    };
    for (const kind of KINDS) {
      const steps: [number, boolean, string][] = [];
      for (const m of code.matchAll(CREATE[kind])) steps.push([m.index, true, nameOf(m[1], m[2])]);
      for (const m of code.matchAll(DROP[kind])) steps.push([m.index, false, nameOf(m[1], m[2])]);
      steps.sort((a, b) => a[0] - b[0]);
      for (const [, create, name] of steps) {
        if (create) made[kind].add(name);
        else made[kind].delete(name);
      }
    }
    for (const m of code.matchAll(FUNCTION)) {
      if (m[1] !== undefined) {
        made.functions.set(
          nameOf(m[2], m[3]),
          functionAt(text, code, strings, m.index, endOf(m.index)),
        );
      } else {
        made.functions.delete(nameOf(m[5], m[6]));
      }
    }
    for (const m of code.matchAll(TRIGGER)) {
      if (m[1] !== undefined) {
        const key = `${nameOf(m[4], m[5])}/${nameOf(m[2], m[3])}`;
        const fn = nameOf(m[6], m[7]);
        made.triggers.set(
          key,
          triggerAt(text, code, strings, m.index, m.index + m[0].length, endOf(m.index), fn),
        );
      } else {
        made.triggers.delete(`${nameOf(m[11], m[12])}/${nameOf(m[9], m[10])}`);
      }
    }
  }
  return made;
}

interface PublicObject {
  kind: string;
  name: string;
  /** For a relation: its relkind; for a function: its language; for a trigger: its table. */
  detail: string;
  /** For a function: prokind; for a trigger: its function's name (empty outside public). */
  extra: string;
  /** For a function: its body; for a trigger: tgenabled. */
  body: string;
  /**
   * For a function: `SECURITY DEFINER` (t/f), then each `SET` option on its
   * own line. For a trigger: tgtype, how many `UPDATE OF` columns and its
   * arguments in hex, each with `|` between; then, on a second line, its
   * definition if it has a `WHEN` condition.
   */
  sig: string;
}

/**
 * Everything in `public` the applied migrations (`made`) don't account for,
 * as short descriptions (`trigger users/copy_hashes`); empty when there is
 * nothing.
 */
export async function foreignPublicObjects(
  db: Queryable,
  made: MigrationObjects,
): Promise<string[]> {
  const rows = await db.rows<PublicObject>(sql`
    WITH pub AS (SELECT oid FROM pg_catalog.pg_namespace WHERE nspname = 'public')
    SELECT 'relation' AS kind, c.relname::text AS name, c.relkind::text AS detail,
           '' AS extra, '' AS body, '' AS sig
      FROM pg_catalog.pg_class c
     WHERE c.relnamespace = (SELECT oid FROM pub)
       AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S', 'c')
       AND NOT (c.relkind = 'S' AND EXISTS (
             SELECT 1 FROM pg_catalog.pg_depend d
              WHERE d.classid = 'pg_catalog.pg_class'::regclass AND d.objid = c.oid
                AND d.refclassid = 'pg_catalog.pg_class'::regclass
                AND d.deptype IN ('a', 'i')))
    UNION ALL
    SELECT 'type', t.typname::text, t.typtype::text, '', '', ''
      FROM pg_catalog.pg_type t
     WHERE t.typnamespace = (SELECT oid FROM pub) AND t.typtype IN ('d', 'e', 'r', 'm')
    UNION ALL
    SELECT 'function', p.proname::text, l.lanname::text, p.prokind::text, p.prosrc,
           CASE WHEN p.prosecdef THEN 't' ELSE 'f' END
             || coalesce(chr(10) || array_to_string(p.proconfig, chr(10)), '')
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_language l ON l.oid = p.prolang
     WHERE p.pronamespace = (SELECT oid FROM pub)
    UNION ALL
    SELECT 'trigger', tg.tgname::text, c.relname::text,
           CASE WHEN p.pronamespace = (SELECT oid FROM pub) THEN p.proname::text ELSE '' END,
           tg.tgenabled::text,
           tg.tgtype::text
             || '|' || coalesce(array_length(tg.tgattr::int2[], 1), 0)::text
             || '|' || encode(tg.tgargs, 'hex')
             || chr(10) || CASE WHEN tg.tgqual IS NULL THEN ''
                                ELSE pg_catalog.pg_get_triggerdef(tg.oid) END
      FROM pg_catalog.pg_trigger tg
      JOIN pg_catalog.pg_class c ON c.oid = tg.tgrelid
      JOIN pg_catalog.pg_proc p ON p.oid = tg.tgfoid
     WHERE c.relnamespace = (SELECT oid FROM pub) AND NOT tg.tgisinternal
    UNION ALL
    SELECT 'rule', r.rulename::text, c.relname::text, '', '', ''
      FROM pg_catalog.pg_rewrite r
      JOIN pg_catalog.pg_class c ON c.oid = r.ev_class
     WHERE c.relnamespace = (SELECT oid FROM pub) AND r.rulename <> '_RETURN'
    UNION ALL
    SELECT 'policy', pol.polname::text, c.relname::text, '', '', ''
      FROM pg_catalog.pg_policy pol
      JOIN pg_catalog.pg_class c ON c.oid = pol.polrelid
     WHERE c.relnamespace = (SELECT oid FROM pub)
    ORDER BY 1, 2, 3`);
  const found: string[] = [];
  for (const row of rows) {
    if (!accounted(row, made)) found.push(`${row.kind} ${describe(row)}`);
  }
  return found;
}

function describe(row: PublicObject): string {
  return row.kind === "trigger" || row.kind === "rule" || row.kind === "policy"
    ? `${row.detail}/${row.name}`
    : row.name;
}

function accounted(row: PublicObject, made: MigrationObjects): boolean {
  switch (row.kind) {
    case "relation":
      switch (row.detail) {
        case "r":
        case "p":
          return made.tables.has(row.name);
        case "v":
        case "m":
          return made.views.has(row.name);
        case "S":
          return made.sequences.has(row.name);
        case "c":
          return made.types.has(row.name);
        default:
          return false;
      }
    case "type":
      return made.types.has(row.name);
    case "function": {
      const fn = made.functions.get(row.name);
      const [definer = "", ...config] = row.sig.split("\n");
      return (
        fn !== undefined &&
        (row.extra === "f" || row.extra === "p") &&
        (row.detail === "plpgsql" || row.detail === "sql") &&
        row.body.trim() !== "" &&
        fn.body === row.body &&
        fn.definer === (definer === "t") &&
        fn.config.join("\n") === config.map(normalConfig).sort().join("\n")
      );
    }
    case "trigger": {
      const trigger = made.triggers.get(`${row.detail}/${row.name}`);
      return (
        trigger !== undefined &&
        (row.body === "O" || row.body === "A") &&
        row.extra !== "" &&
        made.functions.has(row.extra) &&
        trigger.fn === row.extra &&
        sameTrigger(row.sig, trigger)
      );
    }
    default:
      return false;
  }
}

/** Whether the catalog query's `sig` column for a trigger is the migration's trigger. */
function sameTrigger(sig: string, trigger: MadeTrigger): boolean {
  const at = sig.indexOf("\n");
  const def = sig.slice(at + 1);
  const when = /\bWHEN\b([^]*)\bEXECUTE (?:FUNCTION|PROCEDURE)\b/.exec(def)?.[1];
  // A condition whose definition can't be read is never the migration's.
  if (def !== "" && when === undefined) return false;
  const args = trigger.args.map((arg) => `${Buffer.from(arg, "utf8").toString("hex")}00`).join("");
  return (
    sig.slice(0, at) === `${String(trigger.type)}|${String(trigger.columns)}|${args}` &&
    normalWhen(when ?? "") === trigger.when
  );
}
