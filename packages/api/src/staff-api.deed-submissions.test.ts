// Signed deed forms for staff over HTTP (T-067f2, D-157, on D-151 and
// D-154), against a fresh migrated database and a throwaway files folder:
// the usual gates; Donor relations list and read forms with their proof,
// review each once with an accession (the PDF filed on it) or reject it,
// file the PDF again and download it; a cataloger is refused; another
// organization's form answers the unknown path's 404 byte for byte. Every
// name here is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type UserId } from "@oculus/core";
import { sql, type Queryable } from "@oculus/db";
import { DEED_FORM_ACTOR, createService, openFileStore, type FileStore } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, serviceErrorLogger, staffApiRoutes, type ApiLogRecord } from "./staff-api.js";
import { fullSession, makeObject, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import { actorOf, grant } from "../../service/src/people.fixtures.js";

/** A new opening's form key (S-413: the public form always sends one, D-400). */
const sealKey = (): string => createHash("sha256").update(randomBytes(16)).digest("hex");

let w: World;
let app: FastifyInstance;
let filesDir: string;
let store: FileStore;
const logged: ApiLogRecord[] = [];
const tokens: Record<string, string> = {};
let templateId = "";
let accessionId = "";

/** An accession inserted as the owner (the service's own checks are T-018c's tests). */
async function accession(
  db: Queryable,
  org: OrganizationId,
  by: UserId,
  number: string,
  records: readonly string[] = [],
) {
  const id = randomUUID();
  const definition = {
    id,
    organizationId: org,
    number: { type: "accession_number", value: number },
    receivedOn: "2026-11-30",
    method: "gift",
    deedStatus: "missing",
    records: records.map((recordId) => ({ recordId, label: "Invented" })),
  };
  await db.execute(sql`
    INSERT INTO public.accessions (organization_id, id, definition, number_key, created_by,
      updated_by)
    VALUES (${org}::uuid, ${id}::uuid, ${JSON.stringify(definition)}::jsonb, ${number},
      ${by}::uuid, ${by}::uuid)`);
  return id;
}

beforeAll(async () => {
  filesDir = mkdtempSync(join(tmpdir(), "oculus-deed-forms-"));
  store = await openFileStore({ dir: filesDir, maxFileBytes: 1024 * 1024 });
  w = await makeWorld({ onError: serviceErrorLogger((r) => logged.push(r)), files: store });
  expect(await createService(w.db, { files: store }).bindFileStore()).toEqual({ ok: true });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      files: store,
      log: (r) => logged.push(r),
      rateLimits: { write: 10_000, read: 10_000 },
    }),
  });
  for (const [name, user, org] of [
    ["root", w.root, w.a],
    ["donor", w.donor, w.a],
    ["cataloger", w.cataloger, w.a],
    ["stranger", w.stranger, w.b],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
  // Donor relations in the other organization: sees its own forms only.
  const bDonor = await w.member(w.b, "InventedLibraryDonors");
  await grant(w.service, w.root, w.b, { userId: bDonor, role: "donor_relations", siteId: w.b1 });
  tokens.bDonor = (await fullSession(w.db, bDonor, w.b)).token;
  const donor = { organizationId: w.a, actor: actorOf(w.donor) };
  const made = await w.service.createDeedTemplate(donor, { copyOf: { starter: "standard-deed" } });
  if (!made.ok) throw new Error(JSON.stringify(made.issues));
  templateId = made.value.id;
  const approved = await w.service.approveDeedTemplate(donor, templateId, {
    expectedVersion: 1,
    recentlySignedIn: true,
  });
  if (!approved.ok) throw new Error(JSON.stringify(approved.issues));
  const offered = await w.service.setSiteDeedTemplates(
    { organizationId: w.a, actor: actorOf(w.root) },
    w.a1,
    { templateIds: [templateId] },
  );
  if (!offered.ok) throw new Error(JSON.stringify(offered.issues));
  // Connected to the donor's site by a record there: a site's Donor
  // relations files only on its own sites' accessions (S-059b, D-148).
  const item = (await makeObject(w, w.a, w.a1, "An invented quilt")).id;
  accessionId = await accession(w.db, w.a, w.root, "2026.101", [item]);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(filesDir, { recursive: true, force: true });
});

async function signed(): Promise<string> {
  const taken = await w.service.submitDeedForm(
    { organizationId: w.a, actor: DEED_FORM_ACTOR },
    {
      formKey: sealKey(),
      siteId: w.a1,
      templateId,
      answers: {
        "donor-name": "Invented Ada Example",
        "donor-address": "1 Invented Lane",
        items: [{ description: "Invented family letters" }],
        restriction: "none",
        disposal: "return",
        ownership: true,
        "electronic-signature-consent": true,
        "donor-signature": { kind: "typed", name: "Invented Ada Example" },
      },
      clientAddress: "198.51.100.7",
      userAgent: "Invented browser",
    },
  );
  if (!taken.ok) throw new Error(JSON.stringify(taken.issues));
  return taken.value.id;
}

interface Call {
  as?: string;
  body?: unknown;
  csrf?: boolean;
}

