// A loan's papers and reminders through the service (S-472, D-690): the
// organization's own agreement wording kept as versions, a loan's agreement
// filled in only for people who may change it, the loans due back, and who a
// reminder goes to. Every person, place and record here is invented.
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
import { LOAN_AGREEMENT_STARTERS } from "@oculus/core/loan-agreements";
import {
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  sql,
  type Database,
} from "@oculus/db";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

let test: TestDatabase;
let db: Database;
let service: RecordService;
let folks: People;
let org: OrganizationId;
let site: SiteId;
let otherSite: SiteId;
let cataloger: UserId;
let reader: UserId;
let publisher: UserId;
let elsewhere: UserId;
const ids: Record<string, string> = {};

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}
const codes = (r: { ok: boolean; issues?: readonly Issue[] }): string[] =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);
const as = (who: UserId) => ({ organizationId: org, actor: actorOf(who) });

/** A day `n` days from today. */
const day = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function loan(number: string, extra: Record<string, unknown> = {}): Promise<string> {
  return ok(
    await service.saveLoan(
      as(cataloger),
      null,
      {
        direction: "out",
        number,
        agentId: ids.borrower,
        beginOn: day(-60),
        endOn: day(20),
        status: "agreed",
        statusOn: day(-61),
        items: [{ recordId: ids.lantern }],
        ...extra,
      },
      { expectedVersion: 0 },
    ),
  ).loan.id;
}

beforeAll(async () => {
  test = await freshDatabase();
  await migrate({ connectionString: test.url });
  db = openDatabase(test.url, { max: 4 });
  service = createService(db);
  const holding = newOrganizationId();
  ok(await insertOrganization(db, { id: holding, name: "Invented Holding Society" }));
  folks = await people(db, holding);
  org = newOrganizationId();
  ok(await insertOrganization(db, { id: org, name: "Invented Museum" }));
  for (const [key, kind] of [
    ["t-object", "object"],
    ["t-agent", "agent"],
  ] as const) {
    ok(
      await insertTemplateVersion(db, {
        key,
        organizationId: org,
        label: key,
        appliesTo: [kind],
        fields: [
          {
            key: "description",
            label: "Description",
            kind: "text",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
          },
        ],
      }),
    );
  }
  site = await makeSite(service, folks.root, org, "Invented site");
  otherSite = await makeSite(service, folks.root, org, "Invented other site");
  const person = async (name: string, role: string, at: SiteId) => {
    const userId = await folks.member(org, name);
    await grant(service, folks.root, org, { userId, role, siteId: at });
    return userId;
  };
  cataloger = await person("cataloger", "cataloger", site);
  reader = await person("reader", "read_only", site);
  publisher = await person("publisher", "site_manager", site);
  elsewhere = await person("elsewhere", "site_manager", otherSite);
  const at = { organizationId: org, actor: actorOf(folks.root), siteId: site };
  for (const [key, title] of [
    ["lantern", "Invented brass lantern"],
    ["print", "Invented depot print"],
  ] as const) {
    ids[key] = ok(
      await service.createRecord(at, {
        kind: "object",
        title,
        templateKey: "t-object",
        fields: {},
      }),
    ).record.id;
  }
  ids.borrower = ok(
    await service.createRecord(at, {
      kind: "agent",
      agentType: "organization",
      title: "Invented Coastal Museum",
      templateKey: "t-agent",
      fields: {},
    }),
  ).record.id;
});

afterAll(async () => {
  await db.close();
  await test.drop();
});

