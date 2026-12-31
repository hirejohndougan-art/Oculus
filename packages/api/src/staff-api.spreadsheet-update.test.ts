// Spreadsheet import's later parts over HTTP (T-116, D-646): ID numbers,
// file names, boxes and folders on new drafts; saved columns; and updating
// records already here, every change shown first, then undone. Every record
// is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  csrfTokenFor,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import { insertTemplateVersion } from "@oculus/db";
import { listSheetUpdates } from "@oculus/db/on-demand";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { readRowVersions } from "./spreadsheet-update.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  actorOf,
  field,
  fullSession,
  INC,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
let room = "";
const tokens: Record<string, string> = {};
const DAY = "2026-12-20";
const Q = "template=t-sheet&kind=object";

beforeAll(async () => {
  w = await makeWorld();
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({
      db: w.db,
      service: w.service,
      log: () => undefined,
      rateLimits: { import: 1000, write: 1000 },
    }),
  });
  const make = async (name: string, user: UserId, org: OrganizationId) => {
    tokens[name] = (await fullSession(w.db, user, org)).token;
  };
  await make("root", w.root, w.a);
  await make("cataloger", w.cataloger, w.a);
  await make("reader", w.reader, w.a);
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-sheet",
      organizationId: w.a,
      label: "Sheet",
      appliesTo: ["object"],
      fields: [
        field("rights", "rights"),
        field("note", "text"),
        field("tags", "text", { repeatable: true }),
        field("number", "identifier", { identifierTypes: ["object_number"], visibility: "staff" }),
      ],
    }),
  );
  const saved = ok(
    await w.service.saveStorageLocation(
      { organizationId: w.a, actor: actorOf(w.root) },
      null,
      { siteId: w.a1, kind: "storage", name: "Invented room", level: 0 },
      { expectedVersion: 0 },
    ),
  );
  room = saved.location.id;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  options: { as?: string; csv?: string; body?: unknown; site?: SiteId } = {},
) {
  const token = tokens[options.as ?? "cataloger"] ?? "";
  const res = await app.inject({
    method,
    url: `/api/spreadsheet-imports${path}`,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: options.site ?? w.a1,
      ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
      ...(options.csv === undefined ? {} : { "content-type": "application/octet-stream" }),
      ...(options.body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(options.csv === undefined ? {} : { payload: options.csv }),
    ...(options.body === undefined ? {} : { payload: JSON.stringify(options.body) }),
  });
  const text = res.body;
  return {
    status: res.statusCode,
    json: (text === "" ? {} : JSON.parse(text)) as Record<string, unknown>,
  };
}

const at = () => ({ organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 });
const read = async (id: string) => ok(await w.service.readRecord(at(), id as RecordId));
const mapped = (columns: Record<string, string>) =>
  `&mapping=${encodeURIComponent(JSON.stringify(columns))}`;
const placed = () => `&place=${room}&movedOn=${DAY}`;

/** A record made by hand, with its ID number. */
async function numbered(number: string, title: string, fields: Record<string, unknown> = {}) {
  const made = ok(
    await w.service.createRecord(
      at(),
      {
        kind: "object",
        title,
        templateKey: "t-sheet",
        fields: { rights: { uri: INC }, ...fields },
      },
      {
        identifiers: {
          current: [{ type: "object_number", value: number, primary: true }],
          former: [],
        },
      },
    ),
  );
  return made.record.id;
}

interface PlanRow {
  readonly row: number;
  readonly status: string;
  readonly recordId?: string;
  readonly version?: number;
  readonly problems: string[];
  readonly changes: { field: string; before: string; after: string }[];
  readonly files?: string[];
}
interface Result {
  readonly row: number;
  readonly outcome: string;
  readonly recordId?: string;
  readonly problems?: string[];
}

describe("new drafts with their ID number, files and box (T-116)", () => {
  const COLUMNS = {
    Title: "title",
    "ID number": "record:number",
    Number: "number",
    Files: "file:names",
    Box: "container:box",
    Folder: "container:folder",
  };
  const CSV =
    "Title,ID number,Number,Files,Box,Folder\n" +
    "Invented cup,N-1,,cup.jpg | cup_back.jpg,4,2\n" +
    "Invented jug,,N-2,,4,\n" +
    "Invented jar,,,,shelf by the door,\n";

  it("asks for the place of the boxes, checks them, and refuses a box it can't read", async () => {
    const first = await call("POST", `/plan?${Q}`, { csv: CSV });
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({
      mapping: COLUMNS,
      wouldCreate: 2,
      refused: 1,
      boxes: { placeNeeded: true, made: [] },
    });
    expect((first.json.rows as PlanRow[])[0]?.files).toEqual(["cup.jpg", "cup_back.jpg"]);
    const saving = await call("POST", `?${Q}&skipRefused=1`, { csv: CSV });
    expect(saving.status).toBe(422);
    expect(JSON.stringify(saving.json)).toContain("place_required");
    const second = await call("POST", `/plan?${Q}${placed()}`, { csv: CSV });
    expect(second.json.boxes).toEqual({
      placeNeeded: false,
      made: ["Invented room › Box 4", "Invented room › Box 4 › Folder 2"],
    });
  });

  it("saves the drafts with their numbers and puts them in their boxes", async () => {
    const done = await call("POST", `?${Q}&skipRefused=1${placed()}`, { csv: CSV });
    expect(done.status).toBe(201);
    const rows = done.json.rows as (Result & { files?: string[] })[];
    expect(rows.map((r) => r.problems)).toEqual([undefined, undefined]);
    expect(rows[0]?.files).toEqual(["cup.jpg", "cup_back.jpg"]);
    const [cup, jug] = rows.map((r) => r.recordId ?? "");
    expect((await read(cup ?? "")).state).toBe("draft");
    const where = async (id: string) =>
      ok(await w.service.recordStorage(at(), id)).whereabouts?.currentLabel;
    expect(await where(cup ?? "")).toBe("Invented room › Box 4 › Folder 2");
    expect(await where(jug ?? "")).toBe("Invented room › Box 4");
    // A field's own ID number is one the record holds, so the draft could be made at all.
    expect((await read(jug ?? "")).record.fields.number).toEqual({
      type: "object_number",
      value: "N-2",
    });
    // The numbers are taken now: another file with one is refused in the check.
    const again = await call("POST", `/plan?${Q}`, {
      csv: "Title,ID number\nAnother cup,n-1\nA plate,N-3\n",
    });
    const planned = again.json.rows as PlanRow[];
    expect(planned.map((r) => r.status)).toEqual(["refused", "create"]);
    expect(planned[0]?.problems[0]).toMatch(/already on a record here: Invented cup/);
  });

  it("refuses the row of a box that can't be used where it would go", async () => {
    // A place that isn't a container already has the name.
    ok(
      await w.service.saveStorageLocation(
        at(),
        null,
        { siteId: w.a1, kind: "storage", name: "Box 77", level: 1, parentId: room },
        { expectedVersion: 0 },
      ),
    );
    const r = await call("POST", `/plan?${Q}${placed()}`, {
      csv: "Title,Box\nInvented pan,77\nInvented lid,78\n",
    });
    expect(r.json).toMatchObject({ wouldCreate: 1, refused: 1 });
    expect((r.json.rows as PlanRow[])[0]?.problems).toEqual([
      "Box 77: another place there already has that name.",
    ]);
  });
});

describe("saved columns (T-116, D-646)", () => {
  const mapping = {
    mode: "create",
    kind: "object",
    columns: { Name: "title", Box: "container:box" },
  };

  it("saves, lists, changes and deletes the site's, for people who add to it", async () => {
    const id = randomUUID();
    const input = { name: "Ledger", templateKey: "t-sheet", mapping, expectedVersion: 0 };
    const made = await call("PUT", `/mappings/${id}`, { body: input });
    expect(made.status).toBe(201);
    expect(made.json.mapping).toMatchObject({ id, name: "Ledger", version: 1, mapping });
    // Everyone who adds records on the site has them; a reader doesn't, nor another site.
    const listed = async (options: { as?: string; site?: SiteId }) =>
      (
        (await call("GET", "/mappings", options)).json.mappings as { id: string }[] | undefined
      )?.map((m) => m.id);
    expect(await listed({ as: "root" })).toEqual([id]);
    expect(await listed({ as: "root", site: w.a2 })).toEqual([]);
    expect((await call("GET", "/mappings", { as: "reader" })).status).toBe(403);
    expect(
      (await call("PUT", `/mappings/${randomUUID()}`, { as: "reader", body: input })).status,
    ).toBe(403);
    // One name each; a stale version, a bad mapping and an unknown one are refused.
    const codes = (r: { json: Record<string, unknown> }) =>
      ((r.json.issues as { code: string }[] | undefined) ?? []).map((i) => i.code);
    const twin = await call("PUT", `/mappings/${randomUUID()}`, {
      body: { ...input, name: "LEDGER" },
    });
    expect(codes(twin)).toEqual(["name_taken"]);
    const bad = await call("PUT", `/mappings/${randomUUID()}`, {
      body: { ...input, name: "B", mapping: { ...mapping, columns: {} } },
    });
    expect(codes(bad)).toEqual(["invalid_mapping"]);
    const next = await call("PUT", `/mappings/${id}`, {
      body: { ...input, name: "Ledger 2", expectedVersion: 1 },
    });
    expect(next.status).toBe(200);
    expect(next.json.mapping).toMatchObject({ name: "Ledger 2", version: 2 });
    const stale = await call("PUT", `/mappings/${id}`, { body: { ...input, expectedVersion: 1 } });
    expect(stale.status).toBeGreaterThanOrEqual(400);
    expect((await call("DELETE", `/mappings/${id}?version=1`)).status).toBe(404);
    expect((await call("DELETE", `/mappings/${id}?version=2`)).status).toBe(204);
    expect(await listed({})).toEqual([]);
  });
});

describe("updating records already here (T-116, D-646)", () => {
  const COLUMNS = {
    No: "record:number",
    Name: "title",
    Note: "note",
    Tags: "tags",
    Lat: "position:latitude",
    Lng: "position:longitude",
    Box: "container:box",
  };
  const plan = async (csv: string, more = "", as = "cataloger") => {
    const r = await call("POST", `/updates/plan?${Q}${mapped(COLUMNS)}${more}`, { csv, as });
    return { ...r, rows: (r.json.rows ?? []) as PlanRow[] };
  };
  const named = (rows: readonly PlanRow[]) =>
    rows
      .filter((r) => r.status === "update")
      .map((r) => `${String(r.row)}.${String(r.version)}`)
      .join(",");
  const apply = async (csv: string, rows: string, run: string, more = "") => {
    const r = await call(
      "POST",
      `/updates?${Q}${mapped(COLUMNS)}&rows=${rows}&run=${run}&file=list.csv${more}`,
      { csv },
    );
    return { ...r, results: (r.json.results ?? []) as Result[] };
  };

  it("shows every change first, saves one version each, and undoes them", async () => {
    const lamp = await numbered("U-1", "Lamp", { note: "Tin.", tags: ["a"] });
    const bowl = await numbered("U-2", "Bowl", { note: "Clay." });
    const same = await numbered("U-3", "Same", { note: "As is." });
    const csv =
      "No,Name,Note,Tags,Lat,Lng,Box\n" +
      "u-1,Oil lamp,,a | b,29.46,-95.05,\n" +
      "object_number: U-2,,Red clay.,,,,9\n" +
      "U-3,Same,As is.,,,,\n" +
      "U-404,Nobody,,,,,\n" +
      ",No number,,,,,\n";
    // Without a place for the box, the check says one is needed and the save refuses.
    const unplaced = await plan(csv);
    expect(unplaced.json.boxes).toEqual({ placeNeeded: true, made: [] });
    expect((await apply(csv, "3.1", randomUUID())).status).toBe(422);

    const p = await plan(csv, placed());
    expect(p.status).toBe(200);
    expect(p.rows.map((r) => [r.row, r.status, r.recordId])).toEqual([
      [2, "update", lamp],
      [3, "update", bowl],
      [4, "unchanged", same],
      [5, "refused", undefined],
      [6, "refused", undefined],
    ]);
    expect(p.rows[0]?.changes).toEqual([
      { field: "title", label: "Title", before: "Lamp", after: "Oil lamp" },
      { field: "tags", label: "tags", before: "a", after: "a | b" },
      { field: "position", label: "Position on a map", before: "", after: "29.46, -95.05 (exact)" },
    ]);
    expect(p.rows[1]?.changes).toEqual([
      { field: "note", label: "note", before: "Clay.", after: "Red clay." },
      { field: "container", label: "Box and folder", before: "", after: "Invented room › Box 9" },
    ]);
    expect(p.rows[3]?.problems[0]).toMatch(/No record of this kind.*"U-404"/);
    expect((await read(lamp)).version).toBe(1);

    const run = randomUUID();
    const done = await apply(csv, named(p.rows), run, placed());
    expect(done.status).toBe(200);
    expect(done.results.map((r) => [r.row, r.outcome, r.problems])).toEqual([
      [2, "saved", undefined],
      [3, "saved", undefined],
    ]);
    const after = await read(lamp);
    expect(after.version).toBe(2);
    expect(after.record.title).toBe("Oil lamp");
    // An empty cell left its field alone.
    expect(after.record.fields).toMatchObject({ note: "Tin.", tags: ["a", "b"] });
    expect(ok(await w.service.recordPosition(at(), lamp)).position).toMatchObject({
      latitude: 29.46,
    });
    // The same file again changes nothing.
    expect((await plan(csv, placed())).rows.map((r) => r.status).slice(0, 3)).toEqual([
      "unchanged",
      "unchanged",
      "unchanged",
    ]);

    // Its maker finds it again; nobody else does.
    const list = await call("GET", "/updates");
    expect(list.json.updates).toMatchObject([
      { id: run, fileName: "list.csv", records: 2, undone: 0 },
    ]);
    expect((await call("GET", "/updates", { as: "root" })).json.updates).toEqual([]);
    // The database counts the steps: none is read for the list (S-1825).
    const [row] = await listSheetUpdates(w.db, {
      organizationId: w.a,
      siteId: w.a1,
      madeBy: w.cataloger,
    });
    expect(row).toMatchObject({ id: run, records: 2, undone: 0 });
    expect(row).not.toHaveProperty("steps");
    const body = { movedOn: DAY };
    expect((await call("POST", `/updates/${run}/undo`, { as: "root", body })).status).toBe(404);

    // Old values going back into public fields are asked about first (D-065).
    const asked = await call("POST", `/updates/${run}/undo`, { body });
    expect((asked.json.results as Result[]).map((r) => r.outcome)).toEqual(["confirm", "confirm"]);
    expect((await read(lamp)).version).toBe(2);
    const undone = await call("POST", `/updates/${run}/undo`, {
      body: { ...body, confirmPublic: true },
    });
    expect(undone.json).toMatchObject({ undone: 2, records: 2 });
    expect((await call("GET", "/updates")).json.updates).toMatchObject([
      { id: run, records: 2, undone: 2 },
    ]);
    const results = undone.json.results as Result[];
    expect(results.map((r) => r.outcome)).toEqual(["undone", "undone"]);
    expect(results[1]?.problems?.[0]).toMatch(/^It stays in Invented room › Box 9/);
    const back = await read(lamp);
    expect(back.record.title).toBe("Lamp");
    expect(back.record.fields).toMatchObject({ note: "Tin.", tags: ["a"] });
    expect(ok(await w.service.recordPosition(at(), lamp)).position).toBeNull();
    expect((await read(bowl)).record.fields.note).toBe("Clay.");
    // Nothing left to undo.
    const twice = await call("POST", `/updates/${run}/undo`, {
      body: { ...body, confirmPublic: true },
    });
    expect(twice.json.results).toEqual([]);
  });

  it("moves a record to another box and back", async () => {
    const pot = await numbered("U-10", "Pot");
    const move = async (box: string) => {
      const csv = `No,Name,Note,Tags,Lat,Lng,Box\nU-10,,,,,,${box}\n`;
      const p = await plan(csv, placed());
      const run = randomUUID();
      const done = await apply(csv, named(p.rows), run, placed());
      expect(done.results.map((r) => r.outcome)).toEqual(["saved"]);
      return run;
    };
    const where = async () =>
      ok(await w.service.recordStorage(at(), pot)).whereabouts?.currentLabel;
    await move("20");
    const run = await move("21");
    expect(await where()).toBe("Invented room › Box 21");
    const undone = await call("POST", `/updates/${run}/undo`, { body: { movedOn: DAY } });
    expect((undone.json.results as Result[])[0]).toMatchObject({ outcome: "undone" });
    expect(await where()).toBe("Invented room › Box 20");
    // The record itself was never saved again.
    expect((await read(pot)).version).toBe(1);
  });

  it("leaves a place on the map someone changed, or hid, since the update (S-1439)", async () => {
    const urn = await numbered("U-15", "Urn");
    const set = async (latitude: number, precision: string) =>
      ok(
        await w.service.setRecordPosition(at(), urn, {
          position: { latitude, longitude: -95.05, precision },
        }),
      );
    const where = async () => ok(await w.service.recordPosition(at(), urn)).position;
    const update = async (latitude: string) => {
      const csv = `No,Name,Note,Tags,Lat,Lng,Box\nU-15,,,,${latitude},-95.05,\n`;
      const run = randomUUID();
      await apply(csv, named((await plan(csv)).rows), run, placed());
      return run;
    };
    const undo = async (run: string) =>
      (await call("POST", `/updates/${run}/undo`, { body: { movedOn: DAY } })).json
        .results as Result[];
    await set(29.1, "exact");
    const first = await update("29.2");
    // Hidden since, for a reason of its own: the undo must not show it again.
    await set(29.2, "hidden");
    const left = (await undo(first))[0];
    expect(left?.outcome).toBe("undone");
    expect(left?.problems).toEqual([
      "Its place on the map was changed since, so it stays as it is.",
    ]);
    expect(await where()).toMatchObject({ latitude: 29.2, precision: "hidden" });
    // One nobody touched goes back, as before.
    await set(29.1, "exact");
    expect((await undo(await update("29.3")))[0]).toMatchObject({ outcome: "undone" });
    expect(await where()).toMatchObject({ latitude: 29.1, precision: "exact" });
  });

  it("leaves alone a record changed since the check, and one changed since the update", async () => {
    const pin = await numbered("U-20", "Pin");
    const csv = "No,Name,Note,Tags,Lat,Lng,Box\nU-20,Hat pin,,,,,\n";
    const p = await plan(csv);
    const { record } = await read(pin);
    ok(
      await w.service.updateRecord(
        at(),
        pin,
        { ...record, title: "Pin, bent" },
        { expectedVersion: 1 },
      ),
    );
    const late = await apply(csv, named(p.rows), randomUUID(), placed());
    expect(late.results[0]).toMatchObject({ outcome: "refused" });
    expect((await read(pin)).record.title).toBe("Pin, bent");

    const run = randomUUID();
    const fresh = await plan(csv);
    await apply(csv, named(fresh.rows), run, placed());
    const now = await read(pin);
    ok(
      await w.service.updateRecord(
        at(),
        pin,
        { ...now.record, title: "Hat pin, gold" },
        { expectedVersion: now.version },
      ),
    );
    const undone = await call("POST", `/updates/${run}/undo`, {
      body: { movedOn: DAY, confirmPublic: true },
    });
    expect((undone.json.results as Result[])[0]).toMatchObject({
      outcome: "refused",
      problems: ["This record was changed since: restore what you need from its history."],
    });
    expect((await read(pin)).record.title).toBe("Hat pin, gold");
  });

  it("refuses another template, a record twice, an ID number, and people who can't edit", async () => {
    await numbered("U-30", "Mug");
    ok(
      await w.service.createRecord(
        at(),
        { kind: "object", title: "Other", templateKey: "t-object", fields: {} },
        {
          identifiers: {
            current: [{ type: "object_number", value: "U-31", primary: true }],
            former: [],
          },
        },
      ),
    );
    const csv = "No,Name,Note,Tags,Lat,Lng,Box\nU-30,A,,,,,\nU-31,B,,,,,\nu-30,C,,,,,\n";
    const p = await plan(csv);
    expect(p.rows.map((r) => r.status)).toEqual(["update", "refused", "refused"]);
    expect(p.rows[1]?.problems[0]).toMatch(/another template/);
    expect(p.rows[2]?.problems[0]).toMatch(/^Row 2 names the same record/);
    const seen = await plan(csv, "", "reader");
    expect(seen.rows[0]?.problems[0]).toBe("You may not change this record.");
    // An ID number it doesn't hold isn't given to it by an update.
    const renumber = await call(
      "POST",
      `/updates/plan?${Q}${mapped({ No: "record:number", New: "number" })}`,
      { csv: "No,New\nU-30,U-999\n" },
    );
    expect((renumber.json.rows as PlanRow[])[0]?.status).toBe("refused");
    // No ID number column, no update.
    const none = await call("POST", `/updates/plan?${Q}${mapped({ Name: "title" })}`, { csv });
    expect(none.status).toBe(422);
    expect(JSON.stringify(none.json)).toContain("number_required");
    // The columns come with it, so the person can say which one it is.
    expect(none.json).toMatchObject({ mapping: { Name: "title" } });
    expect(none.json.header).toHaveLength(7);
  });

  it("goes through the file a page at a time", async () => {
    for (let i = 0; i < 27; i++) await numbered(`P-${String(i)}`, `Page ${String(i)}`);
    const lines = Array.from({ length: 27 }, (_, i) => `P-${String(i)},New ${String(i)},,,,,`);
    const csv = `No,Name,Note,Tags,Lat,Lng,Box\n${lines.join("\n")}\n`;
    const first = await plan(csv);
    expect(first.json).toMatchObject({ rowCount: 27, limit: 25, next: 26 });
    expect(first.rows).toHaveLength(25);
    const second = await plan(csv, "&after=26");
    expect(second.rows.map((r) => r.row)).toEqual([27, 28]);
    expect(second.json.next).toBeUndefined();
    // A save takes no more rows than that at once.
    const many = Array.from({ length: 26 }, (_, i) => `${String(i + 2)}.1`).join(",");
    expect((await apply(csv, many, randomUUID(), placed())).status).toBe(400);
  }, 60_000);

  it("changes what the public sees only as an ordinary save does", async () => {
    const vase = await numbered("U-40", "Vase", { note: "Blue." });
    await publishAs(w, w.a, vase);
    const csv = "No,Name,Note,Tags,Lat,Lng,Box\nU-40,,Green.,,,,\n";
    const p = await plan(csv);
    const run = randomUUID();
    const done = await apply(csv, named(p.rows), run, placed());
    const saved = await read(vase);
    expect(done.results[0]?.outcome).toBe("saved");
    expect(saved.state).toBe("published");
    expect(saved.record.fields.note).toBe("Green.");
  });
});

describe("readRowVersions", () => {
  it("reads rows and versions, each row once, no more than the limit", () => {
    expect([...(readRowVersions("2.5,10.1", 2) ?? [])]).toEqual([
      [2, 5],
      [10, 1],
    ]);
    for (const bad of [undefined, "", "2", "2.0", "0.1", "2.1,2.2", "2.1,3.1,4.1", "a.b", "2.1;"]) {
      expect(readRowVersions(bad, 2)).toBeUndefined();
    }
  });
});
