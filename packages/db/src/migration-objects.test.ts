// What the migration files create in `public` (S-055, migration-objects.ts),
// read from their text: names by kind, triggers with their table and
// function, later drops, comments ignored. The database side is tested in
// first-setup.test.ts.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { madeByMigrations, normalConfig, normalWhen, scanSql } from "./migration-objects.js";

describe("madeByMigrations", () => {
  it("lists the tables, views, sequences, types, functions and triggers created", () => {
    const made = madeByMigrations([
      `CREATE TABLE public.things (id int);
       CREATE UNLOGGED TABLE IF NOT EXISTS public."Quoted" (id int);
       CREATE OR REPLACE VIEW public.things_view AS SELECT 1;
       CREATE MATERIALIZED VIEW public.things_mat AS SELECT 1;
       CREATE SEQUENCE public.things_seq;
       CREATE TYPE public.shade AS ENUM ('a');
       CREATE DOMAIN public.year AS int;
       CREATE FUNCTION public.Things_Guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
       CREATE OR REPLACE PROCEDURE public.tidy() LANGUAGE sql AS 'SELECT 1';
       CREATE TRIGGER zzzz_things_guard BEFORE INSERT OR UPDATE OR DELETE ON public.things
         FOR EACH ROW EXECUTE FUNCTION public.things_guard();
       CREATE CONSTRAINT TRIGGER things_later AFTER INSERT ON public.things
         DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE PROCEDURE public.tidy();`,
    ]);
    expect([...made.tables]).toEqual(["things", "Quoted"]);
    expect([...made.views]).toEqual(["things_view", "things_mat"]);
    expect([...made.sequences]).toEqual(["things_seq"]);
    expect([...made.types]).toEqual(["shade", "year"]);
    expect([...made.functions.keys()]).toEqual(["things_guard", "tidy"]);
    const plain = { columns: [], constraint: false, deferrable: false, deferred: false, args: [] };
    expect([...made.triggers]).toEqual([
      [
        "things/zzzz_things_guard",
        { ...plain, fn: "things_guard", type: 1 | 2 | 4 | 8 | 16, when: "" },
      ],
      [
        "things/things_later",
        {
          ...plain,
          fn: "tidy",
          type: 1 | 4,
          when: "",
          constraint: true,
          deferrable: true,
          deferred: true,
        },
      ],
    ]);
  });

  it("takes a dropped trigger off the list, and puts it back if a later file makes it again", () => {
    const create = `CREATE TRIGGER t BEFORE UPDATE ON public.a FOR EACH ROW EXECUTE FUNCTION public.f();`;
    const drop = `DROP TRIGGER t ON public.a;`;
    expect(madeByMigrations([create, drop]).triggers.size).toBe(0);
    expect(madeByMigrations([create + drop]).triggers.size).toBe(0);
    expect(madeByMigrations([create, drop, create]).triggers.get("a/t")?.fn).toBe("f");
    // A drop on another table leaves it.
    expect(madeByMigrations([create, `DROP TRIGGER IF EXISTS t ON public.b;`]).triggers.size).toBe(
      1,
    );
  });

  it("keeps each function as the last file leaves it: body, SECURITY DEFINER and SET options", () => {
    const made = madeByMigrations([
      `CREATE FUNCTION public.a() RETURNS int LANGUAGE plpgsql AS $body$ BEGIN RETURN 1; END $body$;
       CREATE FUNCTION public.b(t text DEFAULT 'x') RETURNS text LANGUAGE sql AS 'SELECT ''it''''s''';
       CREATE FUNCTION public.gone() RETURNS int LANGUAGE sql AS 'SELECT 1';`,
      `CREATE OR REPLACE FUNCTION public.a() RETURNS int LANGUAGE plpgsql
         SECURITY DEFINER
         SET search_path = pg_catalog, pg_temp
         SET lock_timeout TO '2s'
       AS $$ BEGIN RETURN 2; -- a comment; with $1 and 'quotes'
       END $$;
       DROP FUNCTION IF EXISTS public.gone();`,
    ]);
    // Only the later body: an earlier one a migration replaced isn't Oculus's any more.
    expect(made.functions.get("a")).toEqual({
      body: " BEGIN RETURN 2; -- a comment; with $1 and 'quotes'\n       END ",
      definer: true,
      config: ["lock_timeout=2s", "search_path=pg_catalog,pg_temp"],
      args: 0,
      defaults: 0,
      volatility: "v",
      strict: false,
    });
    // The default's string comes before AS, so isn't the body.
    expect(made.functions.get("b")).toEqual({
      body: "SELECT 'it''s'",
      definer: false,
      config: [],
      args: 1,
      defaults: 1,
      volatility: "v",
      strict: false,
    });
    // Arguments (OUT ones aside), defaults, volatility and strictness.
    expect(
      madeByMigrations([
        `CREATE FUNCTION f(a numeric(10, 2), OUT b int, c text = 'x,y', VARIADIC d int[] DEFAULT '{}')
           RETURNS int LANGUAGE sql STABLE RETURNS NULL ON NULL INPUT AS 'SELECT 1';`,
      ]).functions.get("f"),
    ).toMatchObject({ args: 3, defaults: 2, volatility: "s", strict: true });
    expect(made.functions.has("gone")).toBe(false);
    // No body that can be read: listed, but nothing in a database matches it.
    expect(
      madeByMigrations(["CREATE FUNCTION f() RETURNS int LANGUAGE sql RETURN 1;"]).functions.get(
        "f",
      )?.body,
    ).toBeUndefined();
    expect(normalConfig("search_path=pg_catalog, pg_temp")).toBe("search_path=pg_catalog,pg_temp");
    expect(normalConfig(`TimeZone TO 'UTC'`)).toBe("timezone=UTC");
    // One schema with a comma in its name isn't two schemas.
    expect(normalConfig(`search_path="pg_catalog, pg_temp"`)).not.toBe(
      normalConfig("search_path=pg_catalog, pg_temp"),
    );
    // As written, and as pg_get_triggerdef writes it back.
    expect(normalWhen("OLD.state = 'active' AND NEW.state = 'revoked'")).toBe(
      normalWhen("(((old.state = 'active'::text) AND (new.state = 'revoked'::text)))"),
    );
    // A constant is compared as it is; a cast on a column is a difference.
    const written = normalWhen("NEW.action = 'delete'");
    expect(normalWhen("(new.action = 'delete'::text)")).toBe(written);
    expect(normalWhen("(new.action = 'DELETE'::text)")).not.toBe(written);
    expect(normalWhen("(new.action = '(de lete)'::text)")).not.toBe(written);
    expect(normalWhen("(new.action::date = 'delete'::text)")).not.toBe(written);
  });

  it("reads a trigger's timing, events, level, WHEN, UPDATE OF columns and arguments", () => {
    const made = madeByMigrations([
      `CREATE TRIGGER one AFTER UPDATE OF a, b OR TRUNCATE ON public.t
         FOR EACH STATEMENT EXECUTE FUNCTION public.f('x, y', 'it''s', 7);
       CREATE TRIGGER two BEFORE UPDATE ON public.t FOR EACH ROW
         WHEN (NEW.a IS DISTINCT FROM OLD.a) EXECUTE FUNCTION public.f();
       CREATE TRIGGER three INSTEAD OF DELETE ON public.v FOR EACH ROW EXECUTE FUNCTION public.f();`,
    ]);
    expect(made.triggers.get("t/one")).toEqual({
      fn: "f",
      type: 16 | 32,
      when: "",
      columns: ["a", "b"],
      constraint: false,
      deferrable: false,
      deferred: false,
      args: ["x, y", "it's", "7"],
    });
    expect(made.triggers.get("t/two")).toMatchObject({
      type: 1 | 2 | 16,
      when: "new.aisdistinctfromold.a",
      columns: [],
    });
    expect(made.triggers.get("v/three")?.type).toBe(1 | 8 | 64);
  });

  it("takes a dropped table, view, sequence or type off the list", () => {
    const made = madeByMigrations([
      `CREATE TABLE public.a (id int); CREATE TABLE public.b (id int);
       CREATE VIEW public.v AS SELECT 1; CREATE SEQUENCE public.s; CREATE TYPE public.ty AS ENUM ('a');`,
      `DROP TABLE public.a; DROP VIEW IF EXISTS public.v; DROP SEQUENCE public.s; DROP TYPE public.ty;
       DROP TABLE public.b; CREATE TABLE public.b (id int);`,
    ]);
    expect([...made.tables]).toEqual(["b"]);
    // A name in another schema is not one in public, and neither is its schema's name.
    const elsewhere = madeByMigrations([
      `CREATE TABLE app.things (id int); CREATE TABLE pg_temp.t (id int);
       CREATE FUNCTION app.f() RETURNS int LANGUAGE sql AS 'SELECT 1';
       CREATE TABLE public."Odd Name" (id int);`,
    ]);
    expect([...elsewhere.tables]).toEqual(["Odd Name"]);
    expect(elsewhere.functions.size).toBe(0);
    expect(made.views.size + made.sequences.size + made.types.size).toBe(0);
  });

  it("ignores names in comments, strings and function bodies, but reads a DO block", () => {
    const made = madeByMigrations([
      `-- CREATE TABLE public.commented (id int);
       /* CREATE FUNCTION public.hidden() /* nested */ CREATE TABLE public.nested (id int); */
       SELECT '-- CREATE TABLE in a string is not a comment'; CREATE TABLE public.after_string (id int);
       SELECT 'CREATE TABLE public.in_string (id int)', E'it\\'s CREATE TABLE public.in_escape (id int)';
       -- CREATE FUNCTION public.real() in a comment must not take the next body
       CREATE FUNCTION public.real() RETURNS int LANGUAGE plpgsql
         -- AS 'not this' nor $$ this $$
         AS $fn$ BEGIN CREATE TABLE public.in_body (id int); RETURN 1; END $fn$;
       DO $$ BEGIN CREATE TABLE public.in_do (id int); -- CREATE TABLE public.do_comment (id int);
       END $$;`,
    ]);
    expect([...made.tables]).toEqual(["after_string", "in_do"]);
    expect([...made.functions.keys()]).toEqual(["real"]);
    expect(made.functions.get("real")?.body).toBe(
      " BEGIN CREATE TABLE public.in_body (id int); RETURN 1; END ",
    );
    const scanned = scanSql(`a -- b\nc /* d */ e 'f -- g' "h -- i" $x$ j $x$ k`);
    expect(scanned.code).toBe(`a     \nc         e          "h -- i"           k`);
    expect(scanned.strings.map((s) => s.value)).toEqual(["f -- g", " j "]);
  });

  it("reads this release's migrations: users' triggers and functions are on the list", () => {
    const dir = join(import.meta.dirname, "..", "migrations");
    const texts = readdirSync(dir)
      .sort()
      .map((name) => readFileSync(join(dir, name), "utf8"));
    const made = madeByMigrations(texts);
    expect(made.tables.has("users")).toBe(true);
    expect(made.tables.has("oculus_migrations")).toBe(true);
    expect(made.functions.has("catalog_keep_identity")).toBe(true);
    expect(made.triggers.get("users/users_end_sessions")).toBeDefined();
    // Every function has a body that could be read.
    expect([...made.functions].filter(([, fn]) => fn.body === undefined)).toEqual([]);
    // 0005 drops the trigger 0002 made and makes it again, with its own function.
    expect(made.triggers.has("records/zzzz_records_keep_identity")).toBe(true);
    // Only the first three files: no users table, no trigger on it.
    const early = madeByMigrations(texts.slice(0, 3));
    expect(early.tables.has("users")).toBe(false);
    expect(early.triggers.get("records/zzzz_records_keep_identity")?.fn).toBe(
      "catalog_keep_identity",
    );
  });
});
