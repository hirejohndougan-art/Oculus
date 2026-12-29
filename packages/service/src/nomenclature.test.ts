// Nomenclature 4.0 for the object name picker (S-558a, D-588), through the
// service over a fresh database as the writer role: nothing loaded at first;
// the owner loads a file with `npm run nomenclature:load`'s code; anyone who
// may view records finds a term by its words with its category, class and
// sub-class; someone with no role is refused; the writer role can't change
// the terms; a file with problems loads nothing. Terms are invented.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newOrganizationId, newRecordId, type Issue, type Validated } from "@oculus/core";
import {
  grantWriterRole,
  insertOrganization,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { runNomenclatureCli } from "../../db/src/nomenclature-cli.js";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  roles: string[];
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let folks: People;
let peopleReady: Promise<People> | undefined;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const roles = [`oculus_s558_writer_${newRecordId().slice(0, 8)}`];
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      for (const role of roles) {
        await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
      }
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction((q) => grantWriterRole(q, roles[0] ?? ""));
    const u = new URL(testDb.url);
    u.username = roles[0] ?? "";
    return { testDb, owner, writer: openDatabase(u.toString(), { max: 4 }), roles };
  })();
  s = await setup;
  service = createService(s.writer);
  peopleReady ??= (async () => {
    const holding = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
    return people(s.owner, holding);
  })();
  folks = await peopleReady;
}

beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.owner]) await pool.close();
  await done.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    for (const role of done.roles) {
      await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", role));
    }
  } finally {
    await server.close();
  }
});

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

const FILE = [
  "id,label,parent,level",
  "10,Built Environment Objects,,category",
  "20,Furnishings,10,class",
  "30,Household Accessory,20,sub-class",
  '40,"Jar, Water",30,primary',
  "41,Waterwheel Jar,30,primary",
  "50,Tools for Science,,category",
  "60,Water Analysis T&E,50,class",
].join("\n");

async function load(text: string): Promise<{ code: number; lines: string[] }> {
  const dir = mkdtempSync(join(tmpdir(), "oculus-nom-"));
  const file = join(dir, "nomenclature.csv");
  writeFileSync(file, text);
  const lines: string[] = [];
  const code = await runNomenclatureCli(
    [file],
    { OCULUS_DATABASE_URL: s.testDb.url },
    (l) => lines.push(l),
    (l) => lines.push(l),
  );
  return { code, lines };
}

