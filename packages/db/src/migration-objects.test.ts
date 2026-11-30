// What the migration files create in `public` (S-055, migration-objects.ts),
// read from their text: names by kind, triggers with their table and
// function, later drops, comments ignored. The database side is tested in
// first-setup.test.ts.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bodyAfter, madeByMigrations, withoutComments } from "./migration-objects.js";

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
    expect([...made.functions]).toEqual(["things_guard", "tidy"]);
    expect([...made.triggers]).toEqual([
      ["things/zzzz_things_guard", "things_guard"],
      ["things/things_later", "tidy"],
    ]);
  });

  it("takes a dropped trigger off the list, and puts it back if a later file makes it again", () => {
    const create = `CREATE TRIGGER t BEFORE UPDATE ON public.a FOR EACH ROW EXECUTE FUNCTION public.f();`;
    const drop = `DROP TRIGGER t ON public.a;`;
    expect(madeByMigrations([create, drop]).triggers.size).toBe(0);
    expect(madeByMigrations([create + drop]).triggers.size).toBe(0);
    expect(madeByMigrations([create, drop, create]).triggers.get("a/t")).toBe("f");
    // A drop on another table leaves it.
    expect(madeByMigrations([create, `DROP TRIGGER IF EXISTS t ON public.b;`]).triggers.size).toBe(
      1,
    );
  });

  it("keeps each function's bodies under its own name, as PostgreSQL stores them", () => {
    const made = madeByMigrations([
      `CREATE FUNCTION public.a() RETURNS int LANGUAGE plpgsql AS $body$ BEGIN RETURN 1; END $body$;
       CREATE FUNCTION public.b(t text DEFAULT 'x') RETURNS text LANGUAGE sql AS 'SELECT ''it''''s''';
       CREATE OR REPLACE FUNCTION public.a() RETURNS int LANGUAGE plpgsql AS $$ BEGIN RETURN 2; END $$;`,
    ]);
    expect([...(made.bodies.get("a") ?? [])]).toEqual([
      " BEGIN RETURN 1; END ",
      " BEGIN RETURN 2; END ",
    ]);
    // The default's string comes before AS, so isn't the body.
    expect([...(made.bodies.get("b") ?? [])]).toEqual(["SELECT 'it''s'"]);
    expect(bodyAfter("CREATE FUNCTION f() AS $x$ unterminated", 0)).toBeUndefined();
    expect(bodyAfter("CREATE FUNCTION f() LANGUAGE sql", 0)).toBeUndefined();
  });

  it("ignores names in comments", () => {
    const made = madeByMigrations([
      `-- CREATE TABLE public.commented (id int);
       /* CREATE FUNCTION public.hidden() */
       SELECT '-- CREATE TABLE in a string is not a comment';`,
    ]);
    expect(made.tables.has("commented")).toBe(false);
    expect(made.functions.has("hidden")).toBe(false);
    expect(withoutComments("a -- b\nc /* d */ e 'f -- g'")).toBe("a \nc   e 'f -- g'");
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
    // 0005 drops the trigger 0002 made and makes it again, with its own function.
    expect(made.triggers.has("records/zzzz_records_keep_identity")).toBe(true);
    // Only the first three files: no users table, no trigger on it.
    const early = madeByMigrations(texts.slice(0, 3));
    expect(early.tables.has("users")).toBe(false);
    expect(early.triggers.get("records/zzzz_records_keep_identity")).toBe("catalog_keep_identity");
  });
});
