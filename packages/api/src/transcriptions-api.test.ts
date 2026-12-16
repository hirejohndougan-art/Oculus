// Volunteer transcription for staff over HTTP (T-140d1): a site's managers
// open a record for transcription and close it, list what volunteers sent
// (email addresses for managers only), approve one into the page's text or
// reject one with a note; a site the person can't review on, or a
// transcription that isn't there for them, answers 404 alike. Everything is
// invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  csrfTokenFor,
  newRecordId,
  type OrganizationId,
  type RecordId,
  type UserId,
} from "@oculus/core";
import { sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};
let diary: RecordId;
let file = "";

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("manager", w.manager, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  await make("stranger", w.stranger, w.b);
  const me = { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 };
  const rights = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
  const record = async (input: Record<string, unknown>) => {
    const made = await w.service.createRecord(me, input);
    if (!made.ok) throw new Error(JSON.stringify(made.issues));
    return made.value.record.id;
  };
  diary = await record({
    kind: "archival_unit",
    level: "item",
    title: "Invented diary of 1900",
    templateKey: "t-unit",
    fields: { rights },
  });
  const scan = await record({
    kind: "digital_asset",
    title: "Invented scan of the diary",
    mediaType: "image/jpeg",
    represents: diary,
    templateKey: "t-asset",
    fields: { rights },
  });
  file = newRecordId();
  await w.db.execute(sql`
    INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
      media_type, original_name, created_by, created_at)
    VALUES (${w.a}::uuid, ${file}::uuid, ${scan}::uuid, ${"cd".repeat(32)}, 5, 'application/pdf',
      'diary.pdf', ${`user:${w.root}`}, date_trunc('milliseconds', now()))`);
  for (const id of [diary, scan]) {
    const published = await w.service.publish(me, id, { expectedVersion: 1 });
    if (!published.ok) throw new Error(JSON.stringify(published.issues));
  }
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(method: "GET" | "POST" | "PUT", url: string, as: string, body?: unknown) {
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

/** What the public host would take (T-140c): straight through the service. */
async function send(page: number, name: string) {
  const taken = await w.service.receiveTranscription(
    { organizationId: w.a, actor: "system:public-transcription" },
    w.a1,
    diary,
    file,
    page,
    {
      name,
      email: "volunteer@example.org",
      text: `Page ${String(page)}: the storm passed.`,
      credit: true,
    },
  );
  if (!taken.ok) throw new Error(JSON.stringify(taken.issues));
  return taken.value.id;
}

describe("volunteer transcription for staff over HTTP (T-140d1)", () => {
  it("opens and closes a record, and reviews what volunteers sent", async () => {
    const opening = `/api/records/${diary}/transcription`;
    const before = await call("GET", opening, "manager");
    expect(before.status).toBe(200);
    expect(before.json).toMatchObject({ open: false, canChange: true });
    expect(codes(await call("PUT", opening, "manager", { open: true, other: 1 }))).toEqual([
      "unknown_property",
    ]);
    const opened = await call("PUT", opening, "manager", { open: true });
    expect(opened.status).toBe(200);
    expect(opened.json).toMatchObject({ open: true, siteId: w.a1 });

    const first = await send(1, "Invented Volunteer");
    const second = await send(2, "Invented Helper");
    const list = await call("GET", `/api/sites/${w.a1}/transcriptions?state=pending`, "manager");
    expect(list.status).toBe(200);
    const pending = list.json.transcriptions as { id: string; volunteerEmail: string | null }[];
    expect(pending.map((t) => t.id).sort()).toEqual([first, second].sort());
    expect(pending[0]?.volunteerEmail).toBe("volunteer@example.org");
    expect(
      codes(await call("GET", `/api/sites/${w.a1}/transcriptions?state=lost`, "manager")),
    ).toEqual(["invalid_state"]);

    const approved = await call("POST", `/api/transcriptions/${first}/approve`, "manager", {
      public: true,
      note: "Thank you.",
    });
    expect(approved.status).toBe(200);
    expect(approved.json.transcription).toMatchObject({ id: first, state: "approved" });
    const rejected = await call("POST", `/api/transcriptions/${second}/reject`, "manager", {
      note: "Another page's text.",
    });
    expect(rejected.json.transcription).toMatchObject({ id: second, state: "rejected" });
    expect(
      codes(await call("POST", `/api/transcriptions/${second}/reject`, "manager", { why: "x" })),
    ).toEqual(["unknown_property"]);

    const credits = await call("GET", `/api/sites/${w.a1}/transcription-credits`, "manager");
    expect(credits.json.credits).toEqual([{ name: "Invented Volunteer", pages: 1 }]);
    const tables = await call("GET", `/api/records/${diary}/transcription-tables`, "manager");
    expect(tables.json.tables).toEqual([]);
    const after = await call("GET", opening, "manager");
    expect(after.json).toMatchObject({ open: true, pagesDone: 1 });

    // S-507: the site's manager erases a volunteer's address at their request.
    const erase = `/api/sites/${w.a1}/transcriptions/erase-email`;
    const erased = await call("POST", erase, "manager", { email: "volunteer@example.org" });
    expect([erased.status, erased.json]).toEqual([200, { erased: 2 }]);
    expect(codes(await call("POST", erase, "manager", { email: "x", why: 1 }))).toEqual([
      "unknown_property",
    ]);
    expect((await call("POST", erase, "stranger", { email: "volunteer@example.org" })).status).toBe(
      404,
    );

    expect((await call("PUT", opening, "manager", { open: false })).json).toMatchObject({
      open: false,
    });
  });

  it("answers 404 alike where the person can't review", async () => {
    const missing = "00000000-0000-4000-8000-000000000000";
    for (const who of ["reader", "stranger"]) {
      expect((await call("GET", `/api/sites/${w.a1}/transcriptions`, who)).status).toBe(404);
      expect(
        (await call("POST", `/api/transcriptions/${missing}/approve`, who, { public: true }))
          .status,
      ).toBe(404);
    }
    expect(
      (await call("POST", `/api/transcriptions/${missing}/reject`, "manager", {})).status,
    ).toBe(404);
    // Another organization's person doesn't see the record at all.
    expect((await call("GET", `/api/records/${diary}/transcription`, "stranger")).status).toBe(404);
    // A reader sees whether it is open, but may not open it.
    const seen = await call("GET", `/api/records/${diary}/transcription`, "reader");
    expect(seen.json).toMatchObject({ canChange: false });
    expect(
      (await call("PUT", `/api/records/${diary}/transcription`, "reader", { open: true })).status,
    ).toBe(403);
  });
});
