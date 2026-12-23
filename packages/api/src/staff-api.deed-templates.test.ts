// Deed of gift templates over HTTP (T-069d, D-145, on D-139), against a
// fresh migrated database: the usual gates, copying a starter, saving with
// If-Match, approving only by Donor relations or a system manager signed in
// within 10 minutes, problems answered with 422, retired templates 409, a
// site's offered templates, and another organization's template answering
// the unknown path's 404 byte for byte. Every name here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, newRecordId, type OrganizationId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { fullSession, makeWorld, staleReauth, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import { grant } from "../../service/src/people.fixtures.js";

let w: World;
let app: FastifyInstance;
const logged: ApiLogRecord[] = [];
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld({ onError: serviceErrorLogger((r) => logged.push(r)) });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: (r) => logged.push(r) }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    const s = await fullSession(w.db, user, org);
    tokens[name] = s.token;
    return s.sessionId;
  };
  await make("root", w.root, w.a);
  await make("donor", w.donor, w.a);
  const stale = await make("staleDonor", w.donor, w.a);
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("stranger", w.stranger, w.b);
  // Donor relations in the other organization: sees its own templates only.
  const bDonor = await w.member(w.b, "InventedLibraryDonors");
  await grant(w.service, w.root, w.b, { userId: bDonor, role: "donor_relations", siteId: w.b1 });
  await make("bDonor", bDonor, w.b);
  await staleReauth(w.db, stale, 3600);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

interface Call {
  as?: string;
  body?: unknown;
  csrf?: boolean;
  headers?: Record<string, string>;
}

async function call(method: string, url: string, c: Call = {}) {
  const token = c.as === undefined ? undefined : tokens[c.as];
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin, ...c.headers };
  if (token !== undefined) headers.cookie = `${OCULUS_COOKIES.session}=${token}`;
  if ((c.csrf ?? method !== "GET") && token !== undefined) {
    headers[CSRF_HEADER] = csrfTokenFor(token) ?? "";
  }
  let payload: string | undefined;
  if (c.body !== undefined) {
    payload = JSON.stringify(c.body);
    headers["content-type"] = "application/json";
  }
  const res = await app.inject({
    method: method as "GET",
    url,
    headers,
    ...(payload === undefined ? {} : { payload }),
  });
  let json: unknown;
  try {
    json = JSON.parse(res.body);
  } catch {
    json = undefined;
  }
  return { status: res.statusCode, json: json as Record<string, unknown>, res };
}

function shape(r: Awaited<ReturnType<typeof call>>) {
  const headers = { ...r.res.headers };
  delete headers.date;
  return { status: r.status, body: r.res.body, headers };
}

const issueCodes = (r: Awaited<ReturnType<typeof call>>): string[] =>
  ((r.json.issues as { code: string }[] | undefined) ?? []).map((i) => i.code);

interface View {
  id: string;
  version: number;
  approvedVersion: number | null;
  status: string;
  title: string;
  template: Record<string, unknown>;
  problems: { code: string }[];
}
const viewOf = (r: Awaited<ReturnType<typeof call>>): View => r.json.template as View;

async function copyStarter(starter: string, as = "donor"): Promise<View> {
  const r = await call("POST", "/api/deed-templates", { as, body: { copyOf: { starter } } });
  expect(r.status).toBe(201);
  return viewOf(r);
}

describe("deed template routes: the usual gates", () => {
  it("need a session, and CSRF for every change", async () => {
    const id = newRecordId();
    for (const [method, url] of [
      ["GET", "/api/deed-templates"],
      ["GET", "/api/deed-templates/starters"],
      ["GET", "/api/deed-templates/starters/standard-deed"],
      ["POST", "/api/deed-templates"],
      ["GET", `/api/deed-templates/${id}`],
      ["PUT", `/api/deed-templates/${id}`],
      ["POST", `/api/deed-templates/${id}/approve`],
      ["POST", `/api/deed-templates/${id}/retire`],
      ["GET", `/api/sites/${w.a1}/deed-templates`],
      ["PUT", `/api/sites/${w.a1}/deed-templates`],
    ] as const) {
      expect([method, url, (await call(method, url)).status]).toEqual([method, url, 401]);
    }
    for (const [method, url] of [
      ["POST", "/api/deed-templates"],
      ["PUT", `/api/deed-templates/${id}`],
      ["POST", `/api/deed-templates/${id}/approve`],
      ["PUT", `/api/sites/${w.a1}/deed-templates`],
    ] as const) {
      const r = await call(method, url, { as: "donor", csrf: false, body: {} });
      expect([method, url, r.status]).toEqual([method, url, 403]);
    }
  });

  it("answer another organization's template, or none, as the unknown path's 404", async () => {
    const mine = await copyStarter("standard-deed");
    const unknown = await call("GET", `/api/deed-templates/${newRecordId()}`, { as: "bDonor" });
    expect(unknown.status).toBe(404);
    for (const url of [
      `/api/deed-templates/${mine.id}`,
      "/api/deed-templates/not-an-id",
      `/api/deed-templates/${mine.id}?version=9`,
    ]) {
      const r = await call("GET", url, { as: url.includes("version") ? "donor" : "bDonor" });
      expect([url, shape(r)]).toEqual([url, shape(unknown)]);
    }
    const put = await call("PUT", `/api/deed-templates/${mine.id}`, {
      as: "bDonor",
      headers: { "if-match": '"v1"' },
      body: { template: mine.template },
    });
    expect([put.status, put.json]).toEqual([404, { error: "not_found" }]);
    expect(
      (await call("GET", `/api/deed-templates/${mine.id}?version=x`, { as: "donor" })).status,
    ).toBe(400);
    // Someone with no donor access at all is refused before anything is looked up.
    expect((await call("GET", `/api/deed-templates/${mine.id}`, { as: "stranger" })).status).toBe(
      403,
    );
  });
});

