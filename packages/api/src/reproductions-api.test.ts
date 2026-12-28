// Reproductions over HTTP (S-630, D-711): a request recorded by an editor,
// approved only by someone who may publish, delivered with its copies; the
// rights known in what is asked for shown; out of sight can't be named; every
// save kept, and what one names kept too; a digital file's own maker, day,
// reference and rights as a copy. Everything is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "@oculus/db";
import { codesOf, makeCareWorld, type CareWorld, type PersonName } from "./care.fixtures.js";

let c: CareWorld;
let today = "";
let map = "";
let album = "";
let scan = "";
let onTwo = "";
let author = "";

beforeAll(async () => {
  c = await makeCareWorld();
  today = await c.today();
  map = await c.record(c.w.a1, "Invented map");
  album = await c.record(c.w.a1, "Invented album");
  scan = await c.record(c.w.a1, "Invented scan of the map", {
    kind: "digital_asset",
    represents: map,
    mediaType: "image/tiff",
  });
  onTwo = await c.record(c.w.a2, "Invented other-site map");
  author = await c.record(c.w.a1, "Invented Author", { kind: "agent", agentType: "person" });
}, 120_000);
afterAll(() => c.close());

const request = (extra: Record<string, unknown> = {}) => ({
  requester: "Invented Author",
  purpose: "publication",
  askedOn: today,
  items: [{ recordId: map, what: "Whole sheet" }],
  ...extra,
});
const post = (as: PersonName, extra: Record<string, unknown> = {}, siteId: string = c.w.a1) =>
  c.call("POST", "/api/reproduction-requests", as, { siteId, request: request(extra) });

describe("a reproduction request", () => {
  it("is asked, approved by someone who may publish, then delivered with its copies", async () => {
    expect((await post("reader")).status).toBe(403);
    expect((await post("other")).status).toBe(404);
    expect((await post("cataloger", {}, c.w.a2)).status).toBe(404);
    expect(codesOf(await post("cataloger", { items: [{ recordId: onTwo }] }))).toEqual([
      "unknown_record",
    ]);
    expect(codesOf(await post("cataloger", { items: [{ recordId: author }] }))).toEqual([
      "unknown_record",
    ]);
    expect(codesOf(await post("cataloger", { requesterId: map }))).toEqual(["unknown_record"]);
    expect(codesOf(await post("cataloger", { copies: [{ assetId: map }] }))).toEqual([
      "unknown_record",
    ]);
    expect(codesOf(await post("cataloger", { dpi: 300 }))).toEqual(["invalid_request"]);
    // An editor can't record one as already approved.
    expect((await post("cataloger", { status: "approved", decidedOn: today })).status).toBe(403);
    const right = await c.call("POST", "/api/rights-records", "cataloger", {
      siteId: c.w.a1,
      rights: { kind: "right", type: "copyright", party: "Invented Heirs", objects: [map] },
    });
    const license = await c.call("POST", "/api/rights-records", "cataloger", {
      siteId: c.w.a1,
      rights: { kind: "granted", type: "copyright", party: "Invented Author", objects: [album] },
    });
    expect(codesOf(await post("cataloger", { rightsId: right.json.id }))).toEqual([
      "unknown_license",
    ]);

    const made = await post("cataloger", { requesterId: author, rightsId: license.json.id });
    expect(made.status, made.body).toBe(201);
    expect(made.json).toMatchObject({
      version: 1,
      open: true,
      mayEdit: true,
      mayDecide: false,
      titles: { [map]: "Invented map", [author]: "Invented Author" },
      rights: [{ id: right.json.id, party: "Invented Heirs", state: "in_force", recordIds: [map] }],
    });
    const url = `/api/reproduction-requests/${made.json.id as string}`;
    const put = (as: PersonName, expectedVersion: number, extra: Record<string, unknown>) =>
      c.call("PUT", url, as, { request: request(extra), expectedVersion });
    const approved = { status: "approved", decidedOn: today, decision: "Credit us." };
    expect((await put("reader", 1, {})).status).toBe(403);
    expect((await put("other", 1, {})).status).toBe(404);
    expect((await put("cataloger", 1, approved)).status).toBe(403);
    const yes = await put("root", 1, approved);
    expect(yes.json).toMatchObject({ version: 2, mayDecide: true, request: approved });
    expect((await put("cataloger", 1, approved)).status).toBe(412);
    // What was approved can't be changed or added to by an editor alone; its fee can.
    expect((await put("cataloger", 2, { ...approved, decision: "" })).status).toBe(403);
    expect(
      (
        await put("cataloger", 2, {
          ...approved,
          items: [{ recordId: map }, { recordId: album }],
        })
      ).status,
    ).toBe(403);
    const delivered = await put("cataloger", 2, {
      ...approved,
      status: "delivered",
      deliveredOn: today,
      deliveredHow: "Download link",
      fee: { amount: "25.00", currency: "USD" },
      copies: [{ assetId: scan, reference: "R-1" }, { reference: "R-2" }],
    });
    expect(delivered.json).toMatchObject({
      version: 3,
      open: true,
      titles: { [scan]: "Invented scan of the map" },
    });
    const list = await c.call("GET", `/api/reproduction-requests?siteId=${c.w.a1}`, "reader");
    expect(list.json).toMatchObject({
      mayAdd: false,
      mayDecide: false,
      requests: [{ status: "delivered", unpaid: true, late: false, items: 1 }],
    });
    for (const [id, count] of [
      [scan, 1],
      [map, 1],
      [album, 0],
    ] as const) {
      const of = await c.call("GET", `/api/reproduction-requests?recordId=${id}`, "cataloger");
      expect(of.json.requests).toHaveLength(count);
    }
    expect((await c.call("GET", url, "stranger")).status).toBe(404);
    expect((await c.call("GET", url, "reader")).json.history).toHaveLength(3);
    await expect(
      c.w.db.execute(
        sql`DELETE FROM public.reproduction_requests WHERE id = ${made.json.id as string}::uuid`,
      ),
    ).rejects.toThrow();
    const gone = await c.w.service.deleteRecord(
      { organizationId: c.w.a, actor: `user:${c.w.root}`, siteId: c.w.a1 },
      author as never,
      { expectedVersion: 1 },
    );
    expect(gone.ok ? [] : gone.issues.map((i) => i.code)).toContain("has_reproduction_requests");
  });
});

