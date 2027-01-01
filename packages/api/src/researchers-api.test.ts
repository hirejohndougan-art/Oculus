// The reading room's researcher register over HTTP (T-198a, D-344): a site
// manager registers, reads, changes with If-Match, records visits and
// deletes on request; the change log names no one; nobody without the
// researcher permissions on the researcher's site sees one (another site's
// manager, another organization, a cataloger, Claude's abilities), and they
// all get the same 404 for one out of sight; an ID number is never kept.
// Every name is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ASSISTANT_ABILITY_PERMISSIONS, csrfTokenFor, type UserId } from "@oculus/core";
import { sql } from "@oculus/db";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import { grant } from "../../service/src/people.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service: w.service, log: () => undefined }),
  });
  const otherManager: UserId = await w.member(w.a, "otto");
  await grant(w.service, w.root, w.a, { userId: otherManager, role: "site_manager", siteId: w.a2 });
  for (const [name, user, org] of [
    ["manager", w.manager, w.a],
    ["otherManager", otherManager, w.a],
    ["cataloger", w.cataloger, w.a],
    ["donor", w.donor, w.a],
    ["stranger", w.stranger, w.b],
    ["root", w.root, w.a],
  ] as const) {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  }
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "POST" | "PUT" | "DELETE",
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

const ada = (extra: Record<string, unknown> = {}) => ({
  siteId: w.a1,
  name: "Ada Invented",
  email: "ada@example.org",
  affiliation: "Invented University",
  topic: "Depots of the invented railroad",
  rulesAgreedOn: "2026-12-01",
  rulesAgreedBy: "signed",
  idChecked: true,
  idCheckNote: "Driver's licence, Texas",
  ...extra,
});