describe("deed templates over HTTP", () => {
  it("copy a starter, save with If-Match, and approve only when recently signed in", async () => {
    const starters = await call("GET", "/api/deed-templates/starters", { as: "manager" });
    expect((starters.json.starters as { key: string }[]).map((s) => s.key)).toContain(
      "oral-history-narrator",
    );
    // One starter with its wording (S-475); an unknown one is 404, a cataloger 403.
    const one = await call("GET", "/api/deed-templates/starters/donor-keeps-copyright", {
      as: "manager",
    });
    expect(one.status).toBe(200);
    expect((one.json.starter as { key: string; template: { sections: unknown[] } }).key).toBe(
      "donor-keeps-copyright",
    );
    expect(
      (await call("GET", "/api/deed-templates/starters/no-such", { as: "manager" })).status,
    ).toBe(404);
    expect(
      (await call("GET", "/api/deed-templates/starters/standard-deed", { as: "cataloger" })).status,
    ).toBe(403);
    expect((await call("GET", "/api/deed-templates", { as: "cataloger" })).status).toBe(403);
    const made = await copyStarter("oral-history-narrator", "manager");
    expect(made).toMatchObject({
      status: "draft",
      version: 1,
      approvedVersion: null,
      problems: [],
    });
    const read = await call("GET", `/api/deed-templates/${made.id}`, { as: "donor" });
    expect([read.status, read.res.headers.etag]).toEqual([200, '"v1"']);
    // Saving needs If-Match.
    const edited = { ...made.template, title: "Invented oral history release" };
    expect(
      (
        await call("PUT", `/api/deed-templates/${made.id}`, {
          as: "manager",
          body: { template: edited },
        })
      ).status,
    ).toBe(428);
    const saved = await call("PUT", `/api/deed-templates/${made.id}`, {
      as: "manager",
      headers: { "if-match": '"v1"' },
      body: { template: edited },
    });
    expect([saved.status, saved.res.headers.etag, viewOf(saved).title]).toEqual([
      200,
      '"v2"',
      "Invented oral history release",
    ]);
    expect(
      (
        await call("PUT", `/api/deed-templates/${made.id}`, {
          as: "manager",
          headers: { "if-match": '"v1"' },
          body: { template: edited },
        })
      ).status,
    ).toBe(412);
    // Approving: not a site manager; not Donor relations signed in an hour ago.
    expect(
      (
        await call("POST", `/api/deed-templates/${made.id}/approve`, {
          as: "manager",
          headers: { "if-match": '"v2"' },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call("POST", `/api/deed-templates/${made.id}/approve`, {
          as: "staleDonor",
          headers: { "if-match": '"v2"' },
        })
      ).json,
    ).toEqual({ error: "reauthentication_required" });
    const approved = await call("POST", `/api/deed-templates/${made.id}/approve`, {
      as: "donor",
      headers: { "if-match": '"v2"' },
    });
    expect([approved.status, viewOf(approved).status, viewOf(approved).approvedVersion]).toEqual([
      200,
      "approved",
      2,
    ]);
    // Version 1 can still be read.
    expect(
      viewOf(await call("GET", `/api/deed-templates/${made.id}?version=1`, { as: "donor" })).title,
    ).toBe("Copy of Oral history release (narrator)");
  });

  it("answer approval problems with 422 and a retired template's changes with 409", async () => {
    const receipt = await copyStarter("temporary-receipt");
    const refused = await call("POST", `/api/deed-templates/${receipt.id}/approve`, {
      as: "root",
      headers: { "if-match": '"v1"' },
    });
    expect([refused.status, issueCodes(refused)]).toEqual([422, ["attorney_wording"]]);
    const retired = await call("POST", `/api/deed-templates/${receipt.id}/retire`, {
      as: "donor",
      headers: { "if-match": '"v1"' },
    });
    expect([retired.status, viewOf(retired).status]).toEqual([200, "retired"]);
    const save = await call("PUT", `/api/deed-templates/${receipt.id}`, {
      as: "donor",
      headers: { "if-match": '"v1"' },
      body: { template: receipt.template },
    });
    expect([save.status, save.json.error]).toEqual([409, "retired"]);
    const bad = await call("POST", "/api/deed-templates", {
      as: "donor",
      body: { template: { format: "nope" } },
    });
    expect([bad.status, issueCodes(bad)]).toEqual([422, ["not_a_deed_template"]]);
  });

  it("make a translation in the template's family (T-069f)", async () => {
    const english = await copyStarter("standard-deed");
    const r = await call("POST", `/api/deed-templates/${english.id}/translations`, {
      as: "donor",
      body: { language: "es" },
    });
    expect([r.status, r.res.headers.etag, viewOf(r).template.language]).toEqual([
      201,
      '"v1"',
      "es",
    ]);
    const again = await call("POST", `/api/deed-templates/${english.id}/translations`, {
      as: "donor",
      body: { language: "es" },
    });
    expect([again.status, issueCodes(again)]).toEqual([422, ["translation_exists"]]);
    const missing = await call("POST", `/api/deed-templates/${newRecordId()}/translations`, {
      as: "donor",
      body: { language: "es" },
    });
    expect([missing.status, missing.json]).toEqual([404, { error: "not_found" }]);
  });

  it("set the templates a site offers, for that site's managers", async () => {
    const a = await copyStarter("standard-deed");
    const set = await call("PUT", `/api/sites/${w.a1}/deed-templates`, {
      as: "manager",
      body: { templateIds: [a.id] },
    });
    expect([set.status, set.json]).toEqual([200, { templateIds: [a.id] }]);
    expect(
      (await call("GET", `/api/sites/${w.a1}/deed-templates`, { as: "manager" })).json,
    ).toEqual({ templateIds: [a.id] });
    for (const [who, site] of [
      ["manager", w.a2],
      ["donor", w.a1],
      ["stranger", w.a1],
    ] as const) {
      const r = await call("GET", `/api/sites/${site}/deed-templates`, { as: who });
      expect([who, site, r.status]).toEqual([who, site, 404]);
    }
    const extra = await call("PUT", `/api/sites/${w.a1}/deed-templates`, {
      as: "manager",
      body: { templateIds: [], all: true },
    });
    expect(extra.status).toBe(422);
  });
});

describe("links that open the deed form for one donor (T-067d1, D-160)", () => {
  it("are made, listed and revoked by donor staff; the secret shows once, in the query string", async () => {
    const made = await copyStarter("standard-deed", "donor");
    const approved = await call("POST", `/api/deed-templates/${made.id}/approve`, {
      as: "donor",
      headers: { "if-match": `"v${String(made.version)}"` },
    });
    expect(approved.status).toBe(200);
    expect(
      (
        await call("POST", "/api/deed-form-links", {
          as: "cataloger",
          body: { siteId: w.a1, templateId: made.id },
        })
      ).status,
    ).toBe(403);
    const link = await call("POST", "/api/deed-form-links", {
      as: "donor",
      body: { siteId: w.a1, templateId: made.id, note: "For Invented Ada Example", days: 7 },
    });
    expect(link.status).toBe(201);
    expect(link.res.headers["cache-control"]).toBe("no-store");
    const path = link.json.path as string;
    expect(path).toMatch(/^\/deed-of-gift\/link\?t=[A-Za-z0-9_-]{43}$/);
    const id = (link.json.link as { id: string }).id;
    const listed = await call("GET", "/api/deed-form-links", { as: "donor" });
    expect(listed.status).toBe(200);
    expect(listed.res.body).not.toContain(path.slice(path.indexOf("=") + 1));
    expect((listed.json.links as { id: string; note: string }[])[0]).toMatchObject({
      id,
      note: "For Invented Ada Example",
    });
    // Another organization's people never see it.
    expect(
      JSON.stringify((await call("GET", "/api/deed-form-links", { as: "stranger" })).json),
    ).not.toContain(id);
    // Another organization's donor staff: no such link there.
    expect((await call("POST", `/api/deed-form-links/${id}/revoke`, { as: "bDonor" })).status).toBe(
      404,
    );
    const revoked = await call("POST", `/api/deed-form-links/${id}/revoke`, { as: "donor" });
    expect(revoked.status).toBe(200);
    expect((revoked.json.link as { revokedAt: string | null }).revokedAt).not.toBeNull();
    const again = await call("POST", `/api/deed-form-links/${id}/revoke`, { as: "donor" });
    expect([again.status, again.json.error]).toEqual([409, "link_closed"]);
    const bad = await call("POST", "/api/deed-form-links", {
      as: "donor",
      body: { siteId: w.a1, templateId: made.id, days: 90 },
    });
    expect([bad.status, issueCodes(bad)]).toEqual([422, ["invalid_days"]]);
  });
});
