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

  const quilt = (fields: Record<string, unknown>) => ({
    kind: "object",
    title: "Invented quilt",
    templateKey: "t-smart",
    fields,
  });

  /** An item first on loan, then a gift: its return date is kept, hidden. */
  async function kept(w: { org: OrganizationId; root: UserId; site: SiteId }) {
    const ctx = { organizationId: w.org, actor: actorOf(w.root), siteId: w.site };
    const { record } = ok(
      await service.createRecord(ctx, quilt({ acquisition: "loan", loan_return: "2027-01-01" })),
    );
    ok(
      await service.updateRecord(
        ctx,
        record.id,
        quilt({ acquisition: "gift", loan_return: "2027-01-01", boxes_a: 2, boxes_b: 3 }),
        { expectedVersion: 1 },
      ),
    );
    return { ctx, id: record.id };
  }

  /** The template saved again with its fields changed by `change`. */
  async function editTemplate(
    ctx: Awaited<ReturnType<typeof kept>>["ctx"],
    change: (field: Record<string, unknown>) => Record<string, unknown>,
    options: object = {},
  ) {
    const now = ok(await service.readTemplate(ctx, "t-smart"));
    const fields = now.template.fields.map((f) => change({ ...f }));
    return service.saveTemplate(
      ctx,
      { ...now.template, fields },
      { expectedVersion: now.version, ...options },
    );
  }

  it("puts a deleted record back with the value its rule hides, and its sums as they were (S-1651)", async () => {
    const { ctx, id } = await kept(await fixture());
    ok(await service.deleteRecord(ctx, id, { expectedVersion: 2 }));
    // The template's sum changes while the record is in the Deleted list.
    ok(
      await editTemplate(ctx, (f) =>
        f.key === "boxes_total"
          ? { ...f, calculate: { kind: "sum", fields: ["boxes_b", "boxes_a"] } }
          : f.key === "boxes_a"
            ? { ...f, showWhen: { field: "acquisition", test: "equals", value: "loan" } }
            : f,
      ),
    );
    ok(await service.restoreDeletedRecord(ctx, id));
    const back = ok(await service.readRecord(ctx, id));
    expect(back.record.fields).toEqual({
      acquisition: "gift",
      loan_return: "2027-01-01",
      boxes_a: 2,
      boxes_b: 3,
      boxes_total: 5,
    });
  });

  it("restores an older version whose rule hides a value, or whose sums changed (S-1651)", async () => {
    const { ctx, id } = await kept(await fixture());
    // The hidden date is taken off, so today's record no longer holds it.
    ok(
      await service.updateRecord(ctx, id, quilt({ acquisition: "gift", boxes_a: 1 }), {
        expectedVersion: 2,
      }),
    );
    ok(
      await editTemplate(ctx, (f) =>
        f.key === "boxes_b"
          ? { ...f, showWhen: { field: "acquisition", test: "equals", value: "loan" } }
          : f,
      ),
    );
    const refused = await service.restoreVersion(ctx, id, 2, { expectedVersion: 3 });
    // Only what the public would see is asked about, never the hidden values.
    expect(refused.ok ? [] : (refused.issues ?? []).map((i) => [i.code, i.path.join(".")])).toEqual(
      [
        ["public_field_restored", "fields.boxes_a"],
        ["public_field_restored", "fields.boxes_total"],
      ],
    );
    ok(
      await service.restoreVersion(ctx, id, 2, {
        expectedVersion: 3,
        confirmMadePublic: ["boxes_a", "boxes_total"],
      }),
    );
    const back = ok(await service.readRecord(ctx, id));
    // The hidden boxes no longer count, so the total is worked out again.
    expect(back.record.fields).toEqual({
      acquisition: "gift",
      loan_return: "2027-01-01",
      boxes_a: 2,
      boxes_b: 3,
      boxes_total: 2,
    });
  });

  it("asks before a restore shows the public a value that is hidden now (S-1650)", async () => {
    const { ctx, id } = await kept(await fixture());
    const refused = await service.restoreVersion(ctx, id, 1, {
      expectedVersion: 2,
      confirmMadePublic: ["acquisition"],
    });
    expect(refused.ok ? [] : (refused.issues ?? []).map((i) => [i.code, i.path.join(".")])).toEqual(
      [
        ["public_field_restored", "fields.acquisition"],
        ["public_field_restored", "fields.loan_return"],
      ],
    );
  });

  it("asks before a template edit publishes what its rule hid (S-1650)", async () => {
    const { ctx } = await kept(await fixture());
    const open = ({ showWhen: _gone, ...f }: Record<string, unknown>) => ({
      ...f,
      ...(f.key === "loan_return" ? { required: false } : {}),
    });
    const refused = await editTemplate(ctx, open);
    const issues = refused.ok ? [] : (refused.issues ?? []);
    expect(issues.map((i) => i.code)).toEqual(["needs_confirmation"]);
    expect(issues[0]?.message).toContain("staff only while it is hidden");
    ok(await editTemplate(ctx, open, { confirm: [{ code: "made_public", key: "loan_return" }] }));
  });
});
