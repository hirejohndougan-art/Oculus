// The NAGPRA switch and mark over HTTP (T-171b1, D-602): a system manager
// turns the tools on and marks a record; a cataloger can't read or set the
// mark; a bad category is a field error. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { endSession, insertTemplateVersion } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, fileRefusal, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let basket = "";

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  await make("stranger", w.stranger, w.b);
  const made = await w.service.createRecord(
    { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 },
    {
      kind: "archival_unit",
      level: "item",
      title: "Invented woven basket",
      templateKey: "t-unit",
      fields: {},
    },
  );
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  basket = made.value.record.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "PUT" | "POST" | "DELETE",
  url: string,
  as: string,
  body?: unknown,
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url,
    headers: {
      origin: SAME_ORIGIN.origin,
      [SITE_HEADER]: w.a1,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [CSRF_HEADER]: csrfTokenFor(token) ?? "",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

const codes = (r: { json: Record<string, unknown> }) =>
  ((r.json.issues ?? []) as { code: string }[]).map((i) => i.code);

describe("the NAGPRA mark over HTTP (T-171b1)", () => {
  it("is turned on and set by a system manager, refused to a cataloger", async () => {
    const path = `/api/records/${basket}/nagpra`;
    expect((await call("PUT", "/api/nagpra/settings", "cataloger", { enabled: true })).status).toBe(
      403,
    );
    const on = await call("PUT", "/api/nagpra/settings", "root", { enabled: true });
    expect(on.status).toBe(200);
    expect(on.json).toEqual({ enabled: true, canChange: true });
    expect((await call("GET", "/api/nagpra/settings", "cataloger")).json).toMatchObject({
      enabled: true,
      canChange: false,
    });
    const bad = await call("PUT", path, "root", { mark: { category: "pottery" } });
    expect(bad.status).toBe(422);
    expect(codes(bad)).toEqual(["invalid_category"]);
    const set = await call("PUT", path, "root", {
      mark: { category: "human_remains", handling: "Keep covered." },
    });
    expect(set.status).toBe(200);
    expect(set.json).toMatchObject({ mark: { category: "human_remains" }, canChange: true });
    expect((await call("GET", path, "cataloger")).status).toBe(403);
    expect((await call("PUT", path, "cataloger", { mark: null })).status).toBe(403);
    // The handling instructions, for anyone who may see the record (T-171b3).
    expect((await call("GET", `${path}/handling`, "cataloger")).json).toEqual({
      recordId: basket,
      handling: "Keep covered.",
      canView: false,
    });
    const history = await call("GET", `${path}/history`, "root");
    expect((history.json.changes as unknown[]).length).toBe(1);
    expect((await call("PUT", path, "root", { mark: null, extra: 1 })).status).toBe(422);
  });
});

describe("NAGPRA consents over HTTP (T-171b2)", () => {
  it("are recorded and withdrawn by a NAGPRA editor, refused to a cataloger", async () => {
    const path = `/api/records/${basket}/nagpra/consents`;
    expect((await call("PUT", "/api/nagpra/settings", "root", { enabled: true })).status).toBe(200);
    expect(
      (
        await call("PUT", `/api/records/${basket}/nagpra`, "root", {
          mark: { category: "sacred_object" },
        })
      ).status,
    ).toBe(200);
    const consent = { parties: ["Invented Nation"], givenOn: "2026-01-10", uses: ["research"] };
    expect((await call("POST", path, "cataloger", { consent })).status).toBe(403);
    expect((await call("GET", path, "cataloger")).status).toBe(403);
    const bad = await call("POST", path, "root", { consent: { ...consent, uses: ["selling"] } });
    expect(bad.status).toBe(422);
    expect(codes(bad)).toEqual(["invalid_uses"]);
    expect((await call("POST", path, "root", { consent, extra: 1 })).status).toBe(422);
    const made = await call("POST", path, "root", { consent });
    expect(made.status).toBe(201);
    const consents = made.json.consents as { id: string; inForce: string[] }[];
    expect(consents).toHaveLength(1);
    expect(consents[0]?.inForce).toEqual(["research"]);
    const id = consents[0]?.id ?? "";
    expect(
      (await call("POST", `${path}/${id}/withdraw`, "cataloger", { reason: "x" })).status,
    ).toBe(403);
    const gone = await call("POST", `${path}/${id}/withdraw`, "root", { reason: "Invented." });
    expect(gone.status).toBe(200);
    expect((gone.json.consents as { withdrawnReason: string }[])[0]?.withdrawnReason).toBe(
      "Invented.",
    );
    expect(
      (await call("POST", `${path}/${id}/withdraw`, "root", { reason: "Again." })).status,
    ).toBe(422);
  });
});

describe("NAGPRA summaries and inventories over HTTP (T-171c1)", () => {
  it("are made and filled by a system manager, hidden from a cataloger", async () => {
    expect((await call("PUT", "/api/nagpra/settings", "root", { enabled: true })).status).toBe(200);
    expect(
      (
        await call("PUT", `/api/records/${basket}/nagpra`, "root", {
          mark: { category: "sacred_object" },
        })
      ).status,
    ).toBe(200);
    const document = {
      title: "Invented summary",
      situation: "acquired",
      situationOn: "2026-03-02",
    };
    expect(
      (
        await call("POST", "/api/nagpra/documents", "cataloger", {
          siteId: w.a1,
          kind: "summary",
          document,
        })
      ).status,
    ).toBe(404);
    const bad = await call("POST", "/api/nagpra/documents", "root", {
      siteId: w.a1,
      kind: "summary",
      document: { ...document, situation: "submitted_before_2024" },
    });
    expect(bad.status).toBe(422);
    expect(codes(bad)).toEqual(["invalid_situation"]);
    const made = await call("POST", "/api/nagpra/documents", "root", {
      siteId: w.a1,
      kind: "summary",
      document,
    });
    expect(made.status).toBe(201);
    expect(made.json).toMatchObject({ dueOn: "2026-09-02", version: 1 });
    const path = `/api/nagpra/documents/${String(made.json.id)}`;
    expect((await call("GET", path, "cataloger")).status).toBe(404);
    expect(
      (await call("GET", "/api/nagpra/documents/00000000-0000-4000-8000-000000000000", "root"))
        .status,
    ).toBe(404);
    const item = await call("PUT", `${path}/items/${basket}`, "root", { item: { objects: 3 } });
    expect(item.status).toBe(200);
    expect(item.json).toMatchObject({ totals: { individuals: 0, objects: 3 }, version: 2 });
    const stale = await call("PUT", path, "root", { expectedVersion: 1, document });
    expect(stale.status).toBe(412);
    expect((await call("DELETE", `${path}/items/${basket}`, "root")).status).toBe(200);
    const listed = await call("GET", "/api/nagpra/documents", "root");
    expect((listed.json.documents as unknown[]).length).toBe(1);
    const history = await call("GET", `${path}/history`, "root");
    expect((history.json.changes as unknown[]).length).toBe(3);
  });
});

describe("NAGPRA consultation over HTTP (T-171d1)", () => {
  it("names a party and records a consultation, hidden from a cataloger", async () => {
    expect((await call("PUT", "/api/nagpra/settings", "root", { enabled: true })).status).toBe(200);
    const template = await insertTemplateVersion(w.db, {
      key: "t-agent-171d",
      organizationId: w.a,
      label: "t-agent-171d",
      appliesTo: ["agent"],
      fields: [
        {
          key: "note",
          label: "note",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        },
      ],
    });
    if (!template.ok) throw new Error(JSON.stringify(template.issues));
    const agent = await w.service.createRecord(
      { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 },
      {
        kind: "agent",
        agentType: "organization",
        title: "Invented Tribe of the Hills",
        templateKey: "t-agent-171d",
        fields: {},
      },
    );
    if (!agent.ok) throw new Error(JSON.stringify(agent.issues));
    const tribe = agent.value.record.id;
    const made = await call("POST", "/api/nagpra/documents", "root", {
      siteId: w.a1,
      kind: "summary",
      document: {
        title: "Invented consulted summary",
        situation: "acquired",
        situationOn: "2026-03-02",
      },
    });
    const path = `/api/nagpra/documents/${String(made.json.id)}`;
    expect(
      (await call("PUT", `${path}/parties/${tribe}`, "cataloger", { kind: "indian_tribe" })).status,
    ).toBe(404);
    const party = await call("PUT", `${path}/parties/${tribe}`, "root", { kind: "indian_tribe" });
    expect(party.status).toBe(200);
    expect(party.json.parties).toMatchObject([{ recordId: tribe, kind: "indian_tribe" }]);
    const extra = await call("PUT", `${path}/parties/${tribe}`, "root", {
      kind: "indian_tribe",
      x: 1,
    });
    expect(extra.status).toBe(422);
    const sent = await call("POST", `${path}/consultations`, "root", {
      consultation: {
        heldOn: "2026-03-10",
        method: "email",
        subject: "Invented invitation",
        parties: [tribe],
        responseDays: 30,
      },
    });
    expect(sent.status).toBe(201);
    const [c] = sent.json.consultations as { id: string; responseDueOn: string; version: number }[];
    expect(c?.responseDueOn).toBe("2026-04-09");
    const changed = await call("PUT", `${path}/consultations/${c?.id ?? ""}`, "root", {
      expectedVersion: 1,
      consultation: {
        heldOn: "2026-03-10",
        method: "email",
        subject: "Invented invitation",
        parties: [tribe],
        outcome: "nonresponse",
      },
    });
    expect(changed.status).toBe(200);
    expect(changed.json.consultations).toMatchObject([
      { outcome: "nonresponse", responseDueOn: null },
    ]);
    const kept = await call("DELETE", `${path}/parties/${tribe}`, "root");
    expect(kept.status).toBe(422);
    expect(codes(kept)).toEqual(["party_consulted"]);
  });
});

describe("a marked record's files (T-171b3b)", () => {
  it("are refused with 403 nagpra_restricted, which the admin tells apart", () => {
    const refusal = fileRefusal({
      ok: false,
      issues: [{ path: ["fileId"], code: "nagpra_restricted", message: "Kept." }],
    });
    expect(refusal?.statusCode).toBe(403);
    expect(refusal?.code).toBe("nagpra_restricted");
  });
});

describe("consultation letters over HTTP (T-171d2)", () => {
  it("are uploaded, downloaded and taken off at their own routes", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { createService, openFileStore } = await import("@oculus/service");
    const { FILE_NAME_HEADER } = await import("./staff-api.js");
    const dir = mkdtempSync(join(tmpdir(), "oculus-nagpra-api-files-"));
    const real = await openFileStore({ dir, maxFileBytes: 256 * 1024 });
    // Run once an upload's bytes are in (S-1680).
    let arrived: (() => Promise<unknown>) | undefined;
    const store: typeof real = {
      ...real,
      receive: async (...args: Parameters<typeof real.receive>) => {
        const received = await real.receive(...args);
        await arrived?.();
        return received;
      },
    };
    const service = createService(w.db, { files: store });
    expect(await createService(w.db, { files: real }).bindFileStore()).toEqual({ ok: true });
    const filed = await buildServer({
      env: TEST_ENV,
      routes: staffApiRoutes({ db: w.db, service, files: store, log: () => undefined }),
    });
    try {
      const as = async (
        method: "GET" | "POST" | "DELETE",
        url: string,
        who: string,
        body?: Buffer,
      ) => {
        const token = tokens[who] ?? "";
        return filed.inject({
          method,
          url,
          headers: {
            origin: SAME_ORIGIN.origin,
            [SITE_HEADER]: w.a1,
            cookie: `${OCULUS_COOKIES.session}=${token}`,
            [CSRF_HEADER]: csrfTokenFor(token) ?? "",
            ...(body === undefined
              ? {}
              : {
                  "content-type": "application/pdf",
                  "content-length": String(body.length),
                  [FILE_NAME_HEADER]: encodeURIComponent("Invented letter.pdf"),
                }),
          },
          ...(body === undefined ? {} : { payload: body }),
        });
      };
      const tribe = await w.service.createRecord(
        { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 },
        {
          kind: "agent",
          agentType: "organization",
          title: "Invented Tribe of the River",
          templateKey: "t-agent-171d",
          fields: {},
        },
      );
      if (!tribe.ok) throw new Error(JSON.stringify(tribe.issues));
      const made = await call("POST", "/api/nagpra/documents", "root", {
        siteId: w.a1,
        kind: "summary",
        document: {
          title: "Invented lettered summary",
          situation: "acquired",
          situationOn: "2026-03-02",
        },
      });
      const path = `/api/nagpra/documents/${String(made.json.id)}`;
      await call("PUT", `${path}/parties/${tribe.value.record.id}`, "root", {
        kind: "indian_tribe",
      });
      const sent = await call("POST", `${path}/consultations`, "root", {
        consultation: {
          heldOn: "2026-03-10",
          method: "certified_mail",
          subject: "Invented letter",
          parties: [tribe.value.record.id],
        },
      });
      const [c] = sent.json.consultations as { id: string }[];
      const files = `${path}/consultations/${c?.id ?? ""}/files`;
      const letter = Buffer.from("%PDF-1.7\ninvented consultation letter\n%%EOF\n");
      expect((await as("POST", files, "cataloger", letter)).statusCode).toBe(404);
      // Not kept once the session that sent it has ended (S-1680).
      const ending = (await fullSession(w.db, w.root, w.a)).token;
      tokens.ending = ending;
      arrived = () => endSession(w.db, ending);
      expect((await as("POST", files, "ending", letter)).statusCode).toBe(401);
      arrived = undefined;
      const up = await as("POST", files, "root", letter);
      expect(up.statusCode).toBe(201);
      const file = up.json<{ file: { id: string; name: string } }>().file;
      expect(file.name).toBe("Invented letter.pdf");
      const read = await as("GET", `${files}/${file.id}/content`, "root");
      expect(read.statusCode).toBe(200);
      expect(read.rawPayload.equals(letter)).toBe(true);
      expect(String(read.headers["content-disposition"])).toContain("attachment");
      expect((await as("GET", `${files}/${file.id}/content`, "cataloger")).statusCode).toBe(404);
      expect((await as("DELETE", `${files}/${file.id}`, "root")).statusCode).toBe(200);
      expect((await as("DELETE", `${files}/${file.id}`, "root")).statusCode).toBe(404);
    } finally {
      await filed.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("repatriation requests over HTTP (T-171e)", () => {
  it("run from the notice to the transfer for a system manager, and are hidden from everyone else", async () => {
    await call("PUT", "/api/nagpra/settings", "root", { enabled: true });
    const template = await insertTemplateVersion(w.db, {
      key: "t-agent-171e",
      organizationId: w.a,
      label: "t-agent-171e",
      appliesTo: ["agent"],
      fields: [
        {
          key: "description",
          label: "description",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        },
      ],
    });
    if (!template.ok) throw new Error(JSON.stringify(template.issues));
    const at = { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 };
    const tribe = await w.service.createRecord(at, {
      kind: "agent",
      agentType: "organization",
      title: "Invented Tribe of the Shore",
      templateKey: "t-agent-171e",
      fields: {},
    });
    const lot = await w.service.createRecord(at, {
      kind: "archival_unit",
      level: "item",
      title: "Invented lot 9",
      templateKey: "t-unit",
      fields: {},
    });
    if (!tribe.ok || !lot.ok) throw new Error("not made");
    const lotId = lot.value.record.id;
    await call("PUT", `/api/records/${lotId}/nagpra`, "root", {
      mark: { category: "human_remains" },
    });
    const document = {
      title: "Invented shore inventory",
      situation: "acquired",
      situationOn: "2025-03-03",
    };
    const made = await call("POST", "/api/nagpra/documents", "root", {
      siteId: w.a1,
      kind: "inventory",
      document,
    });
    const path = `/api/nagpra/documents/${String(made.json.id)}`;
    await call("PUT", `${path}/items/${lotId}`, "root", { item: { individuals: 1 } });
    const party = await call("PUT", `${path}/parties/${tribe.value.record.id}`, "root", {
      kind: "indian_tribe",
    });
    const completed = await call("PUT", path, "root", {
      expectedVersion: party.json.version,
      document,
      completedOn: "2026-01-05",
    });
    const noticed = await call("PUT", `${path}/notice`, "root", {
      expectedVersion: completed.json.version,
      notice: { submittedOn: "2026-01-12", publishedOn: "2026-02-02" },
    });
    expect(noticed.status).toBe(200);
    const request = {
      request: { receivedOn: "2026-03-02", parties: [tribe.value.record.id], records: [lotId] },
    };
    for (const name of ["cataloger", "reader", "stranger"]) {
      expect((await call("POST", `${path}/requests`, name, request)).status).toBe(404);
    }
    expect((await call("POST", `${path}/requests`, "root", { ...request, x: 1 })).status).toBe(422);
    const asked = await call("POST", `${path}/requests`, "root", request);
    expect(asked.status).toBe(201);
    const [first] = asked.json.requests as { id: string; version: number }[];
    const one = `${path}/requests/${first?.id ?? ""}`;
    const early = await call("POST", `${one}/steps`, "root", {
      expectedVersion: 1,
      step: { kind: "answer", outcome: "meets", doneOn: "2026-03-03" },
    });
    expect(early.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(early.json)).toContain("No earlier than 2026-03-04");
    for (const [version, step] of [
      [1, { kind: "answer", outcome: "meets", doneOn: "2026-04-01" }],
      [2, { kind: "statement", doneOn: "2026-05-01" }],
    ] as const) {
      expect(
        (await call("POST", `${one}/steps`, "root", { expectedVersion: version, step })).status,
      ).toBe(201);
    }
    expect((await call("PUT", one, "root", { expectedVersion: 1, ...request })).status).toBe(412);
    const out = await call("POST", `${one}/transfer`, "root", {
      expectedVersion: 3,
      transfer: { doneOn: "2026-05-20", number: "EX-171E", authorisedBy: "Invented Director" },
    });
    expect(out.status).toBe(201);
    const [after] = out.json.requests as { status: string; steps: { id: string }[] }[];
    expect(after?.status).toBe("repatriated");
    const last = after?.steps.at(-1)?.id ?? "";
    const back = await call("POST", `${one}/steps/${last}/take-back`, "root", {
      expectedVersion: 4,
      reason: "Invented mistake",
    });
    expect(back.status).toBe(200);
    expect(
      (await call("PUT", `${path}/requests/${lotId}`, "root", { expectedVersion: 1, ...request }))
        .status,
    ).toBe(404);
  });
});
