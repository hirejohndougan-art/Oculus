// What the bell gathers from the features built after it (S-817): rights
// and permissions ending (S-629), requests for copies to answer (S-630),
// loans whose last day is near, lent or borrowed (S-472, S-474), open
// incidents of damage or loss (S-628) and a conservator's replies to a
// shared report (T-176c). Each is told only to the people whose own screen
// lets them act on it, and leaves once it is dealt with. Everything is
// invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import type { StaffNotification } from "@oculus/core/notifications";
import { insertTemplateVersion } from "@oculus/db";
import { makeCareWorld, type CareWorld } from "./care.fixtures.js";
import { field, makeAs, ok } from "./staff-api.fixtures.js";

let c: CareWorld;
let today = "";

const day = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const as = (user: UserId) => ({ organizationId: c.w.a, actor: `user:${user}` });
const everyone = () => [c.w.root, c.w.manager, c.w.cataloger, c.w.reader, c.w.other, c.w.donor];

async function told(user: UserId, kind: string): Promise<readonly StaffNotification[]> {
  const list = ok(await c.w.service.listNotifications(as(user)));
  expect(list.missing).toEqual([]);
  return list.notifications.filter((n) => n.kind === kind);
}
const active = async (user: UserId, kind: string) =>
  (await told(user, kind)).filter((n) => !n.cleared);
async function clear(user: UserId, kind: string): Promise<void> {
  const items = (await active(user, kind)).map(({ key, level }) => ({ key, level }));
  expect(items.length).toBeGreaterThan(0);
  ok(await c.w.service.changeNotifications(as(user), { action: "clear", items }));
  expect(await active(user, kind)).toEqual([]);
}
async function whoHears(kind: string): Promise<UserId[]> {
  const out: UserId[] = [];
  for (const user of everyone()) if ((await told(user, kind)).length > 0) out.push(user);
  return out;
}

beforeAll(async () => {
  c = await makeCareWorld();
  today = await c.today();
}, 120_000);
afterAll(() => c.close());