describe("the researcher routes (T-198a)", () => {
  it("registers, reads, changes with If-Match, records visits and deletes on request", async () => {
    const made = await call("POST", "/api/researchers", "manager", { researcher: ada() });
    expect(made.status, made.body).toBe(201);
    expect(made.etag).toBe('"v1"');
    const id = (made.json.researcher as { id: string }).id;

    const listed = await call("GET", "/api/researchers", "manager");
    expect(listed.status).toBe(200);
    expect((listed.json.researchers as unknown[]).length).toBe(1);

    const stale = await call(
      "PUT",
      `/api/researchers/${id}`,
      "manager",
      { researcher: ada({ topic: "Changed" }) },
      '"v9"',
    );
    expect(stale.status).toBe(412);
    const changed = await call(
      "PUT",
      `/api/researchers/${id}`,
      "manager",
      { researcher: ada({ topic: "Changed" }) },
      '"v1"',
    );
    expect(changed.status, changed.body).toBe(200);
    expect(changed.etag).toBe('"v2"');

    const visit = await call("POST", `/api/researchers/${id}/visits`, "manager", {
      visit: { on: "2026-12-02", note: "Boxes 4 and 5." },
    });
    expect(visit.status, visit.body).toBe(201);
    const visitId = (visit.json.visit as { id: string }).id;
    expect((visit.json.visit as { siteId: string }).siteId).toBe(w.a1);
    const future = await call("POST", `/api/researchers/${id}/visits`, "manager", {
      visit: { on: "2999-01-01" },
    });
    expect(future.status).toBe(422);

    const read = await call("GET", `/api/researchers/${id}`, "manager");
    expect(read.status).toBe(200);
    expect((read.json.visits as unknown[]).length).toBe(1);
    expect(
      (await call("DELETE", `/api/researchers/${id}/visits/${visitId}`, "manager")).status,
    ).toBe(200);

    expect((await call("DELETE", `/api/researchers/${id}`, "manager")).status).toBe(200);
    expect((await call("GET", `/api/researchers/${id}`, "manager")).status).toBe(404);
    // Gone from the database, visits too; the change log names no one.
    const left = await w.db.rows<{ n: number }>(sql`
      SELECT (SELECT count(*) FROM public.researchers)::int
           + (SELECT count(*) FROM public.researcher_visits)::int AS n`);
    expect(left).toEqual([{ n: 0 }]);
    const log = await w.db.rows<{ kind: string; row: string }>(sql`
      SELECT kind, to_jsonb(e)::text AS row FROM public.researcher_events e
      WHERE researcher_id = ${id}::uuid ORDER BY at`);
    expect(log.map((l) => l.kind)).toEqual([
      "created",
      "changed",
      "visit_added",
      "visit_removed",
      "deleted",
    ]);
    expect(log.map((l) => l.row).join(" ")).not.toMatch(/Ada|Invented|ada@|Texas|Boxes/);
  });

  it("shows a researcher only to those with the researcher permissions on its site", async () => {
    const made = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ name: "Grace Invented" }),
    });
    expect(made.status, made.body).toBe(201);
    const id = (made.json.researcher as { id: string }).id;
    const missing = await call(
      "GET",
      "/api/researchers/00000000-0000-4000-8000-0000000000ee",
      "manager",
    );
    expect(missing.status).toBe(404);
    for (const who of ["otherManager", "cataloger", "donor", "stranger"]) {
      for (const [method, url, body] of [
        ["GET", `/api/researchers/${id}`, undefined],
        ["GET", `/api/researchers/${id}/history`, undefined],
        ["DELETE", `/api/researchers/${id}`, undefined],
        ["POST", `/api/researchers/${id}/visits`, { visit: { on: "2026-12-01" } }],
      ] as const) {
        const res = await call(method, url, who, body);
        expect([who, method, url, res.status, res.body]).toEqual([
          who,
          method,
          url,
          404,
          missing.body,
        ]);
      }
    }
    // A visit recorded at site A2 by its manager is A2's: A1's manager
    // neither sees it nor removes it (T-198a review).
    const both: UserId = await w.member(w.a, "bea");
    await grant(w.service, w.root, w.a, { userId: both, role: "site_manager", siteId: w.a2 });
    await grant(w.service, w.root, w.a, { userId: both, role: "site_manager", siteId: w.a1 });
    tokens.both = (await fullSession(w.db, both, w.a)).token;
    const there = await call("POST", `/api/researchers/${id}/visits`, "both", {
      visit: { on: "2026-12-03", siteId: w.a2, note: "At the other site." },
    });
    expect(there.status, there.body).toBe(201);
    const thereId = (there.json.visit as { id: string }).id;
    const mine = await call("GET", `/api/researchers/${id}`, "manager");
    expect(mine.body).not.toContain("At the other site.");
    expect((await call("GET", `/api/researchers/${id}/history`, "manager")).body).not.toContain(
      w.a2,
    );
    expect(
      (await call("DELETE", `/api/researchers/${id}/visits/${thereId}`, "manager")).status,
    ).toBe(404);
    expect((await call("GET", `/api/researchers/${id}`, "both")).body).toContain(
      "At the other site.",
    );
    // Another site's manager sees their own site's list, without this one.
    const theirs = await call("GET", "/api/researchers", "otherManager");
    expect(theirs.status).toBe(200);
    expect(theirs.body).not.toContain("Grace");
    // Asking for a site they don't hold, or registering on it, is the unknown site's 404.
    expect((await call("GET", `/api/researchers?siteId=${w.a1}`, "otherManager")).status).toBe(404);
    expect(
      (await call("POST", "/api/researchers", "otherManager", { researcher: ada() })).status,
    ).toBe(404);
    // No researcher permission anywhere.
    expect((await call("GET", "/api/researchers", "cataloger")).status).toBe(403);
    expect((await call("GET", "/api/researchers", undefined)).status).toBe(401);
    // Claude's abilities never reach researchers (D-344).
    expect(JSON.stringify(ASSISTANT_ABILITY_PERMISSIONS)).not.toContain("researchers");
  });

  it("never keeps an ID number, through the service or around it", async () => {
    const res = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ idCheckNote: "Licence 4417 2209" }),
    });
    expect(res.status).toBe(422);
    expect(res.body).toContain("id_number");
    await expect(
      w.db.execute(sql`
        INSERT INTO public.researchers (organization_id, id, definition, created_by, updated_by)
        VALUES (${w.a}::uuid, '11111111-1111-4111-8111-111111111111',
                jsonb_build_object('id', '11111111-1111-4111-8111-111111111111',
                  'organizationId', ${w.a}::text, 'siteId', ${w.a1}::text,
                  'name', 'Invented', 'idCheckNote', 'ID 12345'),
                ${w.root}::uuid, ${w.root}::uuid)`),
    ).rejects.toMatchObject({ constraint: "researchers_no_id_number" });
    const unknown = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ ssn: "x" }),
    });
    expect(unknown.status).toBe(422);
  });
});

