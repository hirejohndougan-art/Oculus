// A site's Public submissions over the staff API (T-088h3a, D-173) against
// a fresh migrated database: listed newest first, by status and in pages;
// read one; marked read or archived; only for the site's managers (a
// cataloger, another site's manager, another organization: 404); another
// site's submission answers as a missing one; a draft record made from one
// (T-165b) and listed. Every name, address and
// message is invented.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId } from "@oculus/core";
import { PUBLIC_FORM_ACTOR } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { submissionCursor } from "./submissions-api.js";
import { actorOf, fullSession, makeWorld, ok, type World } from "./staff-api.fixtures.js";

/** A new form seal's nonce (S-413: the public form always sends one, D-400). */
const fresh = (): string => randomBytes(16).toString("hex");

const ORIGIN = "http://localhost";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
const ids: string[] = [];
let otherSiteSubmission = "";

function call(
  method: "GET" | "PUT" | "POST",
  url: string,
  as: string,
  options: { body?: Record<string, unknown>; csrf?: boolean; site?: string } = {},
) {
  const token = tokens[as] ?? "";
  const headers: Record<string, string> = {
    host: "localhost",
    origin: ORIGIN,
    ...(token === "" ? {} : { cookie: `${OCULUS_COOKIES.session}=${token}` }),
    ...(options.site === undefined ? {} : { [SITE_HEADER]: options.site }),
  };
  if (method !== "GET" && options.csrf !== false && token !== "") {
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  let payload: string | undefined;
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(options.body);
  }
  return app.inject({ method, url, headers, ...(payload === undefined ? {} : { payload }) });
}

