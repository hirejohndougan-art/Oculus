// No XML in Oculus's SQL (S-327, D-347). SiteGround's PostgreSQL is built
// without libxml, so `update.sh --migrate` stopped at the backup with
// "unsupported XML feature (0A000)": the manifest's row counts and hashes
// used query_to_xml and xpath. backup.test.ts runs every backup and restore
// test through connections that refuse XML; this file checks the refusal
// itself, that the new summaries equal the old ones (so backups made before
// still restore), and that no SQL in the server's code calls XML.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { tableSummaries } from "./backup-catalog.js";
import { openDatabase, openSession, type Database } from "./client.js";
import { migrate } from "./migrate.js";
import { UnsupportedXmlError, withoutXml, XML_SQL } from "./no-xml.fixtures.js";
import { sql } from "./sql.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

const databases: TestDatabase[] = [];
const pools: Database[] = [];
afterAll(async () => {
  for (const db of pools) await db.close().catch(() => undefined);
  for (const db of databases) await db.drop().catch(() => undefined);
});

async function migrated(): Promise<{ url: string; db: Database }> {
  const testDb = await freshDatabase();
  databases.push(testDb);
  await migrate({ connectionString: testDb.url });
  const db = openDatabase(testDb.url, { max: 2 });
  pools.push(db);
  await db.execute(sql`CREATE TABLE public."odd ""name"".x" (a int, b text)`);
  await db.execute(
    sql`INSERT INTO public."odd ""name"".x" VALUES (1, 'one'), (2, NULL), (3, '<&>')`,
  );
  return { url: testDb.url, db };
}

/** What tableSummaries returned before D-347, through query_to_xml (needs libxml). */
async function summariesThroughXml(
  db: Database,
): Promise<{ name: string; rows: string; rowsHash: string }[]> {
  const rows = await db.rows<{ name: string; rows: string; rowsHash: string }>(sql`
    SELECT s.name, (pg_catalog.xpath('/row/n/text()', s.x))[1]::pg_catalog.text AS rows,
           (pg_catalog.xpath('/row/h/text()', s.x))[1]::pg_catalog.text AS "rowsHash"
    FROM (
      SELECT n.nspname || '.' || c.relname AS name,
             pg_catalog.query_to_xml(pg_catalog.format(
               'SELECT pg_catalog.count(*) AS n, COALESCE(pg_catalog.sum((''x'' || pg_catalog.substr(pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(ROW(oculus_backup_row.*)::pg_catalog.text, ''UTF8'')), ''hex''), 1, 16))::pg_catalog.bit(64)::pg_catalog.int8::pg_catalog.numeric), 0) AS h FROM %I.%I AS oculus_backup_row',
               n.nspname, c.relname), false, true, '') AS x
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p')
        AND n.nspname <> 'information_schema' AND n.nspname NOT LIKE 'pg\\_%'
    ) AS s`);
  return rows.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

describe("a database without XML (D-347)", () => {
  it("the test wrapper refuses XML as a server without libxml does", async () => {
    const { db } = await migrated();
    const noXml = withoutXml(db);
    await expect(
      noXml.rows(sql`SELECT pg_catalog.query_to_xml('SELECT 1', false, true, '')`),
    ).rejects.toMatchObject({ code: "0A000", message: "unsupported XML feature" });
    await expect(noXml.rows(sql`SELECT '<a/>'::xml`)).rejects.toBeInstanceOf(UnsupportedXmlError);
    await expect(
      noXml.transaction((tx) => tx.rows(sql`SELECT pg_catalog.xpath('/a', '<a/>')`)),
    ).rejects.toBeInstanceOf(UnsupportedXmlError);
    expect(await noXml.rows(sql`SELECT 1 AS one`)).toEqual([{ one: 1 }]);
  });

  it("table summaries use no XML and equal what the XML query gave, on a pool and a read-only session", async () => {
    const { url, db } = await migrated();
    const before = await summariesThroughXml(db);
    expect(before.find((t) => t.name === 'public.odd "name".x')).toMatchObject({ rows: "3" });
    // A pool: run through one transaction.
    expect(await tableSummaries(withoutXml(db))).toEqual(before);
    // The backup's read-only snapshot on one session; the setting is cleared after.
    const session = withoutXml(await openSession(url, "oculus-no-xml-test"));
    try {
      await session.control("BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      expect(await tableSummaries(session)).toEqual(before);
      const [left] = await session.rows<{ v: string | null }>(
        sql`SELECT pg_catalog.current_setting('oculus.backup_tables', true) AS v`,
      );
      expect(left?.v ?? "").toBe("");
      await session.control("COMMIT");
    } finally {
      await session.close();
    }
    // An empty table hashes to 0, as before.
    await db.execute(sql`DELETE FROM public."odd ""name"".x"`);
    const emptied = (await tableSummaries(db)).find((t) => t.name === 'public.odd "name".x');
    expect(emptied).toEqual({ name: 'public.odd "name".x', rows: "0", rowsHash: "0" });
  });

  it("a table name can't change the counting query", async () => {
    const { db } = await migrated();
    await db.execute(sql`CREATE TABLE public."x; DROP TABLE public.oculus_migrations; --" (a int)`);
    const names = (await tableSummaries(db)).map((t) => t.name);
    expect(names).toContain("public.x; DROP TABLE public.oculus_migrations; --");
    expect(names).toContain("public.oculus_migrations");
  });
});

/** Every file under `dir` whose name passes `keep`. */
async function filesUnder(dir: string, keep: (name: string) => boolean): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && entry.name !== "dist") {
        out.push(...(await filesUnder(path, keep)));
      }
    } else if (keep(entry.name)) out.push(path);
  }
  return out;
}

describe("no SQL in the server's code calls XML (D-347)", () => {
  it("migrations and the db, service and api packages' code", async () => {
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const files = [
      ...(await filesUnder(join(root, "db/migrations"), (n) => n.endsWith(".sql"))),
      ...(
        await Promise.all(
          ["db/src", "service/src", "api/src"].map((dir) =>
            filesUnder(
              join(root, dir),
              (n) =>
                /\.(ts|js|mjs|sql)$/.test(n) &&
                !n.endsWith(".test.ts") &&
                !n.endsWith("fixtures.ts"),
            ),
          ),
        )
      ).flat(),
    ];
    expect(files.length).toBeGreaterThan(100);
    const found: string[] = [];
    for (const file of files) {
      const text = await readFile(file, "utf8");
      // Only text inside sql`…` templates and .sql files is SQL; JavaScript's
      // own XML (EAD, MARC, OAI-PMH) is not PostgreSQL's.
      const parts = file.endsWith(".sql")
        ? [text]
        : [...text.matchAll(/sql`([^`]*)`/g)].map((m) => m[1] ?? "");
      if (parts.some((part) => XML_SQL.test(part))) found.push(file.slice(root.length));
    }
    expect(found).toEqual([]);
  });
});
