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
 *   language isn't plpgsql or sql, or whose body isn't one an applied
 *   migration gives a function of that name (so a replaced body counts);
 *   any aggregate or window function;
 * - a trigger no applied migration creates on that table with that function
 *   (a `DROP TRIGGER` in a later file takes it off the list), or one that is
 *   disabled or set to fire only for replication;
 * - any rule (other than a view's own) and any row security policy: the
 *   migrations make neither.
 *
 * It reads names from the SQL text, so it is deliberately simple: names are
 * matched as written (`public.name` or `name`, optionally double-quoted),
 * and comments are removed first. It never runs anything the files say.
 */
import type { Queryable } from "./client.js";
import { sql } from "./sql.js";

/** The names the applied migrations create, by kind. */
export interface MigrationObjects {
  tables: Set<string>;
  views: Set<string>;
  sequences: Set<string>;
  types: Set<string>;
  functions: Set<string>;
  /** `table/trigger` → the trigger's function. */
  triggers: Map<string, string>;
  /** Function name → every body an applied migration gives it, as stored (`prosrc`). */
  bodies: Map<string, Set<string>>;
}

const NAME = String.raw`(?:public\.)?(?:"([a-z_][a-z0-9_$]*)"|([a-z_][a-z0-9_$]*))`;

function pattern(body: string): RegExp {
  return new RegExp(body.replaceAll("NAME", NAME), "gi");
}

const CREATE = {
  tables: pattern(String.raw`\bCREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?NAME`),
  views: pattern(
    String.raw`\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?NAME`,
  ),
  sequences: pattern(String.raw`\bCREATE\s+SEQUENCE\s+(?:IF\s+NOT\s+EXISTS\s+)?NAME`),
  types: pattern(String.raw`\bCREATE\s+(?:TYPE|DOMAIN)\s+NAME`),
  functions: pattern(String.raw`\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\s+NAME`),
} as const;

const TRIGGER = pattern(
  String.raw`\b(?:(CREATE)\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+NAME[^;]*?\bON\s+NAME[^;]*?\bEXECUTE\s+(?:FUNCTION|PROCEDURE)\s+NAME|(DROP)\s+TRIGGER\s+(?:IF\s+EXISTS\s+)?NAME\s+ON\s+NAME)`,
);

const FUNCTION_START = pattern(
  String.raw`\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\s+NAME`,
);
const DOLLAR = /\$([A-Za-z_][A-Za-z0-9_]*)?\$/g;
const QUOTED_AS = /\bAS\s+'/gi;

/**
 * The body of the function whose CREATE statement starts at `from`: the
 * first dollar-quoted string after it, or a single-quoted one after `AS`
 * (with `''` read as `'`), whichever comes first.
 */
export function bodyAfter(text: string, from: number): string | undefined {
  DOLLAR.lastIndex = from;
  QUOTED_AS.lastIndex = from;
  const dollar = DOLLAR.exec(text);
  const quoted = QUOTED_AS.exec(text);
  if (dollar !== null && (quoted === null || dollar.index < quoted.index)) {
    const start = dollar.index + dollar[0].length;
    const end = text.indexOf(dollar[0], start);
    return end < 0 ? undefined : text.slice(start, end);
  }
  if (quoted === null) return undefined;
  let body = "";
  let i = quoted.index + quoted[0].length;
  while (i < text.length) {
    if (text[i] === "'") {
      if (text[i + 1] !== "'") return body;
      body += "'";
      i += 2;
    } else {
      body += text.charAt(i);
      i += 1;
    }
  }
  return undefined;
}

/** The text with `--` and block comments taken out (strings are left alone). */
export function withoutComments(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      const stop = end < 0 ? text.length : end + 1;
      out += text.slice(i, stop);
      i = stop;
    } else if (c === "-" && next === "-") {
      const end = text.indexOf("\n", i);
      i = end < 0 ? text.length : end;
    } else if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end < 0 ? text.length : end + 2;
      out += " ";
    } else {
      out += text.charAt(i);
      i += 1;
    }
  }
  return out;
}

