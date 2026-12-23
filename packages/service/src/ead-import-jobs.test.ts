// EAD import as a background job (S-097b, D-197): the same all-or-nothing import
// run after the request, with its stage and units made; read and stopped only
// by the person who started it; one at a time per organization; a stop rolls
// everything back. Every person, place and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DACS_ARCHIVAL_UNIT_PRESET,
  newOrganizationId,
  newRecordId,
  templateFromPreset,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantPublicReaderRole,
  grantWriterRole,
  insertIdentifierType,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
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
import { MAX_EAD_JOB_UNITS } from "./ead-import.js";
import type { EadImportJobStatus } from "./ead-import-jobs.js";
import { EAD2002_SAMPLE } from "../../core/src/ead.fixtures.js";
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
    const roles = [`oculus_s097b_writer_${suffix}`, `oculus_s097b_reader_${suffix}`];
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

// Warm the setup before the first test, under the suite's longer hook limit
// (U-008). A failure stays in `setup`, so with no database each test still
// fails on its own when it calls ready().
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
  reader: UserId;
  root: UserId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Archive ${tag}` }));
  const dacs = ok(templateFromPreset(DACS_ARCHIVAL_UNIT_PRESET, org));
  // The file's components lack most of DACS's required values: a template
  // that requires only what every unit has (the title is the record's own).
  ok(
    await insertTemplateVersion(s.owner, {
      ...dacs,
      fields: dacs.fields.map((f) => ({ ...f, required: false })),
    }),
  );
  ok(
    await s.owner.transaction((q) =>
      insertIdentifierType(q, {
        organizationId: org,
        key: "legacy_code",
        label: "Legacy code",
        uniqueness: "all_time",
        public: true,
      }),
    ),
  );
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented site ${tag}`);
  const person = async (name: string, role: string) => {
    const userId = await folks.member(org, `${name}-${tag}`);
    await grant(service, root, org, { userId, role, siteId: site });
    return userId;
  };
  const cataloger = await person("cataloger", "cataloger");
  const reader = await person("reader", "read_only");
  return { org, site, cataloger, reader, root };
}

const at = (w: World, user: UserId) => ({
  organizationId: w.org,
  actor: actorOf(user),
  siteId: w.site,
});

const FILE = new TextEncoder().encode(EAD2002_SAMPLE);

function input(extra: Record<string, unknown> = {}) {
  return {
    content: FILE,
    fileName: "example-family.xml",
    templateKey: DACS_ARCHIVAL_UNIT_PRESET.key,
    identifierType: "legacy_code",
    ...extra,
  };
}

