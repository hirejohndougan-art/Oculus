/**
 * The checked-in catalog fingerprints (S-080, D-190): `catalog-fingerprints.ts`
 * must say, for every migration file, what the catalog is after it.
 *
 * After adding, renaming or renumbering a migration, write the file again:
 *
 *   OCULUS_WRITE_FINGERPRINTS=1 npx vitest run packages/db/src/catalog-fingerprint.test.ts
 *
 * (with OCULUS_TEST_DATABASE_URL set, or through `npm run db:fingerprints`,
 * which starts a throwaway server), then commit it with the migration.
 */
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FINGERPRINT_PARTS,
  catalogDetailOf,
  catalogDifferences,
  catalogFingerprint,
  catalogLines,
  tablesWithRows,
  type CatalogDetail,
  type StoredFingerprint,
} from "./catalog-fingerprint.js";
import { openDatabase } from "./client.js";
import { migrate, readMigrations } from "./migrate.js";
import { sql } from "./sql.js";
import { freshDatabase } from "./test-database.fixtures.js";

const MIGRATIONS = join(import.meta.dirname, "..", "migrations");
const STORED = join(import.meta.dirname, "catalog-fingerprints.ts");
const DETAIL = join(import.meta.dirname, "catalog-fingerprint-detail.ts");
const EMPTY_LINES = Object.fromEntries(
  FINGERPRINT_PARTS.map((part) => [part, []]),
) as unknown as Record<(typeof FINGERPRINT_PARTS)[number], string[]>;
const HOW =
  "Write catalog-fingerprints.ts again: `npm run db:fingerprints` (see catalog-fingerprint.test.ts), and commit it with the migration.";

/** The file's text for these fingerprints, as Prettier leaves it. */
function fileText(all: Readonly<Record<string, StoredFingerprint>>): string {
  const lines = [
    "// What the catalog is after each migration (S-080, D-190): made by",
    "// catalog-fingerprint.test.ts from a real run of the migrations. Never edit",
    "// it by hand; `npm run db:fingerprints` writes it again.",
    'import type { StoredFingerprint } from "./catalog-fingerprint.js";',
    "",
    "export const CATALOG_FINGERPRINTS: Readonly<Record<string, StoredFingerprint>> = {",
  ];
  for (const name of Object.keys(all).sort()) {
    const entry = all[name];
    if (entry === undefined) continue;
    lines.push(`  ${JSON.stringify(name)}: {`, `    file: ${JSON.stringify(entry.file)},`);
    for (const part of FINGERPRINT_PARTS)
      lines.push(`    ${part}: ${JSON.stringify(entry[part])},`);
    lines.push("  },");
  }
  lines.push("};", "");
  return lines.join("\n");
}

/** The detail file's text (S-141): the last migration's per-name hashes, as Prettier leaves it. */
function detailText(migration: string, detail: CatalogDetail): string {
  const lines = [
    "// Where each part of the catalog's fingerprint differs, by table (S-141):",
    "// the last migration's per-name hashes, made by catalog-fingerprint.test.ts",
    "// with catalog-fingerprints.ts. Never edit it by hand; `npm run",
    "// db:fingerprints` writes it again.",
    'import type { CatalogDetail } from "./catalog-fingerprint.js";',
    "",
    `export const CATALOG_DETAIL_MIGRATION = ${JSON.stringify(migration)};`,
    "",
    "export const CATALOG_DETAIL: CatalogDetail = {",
  ];
  for (const part of FINGERPRINT_PARTS) {
    const names = Object.keys(detail[part]);
    if (names.length === 0) {
      lines.push(`  ${part}: {},`);
      continue;
    }
    lines.push(`  ${part}: {`);
    for (const name of names) {
      const key = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : JSON.stringify(name);
      lines.push(`    ${key}: ${JSON.stringify(detail[part][name])},`);
    }
    lines.push("  },");
  }
  lines.push("};", "");
  return lines.join("\n");
}

