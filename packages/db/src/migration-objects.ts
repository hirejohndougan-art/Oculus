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
 *   language isn't plpgsql or sql, or whose body, `SECURITY DEFINER` flag,
 *   `SET` options, number of arguments and defaults, volatility or
 *   strictness aren't what the last applied migration that makes a
 *   function of that name gives it (so a replaced body counts, and so does
 *   an earlier migration's body a later one replaced); any aggregate or
 *   window function;
 * - a trigger no applied migration creates on that table with that function
 *   (a `DROP TRIGGER` in a later file takes it off the list), or one whose
 *   timing, events, row or statement level, `UPDATE OF` columns, arguments,
 *   `WHEN` condition or being a (deferred) constraint trigger differ from
 *   the migration's, or that is disabled or set to fire only for replication;
 * - a table, function or trigger an applied migration makes that is gone
 *   (`missing trigger users/users_end_sessions`);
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
 * Not compared here: constraints, column defaults and generated columns,
 * added columns, indexes, row security switched on with no policy, a view's
 * text, a function's argument types and a condition's brackets. Those can't
 * be read reliably from SQL text, so `checkBeforeSetup` compares the
 * catalog itself with a checked-in fingerprint next (catalog-fingerprint.ts,
 * S-080 and D-190), then owners, grants to PUBLIC and rows already there.
 * This reader stays for what it does well: naming the object that is
 * someone else's.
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
  /** How many arguments it takes (`OUT` ones aside), and how many of them have defaults. */
  args: number;
  defaults: number;
  /** `provolatile`: i, s or v. */
  volatility: string;
  /** `STRICT` (`RETURNS NULL ON NULL INPUT`). */
  strict: boolean;
}