async function recordCount(org: OrganizationId): Promise<number> {
  const [row] = await s.owner.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.records WHERE organization_id = ${org}::uuid`);
  return row?.n ?? -1;
}

async function waitFor(
  who: ReturnType<typeof at>,
  jobId: string,
  until: (status: EadImportJobStatus) => boolean,
  limitMs = 120_000,
): Promise<EadImportJobStatus> {
  const started = Date.now();
  for (;;) {
    const status = ok(await service.eadImportJob(who, jobId));
    if (until(status)) return status;
    if (Date.now() - started > limitMs) throw new Error(`still ${JSON.stringify(status)}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const ended = (s: EadImportJobStatus): boolean => s.finishedAt !== null;

function manyUnits(n: number): Uint8Array {
  const components = `<c level="file"><did><unittitle>F</unittitle></did></c>`.repeat(n);
  return new TextEncoder().encode(
    `<ead xmlns="urn:isbn:1-931666-22-9"><eadheader><eadid>big-${String(n)}-${String(count)}</eadid><filedesc><titlestmt><titleproper>T</titleproper></titlestmt></filedesc></eadheader><archdesc level="collection"><did><unittitle>Invented big papers</unittitle></did><dsc>${components}</dsc></archdesc></ead>`,
  );
}

async function importRows(org: OrganizationId): Promise<number> {
  const [row] = await s.owner.rows<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM public.ead_imports WHERE organization_id = ${org}::uuid`);
  return row?.n ?? -1;
}

describe("EAD import as a background job", () => {
  it("makes the same import, answering at once and reporting its progress", async () => {
    await ready();
    const w = await world();
    const me = at(w, w.cataloger);
    const dry = ok(await service.planEadImport(me, input()));
    expect(dry.needsJob).toBe(false);
    const started = ok(await service.startEadImportJob(me, input()));
    const status = await waitFor(me, started.jobId, ended);
    expect(status.state).toBe("done");
    expect(status.stage).toBe("finished");
    expect(status.issues).toBeNull();
    expect(status.result?.created).toBe(dry.units.length);
    expect(status.made).toBe(dry.units.length);
    expect(status.total).toBe(dry.units.length);
    expect(status.finishedAt).not.toBeNull();
    expect(await recordCount(w.org)).toBe(dry.units.length);
    expect(await importRows(w.org)).toBe(1);
    // The same file again is refused as it is for an import.
    const again = ok(await service.startEadImportJob(me, input()));
    const second = await waitFor(me, again.jobId, ended);
    expect(second.state).toBe("failed");
    expect(second.issues?.map((i) => i.code)).toEqual(["already_imported"]);
    expect(await recordCount(w.org)).toBe(dry.units.length);
  });

  it("checks who may import before anything starts", async () => {
    await ready();
    const w = await world();
    const refused = await service.startEadImportJob(at(w, w.reader), input());
    expect(codes(refused)).toEqual(["not_permitted"]);
    expect(
      codes(await service.startEadImportJob(at(w, w.cataloger), { ...input(), x: 1 })),
    ).toEqual(["invalid_request"]);
    expect(
      codes(
        await service.startEadImportJob(at(w, w.cataloger), input({ content: new Uint8Array() })),
      ),
    ).toEqual(["no_file"]);
    expect(await recordCount(w.org)).toBe(0);
  });

  it("shows a job only to the person who started it", async () => {
    await ready();
    const w = await world();
    const me = at(w, w.cataloger);
    const started = ok(await service.startEadImportJob(me, input()));
    for (const other of [at(w, w.reader), at(w, w.root)]) {
      expect(codes(await service.eadImportJob(other, started.jobId))).toEqual(["unknown_job"]);
      expect(codes(await service.cancelEadImportJob(other, started.jobId))).toEqual([
        "unknown_job",
      ]);
    }
    const w2 = await world();
    expect(codes(await service.eadImportJob(at(w2, w2.cataloger), started.jobId))).toEqual([
      "unknown_job",
    ]);
    expect(codes(await service.eadImportJob(me, "not-a-job"))).toEqual(["unknown_job"]);
    // S-121: the person's own list has it, by its file and site; nobody else's does.
    const listed = ok(await service.eadImportJobs(me));
    expect(listed.map((j) => [j.jobId, j.siteId, j.fileName])).toEqual([
      [started.jobId, w.site, input().fileName],
    ]);
    for (const other of [at(w, w.reader), at(w, w.root), at(w2, w2.cataloger)]) {
      expect(ok(await service.eadImportJobs(other))).toEqual([]);
    }
    expect((await waitFor(me, started.jobId, ended)).state).toBe("done");
  });

  it("runs one job at a time for an organization", async () => {
    await ready();
    const w = await world();
    const me = at(w, w.cataloger);
    const first = ok(await service.startEadImportJob(me, input({ content: manyUnits(150) })));
    const second = await service.startEadImportJob(me, input());
    expect(codes(second)).toEqual(["import_running"]);
    expect((await waitFor(me, first.jobId, ended)).state).toBe("done");
    // Free again once it has ended.
    const third = ok(await service.startEadImportJob(me, input()));
    expect((await waitFor(me, third.jobId, ended)).state).toBe("done");
  });

  it("stops a job on request and rolls everything back", async () => {
    await ready();
    const w = await world();
    const me = at(w, w.cataloger);
    const started = ok(await service.startEadImportJob(me, input({ content: manyUnits(1500) })));
    // Wait until units are being made, then ask it to stop.
    const making = await waitFor(me, started.jobId, (s) => s.made >= 20 || ended(s));
    expect(making.state).toBe("running");
    expect(making.stage).toBe("making");
    expect(making.total).toBe(1501);
    const asked = ok(await service.cancelEadImportJob(me, started.jobId));
    expect(asked.stopping || asked.finishedAt !== null).toBe(true);
    const status = await waitFor(me, started.jobId, ended);
    expect(status.state).toBe("cancelled");
    expect(status.issues?.map((i) => i.code)).toEqual(["cancelled"]);
    expect(status.result).toBeNull();
    // All or nothing: not one unit, not the import's row.
    expect(await recordCount(w.org)).toBe(0);
    expect(await importRows(w.org)).toBe(0);
    // The file can be imported afterwards: the stop left no trace.
    const again = ok(await service.startEadImportJob(me, input()));
    expect((await waitFor(me, again.jobId, ended)).state).toBe("done");
  }, 120_000);

  it("fails a job whose plan is blocked, making nothing", async () => {
    await ready();
    const w = await world();
    // A template that requires a field the file's units don't have.
    const dacs = ok(templateFromPreset(DACS_ARCHIVAL_UNIT_PRESET, w.org));
    ok(
      await insertTemplateVersion(s.owner, {
        ...dacs,
        fields: dacs.fields.map((f) => ({ ...f, required: f.key === "extent" })),
      }),
    );
    const me = at(w, w.cataloger);
    const started = ok(await service.startEadImportJob(me, input({ content: manyUnits(3) })));
    const status = await waitFor(me, started.jobId, ended);
    expect(status.state).toBe("failed");
    expect(status.issues?.map((i) => i.code)).toContain("import_blocked");
    expect(await recordCount(w.org)).toBe(0);
  });

  it("takes more units than one request does, up to the job cap", async () => {
    await ready();
    const w = await world();
    const me = at(w, w.cataloger);
    const content = manyUnits(MAX_EAD_JOB_UNITS);
    // 25,001 units with the top one: over the cap, refused before planning.
    const over = ok(await service.startEadImportJob(me, input({ content })));
    const status = await waitFor(me, over.jobId, ended);
    expect(status.state).toBe("failed");
    expect(status.issues?.map((i) => i.code)).toEqual(["too_many_units"]);
    expect(status.issues?.[0]?.message).not.toContain("in the background");
    expect(await recordCount(w.org)).toBe(0);
  }, 120_000);
});
