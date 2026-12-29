// A public submission becomes a draft record (T-165, D-505), over a fresh
// database as the writer role: only the site's managers, working in that
// site, make one; answers go into the template's fields as chosen, the
// submitter's details only into a staff-only field; the record is a draft
// and the submission is noted as its source. Every name and address here is
// invented.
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
  grantPublicReaderRole,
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
    const roles = [`oculus_t165_writer_${suffix}`, `oculus_t165_reader_${suffix}`];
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
  submission: string;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  const field = (key: string, kind: string, visibility: "public" | "staff") => ({
    key,
    label: key,
    kind,
    required: false,
    repeatable: false,
    visibility,
    inherited: false,
  });
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-object",
      organizationId: org,
      label: "t-object",
      appliesTo: ["object"],
      fields: [
        field("description", "long_text", "public"),
        field("history", "long_text", "public"),
        field("offered_by", "text", "staff"),
        field("offered_by_email", "text", "staff"),
        field("count", "number", "staff"),
      ],
    }),
  );
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  const submission = newRecordId();
  await s.owner.execute(sql`
    INSERT INTO public.public_submissions (id, organization_id, site_id, page_id, kind, answers)
    VALUES (${submission}::uuid, ${org}::uuid, ${site}::uuid, ${newRecordId()}::uuid,
            'donation_offer',
            ${JSON.stringify({
              name: "Invented Donor",
              email: "donor@example.org",
              items: "\nA quilt made by my grandmother in 1932.\nIt has a star pattern.",
              history: "It stayed in the family farmhouse.",
            })}::jsonb)`);
  return { org, site, otherSite, manager, cataloger, submission };
}

const in_ = (w: World, user: UserId, siteId: SiteId = w.site) => ({
  organizationId: w.org,
  actor: actorOf(user),
  siteId,
});

describe("a public submission becomes a draft record (T-165, D-505)", () => {
  it("is made by the site's manager, its answers in the chosen fields, as a draft", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.draftFromSubmission(in_(w, w.manager), w.site, w.submission, {
        kind: "object",
        templateKey: "t-object",
        fields: {
          description: "items",
          history: "history",
          offered_by: "name",
          offered_by_email: "email",
        },
      }),
    );
    const [row] = await s.owner.rows<{
      title: string;
      workflow_state: string;
      fields: unknown;
    }>(sql`
      SELECT title, workflow_state, fields FROM public.records
      WHERE organization_id = ${w.org}::uuid AND id = ${made.recordId}::uuid`);
    expect(row).toEqual({
      title: "A quilt made by my grandmother in 1932.",
      workflow_state: "draft",
      fields: {
        description: "A quilt made by my grandmother in 1932.\nIt has a star pattern.",
        history: "It stayed in the family farmhouse.",
        offered_by: "Invented Donor",
        offered_by_email: "donor@example.org",
      },
    });
    const sources = ok(await service.submissionRecords(in_(w, w.manager), w.site, w.submission));
    expect(sources.map((r) => r.recordId)).toEqual([made.recordId]);
    // The list says so at once (S-1756), so its screen asks only where there are some.
    const listed = ok(await service.listPublicSubmissions(in_(w, w.manager), w.site));
    expect(listed.submissions.map((x) => [x.id, x.hasRecords])).toEqual([[w.submission, true]]);
    const fresh = await world();
    const none = ok(await service.listPublicSubmissions(in_(fresh, fresh.manager), fresh.site));
    expect(none.submissions.map((x) => x.hasRecords)).toEqual([false]);
  });

  it("never puts who sent it into a public field, and checks every mapping", async () => {
    await ready();
    const w = await world();
    const me = in_(w, w.manager);
    const tryMap = async (fields: Record<string, unknown>, over: Record<string, unknown> = {}) =>
      codes(
        await service.draftFromSubmission(me, w.site, w.submission, {
          kind: "object",
          templateKey: "t-object",
          fields,
          ...over,
        }),
      );
    expect(await tryMap({ description: "email" })).toEqual(["contact_public"]);
    expect(await tryMap({ history: "name" })).toEqual(["contact_public"]);
    expect(await tryMap({ count: "items" })).toEqual(["unknown_field"]);
    expect(await tryMap({ nowhere: "items" })).toEqual(["unknown_field"]);
    expect(await tryMap({ description: "phone" })).toEqual(["unknown_answer"]);
    expect(await tryMap({}, { kind: "agent" })).toEqual(["invalid_kind"]);
    expect(await tryMap({}, { templateKey: "t-none" })).toEqual(["unknown_template"]);
    expect(await tryMap({}, { level: "item" })).toEqual(["invalid_level"]);
    // A title given is used as given.
    const titled = ok(
      await service.draftFromSubmission(me, w.site, w.submission, {
        kind: "object",
        templateKey: "t-object",
        title: "Invented star quilt",
        fields: {},
      }),
    );
    const [row] = await s.owner.rows<{ title: string }>(sql`
      SELECT title FROM public.records
      WHERE organization_id = ${w.org}::uuid AND id = ${titled.recordId}::uuid`);
    expect(row?.title).toBe("Invented star quilt");
  });

  it("is only for the site's managers, working in that site", async () => {
    await ready();
    const w = await world();
    const request = { kind: "object", templateKey: "t-object", fields: {} };
    expect(
      codes(await service.draftFromSubmission(in_(w, w.cataloger), w.site, w.submission, request)),
    ).toEqual(["unknown_site"]);
    expect(
      codes(
        await service.draftFromSubmission(
          in_(w, w.manager, w.otherSite),
          w.site,
          w.submission,
          request,
        ),
      ),
    ).toEqual(["wrong_site"]);
    expect(
      codes(await service.draftFromSubmission(in_(w, w.manager), w.site, newRecordId(), request)),
    ).toEqual(["unknown_submission"]);
    const none = await s.owner.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.records WHERE organization_id = ${w.org}::uuid`);
    expect(none[0]?.n).toBe(0);
  });
});