/** A trigger as an applied migration last made it. */
export interface MadeTrigger {
  /** Its function's name. */
  fn: string;
  /** `pg_trigger.tgtype`: row 1, before 2, insert 4, delete 8, update 16, truncate 32, instead 64. */
  type: number;
  /** Its `WHEN` condition, made comparable (`normalWhen`); empty if it has none. */
  when: string;
  /** The columns `UPDATE OF` names, sorted. */
  columns: string[];
  /** A constraint trigger, and whether it is deferrable and initially deferred. */
  constraint: boolean;
  deferrable: boolean;
  deferred: boolean;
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

// A name as written, `public.` or bare. Never the first part of a name in
// another schema (`app.things` lists nothing: it isn't in `public`).
const NAME = String.raw`(?:public\.)?(?:"([^"]+)"|([a-z_][a-z0-9_$]*))(?![a-z0-9_$]*\s*\.)`;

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

/**
 * A `SET` option as written or as `proconfig` holds it, made comparable:
 * `name=value` with the name in lower case and no spaces or single quotes.
 * Double quotes and the value's case stay (`"pg_catalog, pg_temp"` is one
 * schema of that name, not two).
 */
export function normalConfig(setting: string): string {
  const [, name = "", value = ""] = /^\s*([^\s=]+)\s*(?:=|\s+TO\s)\s*([^]*)$/i.exec(setting) ?? [];
  return `${name.toLowerCase()}=${value.replace(/[\s']/g, "")}`;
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
  // The argument list: from the first bracket to the one that closes it.
  const open = code.indexOf("(", from);
  const pieces: string[] = [];
  if (open >= 0 && open < to) {
    let depth = 1;
    let at = open + 1;
    for (let i = open + 1; i < to && depth > 0; i += 1) {
      const c = code.charAt(i);
      if (c === "(") depth += 1;
      else if (c === ")") depth -= 1;
      if (depth === 0 || (depth === 1 && c === ",")) {
        pieces.push(code.slice(at, i));
        at = i + 1;
      }
    }
  }
  const taken = pieces.filter((piece) => piece.trim() !== "" && !/^\s*OUT\s/i.test(piece));
  return {
    body: body?.value,
    definer: /\bSECURITY\s+DEFINER\b/i.test(options),
    config: [...options.matchAll(SET_OPTION)].map((m) => normalConfig(m[1] ?? "")).sort(),
    args: taken.length,
    defaults: taken.filter((piece) => /\bDEFAULT\b|=/i.test(piece)).length,
    volatility: /\bIMMUTABLE\b/i.test(options) ? "i" : /\bSTABLE\b/i.test(options) ? "s" : "v",
    strict: /\bSTRICT\b|\bRETURNS\s+NULL\s+ON\s+NULL\s+INPUT\b/i.test(options),
  };
}

/**
 * A trigger's `WHEN` condition as written or as `pg_get_triggerdef` gives it,
 * made comparable. PostgreSQL writes a condition back its own way: more
 * brackets, lower-case keywords, and a cast on each string constant. So
 * outside string constants, spaces and brackets go and letters are lowered;
 * a constant stays exactly as it is, and only a cast that directly follows
 * one is dropped. Any other difference (a cast on a column, another
 * constant) is a different condition. Only plain comparisons read the same
 * from both; the "every prefix" test in first-setup.test.ts fails for a
 * condition that doesn't. Brackets going means `a AND (b OR c)` reads as
 * `(a AND b) OR c` here; the catalog fingerprint (S-080) tells them apart.
 */
export function normalWhen(condition: string): string {
  const { code, strings } = scanSql(condition);
  let out = "";
  let at = 0;
  const outside = (to: number, afterConstant: boolean): void => {
    let part = code.slice(at, to);
    if (afterConstant) part = part.replace(/^\s*::\s*"?[a-z_][a-z0-9_.]*"?(?:\[\])?/i, "");
    out += part.replace(/[\s()]/g, "").toLowerCase();
  };
  strings.forEach((constant, i) => {
    outside(constant.start, i > 0);
    out += `'${constant.value.replaceAll("'", "''")}'`;
    at = constant.end;
  });
  outside(code.length, strings.length > 0);
  return out;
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
  // The condition: between WHEN and EXECUTE in the code (never a word in a comment).
  const when = /\bWHEN\b/i.exec(statement);
  const execute = statement.search(/\bEXECUTE\s+(?:FUNCTION|PROCEDURE)\b/i);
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
    when: when === null ? "" : normalWhen(text.slice(from + when.index + 4, from + execute)),
    columns:
      of === null
        ? []
        : (of[1] ?? "")
            .split(",")
            .map((column) => {
              const name = column.trim();
              return name.startsWith('"') ? name.slice(1, -1) : name.toLowerCase();
            })
            .sort(),
    constraint: /\bCONSTRAINT\s+TRIGGER\b/i.test(statement),
    deferrable: /\bDEFERRABLE\b/i.test(statement) && !/\bNOT\s+DEFERRABLE\b/i.test(statement),
    deferred: /\bINITIALLY\s+DEFERRED\b/i.test(statement),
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
   * JSON. For a function: `definer`, `config` (its `SET` options), `args`,
   * `defaults`, `volatility` and `strict`. For a trigger: `type` (tgtype),
   * `columns` (the `UPDATE OF` names) and their `count`, `args` in hex,
   * `constraint`, `deferrable`, `deferred`, and `def`, its definition if it
   * has a `WHEN` condition. Empty for the rest.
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
     WHERE t.typnamespace = (SELECT oid FROM pub)
       AND (t.typtype IN ('d', 'e', 'r', 'm', 'p') OR (t.typtype = 'b' AND t.typcategory <> 'A'))
    UNION ALL
    SELECT 'function', p.proname::text, l.lanname::text, p.prokind::text, p.prosrc,
           jsonb_build_object(
             'definer', p.prosecdef, 'config', coalesce(to_jsonb(p.proconfig), '[]'::jsonb),
             'args', p.pronargs::int, 'defaults', p.pronargdefaults::int,
             'volatility', p.provolatile::text, 'strict', p.proisstrict)::text
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_language l ON l.oid = p.prolang
     WHERE p.pronamespace = (SELECT oid FROM pub)
    UNION ALL
    SELECT 'trigger', tg.tgname::text, c.relname::text,
           CASE WHEN p.pronamespace = (SELECT oid FROM pub) THEN p.proname::text ELSE '' END,
           tg.tgenabled::text,
           jsonb_build_object(
             'type', tg.tgtype::int,
             'columns', coalesce((SELECT jsonb_agg(a.attname::text)
                                    FROM pg_catalog.pg_attribute a
                                   WHERE a.attrelid = tg.tgrelid
                                     AND a.attnum = ANY (tg.tgattr::int2[])), '[]'::jsonb),
             'count', coalesce(array_length(tg.tgattr::int2[], 1), 0),
             'args', encode(tg.tgargs, 'hex'),
             'constraint', tg.tgconstraint <> 0,
             'deferrable', tg.tgdeferrable, 'deferred', tg.tginitdeferred,
             'def', CASE WHEN tg.tgqual IS NULL THEN ''
                         ELSE pg_catalog.pg_get_triggerdef(tg.oid) END)::text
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
  const seen = new Set<string>();
  for (const row of rows) {
    seen.add(`${row.kind === "relation" ? row.detail : row.kind} ${describe(row)}`);
    if (!accounted(row, made)) found.push(`${row.kind} ${describe(row)}`);
  }
  // What the migrations make and someone took away: a guard trigger dropped
  // protects as little as one switched off.
  const tables = [...made.tables].filter((name) => seen.has(`r ${name}`) || seen.has(`p ${name}`));
  for (const name of made.tables) {
    if (!tables.includes(name)) found.push(`missing table ${name}`);
  }
  for (const name of made.functions.keys()) {
    if (!seen.has(`function ${name}`)) found.push(`missing function ${name}`);
  }
  for (const key of made.triggers.keys()) {
    // A trigger goes with its table, so one on a missing table is said once, as the table.
    if (tables.includes(key.slice(0, key.indexOf("/"))) && !seen.has(`trigger ${key}`)) {
      found.push(`missing trigger ${key}`);
    }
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
      const is = parsed(row.sig);
      return (
        fn !== undefined &&
        (row.extra === "f" || row.extra === "p") &&
        (row.detail === "plpgsql" || row.detail === "sql") &&
        row.body.trim() !== "" &&
        fn.body === row.body &&
        fn.definer === is.definer &&
        Array.isArray(is.config) &&
        fn.config.join("\n") ===
          is.config
            .map((c) => normalConfig(String(c)))
            .sort()
            .join("\n") &&
        fn.args === is.args &&
        fn.defaults === is.defaults &&
        fn.volatility === is.volatility &&
        fn.strict === is.strict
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
        sameTrigger(parsed(row.sig), trigger)
      );
    }
    default:
      return false;
  }
}