describe("an answer once given (S-1466)", () => {
  it("is taken back only by someone who may give one", async () => {
    const made = await post("root", {
      status: "refused",
      decidedOn: today,
      decision: "The family asked us not to.",
    });
    expect(made.status, made.body).toBe(201);
    const url = `/api/reproduction-requests/${made.json.id as string}`;
    const put = (as: PersonName, extra: Record<string, unknown>) =>
      c.call("PUT", url, as, { request: request(extra), expectedVersion: 1 });
    expect((await put("cataloger", { status: "asked" })).status).toBe(403);
    expect((await put("cataloger", { status: "cancelled" })).status).toBe(403);
    expect((await put("root", { status: "asked" })).status).toBe(200);
  });
});

describe("a copy's own details", () => {
  it("are kept on the digital file, version by version, and go with it", async () => {
    const file = await c.record(c.w.a1, "Invented photograph", {
      kind: "digital_asset",
      represents: album,
      mediaType: "image/jpeg",
    });
    const url = `/api/records/${file}/reproduction`;
    expect((await c.call("GET", url, "reader")).json).toMatchObject({
      version: 0,
      mayEdit: false,
      reproduction: { maker: "", capturedOn: null },
    });
    expect((await c.call("GET", url, "other")).status).toBe(404);
    expect((await c.call("GET", `/api/records/${album}/reproduction`, "reader")).status).toBe(404);
    const put = (as: PersonName, expectedVersion: number, extra: Record<string, unknown> = {}) =>
      c.call("PUT", url, as, {
        reproduction: {
          maker: "Ada",
          makerId: author,
          capturedOn: "2020-05-01",
          method: "scan",
          reference: "R-9",
          rightsHolder: "Invented Studio",
          ...extra,
        },
        expectedVersion,
      });
    expect((await put("reader", 0)).status).toBe(403);
    expect((await put("other", 0)).status).toBe(404);
    expect(codesOf(await put("cataloger", 0, { makerId: album }))).toEqual(["unknown_record"]);
    expect(codesOf(await put("cataloger", 0, { iso: 100 }))).toEqual(["invalid_request"]);
    expect((await put("cataloger", 0)).json).toMatchObject({
      version: 1,
      makerTitle: "Invented Author",
      reproduction: { maker: "Ada", capturedOn: "2020-05-01", rightsHolder: "Invented Studio" },
    });
    expect((await put("cataloger", 0)).status).toBe(412);
    expect((await put("cataloger", 1, { method: null })).json.history).toHaveLength(2);
    await expect(
      c.w.db.execute(sql`DELETE FROM public.reproduction_details WHERE record_id = ${file}::uuid`),
    ).rejects.toThrow();
    const gone = await c.w.service.deleteRecord(
      { organizationId: c.w.a, actor: `user:${c.w.root}`, siteId: c.w.a1 },
      file as never,
      { expectedVersion: 1 },
    );
    expect(gone.ok, JSON.stringify(gone)).toBe(true);
  });
});
