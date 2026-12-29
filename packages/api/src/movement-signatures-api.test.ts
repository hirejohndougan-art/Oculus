// Terms and signatures at entry and exit over HTTP (S-631, D-712): a site's
// own terms kept as versions; a depositor's signature with the terms shown,
// and a receiver's, at the version read; a changed intake no longer says
// what was signed; what is due back listed and reminded of once a week, to
// people who may see donors only; nothing deleted. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { daysAfter } from "@oculus/core/care-tasks";
import { sql } from "@oculus/db";
import { codesOf, makeCareWorld, type CareWorld, type PersonName } from "./care.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import type { DateReminderMailInput } from "./mail-messages.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { fullSession } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let c: CareWorld;
let today = "";
let token = "";

beforeAll(async () => {
  c = await makeCareWorld();
  today = await c.today();
  token = (await fullSession(c.w.db, c.w.manager, c.w.a)).token;
}, 120_000);
afterAll(() => c.close());

/** A change by the site's manager, with the version read as `If-Match`. */
async function send(
  method: "POST" | "PUT",
  url: string,
  body: unknown,
  version?: number,
): Promise<{ status: number; json: Record<string, unknown>; etag: unknown }> {
  const app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: c.w.db, service: c.w.service, log: () => undefined }),
  });
  try {
    const res = await app.inject({
      method,
      url,
      headers: {
        origin: SAME_ORIGIN.origin,
        [SITE_HEADER]: c.w.a1,
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [CSRF_HEADER]: csrfTokenFor(token) ?? "",
        "content-type": "application/json",
        ...(version === undefined ? {} : { "if-match": `"v${String(version)}"` }),
      },
      payload: JSON.stringify(body),
    });
    return { status: res.statusCode, json: res.json(), etag: res.headers.etag };
  } finally {
    await app.close();
  }
}

const drawn = {
  kind: "drawn",
  width: 1000,
  height: 300,
  strokes: [[10, 10, 200, 120, 300, 40]],
};
const intake = (number: string, extra: Record<string, unknown> = {}) => ({
  siteId: c.w.a1,
  number,
  status: "open",
  enteredOn: "2026-01-05",
  reason: "deposit",
  owner: { name: "Invented Owner" },
  objects: [{ description: "A tin lantern" }],
  ...extra,
});
const addIntake = async (number: string, extra: Record<string, unknown> = {}) => {
  const made = await send("POST", "/api/intakes", { intake: intake(number, extra) });
  expect(made.status, JSON.stringify(made.json)).toBe(201);
  return (made.json.intake as { id: string }).id;
};
const addExit = async (number: string, extra: Record<string, unknown>) =>
  send("POST", "/api/exits", {
    exit: {
      siteId: c.w.a1,
      number,
      status: "planned",
      reason: "conservation",
      recipient: { name: "Invented Studio" },
      objects: [{ description: "An album" }, { description: "A map" }],
      ...extra,
    },
  });
interface Signed {
  signatures: { signerName: string; current: boolean; terms: string; takenBy: string }[];
  version: number;
  terms: { text: string; version: number } | null;
  maySign: boolean;
}

describe("entry terms", () => {
  it("are a site's own words, kept as versions, with a starter for who may write them", async () => {
    const url = `/api/entry-terms?siteId=${c.w.a1}`;
    const none = await c.call("GET", url, "manager");
    expect(none.json).toMatchObject({ text: "", version: 0, mayEdit: true });
    expect(none.json.starter).toContain("return date");
    // Cataloguers don't see donors, so nor their intakes' terms.
    expect((await c.call("GET", url, "cataloger")).status).toBe(404);
    expect((await c.call("GET", url, "other")).status).toBe(404);
    const save = (text: string, expectedVersion: number) =>
      send("PUT", "/api/entry-terms", { siteId: c.w.a1, text, expectedVersion });
    expect(codesOf((await save(" ", 0)) as never)).toEqual(["required"]);
    expect((await save("Left at your own risk.", 0)).json).toMatchObject({ version: 1 });
    expect((await save("Other", 0)).status).toBe(412);
  });
});