describe("requests and checkouts (T-198b, D-352)", () => {
  const box = (title: string, siteId = w.a1) =>
    makeAs(w, w.a, siteId, {
      kind: "archival_unit",
      level: "file",
      title,
      templateKey: "t-unit",
      fields: {},
    });

  it("asks for a box, checks it out and back in; one researcher at a time; the closing-time list", async () => {
    const made = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ name: "Lin Invented" }),
    });
    const id = (made.json.researcher as { id: string }).id;
    const other = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ name: "Mo Invented" }),
    });
    const otherId = (other.json.researcher as { id: string }).id;
    const record = await box("Invented box 4");

    const asked = await call("POST", `/api/researchers/${id}/requests`, "manager", {
      request: { recordId: record, note: "Folder 2 only." },
    });
    expect(asked.status, asked.body).toBe(201);
    expect(asked.json.status).toBe("requested");
    expect(asked.json.researcherName).toBe("Lin Invented");
    const checkoutId = (asked.json.checkout as { id: string }).id;
    const second = await call("POST", `/api/researchers/${otherId}/requests`, "manager", {
      request: { recordId: record },
    });
    const secondId = (second.json.checkout as { id: string }).id;

    // Not out yet: checking in is refused; the record isn't in the reading room.
    expect((await call("POST", `/api/checkouts/${checkoutId}/in`, "manager", {})).status).toBe(422);
    expect((await call("GET", `/api/records/${record}/reading-room`, "manager")).json).toEqual({
      out: null,
    });

    const out = await call("POST", `/api/checkouts/${checkoutId}/out`, "manager", {});
    expect(out.status, out.body).toBe(200);
    expect(out.json.status).toBe("out");
    expect(typeof out.json.outAt).toBe("string");
    // Out to one researcher at a time.
    const clash = await call("POST", `/api/checkouts/${secondId}/out`, "manager", {});
    expect(clash.status).toBe(422);
    expect(clash.body).toContain("already_out");
    // Nor deleted while something is out to them.
    const del = await call("DELETE", `/api/researchers/${id}`, "manager");
    expect(del.status).toBe(422);
    expect(del.body).toContain("items_out");

    // The record's page says where it is; the name only for researcher staff.
    const where = await call("GET", `/api/records/${record}/reading-room`, "manager");
    expect(where.json.out).toMatchObject({
      siteId: w.a1,
      researcher: { id, name: "Lin Invented" },
    });
    const cat = await call("GET", `/api/records/${record}/reading-room`, "cataloger");
    expect(cat.status).toBe(200);
    expect(cat.json.out).toMatchObject({ siteId: w.a1 });
    expect(cat.body).not.toContain("Lin");
    // Someone who can't see the record gets the unknown record's 404.
    expect((await call("GET", `/api/records/${record}/reading-room`, "stranger")).status).toBe(404);

    // The closing-time list: what is out and hasn't come back.
    const notBack = await call("GET", `/api/checkouts?siteId=${w.a1}&status=out`, "manager");
    expect(notBack.status).toBe(200);
    expect(
      (notBack.json.checkouts as { checkout: { id: string } }[]).map((c) => c.checkout.id),
    ).toEqual([checkoutId]);

    const back = await call("POST", `/api/checkouts/${checkoutId}/in`, "manager", {});
    expect(back.status, back.body).toBe(200);
    expect(back.json.status).toBe("returned");
    expect(back.json.outAt).toBe(out.json.outAt);
    expect((await call("POST", `/api/checkouts/${checkoutId}/in`, "manager", {})).status).toBe(422);
    // Now the other researcher may have it; or the request is cancelled.
    expect(
      (await call("POST", `/api/checkouts/${secondId}/cancel`, "manager", {})).json.status,
    ).toBe("cancelled");
    expect((await call("POST", `/api/checkouts/${secondId}/out`, "manager", {})).status).toBe(422);

    // The change log names no one.
    const log = await w.db.rows<{ kind: string; row: string }>(sql`
      SELECT kind, to_jsonb(e)::text AS row FROM public.researcher_events e
      WHERE researcher_id = ${id}::uuid ORDER BY at`);
    expect(log.map((l) => l.kind)).toEqual(["created", "requested", "checked_out", "returned"]);
    expect(log.map((l) => l.row).join(" ")).not.toMatch(/Lin|Folder|Invented/);

    // Deleted on request now, with what they asked for.
    expect((await call("DELETE", `/api/researchers/${id}`, "manager")).status).toBe(200);
    const left = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.reading_room_checkouts WHERE researcher_id = ${id}::uuid`);
    expect(left).toEqual([{ n: 0 }]);
  });

  it("only for researcher staff of the reading room, and only a record they may see", async () => {
    const made = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ name: "Noor Invented" }),
    });
    const id = (made.json.researcher as { id: string }).id;
    const record = await box("Invented box 9");
    const elsewhere = await box("Invented box on A2", w.a2);
    // A record of a site the manager can't see is the unknown record's 404.
    const hidden = await call("POST", `/api/researchers/${id}/requests`, "manager", {
      request: { recordId: elsewhere },
    });
    expect(hidden.status).toBe(404);
    const missing = await call("POST", `/api/researchers/${id}/requests`, "manager", {
      request: { recordId: "00000000-0000-4000-8000-0000000000ee" },
    });
    expect(hidden.body).toBe(missing.body);
    expect(
      (
        await call("POST", `/api/researchers/${id}/requests`, "manager", {
          request: { recordId: record, status: "out" },
        })
      ).status,
    ).toBe(422);
    const asked = await call("POST", `/api/researchers/${id}/requests`, "manager", {
      request: { recordId: record },
    });
    const checkoutId = (asked.json.checkout as { id: string }).id;
    const unknown = await call(
      "POST",
      "/api/checkouts/00000000-0000-4000-8000-0000000000ee/out",
      "manager",
      {},
    );
    expect(unknown.status).toBe(404);
    for (const who of ["otherManager", "cataloger", "donor", "stranger"]) {
      for (const [method, url, body] of [
        ["POST", `/api/checkouts/${checkoutId}/out`, {}],
        ["POST", `/api/checkouts/${checkoutId}/cancel`, {}],
        ["POST", `/api/researchers/${id}/requests`, { request: { recordId: record } }],
      ] as const) {
        const res = await call(method, url, who, body);
        expect([who, url, res.status]).toEqual([who, url, 404]);
      }
      const list = await call("GET", "/api/checkouts", who);
      expect(list.body).not.toContain("Noor");
    }
    // Not moved to another reading room while the request is open (review):
    // "both" manages A1 and A2 (made in the T-198a tests above).
    const moved = await call(
      "PUT",
      `/api/researchers/${id}`,
      "both",
      { researcher: ada({ name: "Noor Invented", siteId: w.a2 }) },
      made.etag,
    );
    expect(moved.status).toBe(422);
    expect(moved.body).toContain("open_requests");
    // Still requested: nobody else moved it.
    const mine = await call("GET", `/api/checkouts?researcherId=${id}`, "manager");
    expect((mine.json.checkouts as { status: string }[]).map((c) => c.status)).toEqual([
      "requested",
    ]);
    expect((await call("GET", "/api/checkouts?status=lost", "manager")).status).toBe(422);
  });

  it("keeps a record a request names", async () => {
    const made = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ name: "Ola Invented" }),
    });
    const id = (made.json.researcher as { id: string }).id;
    const record = await box("Invented box 12");
    await call("POST", `/api/researchers/${id}/requests`, "manager", {
      request: { recordId: record },
    });
    const me = { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 };
    const read = await w.service.readRecord(me, record as never);
    if (!read.ok) throw new Error("unread");
    const gone = await w.service.deleteRecord(me, record as never, {
      expectedVersion: read.value.version,
    });
    expect(gone.ok ? [] : gone.issues.map((i) => i.code)).toContain("in_reading_room");
    expect(gone.ok ? "" : JSON.stringify(gone.issues)).not.toContain("Ola");
  });

  it("hides the record of a request out of the person's view, and won't hand it out (S-339)", async () => {
    const made = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ name: "Pia Invented" }),
    });
    const id = (made.json.researcher as { id: string }).id;
    // Asked for by a system manager: a record on the other site, which the
    // reading room's manager may not view.
    const far = await box("Invented Site Two box 9", w.a2);
    const near = await box("Invented box 9");
    const root = { organizationId: w.a, actor: `user:${w.root}` };
    const asked = await w.service.requestItem(root, id, { recordId: far });
    const kept = await w.service.requestItem(root, id, { recordId: near });
    if (!asked.ok || !kept.ok) throw new Error("not asked");
    const list = await call("GET", `/api/checkouts?researcherId=${id}`, "manager");
    expect(list.status).toBe(200);
    expect(list.body).not.toContain(far);
    const rows = list.json.checkouts as {
      checkout: { id: string; recordId: string | null };
      recordHidden: boolean;
    }[];
    const byId = new Map(rows.map((r) => [r.checkout.id, r]));
    expect(byId.get(asked.value.checkout.id)?.recordHidden).toBe(true);
    expect(byId.get(asked.value.checkout.id)?.checkout.recordId).toBeNull();
    expect(byId.get(kept.value.checkout.id)?.recordHidden).toBe(false);
    expect(byId.get(kept.value.checkout.id)?.checkout.recordId).toBe(near);
    // Not handed out; cancelled all the same, still without the ID.
    const out = await call("POST", `/api/checkouts/${asked.value.checkout.id}/out`, "manager", {});
    expect(out.status).not.toBe(200);
    expect(out.body).not.toContain(far);
    const cancelled = await call(
      "POST",
      `/api/checkouts/${asked.value.checkout.id}/cancel`,
      "manager",
      {},
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.json.status).toBe("cancelled");
    expect(cancelled.body).not.toContain(far);
    // A system manager sees it.
    const all = await w.service.checkouts(root, { researcherId: id });
    expect(JSON.stringify(all)).toContain(far);
  });

  it("notes copies a researcher took or ordered, for researcher staff of the reading room only (T-198c)", async () => {
    const made = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ name: "Quinn Invented" }),
    });
    const id = (made.json.researcher as { id: string }).id;
    const record = await box("Invented box 31");
    const noted = await call("POST", `/api/researchers/${id}/copies`, "manager", {
      copy: {
        recordId: record,
        method: "photo",
        madeBy: "researcher",
        count: 12,
        use: "publication",
        feeAmount: "15.00",
        feeCurrency: "USD",
        note: "Permission letter sent.",
      },
    });
    expect(noted.status, noted.body).toBe(201);
    expect(noted.json.recordHidden).toBe(false);
    expect((noted.json.copy as { count: number }).count).toBe(12);
    expect(noted.json.researcherName).toBe("Quinn Invented");
    // Checked: a fee needs its currency; no future day; a whole count.
    for (const [copy, code] of [
      [
        { recordId: record, method: "scan", madeBy: "staff", count: 1, feeAmount: "2" },
        "fee_incomplete",
      ],
      [{ recordId: record, method: "scan", madeBy: "staff", count: 0 }, "invalid_count"],
      [{ recordId: record, method: "fax", madeBy: "staff", count: 1 }, "invalid_method"],
      [
        { recordId: record, method: "scan", madeBy: "staff", count: 1, madeOn: "2999-01-01" },
        "future_date",
      ],
      [
        { recordId: record, method: "scan", madeBy: "staff", count: 1, price: 3 },
        "invalid_request",
      ],
    ] as const) {
      const r = await call("POST", `/api/researchers/${id}/copies`, "manager", { copy });
      expect(r.status).toBe(422);
      expect(r.body).toContain(code);
    }
    // A record out of sight is the unknown record.
    const far = await box("Invented Site Two box 31", w.a2);
    const hidden = await call("POST", `/api/researchers/${id}/copies`, "manager", {
      copy: { recordId: far, method: "scan", madeBy: "staff", count: 1 },
    });
    expect(hidden.status).not.toBe(201);
    // Listed by researcher and by record; nobody else sees them.
    const mine = await call("GET", `/api/copies?researcherId=${id}`, "manager");
    expect((mine.json.copies as unknown[]).length).toBe(1);
    const byRecord = await call("GET", `/api/copies?recordId=${record}`, "manager");
    expect(byRecord.body).toContain("Quinn Invented");
    for (const who of ["cataloger", "donor", "otherManager"]) {
      const r = await call("GET", `/api/copies?researcherId=${id}`, who);
      expect(r.status, who).not.toBe(200);
      const all = await call("GET", "/api/copies", who);
      expect(all.body, who).not.toContain("Quinn");
      expect(
        (
          await call("POST", `/api/researchers/${id}/copies`, who, {
            copy: { recordId: record, method: "scan", madeBy: "staff", count: 1 },
          })
        ).status,
        who,
      ).not.toBe(201);
    }
    // Not moved to another reading room while copies are noted here (review).
    const root = { organizationId: w.a, actor: `user:${w.root}` };
    const current = await w.service.researcher(root, id);
    if (!current.ok) throw new Error("unread");
    const moved = await w.service.updateResearcher(
      root,
      id,
      { ...ada({ name: "Quinn Invented" }), siteId: w.a2 },
      { expectedVersion: current.value.researcher.version },
    );
    expect(moved.ok ? [] : moved.issues.map((i) => i.code)).toEqual(["copies_noted"]);
    // The record is kept while its copies are noted.
    const me = { organizationId: w.a, actor: `user:${w.root}`, siteId: w.a1 };
    const read = await w.service.readRecord(me, record as never);
    if (!read.ok) throw new Error("unread");
    const gone = await w.service.deleteRecord(me, record as never, {
      expectedVersion: read.value.version,
    });
    expect(gone.ok ? [] : gone.issues.map((i) => i.code)).toContain("in_reading_room");
    // Deleting the researcher on request takes their copies with them.
    const del = await call("DELETE", `/api/researchers/${id}`, "manager");
    expect(del.status, del.body).toBe(200);
    const [left] = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.reading_room_copies WHERE researcher_id = ${id}::uuid`);
    expect(left?.n).toBe(0);
  });

  it("the database never changes a copies entry", async () => {
    const made = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ name: "Rue Invented" }),
    });
    const id = (made.json.researcher as { id: string }).id;
    const record = await box("Invented box 32");
    const noted = await call("POST", `/api/researchers/${id}/copies`, "manager", {
      copy: { recordId: record, method: "scan", madeBy: "staff", count: 3 },
    });
    const copyId = (noted.json.copy as { id: string }).id;
    await expect(
      w.db.execute(sql`UPDATE public.reading_room_copies SET recorded_at = now()
                       WHERE id = ${copyId}::uuid`),
    ).rejects.toThrow();
    await expect(
      w.db.execute(sql`UPDATE public.reading_room_copies
                       SET definition = jsonb_set(definition, '{count}', '4')
                       WHERE id = ${copyId}::uuid`),
    ).rejects.toThrow();
  });

  it("the database keeps a checkout's steps whoever writes", async () => {
    const [row] = await w.db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.reading_room_checkouts WHERE status = 'requested' LIMIT 1`);
    const cid = row?.id ?? "";
    await expect(
      w.db.execute(sql`UPDATE public.reading_room_checkouts SET status = 'returned'
                       WHERE id = ${cid}::uuid`),
    ).rejects.toMatchObject({ constraint: "reading_room_checkouts_steps" });
    await expect(
      w.db.execute(sql`UPDATE public.reading_room_checkouts
                       SET definition = definition || '{"note":"changed"}'::jsonb
                       WHERE id = ${cid}::uuid`),
    ).rejects.toMatchObject({ constraint: "reading_room_checkouts_kept" });
  });
});

describe("names kept only for the organization's period, statistics without names (T-198d, D-364)", () => {
  it("forgets old visits and checkouts into counts, and counts them by month without names", async () => {
    const made = await call("POST", "/api/researchers", "manager", {
      researcher: ada({ name: "Ola Invented", topic: "The  Invented   DEPOT" }),
    });
    expect(made.status, made.body).toBe(201);
    const id = (made.json.researcher as { id: string }).id;
    for (const on of ["2020-03-05", "2026-11-02"]) {
      const v = await call("POST", `/api/researchers/${id}/visits`, "manager", { visit: { on } });
      expect(v.status, v.body).toBe(201);
    }
    const record = await makeAs(w, w.a, w.a1, {
      kind: "archival_unit",
      level: "file",
      title: "Invented box of forgotten use",
      templateKey: "t-unit",
      fields: {},
    });
    const checkoutIds: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const asked = await call("POST", `/api/researchers/${id}/requests`, "manager", {
        request: { recordId: record },
      });
      const cid = (asked.json.checkout as { id: string }).id;
      expect((await call("POST", `/api/checkouts/${cid}/out`, "manager", {})).status).toBe(200);
      expect((await call("POST", `/api/checkouts/${cid}/in`, "manager", {})).status).toBe(200);
      checkoutIds.push(cid);
    }
    // A finished checkout inside the period can't be deleted, whoever writes.
    await expect(
      w.db.execute(
        sql`DELETE FROM public.reading_room_checkouts WHERE id = ${checkoutIds[1] ?? ""}::uuid`,
      ),
    ).rejects.toMatchObject({ constraint: "reading_room_checkouts_retained" });
    // Nor from inside a session's own trigger (the depth isn't what decides).
    const slip = checkoutIds[1] ?? "";
    await expect(
      w.db.transaction(async (q) => {
        await q.execute(sql`CREATE TEMP TABLE t198d_poke (n integer) ON COMMIT DROP`);
        await q.rows(sql`SELECT set_config('oculus_test.slip', ${slip}, true)`);
        await q.execute(sql`CREATE FUNCTION pg_temp.t198d_drop() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN
            DELETE FROM public.reading_room_checkouts
            WHERE id = current_setting('oculus_test.slip')::uuid;
            RETURN NEW;
          END $$`);
        await q.execute(sql`CREATE TRIGGER t198d_poke AFTER INSERT ON pg_temp.t198d_poke
          FOR EACH ROW EXECUTE FUNCTION pg_temp.t198d_drop()`);
        await q.execute(sql`INSERT INTO pg_temp.t198d_poke VALUES (1)`);
      }),
    ).rejects.toMatchObject({ constraint: "reading_room_checkouts_retained" });
    // One of them went out in 2021 (as the owner, around the steps' guard).
    await w.db.transaction(async (q) => {
      await q.execute(
        sql`ALTER TABLE public.reading_room_checkouts DISABLE TRIGGER reading_room_checkouts_guard`,
      );
      await q.execute(sql`UPDATE public.reading_room_checkouts
        SET out_at = '2021-06-10T10:00:00Z', returned_at = '2021-06-10T15:00:00Z'
        WHERE id = ${checkoutIds[0] ?? ""}::uuid`);
      await q.execute(
        sql`ALTER TABLE public.reading_room_checkouts ENABLE ALWAYS TRIGGER reading_room_checkouts_guard`,
      );
    });

    expect((await call("GET", "/api/reading-room/retention", "manager")).json).toEqual({
      years: 3,
    });
    // Only a system manager sets the period.
    expect((await call("PUT", "/api/reading-room/retention", "manager", { years: 2 })).status).toBe(
      403,
    );
    expect((await call("PUT", "/api/reading-room/retention", "root", { years: 0 })).status).toBe(
      422,
    );
    const set = await call("PUT", "/api/reading-room/retention", "root", { years: 2 });
    expect(set.status, set.body).toBe(200);
    expect(set.json).toEqual({ years: 2 });

    // The old visit and the old checkout are gone; the new ones stay.
    const visits = await w.db.rows<{ on: string }>(sql`
      SELECT definition ->> 'on' AS on FROM public.researcher_visits
      WHERE researcher_id = ${id}::uuid ORDER BY 1`);
    expect(visits.map((v) => v.on)).toEqual(["2026-11-02"]);
    const left = await w.db.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.reading_room_checkouts WHERE researcher_id = ${id}::uuid`);
    expect(left.map((r) => r.id)).toEqual([checkoutIds[1]]);
    // What is left of them names no one.
    const tallies = await w.db.rows<Record<string, unknown>>(sql`
      SELECT kind, to_char(month, 'YYYY-MM') AS month, record_id::text AS record_id, count
      FROM public.reading_room_tallies WHERE site_id = ${w.a1}::uuid ORDER BY kind, month`);
    expect(tallies).toEqual(
      expect.arrayContaining([
        { kind: "item", month: "2021-06", record_id: record, count: 1 },
        { kind: "visit", month: "2020-03", record_id: null, count: 1 },
      ]),
    );

    // To the end of this year, whichever it is: the visits above are made now.
    const thisYear = new Date().getUTCFullYear();
    const stats = await call(
      "GET",
      `/api/reading-room/statistics?siteId=${w.a1}&from=2020-01&to=${String(thisYear)}-12`,
      "manager",
    );
    expect(stats.status, stats.body).toBe(200);
    const months = stats.json.months as { month: string; visits: number; itemsOut: number }[];
    expect(months).toHaveLength((thisYear - 2019) * 12);
    expect(months.find((m) => m.month === "2020-03")?.visits).toBe(1);
    expect(months.find((m) => m.month === "2021-06")?.itemsOut).toBe(1);
    expect(months.find((m) => m.month === "2026-11")?.visits).toBeGreaterThanOrEqual(1);
    const used = (stats.json.records as { recordId: string; title: string; times: number }[]).find(
      (r) => r.recordId === record,
    );
    expect(used).toEqual({ recordId: record, title: "Invented box of forgotten use", times: 2 });
    expect(stats.json.topics).toEqual(
      expect.arrayContaining([{ topic: "the invented depot", researchers: 1 }]),
    );
    expect(stats.body).not.toContain("Ola Invented");
    // Not for those who may not see this reading room's researchers.
    for (const as of ["cataloger", "otherManager", "stranger"]) {
      const r = await call(
        "GET",
        `/api/reading-room/statistics?siteId=${w.a1}&from=2020-01&to=${String(thisYear)}-12`,
        as,
      );
      expect(r.status, as).not.toBe(200);
      expect(r.body).not.toContain("invented depot");
    }
    expect(
      (
        await call(
          "GET",
          `/api/reading-room/statistics?siteId=${w.a1}&from=2026-12&to=2020-01`,
          "manager",
        )
      ).status,
    ).toBe(422);
  });
});