describe("the features held or merged after the bell (S-817)", () => {
  it("tells a site's editors of rights and permissions ending, and which have ended", async () => {
    const print = await c.record(c.w.a1, "Invented print");
    expect(await whoHears("rights_ending")).toEqual([]);
    const right = (extra: Record<string, unknown>) =>
      c.call("POST", "/api/rights-records", "cataloger", {
        siteId: c.w.a1,
        rights: {
          kind: "right",
          type: "copyright",
          party: "Invented Maker",
          objects: [print],
          ...extra,
        },
      });
    const soon = await right({ endsOn: day(5), remindDays: 30 });
    expect(soon.status, soon.body).toBe(201);
    // One with no end is never told.
    expect((await right({})).status).toBe(201);
    expect(await whoHears("rights_ending")).toEqual([c.w.root, c.w.manager, c.w.cataloger]);
    expect(await told(c.w.cataloger, "rights_ending")).toMatchObject([
      { siteId: c.w.a1, count: 1, link: `/sites/${c.w.a1}/rights`, group: "due" },
    ]);
    expect((await told(c.w.cataloger, "rights_ending"))[0]?.detail).toBeUndefined();
    const gone = await right({ startsOn: day(-60), endsOn: day(-2), remindDays: 30 });
    expect(gone.status, gone.body).toBe(201);
    expect(await told(c.w.manager, "rights_ending")).toMatchObject([{ count: 2, detail: "late" }]);
  });

  it("tells again of rights once one has ended, though another ends later (S-1997)", async () => {
    const plate = await c.record(c.w.a1, "Invented plate");
    const right = async (startsOn: string, endsOn: string) => {
      const made = await c.call("POST", "/api/rights-records", "cataloger", {
        siteId: c.w.a1,
        rights: {
          kind: "right",
          type: "copyright",
          party: "Invented Engraver",
          objects: [plate],
          startsOn,
          endsOn,
          remindDays: 30,
        },
      });
      expect(made.status, made.body).toBe(201);
    };
    await right(day(-90), day(20));
    await clear(c.w.cataloger, "rights_ending");
    // The newest thing to have turned: this one ended yesterday.
    await right(day(-90), day(-1));
    expect(await active(c.w.cataloger, "rights_ending")).toMatchObject([{ detail: "late" }]);
  });

  it("tells those who may decide them of requests for copies, until each is answered", async () => {
    const map = await c.record(c.w.a1, "Invented map");
    const asked = await c.call("POST", "/api/reproduction-requests", "cataloger", {
      siteId: c.w.a1,
      request: {
        requester: "Invented Author",
        purpose: "publication",
        askedOn: today,
        items: [{ recordId: map, what: "Whole sheet" }],
      },
    });
    expect(asked.status, asked.body).toBe(201);
    // The cataloger who wrote it down can't approve it.
    expect(await whoHears("copy_requests")).toEqual([c.w.root, c.w.manager]);
    expect(await told(c.w.manager, "copy_requests")).toMatchObject([
      { siteId: c.w.a1, count: 1, link: `/sites/${c.w.a1}/copy-requests`, group: "review" },
    ]);
    const id = asked.json.id as string;
    const read = await c.call("GET", `/api/reproduction-requests/${id}`, "manager");
    const answered = await c.call("PUT", `/api/reproduction-requests/${id}`, "manager", {
      request: {
        ...(read.json.request as Record<string, unknown>),
        status: "refused",
        decidedOn: today,
        decision: "Too fragile to scan.",
      },
      expectedVersion: read.json.version,
    });
    expect(answered.status, answered.body).toBe(200);
    expect(await whoHears("copy_requests")).toEqual([]);
  });

  it("tells a site's editors of incidents still open", async () => {
    const cup = await c.record(c.w.a1, "Invented cup");
    const made = await c.call("POST", "/api/incidents", "cataloger", {
      siteId: c.w.a1,
      incident: {
        kind: "theft",
        summary: "Case forced overnight.",
        happenedOn: today,
        reportedBy: "Invented Guard",
        objects: [{ recordId: cup, outcome: "missing" }],
      },
    });
    expect(made.status, made.body).toBe(201);
    expect(await whoHears("incidents_open")).toEqual([c.w.root, c.w.manager, c.w.cataloger]);
    const [open] = await told(c.w.cataloger, "incidents_open");
    expect(open).toMatchObject({ siteId: c.w.a1, count: 1, link: `/sites/${c.w.a1}/incidents` });
    // It says nothing of what happened.
    expect(JSON.stringify(open)).not.toContain("forced");
  });

  it("tells of a loan whose last day is near, lent or borrowed, once something of it is owed", async () => {
    ok(
      await insertTemplateVersion(c.w.db, {
        key: "t-agent",
        organizationId: c.w.a,
        label: "Agent",
        appliesTo: ["agent"],
        fields: [field("rights", "rights")],
      }),
    );
    const museum = await makeAs(c.w, c.w.a, c.w.a1, {
      kind: "agent",
      agentType: "organization",
      title: "Invented Coastal Museum",
      templateKey: "t-agent",
      fields: {},
    });
    const lantern = await c.record(c.w.a1, "Invented brass lantern");
    const made = await c.call("POST", "/api/loans", "cataloger", {
      loan: {
        direction: "out",
        number: "LO-7",
        agentId: museum,
        beginOn: day(-30),
        endOn: day(2),
        status: "requested",
        statusOn: day(-31),
        items: [{ recordId: lantern }],
      },
    });
    expect(made.status, made.body).toBe(201);
    const loanId = (made.json.loan as { id: string }).id;
    // Only asked for, nothing is owed yet.
    expect(await whoHears("loan_due_soon")).toEqual([]);
    const loan = (await c.call("GET", `/api/loans/${loanId}`, "cataloger")).json.loan as Record<
      string,
      unknown
    >;
    const fields = { ...loan };
    delete fields.id;
    delete fields.organizationId;
    const agreed = await c.w.service.saveLoan(
      { ...as(c.w.cataloger), siteId: c.w.a1 },
      loanId,
      { ...fields, status: "agreed", statusOn: day(-30) },
      { expectedVersion: 1 },
    );
    expect(agreed.ok, JSON.stringify(agreed)).toBe(true);
    // Everyone who may see the loan; the other site's cataloger may not.
    const hearing = await whoHears("loan_due_soon");
    expect(hearing).toContain(c.w.cataloger);
    expect(hearing).not.toContain(c.w.other);
    expect(await told(c.w.cataloger, "loan_due_soon")).toMatchObject([
      { name: "LO-7", on: day(2), detail: "out", level: 1, link: `/loans/${loanId}` },
    ]);
    expect(JSON.stringify(await told(c.w.cataloger, "loan_due_soon"))).not.toContain("Coastal");
  });

  it("tells those who may take them in of a conservator's replies to a shared report", async () => {
    const quilt = await c.record(c.w.a1, "Invented quilt");
    const treated = await c.call("POST", `/api/records/${quilt}/treatments`, "root", {
      treatment: {
        proposedOn: "2026-11-01",
        proposal: "Stitch the corner",
        status: "proposed",
      },
    });
    expect(treated.status, treated.body).toBe(201);
    const treatmentId = (treated.json.treatment as { id: string }).id;
    const shared = ok(
      await c.w.service.shareReport(as(c.w.cataloger), {
        kind: "treatment",
        reportId: treatmentId,
        allowReply: true,
      }),
    );
    expect(await whoHears("report_replies")).toEqual([]);
    const sent = await c.w.service.replyToReport(
      shared.token,
      { name: "Invented Conservator", recommendations: "Keep it flat." },
      [],
    );
    expect(sent?.ok, JSON.stringify(sent)).toBe(true);
    expect(await whoHears("report_replies")).toEqual([c.w.root, c.w.manager, c.w.cataloger]);
    const [waiting] = await told(c.w.cataloger, "report_replies");
    expect(waiting).toMatchObject({
      count: 1,
      name: "Invented quilt",
      siteId: c.w.a1,
      link: `/sites/${c.w.a1}/records/${quilt}`,
      group: "review",
    });
    expect(JSON.stringify(waiting)).not.toContain("Conservator");
    const reply = ok(await c.w.service.reportReplies(as(c.w.cataloger), { recordId: quilt }))
      .replies[0];
    ok(await c.w.service.dismissReportReply(as(c.w.cataloger), reply?.id));
    expect(await whoHears("report_replies")).toEqual([]);
  });

  it("tells again of a second request and incident of the same day (S-1996)", async () => {
    const chart = await c.record(c.w.a1, "Invented chart");
    const ask = async (requester: string, askedOn: string) => {
      const made = await c.call("POST", "/api/reproduction-requests", "cataloger", {
        siteId: c.w.a1,
        request: {
          requester,
          purpose: "publication",
          askedOn,
          items: [{ recordId: chart, what: "All" }],
        },
      });
      expect(made.status, made.body).toBe(201);
    };
    await ask("Invented Reader", today);
    await clear(c.w.manager, "copy_requests");
    await ask("Another Reader", today);
    expect(await active(c.w.manager, "copy_requests")).toMatchObject([{ count: 2 }]);
    const damage = async (happenedOn: string) => {
      const made = await c.call("POST", "/api/incidents", "cataloger", {
        siteId: c.w.a1,
        incident: {
          kind: "theft",
          summary: "Invented loss.",
          happenedOn,
          reportedBy: "Invented Guard",
          objects: [{ recordId: chart, outcome: "missing" }],
        },
      });
      expect(made.status, made.body).toBe(201);
    };
    await damage(today);
    await clear(c.w.cataloger, "incidents_open");
    // Found out about later than it happened.
    await damage(day(-40));
    expect(await active(c.w.cataloger, "incidents_open")).toHaveLength(1);
  });
});