async function call(method: string, url: string, c: Call = {}) {
  const token = c.as === undefined ? undefined : tokens[c.as];
  const headers: Record<string, string> = { origin: SAME_ORIGIN.origin };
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

describe("signed deed forms for staff (T-067f2)", () => {
  it("are listed, read with their proof, reviewed once with the PDF filed, and downloaded", async () => {
    const id = await signed();
    const list = await call("GET", "/api/deed-submissions", { as: "donor" });
    expect(list.status).toBe(200);
    expect((list.json.submissions as { id: string }[]).map((s) => s.id)).toContain(id);
    const read = await call("GET", `/api/deed-submissions/${id}`, { as: "donor" });
    expect(read.status).toBe(200);
    expect(read.json.submission).toMatchObject({
      id,
      state: "waiting_review",
      digestMatches: true,
      clientAddress: "198.51.100.7",
      donorName: "Invented Ada Example",
    });
    // The PDF: always downloaded, never shown in the browser.
    const pdf = await call("GET", `/api/deed-submissions/${id}/pdf`, { as: "donor" });
    expect(pdf.status).toBe(200);
    expect(pdf.res.headers["content-type"]).toBe("application/octet-stream");
    expect(String(pdf.res.headers["content-disposition"])).toMatch(
      /^attachment; filename="signed-deed-\d{4}-\d\d-\d\d-[0-9a-f]{8}\.pdf"/,
    );
    expect(pdf.res.rawPayload.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    // Not filed before a review.
    expect((await call("POST", `/api/deed-submissions/${id}/file`, { as: "donor" })).json).toEqual({
      error: "not_reviewed",
    });
    // A review needs one of the organization's accessions.
    const wrong = await call("POST", `/api/deed-submissions/${id}/review`, {
      as: "donor",
      body: { state: "reviewed", accessionId: randomUUID() },
    });
    expect(wrong.status).toBe(422);
    const extra = await call("POST", `/api/deed-submissions/${id}/review`, {
      as: "donor",
      body: { state: "rejected", note: "x" },
    });
    expect(extra.status).toBe(422);
    const reviewed = await call("POST", `/api/deed-submissions/${id}/review`, {
      as: "donor",
      body: { state: "reviewed", accessionId },
    });
    expect(reviewed.status).toBe(200);
    expect(reviewed.json.submission).toMatchObject({
      state: "reviewed",
      accessionId,
      filing: { ok: true, created: true },
    });
    const fileId = (reviewed.json.submission as { filing: { fileId: string } }).filing.fileId;
    const files = await call("GET", `/api/accessions/${accessionId}/files`, { as: "donor" });
    expect((files.json.files as { id: string }[]).map((f) => f.id)).toEqual([fileId]);
    // Once.
    const again = await call("POST", `/api/deed-submissions/${id}/review`, {
      as: "donor",
      body: { state: "rejected" },
    });
    expect(again.status).toBe(409);
    expect(again.json).toEqual({ error: "already_reviewed" });
    // Filing again keeps the one file.
    const refiled = await call("POST", `/api/deed-submissions/${id}/file`, { as: "donor" });
    expect(refiled.status).toBe(200);
    expect(refiled.json.filing).toEqual({ fileId, created: false, accessionId });
  });

  it("are rejected without filing anything", async () => {
    const id = await signed();
    const rejected = await call("POST", `/api/deed-submissions/${id}/review`, {
      as: "donor",
      body: { state: "rejected" },
    });
    expect(rejected.status).toBe(200);
    expect(rejected.json.submission).toMatchObject({ state: "rejected", accessionId: null });
    expect((rejected.json.submission as Record<string, unknown>).filing).toBeUndefined();
  });

  it("are refused to a cataloger, without a session or without the CSRF token", async () => {
    const id = await signed();
    expect((await call("GET", "/api/deed-submissions", { as: "cataloger" })).status).toBe(403);
    expect((await call("GET", `/api/deed-submissions/${id}/pdf`, { as: "cataloger" })).status).toBe(
      403,
    );
    expect((await call("GET", "/api/deed-submissions")).status).toBe(401);
    const noCsrf = await call("POST", `/api/deed-submissions/${id}/review`, {
      as: "donor",
      csrf: false,
      body: { state: "rejected" },
    });
    expect(noCsrf.status).toBe(403);
    expect(
      (await call("GET", `/api/deed-submissions/${id}`, { as: "donor" })).json.submission,
    ).toMatchObject({ state: "waiting_review" });
  });

  it("of another organization answer exactly like a missing one", async () => {
    const id = await signed();
    for (const [method, suffix, body] of [
      ["GET", "", undefined],
      ["GET", "/pdf", undefined],
      ["POST", "/review", { state: "rejected" }],
      ["POST", "/file", undefined],
    ] as const) {
      const theirs = await call(method, `/api/deed-submissions/${id}${suffix}`, {
        as: "bDonor",
        ...(body === undefined ? {} : { body }),
      });
      const none = await call(method, `/api/deed-submissions/${randomUUID()}${suffix}`, {
        as: "bDonor",
        ...(body === undefined ? {} : { body }),
      });
      expect(theirs.status).toBe(404);
      expect(shape(theirs)).toEqual(shape(none));
    }
    const malformed = await call("GET", "/api/deed-submissions/not-an-id", { as: "donor" });
    expect(malformed.status).toBe(404);
    // Someone in the other organization without donor access learns nothing either.
    expect((await call("GET", `/api/deed-submissions/${id}`, { as: "stranger" })).status).toBe(403);
    expect(
      (await call("GET", `/api/deed-submissions/${randomUUID()}`, { as: "stranger" })).status,
    ).toBe(403);
  });
});
