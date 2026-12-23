// The staff EAC-CPF export (T-136c1, D-302): an agent the person may read, as
// EAC-CPF 2.0 or 1.x, as a download, naming related agents only when the
// person sees them on the working site. Every person here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  EAC_CPF_2_NS,
  csrfTokenFor,
  ISAAR_CPF_AGENT_PRESET,
  readEacCpf,
  standardPreset,
  templateFromPreset,
  type OrganizationId,
  type RecordId,
  type UserId,
} from "@oculus/core";
import { insertTemplateVersion } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { actorOf, fullSession, makeAs, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let jane = "";
let ann = "";
let secret = "";
let lantern = "";

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      rateLimits: { import: 1000, ead: 1000 },
    }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("cataloger", w.cataloger, w.a);
  await make("other", w.other, w.a);
  await make("stranger", w.stranger, w.b);
  ok(await insertTemplateVersion(w.db, ok(templateFromPreset(ISAAR_CPF_AGENT_PRESET, w.a))));
  const agent = (title: string, fields: Record<string, unknown> = {}) => ({
    kind: "agent",
    agentType: "person",
    title,
    templateKey: ISAAR_CPF_AGENT_PRESET.key,
    fields: { dates_of_existence: "1880/1950", ...fields },
  });
  ann = await makeAs(w, w.a, w.a1, agent("Example, Ann"));
  secret = await makeAs(w, w.a, w.a2, agent("Invented site-two spouse"));
  jane = await makeAs(
    w,
    w.a,
    w.a1,
    agent("Example, Jane, 1880-1950", {
      history: "Taught at an invented school.",
      sources: "Invented informant notes",
      children: [{ recordId: ann, label: "Ann" }],
      spouses: [{ recordId: secret, label: "Private label" }],
    }),
  );
  ok(
    await insertTemplateVersion(w.db, ok(templateFromPreset(standardPreset("isdf-function"), w.a))),
  );
  const fn = (title: string, site: string, fields: Record<string, unknown> = {}) =>
    makeAs(w, w.a, site as never, {
      kind: "event",
      title,
      templateKey: "isdf-function",
      fields: { carried_out_by: [{ recordId: jane, label: "Jane" }], ...fields },
    });
  await fn("Teaching", w.a1, { dates: "1901/1945", description: "Taught an invented class." });
  await fn("Site-two work", w.a2);
  // An event that names her another way isn't a function she carried out.
  await makeAs(w, w.a, w.a1, {
    kind: "event",
    title: "Someone else's work",
    templateKey: "isdf-function",
    fields: { carried_out_by: [{ recordId: ann, label: "Ann" }] },
  });
  lantern = await makeAs(w, w.a, w.a1, {
    kind: "object",
    title: "Invented lantern",
    templateKey: "t-object",
    fields: { note: "Tin." },
  });
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function get(url: string, as: string, site = w.a1) {
  const res = await app.inject({
    method: "GET",
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${tokens[as] ?? ""}`,
      [SITE_HEADER]: site,
    },
  });
  return res;
}

describe("the staff EAC-CPF export", () => {
  it("downloads an agent as EAC-CPF 2.0, staff fields included, related agents seen here only", async () => {
    const res = await get(`/api/records/${jane}/eac-cpf`, "cataloger");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/^attachment/);
    const read = ok(readEacCpf(res.body));
    expect(read.version).toBe("2");
    expect(read.record).toMatchObject({
      entityType: "person",
      authorizedName: "Example, Jane, 1880-1950",
      existDates: "1880/1950",
      history: "Taught at an invented school.",
      sources: ["Invented informant notes"],
      relations: [{ name: "Example, Ann", field: "children" }],
      describedFunctions: [
        { term: "Teaching", dates: "1901/1945", note: "Taught an invented class." },
      ],
    });
    expect(res.body).not.toContain("Someone else");
    expect(res.body).not.toMatch(/site-two|Private label/);
  });

  it("writes EAC-CPF 1.x when asked, and refuses other versions", async () => {
    const res = await get(`/api/records/${jane}/eac-cpf?version=1`, "cataloger");
    expect(ok(readEacCpf(res.body)).version).toBe("1");
    expect((await get(`/api/records/${jane}/eac-cpf?version=3`, "cataloger")).statusCode).toBe(400);
  });

  it("refuses a record that isn't an agent, and agents the person can't read", async () => {
    expect((await get(`/api/records/${lantern}/eac-cpf`, "cataloger")).statusCode).toBe(422);
    expect((await get(`/api/records/${jane}/eac-cpf`, "other", w.a2)).statusCode).toBe(404);
    expect((await get(`/api/records/${jane}/eac-cpf`, "stranger", w.b1)).statusCode).toBe(404);
  });
});

const FILE = `<?xml version="1.0" encoding="UTF-8"?>
<eac xmlns="${EAC_CPF_2_NS}">
  <control maintenanceStatus="new">
    <recordId>inv-9</recordId>
    <maintenanceAgency><agencyName>Elsewhere</agencyName></maintenanceAgency>
    <maintenanceHistory><maintenanceEvent maintenanceEventType="created"><agent agentType="human">x</agent><eventDateTime>2020</eventDateTime></maintenanceEvent></maintenanceHistory>
  </control>
  <cpfDescription>
    <identity>
      <entityType value="person"/>
      <nameEntry status="authorized"><part>Example, Ann</part></nameEntry>
    </identity>
    <description>
      <existDates><dateRange><fromDate standardDate="1910">1910</fromDate><toDate standardDate="1990">1990</toDate></dateRange></existDates>
      <biogHist><p>Imported life.</p></biogHist>
    </description>
    <relations><relation><targetEntity targetType="person"><part>Example, Jane</part></targetEntity><relationType>parent</relationType></relation></relations>
  </cpfDescription>
</eac>`;

async function post(path: string, as: string, payload: string | Buffer, csrf = true) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method: "POST",
    url: path,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: w.a1,
      "content-type": "application/octet-stream",
      ...(csrf ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
    },
    payload,
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

const T = `template=${ISAAR_CPF_AGENT_PRESET.key}`;

describe("EAC-CPF import (T-136b)", () => {
  it("plans without writing: the draft, the notices and a likely duplicate", async () => {
    const r = await post(`/api/eac-cpf/plan?${T}`, "cataloger", FILE);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({
      version: "2",
      title: "Example, Ann",
      agentType: "person",
      fields: { dates_of_existence: "1910/1990", history: "Imported life." },
      duplicates: [{ recordId: ann, title: "Example, Ann" }],
    });
    const notices = r.json.notices as { code: string; message: string }[];
    expect(
      notices.some(
        (n) => n.code === "relation_to_link" && n.message.includes("parent Example, Jane"),
      ),
    ).toBe(true);
  });

  it("finds a likely duplicate through an honorific", async () => {
    const r = await post(
      `/api/eac-cpf/plan?${T}`,
      "cataloger",
      FILE.replace("<part>Example, Ann</part>", "<part>Dr. Example, Ann</part>"),
    );
    expect(r.json.duplicates).toEqual([{ recordId: ann, title: "Example, Ann" }]);
  });

  it("imports one new draft on the working site, never over an existing record", async () => {
    const r = await post(`/api/eac-cpf?${T}`, "cataloger", FILE);
    expect(r.status).toBe(201);
    const id = r.json.recordId as string;
    expect(id).not.toBe(ann);
    const read = ok(
      await w.service.readRecord({ organizationId: w.a, actor: actorOf(w.root) }, id as RecordId),
    );
    expect(read.state).toBe("draft");
    expect(read.record.title).toBe("Example, Ann");
    expect(read.record.siteId).toBe(w.a1);
  });

  it("makes a draft of each function the file describes, only when asked (S-635)", async () => {
    const file = FILE.replace("Example, Ann</part>", "Invented Ferry Board</part>").replace(
      "<existDates>",
      `<functions>
        <function><term>Ferry crossings</term><dateRange><fromDate standardDate="1912">1912</fromDate></dateRange><descriptiveNote><p>Ran the ferry.</p></descriptiveNote></function>
        <function><term>teaching</term><descriptiveNote><p>Again.</p></descriptiveNote></function>
        <function><term>Tolls</term></function>
      </functions><existDates>`,
    );
    const plan = await post(`/api/eac-cpf/plan?${T}`, "cataloger", file);
    expect(plan.json).toMatchObject({
      fields: {
        functions: [{ label: "Tolls" }, { label: "Ferry crossings" }, { label: "teaching" }],
      },
      functions: [
        { title: "Ferry crossings", recordId: null },
        { title: "teaching", recordId: expect.any(String) as string },
      ],
      functionTemplate: { key: "isdf-function" },
    });
    const events = async () =>
      (await w.service.listAuthorities(
        { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 },
        { kind: "event", limit: 100 },
      )) as { ok: true; value: { authorities: { recordId: string; title: string }[] } };
    const before = (await events()).value.authorities.length;
    expect((await post(`/api/eac-cpf?${T}`, "cataloger", file)).json.functionsMade).toBe(0);
    expect((await events()).value.authorities).toHaveLength(before);

    const r = await post(`/api/eac-cpf?${T}&functions=isdf-function`, "cataloger", file);
    expect(r.status).toBe(201);
    expect(r.json.functionsMade).toBe(1);
    expect(r.json.functionProblems).toEqual([
      expect.stringContaining('"teaching" is already here'),
    ]);
    const after = (await events()).value.authorities;
    expect(after).toHaveLength(before + 1);
    const made = after.find((e) => e.title === "Ferry crossings");
    const read = ok(
      await w.service.readRecord(
        { organizationId: w.a, actor: actorOf(w.root) },
        made?.recordId as RecordId,
      ),
    );
    expect(read.state).toBe("draft");
    expect(read.record.fields).toMatchObject({
      carried_out_by: [{ recordId: r.json.recordId }],
      dates: "1912/..",
      description: "Ran the ferry.",
    });
    // And back out again, with the agent.
    const out = await get(`/api/records/${String(r.json.recordId)}/eac-cpf`, "cataloger");
    expect(ok(readEacCpf(out.body)).record).toMatchObject({
      functions: ["Tolls"],
      describedFunctions: [{ term: "Ferry crossings", dates: "1912/..", note: "Ran the ferry." }],
    });
    // Only a template for functions.
    for (const [key, status] of [
      ["t-object", 422],
      ["../x", 400],
    ] as const) {
      const bad = await post(`/api/eac-cpf?${T}&functions=${key}`, "cataloger", file);
      expect(bad.status).toBe(status);
    }
  });

  it("refuses hostile, foreign and wrong files, wrong templates, no CSRF and people who may not make records", async () => {
    const xxe = `<?xml version="1.0"?><!DOCTYPE eac [<!ENTITY x SYSTEM "file:///etc/passwd">]><eac xmlns="${EAC_CPF_2_NS}">&x;</eac>`;
    expect((await post(`/api/eac-cpf/plan?${T}`, "cataloger", xxe)).status).toBe(422);
    expect((await post(`/api/eac-cpf/plan?${T}`, "cataloger", "<ead/>")).status).toBe(422);
    expect((await post("/api/eac-cpf/plan?template=t-object", "cataloger", FILE)).status).toBe(422);
    expect((await post("/api/eac-cpf/plan?template=../x", "cataloger", FILE)).status).toBe(400);
    expect((await post(`/api/eac-cpf?${T}`, "cataloger", FILE, false)).status).toBe(403);
    expect(
      (await post(`/api/eac-cpf/plan?${T}`, "cataloger", Buffer.alloc(5 * 1024 * 1024 + 10, 32)))
        .status,
    ).toBe(413);
    expect((await post(`/api/eac-cpf?${T}`, "stranger", FILE)).status).not.toBe(201);
  });
});
