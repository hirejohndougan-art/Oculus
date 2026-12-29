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
  publicOutputMarker,
  readPublicRecord,
  writeOaiStamps,
  writePublicSearchDocuments,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { recordProtocolHides } from "@oculus/db/on-demand";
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

  it("take permission to publish to show a protocol's records to more visitors (S-1760)", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    // Manages the site, but may not publish.
    const keeper = await folks.member(w.org, `keeper-${w.org.slice(0, 8)}`);
    await s.owner.execute(sql`
      INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
      VALUES (${w.org}::uuid, 'settings_keeper', 'Settings keeper',
              ARRAY['records.view', 'site.settings']::text[], ${w.root}::uuid)`);
    await grant(service, w.root, w.org, {
      userId: keeper,
      role: "settings_keeper",
      siteId: w.site,
    });
    const groups = ["Elders", "Cousins"].map((name) => ({ name, kind: "family" }));
    for (const g of groups) ok(await service.saveVisitorGroup(me, w.site, null, g));
    const ids = Object.fromEntries(
      ok(await service.listVisitorGroups(me, w.site)).map((g) => [g.name, g.id]),
    );
    const season = { from: "11-01", to: "02-28" };
    const winter = {
      name: "Told in winter",
      access: "strict",
      groupIds: [ids.Elders],
      season,
    };
    const id = ok(await service.saveCulturalProtocol(me, w.site, null, winter))[0]?.id;
    const wider = [
      { name: winter.name, access: "open", season },
      { name: winter.name, access: "group", season },
      { ...winter, groupIds: [ids.Elders, ids.Cousins] },
      { ...winter, groupIds: [ids.Cousins] },
      { ...winter, season: null },
      { ...winter, season: { from: "10-01", to: "02-28" } },
    ];
    // With no record under it, a manager changes it freely.
    ok(await service.saveCulturalProtocol(as_(w, keeper), w.site, id, wider[1]));
    ok(await service.saveCulturalProtocol(as_(w, keeper), w.site, id, winter));
    ok(await service.setRecordProtocol(me, w.vase, { protocolId: id }));
    for (const change of wider) {
      expect(
        codes(await service.saveCulturalProtocol(as_(w, keeper), w.site, id, change)),
        JSON.stringify(change),
      ).toEqual(["not_permitted"]);
    }
    // What shows it to nobody new is still the manager's to change, and a publisher does the rest.
    ok(
      await service.saveCulturalProtocol(as_(w, keeper), w.site, id, {
        ...winter,
        name: "Winter only",
        description: "Told by the elders.",
      }),
    );
    for (const change of wider) {
      ok(await service.saveCulturalProtocol(me, w.site, id, change));
      ok(await service.saveCulturalProtocol(me, w.site, id, winter));
    }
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

/** Puts every record given in the site's search index and OAI-PMH stamps, as the pass would. */
async function listed(w: World, ids: readonly RecordId[]): Promise<void> {
  for (const id of ids) {
    await s.owner.execute(sql`
      INSERT INTO public.public_search_documents (organization_id, site_id, record_id, document)
      VALUES (${w.org}::uuid, ${w.site}::uuid, ${id}::uuid, to_tsvector('simple', 'invented'))
      ON CONFLICT DO NOTHING`);
    await s.owner.execute(sql`
      INSERT INTO public.oai_datestamps (organization_id, site_id, record_id, stamp, fingerprint)
      VALUES (${w.org}::uuid, ${w.site}::uuid, ${id}::uuid,
              date_trunc('milliseconds', now() - interval '1 day'), repeat('a', 64))
      ON CONFLICT DO NOTHING`);
  }
}

/** What the site's lists still hold: in the search index, and shown (not deleted) to OAI-PMH. */
async function stillListed(w: World): Promise<{ search: string[]; oai: string[] }> {
  const search = await s.owner.rows<{ id: string }>(sql`
    SELECT record_id::text AS id FROM public.public_search_documents
    WHERE organization_id = ${w.org}::uuid AND site_id = ${w.site}::uuid ORDER BY 1`);
  const oai = await s.owner.rows<{ id: string }>(sql`
    SELECT record_id::text AS id FROM public.oai_datestamps
    WHERE organization_id = ${w.org}::uuid AND site_id = ${w.site}::uuid AND NOT deleted
    ORDER BY 1`);
  return { search: search.map((r) => r.id), oai: oai.map((r) => r.id) };
}

const sorted = (ids: readonly string[]) => [...ids].sort();

describe("duplicating a record under a cultural protocol (S-1674)", () => {
  it("is refused while a protocol of its own hides it; one under a held collection stays under it", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const protocol = ok(
      await service.saveCulturalProtocol(me, w.site, null, { name: "Elders", access: "group" }),
    )[0]?.id;
    ok(await service.setRecordProtocol(me, w.vase, { protocolId: protocol }));
    ok(await service.setRecordProtocol(me, w.fonds, { protocolId: protocol }));
    const copy = (id: RecordId) => service.duplicateRecord({ ...me, siteId: w.site }, id);
    const refused = await copy(w.vase);
    expect(codes(refused)).toEqual(["not_duplicable"]);
    expect(JSON.stringify(refused)).toContain("cultural protocol");
    const letter = ok(await copy(w.item)).record;
    ok(await service.publish(me, letter.id, { expectedVersion: 1 }));
    expect(await isPublic(w, letter.id)).toBe(false);
    // One that hides nothing isn't in the way.
    ok(
      await service.saveCulturalProtocol(me, w.site, protocol ?? null, {
        name: "Elders",
        access: "open",
      }),
    );
    ok(await copy(w.vase));
  });
});

