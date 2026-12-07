// Volunteers and their hours through the service (T-142e, D-338), over a
// fresh database: read and saved where the donor sites reach the agent, an
// entry's volunteer never changed, an event named only if it is an event,
// voided hours in no total, the yearly totals only for whole-organization
// readers. Every person, site and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantWriterRole,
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
    const role = `oculus_t142e_writer_${newRecordId().slice(0, 8)}`;
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction((q) => grantWriterRole(q, role));
    const u = new URL(testDb.url);
    u.username = role;
    return { testDb, owner, writer: openDatabase(u.toString(), { max: 6 }), roles: [role] };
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

const at = (organizationId: OrganizationId, userId: UserId) => ({
  organizationId,
  actor: actorOf(userId),
});

let count = 0;

async function world() {
  await ready();
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Members Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-agent",
      organizationId: org,
      label: "People",
      appliesTo: ["agent", "object", "event"],
      fields: [
        {
          key: "note",
          label: "Note",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        },
      ],
    }),
  );
  const root = folks.root;
  const s1 = await makeSite(service, root, org, `Invented members one ${tag}`);
  const s2 = await makeSite(service, root, org, `Invented members two ${tag}`);
  const donor1 = await folks.member(org, `donor1-${tag}`);
  await grant(service, root, org, { userId: donor1, role: "donor_relations", siteId: s1 });
  const manager2 = await folks.member(org, `manager2-${tag}`);
  await grant(service, root, org, { userId: manager2, role: "site_manager", siteId: s2 });
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: s1 });
  await s.owner.execute(sql`
    INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
    VALUES (${org}::uuid, 'treasurer', 'Invented treasurer',
            ARRAY['donors.view', 'donors.edit', 'finances.view', 'finances.edit'],
            ${root}::uuid)`);
  const treasurer = await folks.member(org, `treasurer-${tag}`);
  await grant(service, root, org, { userId: treasurer, role: "treasurer", siteId: s1 });
  const make = async (siteId: SiteId, kind: string, title: string) =>
    ok(
      await service.createRecord(
        { organizationId: org, actor: actorOf(root), siteId },
        kind === "agent"
          ? { kind, agentType: "person", title, templateKey: "t-agent", fields: {} }
          : { kind, title, templateKey: "t-agent", fields: {} },
      ),
    ).record.id;
  const ada = await make(s1, "agent", "Invented Ada Member");
  const bob = await make(s2, "agent", "Invented Bob Member");
  const vase = await make(s1, "object", "Invented vase");
  const fair = ok(
    await service.createRecord(
      { organizationId: org, actor: actorOf(root), siteId: s1 },
      { kind: "event", title: "Invented heritage fair", templateKey: "t-agent", fields: {} },
    ),
  ).record.id;
  return { org, root, s1, s2, donor1, manager2, cataloger, treasurer, ada, bob, vase, fair };
}

const entry = (agentId: string, extra: Record<string, unknown> = {}) => ({
  agentId,
  workedOn: "2026-11-30",
  hours: 2.5,
  task: "Scanning letters",
  ...extra,
});

describe("volunteers (T-142e)", () => {
  it("are read and saved where the donor sites reach the agent", async () => {
    const w = await world();
    const profile = ok(
      await service.saveVolunteer(
        at(w.org, w.donor1),
        w.ada,
        { skills: ["Scanning"], status: "active" },
        { expectedVersion: 0 },
      ),
    );
    expect(profile.version).toBe(1);
    expect(
      codes(
        await service.saveVolunteer(
          at(w.org, w.donor1),
          w.bob,
          { skills: [], status: "active" },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["unknown_member"]);
    expect(
      codes(
        await service.saveVolunteer(
          at(w.org, w.donor1),
          w.ada,
          { skills: [], status: "active" },
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["version_conflict"]);
    const made = ok(
      await service.saveVolunteerHours(
        at(w.org, w.donor1),
        null,
        entry(w.ada, { eventId: w.fair }),
        { expectedVersion: 0 },
      ),
    );
    ok(
      await service.saveVolunteerHours(
        at(w.org, w.donor1),
        null,
        entry(w.ada, { hours: 4, voided: true }),
        { expectedVersion: 0 },
      ),
    );
    const page = ok(await service.readVolunteer(at(w.org, w.donor1), w.ada));
    expect(page.profile?.volunteer.skills).toEqual(["Scanning"]);
    expect(page.hours).toHaveLength(2);
    expect(page.totalHours).toBe(2.5);
    // Out of reach, another organization's, missing: alike.
    expect(codes(await service.readVolunteer(at(w.org, w.manager2), w.ada))).toEqual([
      "unknown_member",
    ]);
    expect(
      codes(
        await service.saveVolunteerHours(at(w.org, w.manager2), made.entry.id, entry(w.ada), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["unknown_hours"]);
    const other = await world();
    expect(
      codes(
        await service.saveVolunteerHours(at(other.org, other.root), made.entry.id, entry(w.ada), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["unknown_hours"]);
    expect(codes(await service.readVolunteer(at(w.org, w.cataloger), w.ada))).toEqual([
      "not_permitted",
    ]);
    // The volunteer never changes; only an event record may be named.
    expect(
      codes(
        await service.saveVolunteerHours(at(w.org, w.root), made.entry.id, entry(w.bob), {
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["volunteer_changed"]);
    expect(
      codes(
        await service.saveVolunteerHours(
          at(w.org, w.root),
          null,
          entry(w.ada, { eventId: w.vase }),
          { expectedVersion: 0 },
        ),
      ),
    ).toEqual(["unknown_event"]);
    expect(
      codes(
        await service.saveVolunteerHours(at(w.org, w.root), null, entry(w.vase), {
          expectedVersion: 0,
        }),
      ),
    ).toEqual(["unknown_agent"]);
    // Yearly totals: a system manager yes, donor relations on one site no.
    expect(ok(await service.volunteerTotals(at(w.org, w.root)))).toEqual([
      { year: "2026", hours: 2.5, volunteers: 1 },
    ]);
    expect(codes(await service.volunteerTotals(at(w.org, w.donor1)))).toEqual(["not_permitted"]);
  });
});
