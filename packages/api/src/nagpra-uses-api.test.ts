// NAGPRA consent in requests for copies and the use-of-collections log
// (S-614, D-713): a marked record, or a scan of one, is refused until a
// consent in force that day allows photography (copies, photography and
// filming) or research (every other use); what was saved before the mark
// stays readable and can be changed or cancelled, not taken further; the
// refusal names no category. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { daysAfter } from "@oculus/core/care-tasks";
import { codesOf, makeCareWorld, type CareWorld } from "./care.fixtures.js";

let c: CareWorld;
let today = "";
let basket = "";
let scan = "";
let plain = "";
let person = "";

beforeAll(async () => {
  c = await makeCareWorld();
  today = await c.today();
  basket = await c.record(c.w.a1, "Invented basket");
  scan = await c.record(c.w.a1, "Invented photograph of the basket", {
    kind: "digital_asset",
    represents: basket,
    mediaType: "image/jpeg",
  });
  plain = await c.record(c.w.a1, "Invented lantern");
  person = await c.record(c.w.a1, "Invented Researcher", { kind: "agent", agentType: "person" });
  expect((await c.call("PUT", "/api/nagpra/settings", "root", { enabled: true })).status).toBe(200);
}, 120_000);
afterAll(() => c.close());

const mark = async (value: unknown) => {
  const done = await c.call("PUT", `/api/records/${basket}/nagpra`, "root", { mark: value });
  expect(done.status, done.body).toBe(200);
};
const consent = async (uses: string[], extra: Record<string, unknown> = {}) => {
  const made = await c.call("POST", `/api/records/${basket}/nagpra/consents`, "root", {
    consent: { parties: ["Invented Nation"], givenOn: "2026-01-10", uses, ...extra },
  });
  expect(made.status, made.body).toBe(201);
  const id = (made.json.consents as { id: string; withdrawnAt?: string | null }[]).at(0)?.id ?? "";
  return async () => {
    const gone = await c.call(
      "POST",
      `/api/records/${basket}/nagpra/consents/${id}/withdraw`,
      "root",
      { reason: "Invented." },
    );
    expect(gone.status, gone.body).toBe(200);
  };
};

const request = (extra: Record<string, unknown> = {}) => ({
  requester: "Invented Author",
  purpose: "publication",
  askedOn: today,
  items: [{ recordId: basket }],
  ...extra,
});
const ask = (extra: Record<string, unknown> = {}) =>
  c.call("POST", "/api/reproduction-requests", "cataloger", {
    siteId: c.w.a1,
    request: request(extra),
  });
const answer = (id: unknown, expectedVersion: number, extra: Record<string, unknown>) =>
  c.call("PUT", `/api/reproduction-requests/${String(id)}`, "root", {
    request: request(extra),
    expectedVersion,
  });
const use = (extra: Record<string, unknown> = {}) => ({
  kind: "research-visit",
  status: "booked",
  date: today,
  summary: "Invented visit.",
  peopleIds: [person],
  objectIds: [basket],
  visitors: 1,
  ...extra,
});
const log = (extra: Record<string, unknown> = {}) =>
  c.call("POST", "/api/collection-uses", "cataloger", { use: use(extra) });
const change = (id: string, expectedVersion: number, extra: Record<string, unknown>) =>
  c.call("PUT", `/api/collection-uses/${id}`, "cataloger", { use: use(extra), expectedVersion });
const NEEDED = ["nagpra_consent_needed"];

describe("a request for copies", () => {
  it("needs a consent allowing photography when named, approved and delivered", async () => {
    // Asked before the mark: it stays, and goes no further.
    const early = await ask();
    expect(early.status, early.body).toBe(201);
    await mark({ category: "sacred_object" });
    expect((await answer(early.json.id, 1, { note: "Call back." })).status).toBe(200);
    const approve = { status: "approved", decidedOn: today };
    expect(codesOf(await answer(early.json.id, 2, approve))).toEqual(NEEDED);

    const refused = await ask();
    expect(refused.status).toBe(422);
    expect(codesOf(refused)).toEqual(NEEDED);
    expect(refused.json.issues).toMatchObject([{ path: ["items", 0, "recordId"] }]);
    expect(refused.body).not.toContain("sacred");
    // A scan of it, asked for or sent, is the same.
    expect(codesOf(await ask({ items: [{ recordId: scan }] }))).toEqual(NEEDED);
    expect(
      codesOf(await ask({ items: [{ recordId: plain }], copies: [{ assetId: scan }] })),
    ).toEqual(NEEDED);
    expect((await ask({ items: [{ recordId: plain }] })).status).toBe(201);

    // Research isn't photography.
    const withdrawResearch = await consent(["research"]);
    expect(codesOf(await ask())).toEqual(NEEDED);
    await withdrawResearch();
    const withdraw = await consent(["photography"]);
    expect((await ask({ items: [{ recordId: scan }] })).status).toBe(201);
    expect((await answer(early.json.id, 2, approve)).json).toMatchObject({ version: 3 });
    // Withdrawn after it was approved: nothing is sent.
    await withdraw();
    const deliver = { ...approve, status: "delivered", deliveredOn: today };
    expect(codesOf(await answer(early.json.id, 3, deliver))).toEqual(NEEDED);
    expect((await answer(early.json.id, 3, { status: "cancelled" })).status).toBe(200);
    await mark(null);
  });
});

describe("the use-of-collections log", () => {
  it("needs a consent for research, or photography for pictures, on the use's own day", async () => {
    const early = await log({ status: "requested" });
    expect(early.status, early.body).toBe(201);
    const id = (early.json.use as { id: string }).id;
    await mark({ category: "sacred_object" });
    // Saved before the mark: its words change, it isn't booked.
    expect(
      (await change(id, 1, { status: "requested", summary: "Invented, by phone." })).status,
    ).toBe(200);
    expect(codesOf(await change(id, 2, { status: "booked" }))).toEqual(NEEDED);
    const refused = await log();
    expect(codesOf(refused)).toEqual(NEEDED);
    expect(refused.json.issues).toMatchObject([{ path: ["objectIds", 0] }]);
    expect((await log({ objectIds: [plain] })).status).toBe(201);
    expect((await log({ status: "cancelled" })).status).toBe(201);

    const end = daysAfter(today, 10);
    const withdraw = await consent(["research"], { endsOn: end });
    expect((await change(id, 2, { status: "booked" })).status).toBe(200);
    // Not after the consent's last day.
    expect(codesOf(await change(id, 3, { date: daysAfter(end, 1) }))).toEqual(NEEDED);
    for (const kind of ["photography-filming", "reproduction-request"]) {
      expect(codesOf(await log({ kind }))).toEqual(NEEDED);
      expect(codesOf(await log({ kind, objectIds: [scan] }))).toEqual(NEEDED);
    }
    for (const kind of ["group-visit", "event-handling"]) {
      expect((await log({ kind, objectIds: [scan] })).status).toBe(201);
    }
    await withdraw();
    expect(codesOf(await change(id, 3, { status: "done", rulesAccepted: true }))).toEqual(NEEDED);
    expect((await change(id, 3, { status: "cancelled" })).status).toBe(200);
    const pictures = await consent(["photography"]);
    expect((await log({ kind: "photography-filming" })).status).toBe(201);
    await pictures();
  });
});
