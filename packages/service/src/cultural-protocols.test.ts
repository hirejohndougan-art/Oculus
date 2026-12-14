// Visitor groups and cultural protocols through the service (T-172a,
// D-502), over a fresh database as the writer role, and what the public
// reader sees: a record under a protocol that isn't open (or is out of its
// time of year) is "not available" to every public read, and so are the
// records filed below it and the scans of it; only a site's managers change
// groups and protocols; an editor may put a record under one but only a
// publisher takes it off. Every name here is invented.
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
  recordProtocolHides,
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

const BASE = "https://archive.example.org/records/";

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

function as(url: string, role: string): Database {
  const u = new URL(url);
  u.username = role;
  return openDatabase(u.toString(), { max: 4 });
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const suffix = newRecordId().slice(0, 8);
    const roles = [`oculus_t172a_writer_${suffix}`, `oculus_t172a_reader_${suffix}`];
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
    return {
      testDb,
      owner,
      writer: as(testDb.url, roles[0] ?? ""),
      reader: as(testDb.url, roles[1] ?? ""),
      roles,
    };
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
  otherSite: SiteId;
  manager: UserId;
  cataloger: UserId;
  stranger: UserId;
  root: UserId;
  fonds: RecordId;
  item: RecordId;
  scan: RecordId;
  vase: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  const field = (key: string, kind = "text") => ({
    key,
    label: key,
    kind,
    required: false,
    repeatable: false,
    visibility: "public" as const,
    inherited: false,
  });
  for (const [key, appliesTo] of [
    ["t-object", ["object"]],
    ["t-unit", ["archival_unit"]],
    ["t-asset", ["digital_asset"]],
  ] as const) {
    ok(
      await insertTemplateVersion(s.owner, {
        key,
        organizationId: org,
        label: key,
        appliesTo: [...appliesTo],
        fields: [field("description"), field("rights", "rights")],
      }),
    );
  }
  const root = folks.root;
  for (const template of ["t-object", "t-unit", "t-asset"]) {
    ok(
      await service.saveDublinCoreMapping(
        { organizationId: org, actor: actorOf(root) },
        template,
        {
          entries: [
            { field: "description", term: "description" },
            { field: "rights", term: "rights" },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
  }
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  const stranger = await folks.member(org, `stranger-${tag}`);
  await grant(service, root, org, {
    userId: stranger,
    role: "site_manager",
    siteId: otherSite,
  });
  const at = { organizationId: org, actor: actorOf(root), siteId: site };
  const rights = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
  const make = async (input: Record<string, unknown>) =>
    ok(await service.createRecord(at, input as never)).record;
  const fonds = await make({
    kind: "archival_unit",
    level: "fonds",
    title: "Invented family papers",
    templateKey: "t-unit",
    fields: { rights },
  });
  const item = await make({
    kind: "archival_unit",
    level: "item",
    parentId: fonds.id,
    title: "Invented letter of 1915",
    templateKey: "t-unit",
    fields: { rights },
  });
  const scan = await make({
    kind: "digital_asset",
    title: "Invented scan of the letter",
    mediaType: "image/jpeg",
    represents: item.id,
    templateKey: "t-asset",
    fields: { rights },
  });
  const vase = await make({
    kind: "object",
    title: "Invented green vase",
    templateKey: "t-object",
    fields: { description: "A vase.", rights },
  });
  for (const r of [fonds, item, scan, vase]) {
    ok(await service.publish(at, r.id, { expectedVersion: 1 }));
  }
  return {
    org,
    site,
    otherSite,
    manager,
    cataloger,
    stranger,
    root,
    fonds: fonds.id,
    item: item.id,
    scan: scan.id,
    vase: vase.id,
  };
}

const as_ = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });

async function isPublic(w: World, id: RecordId): Promise<boolean> {
  return (await readPublicRecord(s.reader, w.org, w.site, id, { baseUrl: BASE })).ok;
}

/** Today's day of the year in UTC (the organizations here keep UTC). */
function today(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(5, 10);
}

describe("visitor groups and cultural protocols (T-172a, D-502)", () => {
  it("are made, changed, listed and removed by the site's managers only", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const groups = ok(
      await service.saveVisitorGroup(me, w.site, null, {
        name: "Invented Family",
        kind: "family",
      }),
    );
    expect(groups).toMatchObject([{ name: "Invented Family", kind: "family", protocolCount: 0 }]);
    const family = groups[0]?.id ?? "";
    expect(
      codes(
        await service.saveVisitorGroup(me, w.site, null, {
          name: "invented family",
          kind: "other",
        }),
      ),
    ).toEqual(["name_taken"]);
    ok(
      await service.saveVisitorGroup(me, w.site, family, {
        name: "Invented Family Circle",
        kind: "family",
        description: "Descendants.",
      }),
    );
    const protocols = ok(
      await service.saveCulturalProtocol(me, w.site, null, {
        name: "Family only",
        access: "strict",
        groupIds: [family],
      }),
    );
    expect(protocols).toMatchObject([
      { name: "Family only", access: "strict", groupIds: [family], recordCount: 0 },
    ]);
    // Named by a protocol: stays.
    expect(codes(await service.removeVisitorGroup(me, w.site, family))).toEqual(["group_in_use"]);
    // Others: the cataloger may list protocols to choose from, but not change them;
    // another site's manager sees no such site.
    const cat = as_(w, w.cataloger);
    expect(ok(await service.listCulturalProtocols(cat, w.site))).toHaveLength(1);
    expect(codes(await service.listVisitorGroups(cat, w.site))).toEqual(["unknown_site"]);
    expect(
      codes(
        await service.saveCulturalProtocol(cat, w.site, null, { name: "Mine", access: "group" }),
      ),
    ).toEqual(["unknown_site"]);
    expect(codes(await service.listCulturalProtocols(as_(w, w.stranger), w.site))).toEqual([
      "unknown_site",
    ]);
    // A strict protocol names this site's groups only.
    const far = ok(
      await service.saveVisitorGroup(as_(w, w.root), w.otherSite, null, {
        name: "Invented Readers",
        kind: "researchers",
      }),
    )[0]?.id;
    expect(
      codes(
        await service.saveCulturalProtocol(me, w.site, null, {
          name: "Readers",
          access: "strict",
          groupIds: [far],
        }),
      ),
    ).toEqual(["unknown_group"]);
    const protocol = protocols[0]?.id ?? "";
    ok(await service.removeCulturalProtocol(me, w.site, protocol));
    ok(await service.removeVisitorGroup(me, w.site, family));
    expect(ok(await service.listVisitorGroups(me, w.site))).toEqual([]);
    const log = await s.owner.rows<{ action: string }>(sql`
      SELECT action FROM public.cultural_protocol_events
      WHERE organization_id = ${w.org}::uuid AND site_id = ${w.site}::uuid
      ORDER BY occurred_at, id`);
    expect(log.map((r) => r.action)).toEqual([
      "group_made",
      "group_changed",
      "protocol_made",
      "protocol_removed",
      "group_removed",
    ]);
  });

  it("keep a record, what is filed below it and its scans from every public read", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const strict = ok(
      await service.saveCulturalProtocol(me, w.site, null, { name: "Elders", access: "group" }),
    )[0]?.id;
    for (const id of [w.fonds, w.item, w.scan, w.vase]) expect(await isPublic(w, id)).toBe(true);
    ok(await service.setRecordProtocol(me, w.fonds, { protocolId: strict }));
    expect(await isPublic(w, w.fonds)).toBe(false);
    expect(await isPublic(w, w.item)).toBe(false);
    expect(await isPublic(w, w.scan)).toBe(false);
    expect(await isPublic(w, w.vase)).toBe(true);
    expect(await recordProtocolHides(s.writer, w.org, w.scan)).toBe(true);
    // In use: the protocol stays.
    expect(codes(await service.removeCulturalProtocol(me, w.site, strict))).toEqual([
      "protocol_in_use",
    ]);
    // Made open by a publisher: public again.
    ok(await service.saveCulturalProtocol(me, w.site, strict, { name: "Elders", access: "open" }));
    expect(await isPublic(w, w.item)).toBe(true);
    // Taken off: public, and logged.
    const view = ok(await service.setRecordProtocol(me, w.fonds, { protocolId: null }));
    expect(view.protocol).toBeNull();
    expect(await isPublic(w, w.fonds)).toBe(true);
    const log = await s.owner.rows<{ action: string; record_id: string | null }>(sql`
      SELECT action, record_id::text FROM public.cultural_protocol_events
      WHERE organization_id = ${w.org}::uuid AND record_id IS NOT NULL
      ORDER BY occurred_at, id`);
    expect(log).toEqual([
      { action: "record_set", record_id: w.fonds },
      { action: "record_cleared", record_id: w.fonds },
    ]);
  });

  it("keep an open record from the public outside its time of year", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const out = ok(
      await service.saveCulturalProtocol(me, w.site, null, {
        name: "Told in another season",
        access: "open",
        season: { from: today(10), to: today(20) },
      }),
    )[0]?.id;
    ok(await service.setRecordProtocol(me, w.vase, { protocolId: out }));
    expect(await isPublic(w, w.vase)).toBe(false);
    ok(
      await service.saveCulturalProtocol(me, w.site, out, {
        name: "Told in this season",
        access: "open",
        season: { from: today(-1), to: today(1) },
      }),
    );
    expect(await isPublic(w, w.vase)).toBe(true);
  });

  it("let an editor put a record under a protocol, but only a publisher take it off", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const cat = as_(w, w.cataloger);
    const [closed, open] = await (async () => {
      const a = ok(
        await service.saveCulturalProtocol(me, w.site, null, { name: "Closed", access: "group" }),
      );
      const b = ok(
        await service.saveCulturalProtocol(me, w.site, null, { name: "Open", access: "open" }),
      );
      return [a[0]?.id ?? "", b.find((p) => p.name === "Open")?.id ?? ""];
    })();
    const set = ok(await service.setRecordProtocol(cat, w.vase, { protocolId: closed }));
    expect(set).toMatchObject({
      protocol: { id: closed, name: "Closed", access: "group" },
      canSet: true,
      canChange: false,
    });
    expect(codes(await service.setRecordProtocol(cat, w.vase, { protocolId: null }))).toEqual([
      "not_permitted",
    ]);
    expect(codes(await service.setRecordProtocol(cat, w.vase, { protocolId: open }))).toEqual([
      "not_permitted",
    ]);
    expect(await isPublic(w, w.vase)).toBe(false);
    // A cataloger may not make a protocol in use hide less either (not a manager at all).
    expect(
      codes(
        await service.saveCulturalProtocol(cat, w.site, closed, { name: "Closed", access: "open" }),
      ),
    ).toEqual(["unknown_site"]);
    // Another site's protocol is refused.
    const far = ok(
      await service.saveCulturalProtocol(as_(w, w.root), w.otherSite, null, {
        name: "Far",
        access: "group",
      }),
    )[0]?.id;
    expect(codes(await service.setRecordProtocol(me, w.item, { protocolId: far }))).toEqual([
      "other_site",
    ]);
    expect(codes(await service.setRecordProtocol(me, w.item, { protocolId: "x" }))).toEqual([
      "unknown_protocol",
    ]);
    expect(codes(await service.setRecordProtocol(me, w.item, { protocol: closed }))).toEqual([
      "invalid_request",
    ]);
    // Someone who can't see the record learns nothing of it.
    expect(codes(await service.recordProtocol(as_(w, w.stranger), w.vase))).toEqual(
      codes(await service.recordProtocol(as_(w, w.stranger), newRecordId())),
    );
  });
});