function parsed(sig: string): Record<string, unknown> {
  const value: unknown = JSON.parse(sig);
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

/** Whether a trigger's `sig` from the catalog query is the migration's trigger. */
function sameTrigger(is: Record<string, unknown>, trigger: MadeTrigger): boolean {
  const def = typeof is.def === "string" ? is.def : "?";
  const at = def.search(/\bWHEN\b/);
  const execute = def.search(/\bEXECUTE (?:FUNCTION|PROCEDURE)\b/);
  // A condition whose definition can't be read is never the migration's.
  if (def !== "" && (at < 0 || execute < at)) return false;
  const when = def === "" ? "" : normalWhen(def.slice(at + 4, execute));
  const args = trigger.args.map((arg) => `${Buffer.from(arg, "utf8").toString("hex")}00`).join("");
  const columns = Array.isArray(is.columns) ? is.columns.map(String).sort() : ["?"];
  return (
    is.type === trigger.type &&
    // Every column the trigger names still exists, and they are the migration's.
    is.count === columns.length &&
    columns.length === trigger.columns.length &&
    columns.every((column, i) => column === trigger.columns[i]) &&
    is.args === args &&
    is.constraint === trigger.constraint &&
    is.deferrable === trigger.deferrable &&
    is.deferred === trigger.deferred &&
    when === trigger.when
  );
}