async function formPage(siteId: World["a1"]): Promise<string> {
  const page = newRecordId();
  const as = { organizationId: w.a, actor: actorOf(w.root) };
  ok(
    await w.service.saveSitePagesDraft(
      as,
      siteId,
      {
        pages: [
          {
            id: page,
            title: "Write to us",
            address: "/write",
            blocks: [{ type: "form", kind: "contact" }],
          },
        ],
      },
      { expectedVersion: 0 },
    ),
  );
  ok(await w.service.publishSiteDesign(as, siteId));
  return page;
}

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: { OCULUS_ORIGINS: ORIGIN },
    logger: false,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      rateLimits: { write: 10_000, read: 10_000 },
    }),
  });
  for (const [name, user, org] of [
    ["root", w.root, w.a],
    ["manager", w.manager, w.a],
    ["cataloger", w.cataloger, w.a],
    ["stranger", w.stranger, w.b],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
  const page = await formPage(w.a1);
  const other = await formPage(w.a2);
  const visitor = { organizationId: w.a, actor: PUBLIC_FORM_ACTOR };
  for (const n of [1, 2, 3]) {
    const r = ok(
      await w.service.receivePublicSubmission(
        visitor,
        w.a1,
        page,
        {
          name: `Invented Visitor ${String(n)}`,
          email: `visitor${String(n)}@example.org`,
          message: `Do you hold the invented <mill> ledgers, part ${String(n)}?`,
        },
        fresh(),
      ),
    );
    ids.push(r.id);
  }
  otherSiteSubmission = ok(
    await w.service.receivePublicSubmission(
      visitor,
      w.a2,
      other,
      {
        name: "Invented Other",
        email: "other@example.org",
        message: "Another site's question.",
      },
      fresh(),
    ),
  ).id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

const base = () => `/api/sites/${w.a1}/submissions`;

describe("a site's Public submissions over HTTP (T-088h3a)", () => {
  it("lists them newest first, in pages, with their answers as sent", async () => {
    const all = await call("GET", base(), "manager");
    expect(all.statusCode, all.body).toBe(200);
    const body = all.json<{ submissions: { id: string; answers: unknown }[]; next: unknown }>();
    expect(body.submissions.map((s) => s.id)).toEqual([...ids].reverse());
    expect(body.next).toBeNull();
    expect(body.submissions[0]).toMatchObject({
      kind: "contact",
      status: "new",
      statusChangedAt: null,
      answers: {
        name: "Invented Visitor 3",
        email: "visitor3@example.org",
        message: "Do you hold the invented <mill> ledgers, part 3?",
      },
    });
    expect(all.body).not.toContain(otherSiteSubmission);
    const first = await call("GET", `${base()}?limit=2`, "manager");
    const page1 = first.json<{ submissions: { id: string }[]; next: string }>();
    expect(page1.submissions.map((s) => s.id)).toEqual([ids[2], ids[1]]);
    expect(typeof page1.next).toBe("string");
    const second = await call(
      "GET",
      `${base()}?limit=2&before=${encodeURIComponent(page1.next)}`,
      "manager",
    );
    expect(
      second.json<{ submissions: { id: string }[]; next: unknown }>().submissions.map((s) => s.id),
    ).toEqual([ids[0]]);
    for (const bad of ["?limit=0", "?limit=1000", "?before=nonsense", "?status=deleted"]) {
      expect([bad, (await call("GET", `${base()}${bad}`, "manager")).statusCode]).toEqual([
        bad,
        bad === "?status=deleted" ? 422 : 400,
      ]);
    }
  });

  it("reads one, and marks it read, then archived, listed by status", async () => {
    const id = ids[0] ?? "";
    const one = await call("GET", `${base()}/${id}`, "manager");
    expect([one.statusCode, one.json<{ submission: { id: string } }>().submission.id]).toEqual([
      200,
      id,
    ]);
    const read = await call("PUT", `${base()}/${id}/status`, "manager", {
      body: { status: "read" },
    });
    expect(read.statusCode, read.body).toBe(200);
    expect(read.json<{ submission: { status: string } }>().submission.status).toBe("read");
    const archived = await call("PUT", `${base()}/${id}/status`, "manager", {
      body: { status: "archived" },
    });
    expect(archived.json<{ submission: { status: string } }>().submission.status).toBe("archived");
    const listed = await call("GET", `${base()}?status=archived`, "manager");
    expect(listed.json<{ submissions: { id: string }[] }>().submissions.map((s) => s.id)).toEqual([
      id,
    ]);
    const bad = await call("PUT", `${base()}/${id}/status`, "manager", {
      body: { status: "deleted" },
    });
    expect(bad.statusCode).toBe(422);
    const extra = await call("PUT", `${base()}/${id}/status`, "manager", {
      body: { status: "read", answers: {} },
    });
    expect(extra.statusCode).toBe(422);
  });

  it("answers another site's submission, or one that doesn't exist, as missing", async () => {
    const missing = await call("GET", `${base()}/00000000-0000-4000-8000-000000000999`, "manager");
    expect(missing.statusCode).toBe(404);
    for (const path of [`${base()}/${otherSiteSubmission}`, `${base()}/not-an-id`]) {
      const r = await call("GET", path, "root");
      expect([path, r.statusCode, r.body]).toEqual([path, 404, missing.body]);
    }
    const mark = await call("PUT", `${base()}/${otherSiteSubmission}/status`, "root", {
      body: { status: "read" },
    });
    expect(mark.statusCode).toBe(404);
  });

  it("is for the site's managers only, with a session and CSRF", async () => {
    for (const [as, site] of [
      ["cataloger", w.a1],
      ["manager", w.a2],
      ["stranger", w.a1],
    ] as const) {
      const r = await call("GET", `/api/sites/${site}/submissions`, as);
      expect([as, site, r.statusCode]).toEqual([as, site, 404]);
      expect(r.body).not.toContain("example.org");
    }
    expect((await call("GET", base(), "nobody")).statusCode).toBe(401);
    const noCsrf = await call("PUT", `${base()}/${ids[1] ?? ""}/status`, "manager", {
      body: { status: "read" },
      csrf: false,
    });
    expect(noCsrf.statusCode).toBe(403);
  });
});

describe("a draft record from a submission over HTTP (T-165b)", () => {
  it("is made by a site manager working in the site, and listed with the submission", async () => {
    const id = ids[2] ?? "";
    ok(
      await w.service.saveTemplate(
        { organizationId: w.a, actor: actorOf(w.root) },
        {
          key: "t-letter",
          label: "Invented letter",
          appliesTo: ["object"],
          fields: [
            {
              key: "note",
              label: "Note",
              kind: "long_text",
              visibility: "public",
              required: false,
              repeatable: false,
              inherited: false,
            },
          ],
        },
        { expectedVersion: 0 },
      ),
    );
    const request = { kind: "object", templateKey: "t-letter", fields: { note: "message" } };
    // The sender's name into a public field: refused.
    const leak = await call("POST", `${base()}/${id}/draft-record`, "manager", {
      body: { ...request, fields: { note: "name" } },
      site: w.a1,
    });
    expect(leak.statusCode).toBe(422);
    const made = await call("POST", `${base()}/${id}/draft-record`, "manager", {
      body: request,
      site: w.a1,
    });
    expect(made.statusCode, made.body).toBe(201);
    const recordId = made.json<{ recordId: string }>().recordId;
    const listed = await call("GET", `${base()}/${id}/records`, "manager", { site: w.a1 });
    expect(
      listed.json<{ records: { recordId: string }[] }>().records.map((r) => r.recordId),
    ).toEqual([recordId]);
    // Unknown keys, another site's submission, and a cataloger: refused.
    expect(
      (
        await call("POST", `${base()}/${id}/draft-record`, "manager", {
          body: { ...request, publish: true },
          site: w.a1,
        })
      ).statusCode,
    ).toBe(422);
    expect(
      (
        await call("POST", `${base()}/${otherSiteSubmission}/draft-record`, "root", {
          body: request,
          site: w.a1,
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await call("GET", `${base()}/${id}/records`, "cataloger", { site: w.a1 })).statusCode,
    ).toBe(404);
  });
});

describe("submissionCursor", () => {
  it("splits a page's place at its last ~, and refuses anything else", () => {
    expect(submissionCursor(undefined)).toBeUndefined();
    expect(submissionCursor("2026-11-30T10:00:00.123456Z~abc")).toEqual({
      receivedAt: "2026-11-30T10:00:00.123456Z",
      id: "abc",
    });
    for (const bad of ["", "~abc", "abc~", "nothing"]) {
      expect(() => submissionCursor(bad)).toThrow();
    }
  });
});
