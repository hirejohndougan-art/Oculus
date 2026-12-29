// Saved sets of records through the service (T-147a, D-353), over a fresh
// database: a set is its owner's, or shared with the working site's staff;
// a reader sees only the records they may view, the rest counted as hidden;
// only the owner changes or deletes one; anyone else is told there is no
// such set. Every person, site and record here is invented.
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
import { listRecordSets } from "@oculus/db/on-demand";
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
    const role = `oculus_t147a_writer_${newRecordId().slice(0, 8)}`;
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

const at = (organizationId: OrganizationId, userId: UserId, siteId?: SiteId) => ({
  organizationId,
  actor: actorOf(userId),
  ...(siteId === undefined ? {} : { siteId }),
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
      appliesTo: ["agent", "object"],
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
  const jug = await make(s2, "object", "Invented jug");
  const reader1 = await folks.member(org, `reader1-${tag}`);
  await grant(service, root, org, { userId: reader1, role: "read_only", siteId: s1 });
  return {
    org,
    root,
    s1,
    s2,
    donor1,
    manager2,
    cataloger,
    treasurer,
    ada,
    bob,
    vase,
    jug,
    reader1,
  };
}

import { newRecordId as newSetId } from "@oculus/core";

const contents = (recordIds: string[], extra: Record<string, unknown> = {}) => ({
  recordIds,
  query: "lantern",
  ...extra,
});

describe("saved sets (T-147a)", () => {
  it("are their owner's, shared with a site's staff, showing each reader only what they may see", async () => {
    const w = await world();
    const id = newSetId();
    // The site manager of s2 makes a set of records on both sites, shared with s2.
    const made = ok(
      await service.saveRecordSet(at(w.org, w.root, w.s1), id, {
        name: "  Invented   things ",
        shared: true,
        contents: contents([w.vase, w.jug, newSetId()]),
        expectedVersion: 0,
      }),
    );
    expect(made.name).toBe("Invented things");
    // Its owner is told, on another site, that it is shared elsewhere (S-2003).
    expect(made).not.toHaveProperty("sharedElsewhere");
    expect(ok(await service.readRecordSet(at(w.org, w.root, w.s2), id))).toMatchObject({
      shared: true,
      sharedElsewhere: true,
    });
    expect(ok(await service.listRecordSets(at(w.org, w.root, w.s2)))[0]?.sharedElsewhere).toBe(
      true,
    );
    // Read in the working site (s1): its records only, the rest counted as hidden.
    expect(made.records.map((r) => r.id)).toEqual([w.vase]);
    expect(made.hidden).toBe(1);
    // Its owner is told which of them are no records any more (S-1436).
    expect(made.deleted).toBe(1);
    expect(
      ok(await service.readRecordSet(at(w.org, w.root, w.s2), id)).records.map((r) => r.id),
    ).toEqual([w.jug]);
    // Shared with s1: its reader sees the s1 record only, and the rest as hidden.
    const seen = ok(await service.readRecordSet(at(w.org, w.reader1, w.s1), id));
    expect(seen.records.map((r) => r.title)).toEqual(["Invented vase"]);
    expect(seen.hidden).toBe(2);
    expect(seen).not.toHaveProperty("deleted");
    expect(seen.mine).toBe(false);
    expect(ok(await service.listRecordSets(at(w.org, w.reader1, w.s1))).map((s) => s.id)).toEqual([
      id,
    ]);
    // The list counts each set's records without reading any of them (S-1998).
    const listed = await listRecordSets(s.writer, w.org, w.root, "all");
    expect(listed).toMatchObject([{ id, size: 3 }]);
    expect(listed[0]).not.toHaveProperty("definition");
    // s2's manager doesn't see s1 whole: no such set.
    expect(codes(await service.readRecordSet(at(w.org, w.manager2, w.s2), id))).toEqual([
      "unknown_set",
    ]);
    expect(ok(await service.listRecordSets(at(w.org, w.manager2, w.s2)))).toEqual([]);
    // Only the owner changes or deletes it.
    expect(
      codes(
        await service.saveRecordSet(at(w.org, w.reader1, w.s1), id, {
          name: "Mine now",
          shared: false,
          contents: contents([]),
          expectedVersion: 1,
        }),
      ),
    ).toEqual(["not_owner"]);
    expect(codes(await service.deleteRecordSet(at(w.org, w.reader1, w.s1), id, 1))).toEqual([
      "not_owner",
    ]);
    // Unshared: the reader no longer sees it at all.
    ok(
      await service.saveRecordSet(at(w.org, w.root, w.s1), id, {
        name: "Invented things",
        shared: false,
        contents: contents([w.vase]),
        expectedVersion: 1,
      }),
    );
    expect(codes(await service.readRecordSet(at(w.org, w.reader1, w.s1), id))).toEqual([
      "unknown_set",
    ]);
    // Stale saves and bad contents are refused; another organization sees nothing.
    expect(
      codes(
        await service.saveRecordSet(at(w.org, w.root, w.s1), id, {
          name: "x",
          shared: false,
          contents: contents([w.vase, w.vase]),
          expectedVersion: 2,
        }),
      ),
    ).toEqual(["duplicate"]);
    expect(codes(await service.deleteRecordSet(at(w.org, w.root, w.s1), id, 1))).toEqual([
      "version_conflict",
    ]);
    const other = await world();
    expect(codes(await service.readRecordSet(at(other.org, other.root, other.s1), id))).toEqual([
      "unknown_set",
    ]);
    ok(await service.deleteRecordSet(at(w.org, w.root, w.s1), id, 2));
    expect(codes(await service.readRecordSet(at(w.org, w.root, w.s1), id))).toEqual([
      "unknown_set",
    ]);
  });
});
