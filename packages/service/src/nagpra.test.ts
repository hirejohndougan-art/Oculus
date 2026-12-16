// The NAGPRA switch and mark through the service (T-171b1, D-602), over a
// fresh database as the writer role and the public reader: only a system
// manager turns the tools on; only nagpra.edit marks a record, only
// nagpra.view reads the mark (not even a site manager holds them); a marked
// record and its scan leave the public at once, whatever the switch says
// later; every change is logged. Every name here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantPublicReaderRole,
  grantWriterRole,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  readPublicRecord,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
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
  reader: Database;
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
    const suffix = newRecordId().slice(0, 8);
    const roles = [`oculus_t171b_writer_${suffix}`, `oculus_t171b_reader_${suffix}`];
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      for (const role of roles) {
        await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
      }
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction(async (q) => {
      await grantWriterRole(q, roles[0] ?? "");
      await grantPublicReaderRole(q, roles[1] ?? "");
    });
    const as = (role: string): Database => {
      const u = new URL(testDb.url);
      u.username = role;
      return openDatabase(u.toString(), { max: 4 });
    };
    return { testDb, owner, writer: as(roles[0] ?? ""), reader: as(roles[1] ?? ""), roles };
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
  for (const pool of [done.writer, done.reader, done.owner]) await pool.close();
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

interface World {
  org: OrganizationId;
  site: SiteId;
  cataloger: UserId;
  watcher: UserId;
  stranger: UserId;
  root: UserId;
  officer: UserId;
  reader: UserId;
  manager: UserId;
  scan: RecordId;
  basket: RecordId;
  draft: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-object",
      organizationId: org,
      label: "t-object",
      appliesTo: ["object", "digital_asset"],
      fields: [
        {
          key: "description",
          label: "description",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public" as const,
          inherited: false,
        },
        {
          key: "rights",
          label: "rights",
          kind: "rights",
          required: false,
          repeatable: false,
          visibility: "public" as const,
          inherited: false,
        },
      ],
    }),
  );
  const root = folks.root;
  ok(
    await service.saveDublinCoreMapping(
      { organizationId: org, actor: actorOf(root) },
      "t-object",
      {
        entries: [
          { field: "description", term: "description" },
          { field: "rights", term: "rights" },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  const watcher = await folks.member(org, `watcher-${tag}`);
  await grant(service, root, org, { userId: watcher, role: "read_only", siteId: site });
  await s.owner.execute(sql`
    INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
    VALUES (${org}::uuid, 'nagpra_officer', 'Invented NAGPRA officer',
            ARRAY['records.view', 'nagpra.view', 'nagpra.edit'], ${root}::uuid),
           (${org}::uuid, 'nagpra_reader', 'Invented NAGPRA reader',
            ARRAY['records.view', 'nagpra.view'], ${root}::uuid)`);
  const officer = await folks.member(org, `officer-${tag}`);
  await grant(service, root, org, { userId: officer, role: "nagpra_officer", siteId: site });
  const reader = await folks.member(org, `reader-${tag}`);
  await grant(service, root, org, { userId: reader, role: "nagpra_reader", siteId: site });
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  const stranger = await folks.member(org, `stranger-${tag}`);
  await grant(service, root, org, { userId: stranger, role: "cataloger", siteId: otherSite });
  const at = { organizationId: org, actor: actorOf(root), siteId: site };
  const make = async (title: string) =>
    ok(
      await service.createRecord(at, {
        kind: "object",
        title,
        templateKey: "t-object",
        fields: {
          description: "Invented.",
          rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" },
        },
      }),
    ).record;
  const basket = await make("Invented woven basket");
  ok(await service.publish(at, basket.id, { expectedVersion: 1 }));
  const draft = await make("Invented carved paddle");
  // A published scan of the basket.
  const scan = ok(
    await service.createRecord(at, {
      kind: "digital_asset",
      title: "Invented scan of the basket",
      mediaType: "image/jpeg",
      templateKey: "t-object",
      represents: basket.id,
      fields: { rights: { uri: "http://rightsstatements.org/vocab/InC/1.0/" } },
    }),
  ).record;
  ok(await service.publish(at, scan.id, { expectedVersion: 1 }));
  return {
    org,
    site,
    cataloger,
    watcher,
    stranger,
    root,
    officer,
    reader,
    manager,
    basket: basket.id,
    draft: draft.id,
    scan: scan.id,
  };
}

const who = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });
const BASE = "https://archive.example.org/records/";
const isPublic = async (w: World, id: RecordId) =>
  (await readPublicRecord(s.reader, w.org, w.site, id, { baseUrl: BASE })).ok;

describe("the NAGPRA switch (T-171b1)", () => {
  it("is off until a system manager turns it on", async () => {
    await ready();
    const w = await world();
    expect(ok(await service.nagpraSettings(who(w, w.officer)))).toEqual({
      enabled: false,
      canChange: false,
    });
    expect(codes(await service.setNagpraSettings(who(w, w.manager), { enabled: true }))).toEqual([
      "not_permitted",
    ]);
    expect(codes(await service.setNagpraSettings(who(w, w.root), { enabled: "yes" }))).toEqual([
      "invalid_request",
    ]);
    expect(ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }))).toEqual({
      enabled: true,
      canChange: true,
    });
    expect(ok(await service.nagpraSettings(who(w, w.officer))).enabled).toBe(true);
  });
});