function nameOf(quoted: string | undefined, plain: string | undefined): string {
  return quoted ?? (plain ?? "").toLowerCase();
}

/** Reads what the given migration files (in order) create in `public`. */
export function madeByMigrations(texts: readonly string[]): MigrationObjects {
  const made: MigrationObjects = {
    tables: new Set(),
    views: new Set(),
    sequences: new Set(),
    types: new Set(),
    functions: new Set(),
    triggers: new Map(),
    bodies: new Map(),
  };
  for (const text of texts) {
    const plain = withoutComments(text);
    for (const kind of Object.keys(CREATE) as (keyof typeof CREATE)[]) {
      for (const m of plain.matchAll(CREATE[kind])) made[kind].add(nameOf(m[1], m[2]));
    }
    for (const m of text.matchAll(FUNCTION_START)) {
      const body = bodyAfter(text, m.index + m[0].length);
      if (body === undefined) continue;
      const name = nameOf(m[1], m[2]);
      const known = made.bodies.get(name) ?? new Set<string>();
      known.add(body);
      made.bodies.set(name, known);
    }
    for (const m of plain.matchAll(TRIGGER)) {
      if (m[1] !== undefined) {
        const key = `${nameOf(m[4], m[5])}/${nameOf(m[2], m[3])}`;
        made.triggers.set(key, nameOf(m[6], m[7]));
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
           '' AS extra, '' AS body
      FROM pg_catalog.pg_class c
     WHERE c.relnamespace = (SELECT oid FROM pub)
       AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S', 'c')
       AND NOT (c.relkind = 'S' AND EXISTS (
             SELECT 1 FROM pg_catalog.pg_depend d
              WHERE d.classid = 'pg_catalog.pg_class'::regclass AND d.objid = c.oid
                AND d.refclassid = 'pg_catalog.pg_class'::regclass
                AND d.deptype IN ('a', 'i')))
    UNION ALL
    SELECT 'type', t.typname::text, t.typtype::text, '', ''
      FROM pg_catalog.pg_type t
     WHERE t.typnamespace = (SELECT oid FROM pub) AND t.typtype IN ('d', 'e', 'r', 'm')
    UNION ALL
    SELECT 'function', p.proname::text, l.lanname::text, p.prokind::text, p.prosrc
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_language l ON l.oid = p.prolang
     WHERE p.pronamespace = (SELECT oid FROM pub)
    UNION ALL
    SELECT 'trigger', tg.tgname::text, c.relname::text,
           CASE WHEN p.pronamespace = (SELECT oid FROM pub) THEN p.proname::text ELSE '' END,
           tg.tgenabled::text
      FROM pg_catalog.pg_trigger tg
      JOIN pg_catalog.pg_class c ON c.oid = tg.tgrelid
      JOIN pg_catalog.pg_proc p ON p.oid = tg.tgfoid
     WHERE c.relnamespace = (SELECT oid FROM pub) AND NOT tg.tgisinternal
    UNION ALL
    SELECT 'rule', r.rulename::text, c.relname::text, '', ''
      FROM pg_catalog.pg_rewrite r
      JOIN pg_catalog.pg_class c ON c.oid = r.ev_class
     WHERE c.relnamespace = (SELECT oid FROM pub) AND r.rulename <> '_RETURN'
    UNION ALL
    SELECT 'policy', pol.polname::text, c.relname::text, '', ''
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
    case "function":
      return (
        made.functions.has(row.name) &&
        (row.extra === "f" || row.extra === "p") &&
        (row.detail === "plpgsql" || row.detail === "sql") &&
        row.body.trim() !== "" &&
        made.bodies.get(row.name)?.has(row.body) === true
      );
    case "trigger":
      return (
        (row.body === "O" || row.body === "A") &&
        row.extra !== "" &&
        made.functions.has(row.extra) &&
        made.triggers.get(`${row.detail}/${row.name}`) === row.extra
      );
    default:
      return false;
  }
}