describe("signatures", () => {
  it("are the depositor's on an intake, with the terms as shown, until the intake changes", async () => {
    const id = await addIntake("E-1");
    const url = `/api/intakes/${id}/signatures`;
    expect((await c.call("GET", url, "cataloger")).status).toBe(404);
    expect((await c.call("GET", url, "stranger")).status).toBe(404);
    expect((await c.call("GET", url, "manager")).json).toMatchObject({
      signatures: [],
      version: 1,
      terms: { text: "Left at your own risk.", version: 1 },
      maySign: true,
    });
    const sign = (extra: Record<string, unknown> = {}, version = 1) =>
      send(
        "POST",
        url,
        { signerName: "Invented Owner", signature: drawn, termsVersion: 1, ...extra },
        version,
      );
    expect(codesOf((await sign({ termsVersion: null })) as never)).toEqual(["terms_changed"]);
    expect(codesOf((await sign({ signature: { kind: "typed" } })) as never)).toEqual([
      "invalid_signature",
    ]);
    expect((await sign({}, 9)).status).toBe(412);
    const signed = await sign();
    expect(signed.status, JSON.stringify(signed.json)).toBe(201);
    // Its receipt is accepted that day, in the same save.
    expect(signed.etag).toBe('"v2"');
    expect(signed.json as unknown as Signed).toMatchObject({
      version: 2,
      signatures: [
        { signerName: "Invented Owner", current: true, terms: "Left at your own risk." },
      ],
    });
    const now = await c.call("GET", `/api/intakes/${id}`, "manager");
    expect(now.json).toMatchObject({ version: 2, intake: { receiptAcceptedOn: today } });
    // A later return day isn't what they signed for.
    const changed = await send(
      "PUT",
      `/api/intakes/${id}`,
      { intake: intake("E-1", { receiptAcceptedOn: today, returnBy: daysAfter(today, 300) }) },
      2,
    );
    expect(changed.status, JSON.stringify(changed.json)).toBe(200);
    const after = (await c.call("GET", url, "manager")).json as unknown as Signed;
    expect(after.signatures[0]?.current).toBe(false);
    const again = await sign({ signature: { kind: "typed", name: "Invented Owner" } }, 3);
    expect((again.json as unknown as Signed).signatures.map((s) => s.current)).toEqual([
      true,
      false,
    ]);
    await expect(
      c.w.db.execute(sql`DELETE FROM public.movement_signatures WHERE intake_id = ${id}::uuid`),
    ).rejects.toThrow();
  });

  it("are the receiver's on an exit, which leaves for a while only once authorised", async () => {
    expect(codesOf((await addExit("X-0", { status: "done", exitedOn: today })) as never)).toEqual([
      "authorisation_required",
    ]);
    const made = await addExit("X-1", {
      status: "done",
      exitedOn: today,
      authorisedBy: { name: "Invented Curator" },
      authorisedOn: today,
    });
    expect(made.status, JSON.stringify(made.json)).toBe(201);
    const url = `/api/exits/${(made.json.exit as { id: string }).id}/signatures`;
    const body = { signerName: "Invented Courier", signature: drawn, termsVersion: null };
    const signed = await send("POST", url, body, 1);
    expect(signed.status, JSON.stringify(signed.json)).toBe(201);
    expect(signed.json).toMatchObject({
      version: 1,
      terms: null,
      signatures: [{ signerName: "Invented Courier", terms: "", current: true }],
    });
    const cancelled = await addExit("X-2", { status: "cancelled", notes: "Not needed." });
    const other = `/api/exits/${(cancelled.json.exit as { id: string }).id}/signatures`;
    expect((await c.call("GET", other, "manager")).json.maySign).toBe(false);
    expect(codesOf((await send("POST", other, body, 1)) as never)).toEqual(["not_now"]);
  });
});

describe("what is due back", () => {
  it("is listed, late first, and reminded of once a week to people who may change it", async () => {
    const late = await addIntake("E-2", { returnBy: "2026-02-01" });
    const later = await addIntake("E-3", { returnBy: daysAfter(today, 60) });
    await addIntake("E-4", {
      returnBy: "2026-02-01",
      status: "returned",
      returnedOn: "2026-02-01",
    });
    const soon = await addExit("X-3", {
      status: "done",
      exitedOn: "2026-01-02",
      authorisedBy: { name: "Invented Curator" },
      returnBy: daysAfter(today, 5),
    });
    const away = (soon.json.exit as { id: string }).id;
    const due = async (as: PersonName) => (await c.call("GET", "/api/returns-due", as)).json.due;
    expect(await due("manager")).toMatchObject([
      { kind: "intake", id: late, number: "E-2", party: "Invented Owner", state: "overdue" },
      {
        kind: "exit",
        id: away,
        party: "Invented Studio",
        things: "An album and 1 more",
        state: "soon",
        mayEdit: true,
      },
    ]);
    // An owner who is a record, not a name written in, is named too (S-1975).
    const owner = await c.record(c.w.a1, "Invented Lender", {
      kind: "agent",
      agentType: "person",
    });
    const owned = await addIntake("E-5", { returnBy: "2026-02-02", owner: { recordId: owner } });
    expect(await due("manager")).toContainEqual(
      expect.objectContaining({ id: owned, party: "Invented Lender" }),
    );
    expect(await due("cataloger")).toEqual([]);
    expect(await due("stranger")).toEqual([]);

    const queued: DateReminderMailInput[] = [];
    const mailing = await c.server({
      dates: {
        remind: (m) => {
          queued.push(m);
          return Promise.resolve();
        },
      },
    });
    const remind = (as: PersonName, itemIds: string[]) =>
      c.callOn(mailing, "POST", "/api/return-reminders", as, { itemIds });
    expect((await remind("cataloger", [late])).json).toMatchObject({
      sent: 0,
      skipped: [{ itemId: late, why: "not_found" }],
    });
    const sent = await remind("manager", [late, away, later]);
    expect(sent.json).toMatchObject({
      reminded: 2,
      sent: queued.length,
      skipped: [{ itemId: later, why: "not_due" }],
    });
    expect(queued[0]).toMatchObject({
      about: "returns",
      lines: [
        { what: "Intake E-2 is due back to its owner", target: "A tin lantern" },
        { what: "Exit X-3 is due back here", target: "An album and 1 more" },
      ],
    });
    expect(queued.some((m) => /^(cataloger|reader|other)-/.test(m.email))).toBe(false);
    expect((await remind("manager", [late])).json.skipped).toEqual([
      { itemId: late, why: "recently_reminded" },
    ]);
  });
});