describe("loan agreement wording (S-472)", () => {
  it("starts from the starter, is saved as versions by people who may publish, and never over someone else's save", async () => {
    const first = ok(await service.loanAgreementWordings(as(cataloger)));
    expect(first.mayChange).toBe(false);
    expect(first.wordings.map((w) => [w.direction, w.version])).toEqual([
      ["out", 0],
      ["in", 0],
    ]);
    expect(first.wordings[0]?.body).toBe(LOAN_AGREEMENT_STARTERS.out);
    expect(codes(await service.loanAgreementWordings(as(reader)))).toEqual(["not_permitted"]);
    const save = (who: UserId, body: unknown, expectedVersion: unknown, direction = "in") =>
      service.saveLoanAgreementWording(as(who), direction, body, { expectedVersion });
    expect(codes(await save(cataloger, "Ours", 0))).toEqual(["not_permitted"]);
    expect(codes(await save(publisher, "{{price}}", 0))).toEqual(["unknown_blank"]);
    expect(codes(await save(publisher, "Ours", 0, "sideways"))).toEqual(["invalid_direction"]);
    expect(codes(await save(publisher, "Ours", -1))).toEqual(["invalid_version"]);
    const saved = ok(await save(publisher, "Ours: {{number}}\r\n", 0));
    expect(saved).toMatchObject({ direction: "in", version: 1, body: "Ours: {{number}}" });
    expect(codes(await save(publisher, "Theirs", 0))).toEqual(["version_conflict"]);
    expect(ok(await save(publisher, "Second {{number}}", 1)).version).toBe(2);
    const now = ok(await service.loanAgreementWordings(as(publisher)));
    expect(now.mayChange).toBe(true);
    expect(now.wordings.map((w) => w.version)).toEqual([0, 2]);
    // Another organization still has the starters.
    const [row] = await db.rows<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM public.loan_agreement_wordings`,
    );
    expect(row?.n).toBe(2);
  });

  it("fills in one loan's agreement for people who may change it, and for no one else", async () => {
    const id = await loan("LO-A-1", {
      status: "requested",
      purpose: "Invented exhibition",
      valuation: { amount: "2500.00", currency: "USD" },
      items: [{ recordId: ids.print }],
      beginOn: "2027-06-01",
      endOn: "2027-09-30",
    });
    const filled = ok(await service.loanAgreement(as(cataloger), id));
    expect(filled).toMatchObject({
      number: "LO-A-1",
      direction: "out",
      organizationName: "Invented Museum",
      otherParty: "Invented Coastal Museum",
      wordingVersion: 0,
      items: [{ recordId: ids.print, title: "Invented depot print" }],
    });
    const text = filled.paragraphs.join("\n");
    expect(text).toContain("June 1, 2027 to September 30, 2027");
    expect(text).toContain("2500.00 USD");
    expect(text).toContain("Insurance: ____________________.");
    expect(text).not.toContain("{{");
    // Someone who may only view it isn't told who borrowed (D-196).
    expect(codes(await service.loanAgreement(as(reader), id))).toEqual(["not_permitted"]);
    expect(codes(await service.loanAgreement(as(elsewhere), id))).toEqual(["unknown_loan"]);
    expect(codes(await service.loanAgreement(as(cataloger), newRecordId()))).toEqual([
      "unknown_loan",
    ]);
  });
});

describe("loans due back and their reminders (S-472)", () => {
  it("lists agreed loans still owed, ending soon or past their end, without who borrowed", async () => {
    const soon = await loan("LO-D-1");
    const late = await loan("LO-D-2", {
      beginOn: day(-90),
      endOn: day(-61),
      items: [{ recordId: ids.print }],
    });
    const due = ok(await service.loansDue(as(reader), 30));
    expect(due.map((d) => [d.loanId, d.overdue, d.owed])).toEqual([
      [late, true, 1],
      [soon, false, 1],
    ]);
    expect(JSON.stringify(due)).not.toContain(ids.borrower ?? "?");
    expect(ok(await service.loansDue(as(reader), 5)).map((d) => d.loanId)).toEqual([late]);
    expect(ok(await service.loansDue(as(elsewhere), 30))).toEqual([]);
    expect(codes(await service.loansDue(as(reader), 367))).toEqual(["invalid_days"]);

    // The plan: only loans the person may change, to the staff who may change them.
    const missing = newRecordId();
    const plan = ok(await service.loanReminderPlan(as(cataloger), [soon, late, missing]));
    expect(plan.organizationName).toBe("Invented Museum");
    expect(plan.skipped).toEqual([{ loanId: missing, why: "not_found" }]);
    const emails = plan.recipients.map((r) => r.email);
    expect(emails.length).toBeGreaterThanOrEqual(2);
    for (const r of plan.recipients)
      expect(r.loans.map((l) => l.number)).toEqual(["LO-D-1", "LO-D-2"]);
    const readerEmail = (
      await db.rows<{ email: string }>(
        sql`SELECT email::text AS email FROM public.users WHERE id = ANY(${[reader, elsewhere]}::uuid[])`,
      )
    ).map((r) => r.email.toLowerCase());
    for (const e of readerEmail) expect(emails).not.toContain(e);
    expect(ok(await service.loanReminderPlan(as(reader), [soon])).skipped).toEqual([
      { loanId: soon, why: "not_found" },
    ]);
    for (const bad of [[], [soon, soon], "x", [3]]) {
      expect(codes(await service.loanReminderPlan(as(cataloger), bad))).toEqual(["invalid_loans"]);
    }

    // Once recorded, a loan isn't reminded again for a week.
    expect(codes(await service.recordLoanReminders(as(reader), [soon], 2))).toEqual([
      "unknown_loan",
    ]);
    expect(codes(await service.recordLoanReminders(as(cataloger), [soon], 0))).toEqual([
      "invalid_count",
    ]);
    ok(await service.recordLoanReminders(as(cataloger), [soon], 2));
    const again = ok(await service.loanReminderPlan(as(cataloger), [soon, late]));
    expect(again.skipped).toEqual([{ loanId: soon, why: "recently_reminded" }]);
    const listed = ok(await service.loansDue(as(reader), 30));
    expect(listed.find((d) => d.loanId === soon)?.remindedAt).toMatch(/^\d{4}-/);
    expect(listed.find((d) => d.loanId === late)).not.toHaveProperty("remindedAt");
  });

  it("leaves out a loan with nothing owed", async () => {
    const id = await loan("LO-D-3", { status: "requested", items: [{ recordId: ids.lantern }] });
    expect(ok(await service.loansDue(as(reader), 30)).map((d) => d.loanId)).not.toContain(id);
    expect(ok(await service.loanReminderPlan(as(cataloger), [id])).skipped).toEqual([
      { loanId: id, why: "not_due" },
    ]);
  });
});