describe("cultural protocols on every public listing (T-172b, D-506)", () => {
  it("take a hidden record out of the search index and OAI-PMH at once", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    await listed(w, [w.fonds, w.item, w.scan, w.vase]);
    const markerBefore = await publicOutputMarker(s.writer, w.org);
    // An open protocol hides nothing: nothing leaves.
    const protocol = ok(
      await service.saveCulturalProtocol(me, w.site, null, { name: "Elders", access: "open" }),
    )[0]?.id;
    ok(await service.setRecordProtocol(me, w.fonds, { protocolId: protocol }));
    expect(await stillListed(w)).toEqual({
      search: sorted([w.fonds, w.item, w.scan, w.vase]),
      oai: sorted([w.fonds, w.item, w.scan, w.vase]),
    });
    // Closed: the fonds, the letter filed below it and the letter's scan leave at once.
    ok(
      await service.saveCulturalProtocol(me, w.site, protocol, { name: "Elders", access: "group" }),
    );
    expect(await stillListed(w)).toEqual({ search: [w.vase], oai: [w.vase] });
    // Marked deleted with a datestamp after every earlier one, so harvesters see it.
    const stamps = await s.owner.rows<{ id: string; fresh: boolean }>(sql`
      SELECT record_id::text AS id, stamp > now() - interval '1 hour' AS fresh
      FROM public.oai_datestamps
      WHERE organization_id = ${w.org}::uuid AND deleted ORDER BY 1`);
    expect(stamps).toEqual(sorted([w.fonds, w.item, w.scan]).map((id) => ({ id, fresh: true })));
    // A pass that counted before the change can't put them back.
    const all = [w.fonds, w.item, w.scan, w.vase];
    await writeOaiStamps(s.writer, w.org, w.site, new Map(all.map((id) => [id, "b".repeat(64)])));
    await writePublicSearchDocuments(
      s.writer,
      w.org,
      w.site,
      new Map(all.map((id) => [id, { text: "invented", types: [], subjects: [], decades: [] }])),
    );
    expect(await stillListed(w)).toEqual({ search: [w.vase], oai: [w.vase] });
    // The background pass is told too (its marker moved), so its counts and sitemap follow.
    expect(await publicOutputMarker(s.writer, w.org)).not.toBe(markerBefore);
  });

  it("take a record out when it is put under a protocol, or moved under one", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const rights = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
    const other = ok(
      await service.createRecord(at, {
        kind: "archival_unit",
        level: "fonds",
        title: "Invented parish papers",
        templateKey: "t-unit",
        fields: { rights },
      }),
    ).record;
    const loose = ok(
      await service.createRecord(at, {
        kind: "archival_unit",
        level: "item",
        parentId: other.id,
        title: "Invented loose page",
        templateKey: "t-unit",
        fields: { rights },
      }),
    ).record;
    for (const r of [other, loose]) ok(await service.publish(at, r.id, { expectedVersion: 1 }));
    await listed(w, [w.vase, other.id, loose.id]);
    const closed = ok(
      await service.saveCulturalProtocol(me, w.site, null, { name: "Kept", access: "group" }),
    )[0]?.id;
    ok(await service.setRecordProtocol(as_(w, w.cataloger), w.vase, { protocolId: closed }));
    expect((await stillListed(w)).search).toEqual(sorted([other.id, loose.id]));
    // Moved under a protected fonds: out of the lists at once.
    ok(await service.setRecordProtocol(me, w.fonds, { protocolId: closed }));
    const read = ok(await service.readRecord(as_(w, w.root), loose.id));
    ok(
      await service.updateRecord(
        as_(w, w.cataloger),
        loose.id,
        { ...read.record, parentId: w.fonds },
        { expectedVersion: read.version },
      ),
    );
    expect(await isPublic(w, loose.id)).toBe(false);
    expect(await stillListed(w)).toEqual({ search: [other.id], oai: [other.id] });
  });

  it("take permission to publish to move a record out from under a protocol", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const cat = as_(w, w.cataloger);
    const at = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const other = ok(
      await service.createRecord(at, {
        kind: "archival_unit",
        level: "fonds",
        title: "Invented open papers",
        templateKey: "t-unit",
      }),
    ).record;
    const closed = ok(
      await service.saveCulturalProtocol(me, w.site, null, { name: "Kept", access: "group" }),
    )[0]?.id;
    ok(await service.setRecordProtocol(me, w.fonds, { protocolId: closed }));
    const moveTo = async (who: typeof me, id: RecordId, change: Record<string, unknown>) => {
      const read = ok(await service.readRecord(as_(w, w.root), id));
      return service.updateRecord(
        who,
        id,
        { ...read.record, ...change },
        { expectedVersion: read.version },
      );
    };
    // The letter out of the protected fonds: an editor is refused, the record unchanged.
    expect(codes(await moveTo(cat, w.item, { parentId: other.id }))).toEqual(["not_permitted"]);
    expect(await isPublic(w, w.item)).toBe(false);
    // The scan made a scan of an unprotected record: refused too.
    expect(codes(await moveTo(cat, w.scan, { represents: w.vase }))).toEqual(["not_permitted"]);
    // Within the protected fonds an editor may still file it elsewhere: nothing shown again.
    const sub = ok(
      await service.createRecord(at, {
        kind: "archival_unit",
        level: "series",
        parentId: w.fonds,
        title: "Invented letters series",
        templateKey: "t-unit",
      }),
    ).record;
    ok(await moveTo(cat, w.item, { parentId: sub.id }));
    // A record under the same protocol itself stays hidden wherever it goes.
    ok(await service.setRecordProtocol(me, w.item, { protocolId: closed }));
    ok(await moveTo(cat, w.item, { parentId: other.id }));
    expect(await isPublic(w, w.item)).toBe(false);
    ok(await moveTo(cat, w.item, { parentId: sub.id }));
    ok(await service.setRecordProtocol(me, w.item, { protocolId: null }));
    // The site's manager, who may publish, may move it out: public again.
    ok(await moveTo(me, w.item, { parentId: other.id }));
    expect(await isPublic(w, w.item)).toBe(true);
  });
});