describe("Nomenclature 4.0 for the object name picker (S-558a)", () => {
  it("is loaded by the owner from a file and found by its words with where it sits", async () => {
    await ready();
    const org = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: org, name: "Invented Society N" }));
    const site = await makeSite(service, folks.root, org, "Invented archive N");
    const cataloger = await folks.member(org, "cataloger-n");
    await grant(service, folks.root, org, { userId: cataloger, role: "cataloger", siteId: site });
    const nobody = await folks.member(org, "nobody-n");
    const as = (user: string) => ({ organizationId: org, actor: actorOf(user as never) });

    const before = ok(await service.searchNomenclature(as(cataloger), "jar"));
    expect(before).toEqual({ termCount: 0, loadedAt: null, matches: [] });

    // A file with problems loads nothing.
    const bad = await load("id,label,parent,level\n1,Jar,99,primary\n");
    expect(bad.code).toBe(2);
    expect(ok(await service.searchNomenclature(as(cataloger), "jar")).termCount).toBe(0);

    const loaded = await load(FILE);
    expect(loaded).toEqual({
      code: 0,
      lines: ["Loaded 7 Nomenclature terms from nomenclature.csv."],
    });
    const found = ok(await service.searchNomenclature(as(cataloger), "water JAR"));
    expect(found.termCount).toBe(7);
    expect(found.loadedAt).not.toBeNull();
    expect(found.matches.map((m) => [m.label, m.uri, m.category, m.className, m.subClass])).toEqual(
      [
        [
          "Jar, Water",
          "https://nomenclature.info/nom/40",
          "Built Environment Objects",
          "Furnishings",
          "Household Accessory",
        ],
        [
          "Waterwheel Jar",
          "https://nomenclature.info/nom/41",
          "Built Environment Objects",
          "Furnishings",
          "Household Accessory",
        ],
      ],
    );
    // Labels starting with the words first, classes last; a percent sign is a letter, not a wildcard.
    const water = ok(await service.searchNomenclature(as(cataloger), "water"));
    expect(water.matches.map((m) => m.label)).toEqual([
      "Waterwheel Jar",
      "Jar, Water",
      "Water Analysis T&E",
    ]);
    expect(ok(await service.searchNomenclature(as(cataloger), "%")).matches).toEqual([]);
    // A character the database can't take is said, not an error of the server's (S-1675).
    expect(codes(await service.searchNomenclature(as(cataloger), "ja\0r"))).toEqual([
      "invalid_query",
    ]);
    expect(
      codes(await service.matchNomenclature(as(cataloger), [{ name: "jar", category: "\0" }])),
    ).toEqual(["invalid_name"]);
    expect(codes(await service.searchNomenclature(as(nobody), "jar"))).toEqual(["not_permitted"]);
    // The server's own role only reads them.
    await expect(s.writer.execute(sql`DELETE FROM public.nomenclature_terms`)).rejects.toThrow(
      /permission denied/,
    );
    // A new load replaces the old one whole.
    expect((await load("id,label,parent,level\n1,Only Category,,category\n")).code).toBe(0);
    expect(ok(await service.searchNomenclature(as(cataloger), "jar")).termCount).toBe(1);
  });

  it("matches older names to the 4.0 terms they most likely are (S-558c)", async () => {
    await ready();
    const org = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: org, name: "Invented Society M" }));
    const site = await makeSite(service, folks.root, org, "Invented archive M");
    const cataloger = await folks.member(org, "cataloger-m");
    await grant(service, folks.root, org, { userId: cataloger, role: "cataloger", siteId: site });
    const nobody = await folks.member(org, "nobody-m");
    const as = (user: string) => ({ organizationId: org, actor: actorOf(user as never) });

    expect(
      (
        await load(
          [
            FILE,
            '42,"Jar, Storage",30,primary',
            '43,"Pitcher, Water",30,primary',
            "70,Personal Gear,,category",
            "80,Containers,70,class",
            '90,"Jar, Water",80,primary',
          ].join("\n"),
        )
      ).code,
    ).toBe(0);
    const answer = ok(
      await service.matchNomenclature(as(cataloger), [
        { name: "Jars, water", category: "Building Furnishings / Household Accessory" },
        "Water Pitcher",
        "Spinning wheel",
      ]),
    );
    expect(answer.termCount).toBe(12);
    const [jar, pitcher, wheel] = answer.names;
    // The same words first; of the two "Jar, Water", the one whose hierarchy
    // shares the older category's words.
    expect(jar?.matches.map((m) => [m.id, m.fit])).toEqual([
      [40, "same_name"],
      [90, "same_name"],
      [42, "some_words"],
      [41, "some_words"],
      [43, "some_words"],
    ]);
    expect(jar?.matches[0]?.subClass).toBe("Household Accessory");
    expect(pitcher?.matches[0]).toMatchObject({ id: 43, fit: "same_name" });
    expect(wheel?.matches).toEqual([]);
    // One a name, and the limit.
    expect(
      ok(await service.matchNomenclature(as(cataloger), ["jar"], { limit: 1 })).names[0]?.matches,
    ).toHaveLength(1);
    expect(codes(await service.matchNomenclature(as(cataloger), []))).toEqual(["invalid_names"]);
    expect(codes(await service.matchNomenclature(as(cataloger), [{ name: "jar", x: 1 }]))).toEqual([
      "invalid_name",
    ]);
    expect(codes(await service.matchNomenclature(as(cataloger), ["jar"], { limit: 11 }))).toEqual([
      "invalid_limit",
    ]);
    expect(codes(await service.matchNomenclature(as(nobody), ["jar"]))).toEqual(["not_permitted"]);
  });
});
