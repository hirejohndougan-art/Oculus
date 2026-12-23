// A loan's papers and reminders over HTTP (S-472, D-690): the wording saved
// from the version read, one loan's agreement, the loans due back, one email
// to each member of staff who may change them, and a clear refusal without
// mail. Every person, loan and record here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { insertTemplateVersion } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import type { LoanReminderMailInput } from "./mail-messages.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  field,
  fullSession,
  makeAs,
  makeObject,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";

const ORIGIN = "http://localhost";
let w: World;
let silent: FastifyInstance;
let mailing: FastifyInstance;
const queued: LoanReminderMailInput[] = [];
const tokens: Record<string, string> = {};
let loanId = "";
const day = (n: number): string => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function call(
  method: "GET" | "POST" | "PUT",
  url: string,
  as: string,
  body?: unknown,
  headers: Record<string, string> = {},
  server = mailing,
) {
  const token = tokens[as] ?? "";
  const r = await server.inject({
    method,
    url,
    headers: {
      origin: ORIGIN,
      host: "localhost",
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...headers,
    },
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
  return { status: r.statusCode, headers: r.headers, json: r.json<Record<string, unknown>>() };
}

beforeAll(async () => {
  w = await makeWorld();
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-agent",
      organizationId: w.a,
      label: "Agent",
      appliesTo: ["agent"],
      fields: [field("rights", "rights")],
    }),
  );
  const shared = {
    db: w.db,
    service: w.service,
    log: () => undefined,
    rateLimits: { write: 10_000, read: 10_000 },
  };
  const env = { OCULUS_ORIGINS: ORIGIN };
  silent = await buildServer({ env, logger: false, routes: staffApiRoutes(shared) });
  mailing = await buildServer({
    env,
    logger: false,
    routes: staffApiRoutes({
      ...shared,
      loans: {
        remind: (message) => {
          queued.push(message);
          return Promise.resolve();
        },
      },
    }),
  });
  for (const [name, user] of [
    ["root", w.root],
    ["cataloger", w.cataloger],
    ["reader", w.reader],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, w.a)).token;
  }
  const borrower = await makeAs(w, w.a, w.a1, {
    kind: "agent",
    agentType: "organization",
    title: "Invented Coastal Museum",
    templateKey: "t-agent",
    fields: {},
  });
  const lantern = (await makeObject(w, w.a, w.a1, "An invented brass lantern")).id;
  // Exactly what the "Lend an item" wizard sends.
  const made = await call("POST", "/api/loans", "cataloger", {
    loan: {
      direction: "out",
      number: "LO-1",
      agentId: borrower,
      beginOn: day(-30),
      endOn: day(10),
      status: "requested",
      statusOn: day(-31),
      items: [{ recordId: lantern }],
    },
  });
  expect(made.status, JSON.stringify(made.json)).toBe(201);
  loanId = (made.json.loan as { id: string }).id;
}, 120_000);

afterAll(async () => {
  await silent.close();
  await mailing.close();
  await w.db.close();
  await w.testDb.drop();
});

describe("a loan's papers over the staff API (S-472)", () => {
  it("saves the wording from the version read, and fills a loan's agreement from it", async () => {
    const path = "/api/loan-agreement-wordings/out";
    const read = await call("GET", "/api/loan-agreement-wordings", "root");
    expect(read.status).toBe(200);
    expect(read.json.mayChange).toBe(true);
    expect((await call("GET", "/api/loan-agreement-wordings", "reader")).status).toBe(403);
    const body = { body: "{{organization}} lends to {{other_party}}." };
    expect((await call("PUT", path, "root", body)).status).toBe(428);
    expect((await call("PUT", path, "root", body, { "if-none-match": '"v1"' })).status).toBe(400);
    expect((await call("PUT", path, "cataloger", body, { "if-none-match": "*" })).status).toBe(403);
    const saved = await call("PUT", path, "root", body, { "if-none-match": "*" });
    expect([saved.status, saved.headers.etag]).toEqual([200, '"v1"']);
    expect((await call("PUT", path, "root", body, { "if-none-match": "*" })).status).toBe(412);
    const bad = await call("PUT", path, "root", { body: "{{no}}" }, { "if-match": '"v1"' });
    expect(bad.status).toBe(422);
    const paper = await call("GET", `/api/loans/${loanId}/agreement`, "cataloger");
    expect(paper.json).toMatchObject({
      wordingVersion: 1,
      items: [{ title: "An invented brass lantern" }],
    });
    expect((paper.json.paragraphs as string[])[0]).toContain("lends to Invented Coastal Museum.");
    expect((await call("GET", `/api/loans/${loanId}/agreement`, "reader")).status).toBe(403);
    expect(
      (await call("GET", "/api/loans/018f0000-0000-7000-8000-00000000abcd/agreement", "root"))
        .status,
    ).toBe(404);
  });

  it("lists what is due back and emails the staff who may change it, once a week", async () => {
    expect((await call("GET", "/api/loans/due", "reader")).json).toEqual({
      loans: [],
      canRemind: true,
    });
    // Agreed now: something is owed.
    const loan = (await call("GET", `/api/loans/${loanId}`, "cataloger")).json.loan as Record<
      string,
      unknown
    >;
    const { id, organizationId, ...fields } = loan;
    expect([id, typeof organizationId]).toEqual([loanId, "string"]);
    const agreed = await call(
      "PUT",
      `/api/loans/${loanId}`,
      "cataloger",
      { loan: { ...fields, status: "agreed", statusOn: day(-30) } },
      { "if-match": '"v1"' },
    );
    expect(agreed.status, JSON.stringify(agreed.json)).toBe(200);
    const due = await call("GET", "/api/loans/due?withinDays=14", "reader");
    expect(due.json.loans).toMatchObject([{ loanId, number: "LO-1", owed: 1, overdue: false }]);
    expect(
      (await call("GET", "/api/loans/due", "reader", undefined, {}, silent)).json.canRemind,
    ).toBe(false);
    for (const q of ["x", "-1", "9999"]) {
      expect((await call("GET", `/api/loans/due?withinDays=${q}`, "reader")).status).toBe(400);
    }

    const send = (as: string, body: unknown, server = mailing) =>
      call("POST", "/api/loan-reminders", as, body, {}, server);
    expect((await send("root", { loanIds: [loanId] }, silent)).status).toBe(409);
    expect((await send("root", { loanIds: [loanId], note: 7 })).status).toBe(422);
    expect((await send("root", { loanIds: [] })).status).toBe(422);
    expect((await send("reader", { loanIds: [loanId] })).json).toEqual({
      sent: 0,
      reminded: 0,
      skipped: [{ loanId, why: "not_found" }],
    });
    expect(queued).toEqual([]);
    const sent = await send("cataloger", { loanIds: [loanId], note: "Courier on Friday" });
    expect(sent.status).toBe(200);
    expect(sent.json).toMatchObject({ reminded: 1, skipped: [], sent: queued.length });
    expect(queued.length).toBeGreaterThan(0);
    expect(queued[0]).toMatchObject({
      note: "Courier on Friday",
      loans: [{ number: "LO-1", direction: "out", endOn: day(10), owed: 1 }],
    });
    expect(JSON.stringify(queued)).not.toContain("Coastal");
    expect((await send("cataloger", { loanIds: [loanId] })).json).toMatchObject({
      reminded: 0,
      skipped: [{ loanId, why: "recently_reminded" }],
    });
  });
});
