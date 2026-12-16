// Smart forms through the service (T-194, D-612), over a fresh database:
// calculated fields fill themselves on every save, whatever was sent; a
// field hidden by its show-when rule refuses a new value but keeps the one
// it had. Every person, site and record here is invented.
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
import { actorOf, makeSite, people, type People } from "./people.fixtures.js";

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
    const role = `oculus_t194_writer_${newRecordId().slice(0, 8)}`;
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

const plain = (key: string, kind: string, extra: Record<string, unknown> = {}) => ({
  key,
  label: key.replace(/_/g, " "),
  kind,
  required: false,
  repeatable: false,
  visibility: "public",
  inherited: false,
  ...extra,
});

let count = 0;

async function fixture(): Promise<{ org: OrganizationId; root: UserId; site: SiteId }> {
  await ready();
  count += 1;
  const org = newOrganizationId();
  ok(
    await insertOrganization(s.owner, { id: org, name: `Invented Smart Society ${String(count)}` }),
  );
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-smart",
      organizationId: org,
      label: "Objects",
      appliesTo: ["object"],
      fields: [
        plain("acquisition", "list", {
          options: [
            { value: "gift", label: "Gift" },
            { value: "loan", label: "Loan" },
          ],
        }),
        plain("loan_return", "date", {
          required: true,
          showWhen: { field: "acquisition", test: "equals", value: "loan" },
        }),
        plain("boxes_a", "number"),
        plain("boxes_b", "number"),
        plain("boxes_total", "number", {
          calculate: { kind: "sum", fields: ["boxes_a", "boxes_b"] },
        }),
      ],
    }),
  );
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented smart site ${String(count)}`);
  return { org, root, site };
}

describe("smart forms through the service (T-194)", () => {
  it("fills a calculated field on create and update, whatever was sent", async () => {
    const { org, root, site } = await fixture();
    const ctx = { organizationId: org, actor: actorOf(root), siteId: site };
    const made = ok(
      await service.createRecord(ctx, {
        kind: "object",
        title: "Invented box lot",
        templateKey: "t-smart",
        fields: { acquisition: "gift", boxes_a: 2, boxes_b: 3, boxes_total: 99 },
      }),
    );
    expect(made.record.fields.boxes_total).toBe(5);
    const updated = ok(
      await service.updateRecord(
        ctx,
        made.record.id,
        {
          kind: "object",
          title: "Invented box lot",
          templateKey: "t-smart",
          fields: { acquisition: "gift", boxes_a: 2, boxes_total: 5 },
        },
        { expectedVersion: 1 },
      ),
    );
    expect(updated.record.fields.boxes_total).toBe(2);
  });

  it("refuses a new value in a hidden field and keeps an old one", async () => {
    const { org, root, site } = await fixture();
    const ctx = { organizationId: org, actor: actorOf(root), siteId: site };
    const refused = await service.createRecord(ctx, {
      kind: "object",
      title: "Invented quilt",
      templateKey: "t-smart",
      fields: { acquisition: "gift", loan_return: "2027-01-01" },
    });
    expect(codes(refused)).toEqual(["hidden_field"]);
    const loan = ok(
      await service.createRecord(ctx, {
        kind: "object",
        title: "Invented quilt",
        templateKey: "t-smart",
        fields: { acquisition: "loan", loan_return: "2027-01-01" },
      }),
    );
    const id = loan.record.id;
    // Now a gift: the return date is hidden, kept as it was, never required.
    const kept = ok(
      await service.updateRecord(
        ctx,
        id,
        {
          kind: "object",
          title: "Invented quilt",
          templateKey: "t-smart",
          fields: { acquisition: "gift", loan_return: "2027-01-01" },
        },
        { expectedVersion: 1 },
      ),
    );
    expect(kept.record.fields.loan_return).toBe("2027-01-01");
    const changed = await service.updateRecord(
      ctx,
      id,
      {
        kind: "object",
        title: "Invented quilt",
        templateKey: "t-smart",
        fields: { acquisition: "gift", loan_return: "2028-01-01" },
      },
      { expectedVersion: 2 },
    );
    expect(codes(changed)).toEqual(["hidden_field"]);
    const missing = await service.updateRecord(
      ctx,
      id,
      {
        kind: "object",
        title: "Invented quilt",
        templateKey: "t-smart",
        fields: { acquisition: "loan" },
      },
      { expectedVersion: 2 },
    );
    expect(codes(missing)).toEqual(["required"]);
  });
});