describe("the NAGPRA mark (T-171b1)", () => {
  it("is set only with nagpra.edit while the tools are on, and hides the record and its scans", async () => {
    await ready();
    const w = await world();
    const mark = { category: "sacred_object", note: "Invented note.", handling: "Keep covered." };
    expect(await isPublic(w, w.basket)).toBe(true);
    expect(await isPublic(w, w.scan)).toBe(true);
    // Off: refused even for a holder of nagpra.edit.
    expect(ok(await service.nagpraMark(who(w, w.officer), w.basket))).toMatchObject({
      mark: null,
      canChange: false,
    });
    expect(codes(await service.setNagpraMark(who(w, w.officer), w.basket, { mark }))).toEqual([
      "nagpra_off",
    ]);
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }));
    // Neither a site manager nor a cataloger holds the NAGPRA permissions.
    for (const user of [w.manager, w.cataloger]) {
      expect(codes(await service.nagpraMark(who(w, user), w.basket))).toEqual(["not_permitted"]);
      expect(codes(await service.setNagpraMark(who(w, user), w.basket, { mark }))).toEqual([
        "not_permitted",
      ]);
    }
    // Someone of another site is told there is no such record.
    expect(codes(await service.nagpraMark(who(w, w.stranger), w.basket))).not.toEqual([]);
    const set = ok(await service.setNagpraMark(who(w, w.officer), w.basket, { mark }));
    expect(set.mark).toMatchObject({ category: "sacred_object", handling: "Keep covered." });
    expect(set.canChange).toBe(true);
    // Never public from now on: the record and its scan.
    expect(await isPublic(w, w.basket)).toBe(false);
    expect(await isPublic(w, w.scan)).toBe(false);
    // A reader sees it, changes nothing.
    const seen = ok(await service.nagpraMark(who(w, w.reader), w.basket));
    expect(seen.mark?.note).toBe("Invented note.");
    expect(seen.canChange).toBe(false);
    expect(codes(await service.setNagpraMark(who(w, w.reader), w.basket, { mark: null }))).toEqual([
      "not_permitted",
    ]);
    // Turning the tools off hides the tools, never the record.
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: false }));
    expect(await isPublic(w, w.basket)).toBe(false);
    expect(ok(await service.nagpraMark(who(w, w.officer), w.basket)).canChange).toBe(false);
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }));
    // Taken off: public again, and every change logged.
    ok(await service.setNagpraMark(who(w, w.root), w.basket, { mark: null }));
    expect(await isPublic(w, w.basket)).toBe(true);
    expect(await isPublic(w, w.scan)).toBe(true);
    const history = ok(await service.nagpraHistory(who(w, w.reader), w.basket));
    expect(history.map((h) => h.category)).toEqual([null, "sacred_object"]);
  });

  it("refuses what isn't a mark, and the log can't be changed", async () => {
    await ready();
    const w = await world();
    ok(await service.setNagpraSettings(who(w, w.root), { enabled: true }));
    const set = (request: unknown) => service.setNagpraMark(who(w, w.officer), w.draft, request);
    expect(codes(await set({ mark: { category: "pottery" } }))).toEqual(["invalid_category"]);
    expect(codes(await set({ mark: { category: "human_remains", extra: 1 } }))).toEqual([
      "unknown_field",
    ]);
    expect(codes(await set({ other: 1 }))).toEqual(["invalid_request"]);
    expect(
      codes(await set({ mark: { category: "undetermined", note: "x".repeat(4001) } })),
    ).toEqual(["too_long"]);
    ok(await set({ mark: { category: "undetermined" } }));
    await expect(
      s.writer.execute(sql`UPDATE public.record_nagpra_events SET note = 'x'`),
    ).rejects.toThrow();
    await expect(s.writer.execute(sql`DELETE FROM public.record_nagpra_events`)).rejects.toThrow();
    // A custom role can't hold nagpra.edit without nagpra.view.
    await expect(
      s.owner.execute(sql`
        INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
        VALUES (${w.org}::uuid, 'bad_nagpra', 'Bad', ARRAY['records.view', 'nagpra.edit'],
                ${w.root}::uuid)`),
    ).rejects.toThrow();
  });
});