describe("the checked-in catalog fingerprints", () => {
  it("say what each migration in turn leaves, and no table has rows", async () => {
    const files = await readMigrations(MIGRATIONS);
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    const partial = mkdtempSync(join(tmpdir(), "oculus-fingerprints-"));
    const made: Record<string, StoredFingerprint> = {};
    let detail: CatalogDetail | undefined;
    try {
      for (const file of files) {
        copyFileSync(join(MIGRATIONS, file.name), join(partial, file.name));
        await migrate({ connectionString: testDb.url, dir: partial });
        made[file.name] = { file: file.sha256, ...(await catalogFingerprint(db)) };
        if (file === files.at(-1)) detail = catalogDetailOf(await catalogLines(db));
        // A migration that seeds rows needs `tablesWithRows` taught first.
        expect([file.name, await tablesWithRows(db)]).toEqual([file.name, []]);
      }
    } finally {
      rmSync(partial, { recursive: true, force: true });
      await db.close();
      await testDb.drop();
    }
    if (process.env.OCULUS_WRITE_FINGERPRINTS === "1") {
      // Never in CI or the gate: there the file is only ever compared.
      expect(process.env.CI ?? "").toBe("");
      writeFileSync(STORED, fileText(made));
      if (detail !== undefined) writeFileSync(DETAIL, detailText(files.at(-1)?.name ?? "", detail));
      return;
    }
    // Read only now, so a file with merge conflict marks in it can still be written again.
    const { CATALOG_FINGERPRINTS } = await import("./catalog-fingerprints.js");
    const wrong = files
      .map((file) => file.name)
      .filter((name) => {
        const stored = Object.hasOwn(CATALOG_FINGERPRINTS, name)
          ? CATALOG_FINGERPRINTS[name]
          : undefined;
        const is = made[name];
        if (stored === undefined || is === undefined) return true;
        return stored.file !== is.file || catalogDifferences(is, stored).length > 0;
      });
    expect({ wrong, how: wrong.length > 0 ? HOW : "" }).toEqual({ wrong: [], how: "" });
    expect({ names: Object.keys(CATALOG_FINGERPRINTS).sort(), how: HOW }).toEqual({
      names: readdirSync(MIGRATIONS).sort(),
      how: HOW,
    });
    // Byte for byte what the writer makes, so a hand edit or a reformat shows.
    expect(readFileSync(STORED, "utf8")).toBe(fileText(made));
    // And the last migration's detail (S-141), the same way.
    expect({
      detail:
        readFileSync(DETAIL, "utf8") ===
        detailText(files.at(-1)?.name ?? "", detail ?? catalogDetailOf(EMPTY_LINES)),
      how: HOW,
    }).toEqual({ detail: true, how: HOW });
  }, 240_000);
});

