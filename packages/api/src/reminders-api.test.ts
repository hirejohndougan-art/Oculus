// Renewal reminders over HTTP (T-142g2): the members due, and reminders
// queued only to members within the sender's reach with a saved email; a
// note longer than allowed refused; nobody without donors.edit sends any.
// Everything is invented; no mail leaves the test.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import type { MembershipReminderMailInput } from "./mail-messages.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let ada = "";
const sentMail: MembershipReminderMailInput[] = [];

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      memberships: {
        remind: (message) => {
          sentMail.push(message);
          return Promise.resolve();
        },
      },
    }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("donor", w.donor, w.a);
  await make("stranger", w.stranger, w.b);
  const me = { organizationId: w.a, actor: `user:${w.root}` };
  const saved = await w.service.saveTemplate(
    me,
    {
      key: "t-people",
      label: "People",
      appliesTo: ["agent"],
      fields: [
        {
          key: "note",
          label: "Note",
          kind: "text",
          visibility: "public",
          required: false,
          repeatable: false,
          inherited: false,
        },
      ],
    },
    { expectedVersion: 0 },
  );
  if (!saved.ok) throw new Error(JSON.stringify(saved.issues));
  const create = async (siteId: typeof w.a1, title: string) => {
    const made = await w.service.createRecord(
      { ...me, siteId },
      { kind: "agent", agentType: "person", title, templateKey: "t-people", fields: {} },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    return made.value.record.id;
  };
  ada = await create(w.a1, "Invented Ada Member");
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "POST" | "PUT",
  url: string,
  as: string | undefined,
  body?: unknown,
  ifMatch?: string,
) {
  const token = as === undefined ? undefined : (tokens[as] ?? "");
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      ...(token === undefined
        ? {}
        : {
            cookie: `${OCULUS_COOKIES.session}=${token}`,
            [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(ifMatch === undefined ? {} : { "if-match": ifMatch }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return {
    status: res.statusCode,
    body: res.body,
    etag: res.headers.etag,
    json: res.json<Record<string, unknown>>(),
  };
}

describe("renewal reminders (T-142g2)", () => {
  it("lists who is due and queues a reminder to each one reachable with an email", async () => {
    const me = { organizationId: w.a, actor: `user:${w.root}` };
    const level = await w.service.saveMembershipLevel(
      me,
      "family",
      { label: "Family", months: 12 },
      { expectedVersion: 0 },
    );
    if (!level.ok) throw new Error(JSON.stringify(level.issues));
    const made = await w.service.saveMembership(
      me,
      null,
      {
        agentId: ada,
        levelKey: "family",
        joinedOn: "2020-01-01",
        expiresOn: "2020-12-31",
        status: "active",
      },
      { expectedVersion: 0 },
    );
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    const id = made.value.membership.id;
    const due = await call("GET", "/api/memberships/due?days=30", "donor");
    expect(due.status).toBe(200);
    expect(due.body).toContain(id);
    // No email saved yet: skipped, nothing sent.
    const first = await call("POST", "/api/membership-reminders", "donor", {
      membershipIds: [id],
      note: "Renew at the desk.",
    });
    expect(first.json).toEqual({ sent: 0, skipped: [{ membershipId: id, why: "no_email" }] });
    const contact = await w.service.saveDonorContact(
      me,
      ada,
      { email: "Ada@Example.org" },
      { expectedVersion: 0 },
    );
    if (!contact.ok) throw new Error(JSON.stringify(contact.issues));
    const second = await call("POST", "/api/membership-reminders", "donor", {
      membershipIds: [id],
      note: "Renew at the desk.",
    });
    expect(second.json).toEqual({ sent: 1, skipped: [] });
    expect(sentMail).toEqual([
      {
        email: "ada@example.org",
        organizationName: "Invented Archive",
        levelName: "Family",
        expiresOn: "2020-12-31",
        note: "Renew at the desk.",
      },
    ]);
    expect(
      (
        await call("POST", "/api/membership-reminders", "donor", {
          membershipIds: [id],
          note: "x".repeat(2001),
        })
      ).status,
    ).toBe(422);
    expect(
      (await call("POST", "/api/membership-reminders", "cataloger", { membershipIds: [id] }))
        .status,
    ).toBe(403);
    expect(
      (await call("POST", "/api/membership-reminders", undefined, { membershipIds: [id] })).status,
    ).toBe(401);
    expect(sentMail).toHaveLength(1);
    // Recorded (S-303): who sent how many, and not again within a week.
    const batches = await call("GET", "/api/membership-reminders", "donor");
    expect((batches.json.batches as { count: number }[]).map((b) => b.count)).toEqual([1]);
    expect(batches.body).not.toContain("Renew at the desk");
    const again = await call("POST", "/api/membership-reminders", "donor", { membershipIds: [id] });
    expect(again.json).toEqual({
      sent: 0,
      skipped: [{ membershipId: id, why: "recently_reminded" }],
    });
    expect(sentMail).toHaveLength(1);
    const listed = await call("GET", "/api/memberships/due?days=30", "donor");
    expect(listed.body).toContain("lastRemindedAt");
  });
});