describe("cultural protocols in the audit trail (T-172f)", () => {
  it("show groups and protocols to whole-organization viewers, and a record's lines with its record", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const groups = ok(
      await service.saveVisitorGroup(me, w.site, null, { name: "Invented Kin", kind: "family" }),
    );
    const protocol = ok(
      await service.saveCulturalProtocol(me, w.site, null, {
        name: "Kin only",
        access: "strict",
        groupIds: [groups[0]?.id],
      }),
    )[0]?.id;
    ok(await service.setRecordProtocol(as_(w, w.cataloger), w.vase, { protocolId: protocol }));
    const lines = async (who: UserId, filter: Record<string, unknown> = {}) => {
      const trail = ok(await service.auditTrail(as_(w, who), filter));
      return trail.entries.flatMap((e) =>
        e.type === "cultural_protocol" ? [[e.action, e.name, e.title]] : [],
      );
    };
    expect(await lines(w.root)).toEqual([
      ["record_set", "Kin only", "Invented green vase"],
      ["protocol_made", "Kin only", null],
      ["group_made", "Invented Kin", null],
    ]);
    // Someone who sees the site's records but not the whole organization: the record's line only.
    expect(await lines(w.cataloger)).toEqual([["record_set", "Kin only", "Invented green vase"]]);
    expect(await lines(w.root, { record: w.vase })).toEqual([
      ["record_set", "Kin only", "Invented green vase"],
    ]);
    // Another site's manager sees none of it.
    expect(await lines(w.stranger)).toEqual([]);
  });
});