describe("catalogFingerprint", () => {
  it("is the same from any session, and changes only in the part that changed", async () => {
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    try {
      await migrate({ connectionString: testDb.url });
      const before = await catalogFingerprint(db);
      const lines = await catalogLines(db);
      expect(lines.columns.length).toBeGreaterThan(200);
      expect(lines.constraints.length).toBeGreaterThan(200);
      // Another search path, time zone and quoting: the same texts.
      await db.execute(sql`SET search_path = public, pg_catalog`);
      await db.execute(sql`SET quote_all_identifiers = on`);
      await db.execute(sql`SET TimeZone = 'Asia/Tokyo'`);
      await db.execute(sql`SET IntervalStyle = 'iso_8601'`);
      expect(await catalogFingerprint(db)).toEqual(before);
      // The settings were this transaction's only.
      expect(await db.rows(sql`SHOW quote_all_identifiers`)).toEqual([
        { quote_all_identifiers: "on" },
      ]);
      await db.execute(sql`CREATE INDEX extra ON public.users (display_name)`);
      const after = await catalogFingerprint(db);
      expect(catalogDifferences(after, before)).toEqual(["different indexes"]);
      expect(catalogDifferences(before, before)).toEqual([]);
      // With each side's detail (S-141), the difference names its table.
      const beforeDetail = catalogDetailOf(lines);
      const afterLines = await catalogLines(db);
      const afterDetail = catalogDetailOf(afterLines);
      expect(
        catalogDifferences(after, before, { is: afterDetail, expected: beforeDetail }),
      ).toEqual(["different indexes (users)"]);
      // A constraint on a domain is named by the domain; a table only one
      // side has is named too; past three names, the rest are counted.
      await db.execute(sql`CREATE DOMAIN public.d AS int CHECK (VALUE > 0)`);
      await db.execute(sql`CREATE TABLE public.t1 (id int CONSTRAINT t1_pos CHECK (id > 0))`);
      await db.execute(sql`CREATE TABLE public.t2 (id int CONSTRAINT t2_pos CHECK (id > 0))`);
      await db.execute(sql`CREATE TABLE public.t3 (id int CONSTRAINT t3_pos CHECK (id > 0))`);
      await db.execute(sql`CREATE TABLE public.t4 (id int CONSTRAINT t4_pos CHECK (id > 0))`);
      const more = await catalogLines(db);
      const moreDetail = catalogDetailOf(more);
      const moreFingerprint = await catalogFingerprint(db);
      const said = catalogDifferences(moreFingerprint, after, {
        is: moreDetail,
        expected: afterDetail,
      });
      expect(said).toContain("different constraints (d, t1, t2 and 2 more)");
      expect(said).toContain(
        "different tables (kind, row security, options) (t1, t2, t3 and 1 more)",
      );
      // The short hashes are 16 hex digits, one per name.
      expect(Object.values(moreDetail.constraints).every((h) => /^[0-9a-f]{16}$/.test(h))).toBe(
        true,
      );
      expect(Object.keys(moreDetail.columns)).toContain("users");
    } finally {
      await db.close();
      await testDb.drop();
    }
  });

  it("tells apart what the migration files can't be read for (S-080, item 6)", async () => {
    const testDb = await freshDatabase();
    const db = openDatabase(testDb.url, { max: 1 });
    const part = async (name: "triggers" | "views" | "tables" | "functions" | "sequences") =>
      (await catalogFingerprint(db))[name];
    try {
      await db.execute(sql`CREATE TABLE public.t (id int PRIMARY KEY, a boolean, b boolean, c boolean,
                                                  other int REFERENCES public.t (id))`);
      await db.execute(sql`CREATE FUNCTION public.f() RETURNS trigger LANGUAGE plpgsql
                           AS $$ BEGIN RETURN NEW; END $$`);
      // A condition grouped another way: the same words, other brackets.
      await db.execute(sql`CREATE TRIGGER g BEFORE UPDATE ON public.t FOR EACH ROW
                           WHEN (NEW.a AND (NEW.b OR NEW.c)) EXECUTE FUNCTION public.f()`);
      const grouped = await part("triggers");
      await db.execute(sql`DROP TRIGGER g ON public.t`);
      await db.execute(sql`CREATE TRIGGER g BEFORE UPDATE ON public.t FOR EACH ROW
                           WHEN ((NEW.a AND NEW.b) OR NEW.c) EXECUTE FUNCTION public.f()`);
      const regrouped = await part("triggers");
      expect(regrouped).not.toBe(grouped);
      // A trigger set to fire always isn't one left as made.
      await db.execute(sql`ALTER TABLE public.t ENABLE ALWAYS TRIGGER g`);
      expect(await part("triggers")).not.toBe(regrouped);
      await db.execute(sql`ALTER TABLE public.t ENABLE TRIGGER g`);
      expect(await part("triggers")).toBe(regrouped);
      // A foreign key's own triggers switched off: the key is no longer enforced.
      await db.execute(sql`ALTER TABLE public.t DISABLE TRIGGER ALL`);
      await db.execute(sql`ALTER TABLE public.t ENABLE TRIGGER g`);
      expect(
        (await catalogLines(db)).triggers.map((line) => JSON.parse(line) as unknown),
      ).toContainEqual(["t", "", "internal trigger switched off", ""]);
      await db.execute(sql`ALTER TABLE public.t ENABLE TRIGGER ALL`);
      expect(await part("triggers")).toBe(regrouped);
      // A view's text, and the option that makes it run as its reader.
      await db.execute(sql`CREATE VIEW public.v AS SELECT id FROM public.t WHERE a`);
      const view = await part("views");
      const plain = await part("tables");
      await db.execute(sql`CREATE OR REPLACE VIEW public.v AS SELECT id FROM public.t`);
      expect(await part("views")).not.toBe(view);
      await db.execute(sql`CREATE OR REPLACE VIEW public.v AS SELECT id FROM public.t WHERE a`);
      expect(await part("views")).toBe(view);
      await db.execute(sql`ALTER VIEW public.v SET (security_barrier = true)`);
      expect(await part("tables")).not.toBe(plain);
      // An argument's name, type or default.
      await db.execute(sql`CREATE FUNCTION public.h(x int) RETURNS int LANGUAGE sql AS 'SELECT 1'`);
      const taking = await part("functions");
      for (const other of [
        sql`CREATE FUNCTION public.h(y int) RETURNS int LANGUAGE sql AS 'SELECT 1'`,
        sql`CREATE FUNCTION public.h(x text) RETURNS int LANGUAGE sql AS 'SELECT 1'`,
        sql`CREATE FUNCTION public.h(x int DEFAULT 2) RETURNS int LANGUAGE sql AS 'SELECT 1'`,
        sql`CREATE FUNCTION public.h(x int) RETURNS bigint LANGUAGE sql AS 'SELECT 1'`,
      ]) {
        await db.execute(sql`DROP FUNCTION public.h`);
        await db.execute(other);
        expect(await part("functions")).not.toBe(taking);
      }
      // A sequence that starts somewhere else.
      await db.execute(sql`CREATE SEQUENCE public.s`);
      const sequence = await part("sequences");
      await db.execute(sql`ALTER SEQUENCE public.s INCREMENT BY 5`);
      expect(await part("sequences")).not.toBe(sequence);
    } finally {
      await db.close();
      await testDb.drop();
    }
  });
});
