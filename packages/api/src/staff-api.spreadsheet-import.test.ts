// Spreadsheet import over HTTP (T-116, D-378): a check first that saves
// nothing, then drafts through the ordinary record save. Every record is
// invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type OrganizationId, type RecordId, type UserId } from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import {
  CSRF_HEADER,
  SITE_HEADER,
  SPREADSHEET_IMPORT_ROUTES,
  staffApiRoutes,
} from "./staff-api.js";
import { insertTemplateVersion } from "@oculus/db";
import {
  actorOf,
  field,
  fullSession,
  makeObject,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";
import { writeZip } from "./update-zip.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";
import { spreadsheetImportApiRoutes } from "./spreadsheet-import-api.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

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
  await make("reader", w.reader, w.a);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

async function call(
  method: "GET" | "POST",
  path: string,
  as: string,
  payload?: string | Buffer,
  csrf = true,
) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method,
    url: path,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: w.a1,
      ...(method === "POST"
        ? {
            "content-type": "application/octet-stream",
            ...(csrf ? { [CSRF_HEADER]: csrfTokenFor(token) ?? "" } : {}),
          }
        : {}),
    },
    ...(payload === undefined ? {} : { payload }),
  });
  return { status: res.statusCode, json: res.json<Record<string, unknown>>() };
}

const CSV =
  "Title,note,secret,Unknown\nInvented lantern,Tin.,Hidden,x\nInvented bell,Brass.,,y\n,No title,,z\n";
const Q = "template=t-object&kind=object";

const titles = async (): Promise<string[]> => {
  const found = await w.service.listItems(
    { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 },
    { limit: 100 },
  );
  return found.ok ? found.value.records.map((r) => r.title) : [];
};

describe("spreadsheet import routes (T-116)", () => {
  it("sets each new draft's own position from latitude and longitude columns (S-493b)", async () => {
    const csv =
      "Title,Latitude,Longitude,Precision\nInvented buoy,29.46,-95.05,blurred\nInvented rope,,,\n";
    const mapping = encodeURIComponent(
      JSON.stringify({
        Title: "title",
        Latitude: "position:latitude",
        Longitude: "position:longitude",
        Precision: "position:precision",
      }),
    );
    const done = await call(
      "POST",
      `/api/spreadsheet-imports?${Q}&mapping=${mapping}`,
      "cataloger",
      csv,
    );
    expect(done.status).toBe(201);
    expect(done.json).toMatchObject({ created: 2 });
    const rows = done.json.rows as { row: number; recordId: string; problems?: string[] }[];
    expect(rows.map((r) => r.problems)).toEqual([undefined, undefined]);
    const at = { organizationId: w.a, actor: actorOf(w.root) };
    const [buoy, rope] = rows.map((r) => r.recordId as RecordId);
    if (buoy === undefined || rope === undefined) throw new Error("two rows");
    expect(ok(await w.service.recordPosition(at, buoy)).position).toMatchObject({
      latitude: 29.46,
      longitude: -95.05,
      precision: "blurred",
      setBy: w.cataloger,
    });
    expect(ok(await w.service.recordPosition(at, rope)).position).toBeNull();
  });

  it("reads a file's columns for the guided import, saving nothing (T-186)", async () => {
    const before = await titles();
    const got = await call(
      "POST",
      "/api/spreadsheet-imports/columns?template=t-object",
      "cataloger",
      "Name,Note\nInvented jug,Glazed.\n",
    );
    expect(got.status).toBe(200);
    expect(got.json).toEqual({
      columns: [
        { heading: "Name", samples: ["Invented jug"], guess: "title" },
        { heading: "Note", samples: ["Glazed."], target: "note" },
      ],
      rowCount: 1,
    });
    const bad = "/api/spreadsheet-imports/columns?template=t-object&mode=other";
    expect((await call("POST", bad, "cataloger", CSV)).status).toBe(400);
    expect(await titles()).toEqual(before);
  });

  it("lists names, then takes the person's answers sent before the file (T-186)", async () => {
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-guided",
        organizationId: w.a,
        label: "Guided",
        appliesTo: ["object"],
        fields: [
          field("maker", "record_link", { recordKinds: ["object"] }),
          field("genre", "controlled_term", { vocabularies: ["lcgft"] }),
        ],
      }),
    );
    const target = (await makeObject(w, w.a, w.a1, "Invented loom")).id;
    const columns = { Title: "title", Maker: "maker", Genre: "genre" };
    const q = `template=t-guided&kind=object&mapping=${encodeURIComponent(JSON.stringify(columns))}`;
    const csv = "Title,Maker,Genre\nInvented cloth,The loom,Cloths\nInvented thread,The loom,\n";
    const names = await call("POST", `/api/spreadsheet-imports/names?${q}`, "cataloger", csv);
    expect(names.status).toBe(200);
    expect(names.json).toEqual({
      names: [
        { field: "maker", name: "The loom", rows: [2, 3], count: 2, state: "none" },
        { field: "genre", name: "Cloths", rows: [2], count: 1, state: "none" },
      ],
      cut: false,
    });
    expect(
      (await call("POST", "/api/spreadsheet-imports/names?template=t-guided", "cataloger", csv))
        .status,
    ).toBe(400);

    const answers = Buffer.from(
      JSON.stringify({
        maker: [["The loom", { recordId: target, label: "Invented loom" }]],
        genre: [["Cloths", null]],
      }),
    );
    const sent = Buffer.concat([answers, Buffer.from(csv)]);
    const withAnswers = `${q}&answers=${String(answers.length)}`;
    const refusedWithout = await call(
      "POST",
      `/api/spreadsheet-imports/plan?${q}`,
      "cataloger",
      csv,
    );
    expect(refusedWithout.json).toMatchObject({ wouldCreate: 0, refused: 2, preview: [] });
    const plan = await call(
      "POST",
      `/api/spreadsheet-imports/plan?${withAnswers}`,
      "cataloger",
      sent,
    );
    expect(plan.json).toMatchObject({
      wouldCreate: 2,
      refused: 0,
      limit: 500,
      preview: [
        {
          row: 2,
          title: "Invented cloth",
          fields: [{ field: "maker", text: "Invented loom" }],
        },
        { row: 3, title: "Invented thread" },
      ],
    });
    const saved = await call("POST", `/api/spreadsheet-imports?${withAnswers}`, "cataloger", sent);
    expect(saved.status).toBe(201);
    const [first] = saved.json.rows as { recordId: RecordId }[];
    if (first === undefined) throw new Error("two rows");
    const at = { organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 };
    expect(ok(await w.service.readRecord(at, first.recordId)).record.fields).toEqual({
      maker: { recordId: target, label: "Invented loom" },
    });
    // The same file is known again whatever the answers before it were.
    const again = await call("POST", `/api/spreadsheet-imports/plan?${q}`, "cataloger", csv);
    expect(again.json.alreadySaved).toMatchObject({ created: 2 });
  });

  it("refuses answers that can't be read, name another field or point to no record (T-186)", async () => {
    const send = async (answers: string, length = Buffer.byteLength(answers)) =>
      call(
        "POST",
        `/api/spreadsheet-imports/plan?template=t-guided&kind=object&answers=${String(length)}`,
        "cataloger",
        `${answers}Title,Maker\nInvented rag,Nobody\n`,
      );
    expect((await send("{nope")).status).toBe(400);
    expect((await send("{}", 5000)).status).toBe(400);
    expect((await send("{}", 600 * 1024)).status).toBe(400);
    const other = await send('{"title":[["a",null]]}');
    expect(other.status).toBe(422);
    expect(other.json.issues).toMatchObject([{ code: "invalid_choices" }]);
    // A made-up record ID passes the check but never the save.
    const ghost = JSON.stringify({
      maker: [["Nobody", { recordId: "9f0c2f0e-0000-4000-8000-00000000000f", label: "Ghost" }]],
    });
    const saved = await call(
      "POST",
      `/api/spreadsheet-imports?template=t-guided&kind=object&answers=${String(ghost.length)}`,
      "cataloger",
      `${ghost}Title,Maker\nInvented rag,Nobody\n`,
    );
    expect(saved.json).toMatchObject({ created: 0 });
    expect(await titles()).not.toContain("Invented rag");
  });

  it("lists the same routes as its module", () => {
    const loaded = spreadsheetImportApiRoutes({
      service: w.service,
      log: () => undefined,
      signedIn: () => () => Promise.resolve(undefined),
    });
    expect(
      loaded.map((r) => `${r.method} ${r.path} ${String(r.upload?.maxBytes ?? "")}`).sort(),
    ).toEqual(
      SPREADSHEET_IMPORT_ROUTES.map(
        (r) => `${r.method} ${r.path} ${"upload" in r ? String(r.upload.maxBytes) : ""}`,
      ).sort(),
    );
  });

  it("gives a template spreadsheet's heading row", async () => {
    const r = await call("GET", "/api/spreadsheet-imports/template?template=t-object", "cataloger");
    expect(r.status).toBe(200);
    expect(r.json.heading).toBe("Title,note,secret\n");
  });

  it("checks without saving: suggests a mapping, says what is made and refused", async () => {
    const before = await titles();
    const r = await call("POST", `/api/spreadsheet-imports/plan?${Q}`, "cataloger", CSV);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({
      suggested: true,
      mapping: { Title: "title", note: "note", secret: "secret" },
      wouldCreate: 2,
      refused: 1,
      rowCount: 3,
    });
    expect(r.json.skippedColumns).toEqual([{ column: "Unknown", reason: "not mapped to a field" }]);
    const rows = r.json.rows as { row: number; status: string }[];
    expect(rows.map((x) => `${String(x.row)} ${x.status}`)).toEqual([
      "2 create",
      "3 create",
      "4 refused",
    ]);
    expect(await titles()).toEqual(before);
  });

  it("takes the staff's mapping, and refuses a bad one", async () => {
    const mapping = encodeURIComponent(JSON.stringify({ note: "title" }));
    const r = await call(
      "POST",
      `/api/spreadsheet-imports/plan?${Q}&mapping=${mapping}`,
      "cataloger",
      CSV,
    );
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ suggested: false, wouldCreate: 3 });
    const bad = encodeURIComponent(JSON.stringify({ Title: "no_such_field" }));
    expect(
      (await call("POST", `/api/spreadsheet-imports/plan?${Q}&mapping=${bad}`, "cataloger", CSV))
        .status,
    ).toBe(422);
    expect(
      (await call("POST", `/api/spreadsheet-imports/plan?${Q}&mapping=%5B%5D`, "cataloger", CSV))
        .status,
    ).toBe(400);
  });

  it("refuses a file with refused rows unless they are skipped, then saves drafts only", async () => {
    const refused = await call("POST", `/api/spreadsheet-imports?${Q}`, "cataloger", CSV);
    expect(refused.status).toBe(409);
    expect(refused.json).toMatchObject({ error: "has_refused_rows", refused: 1 });
    expect(await titles()).not.toContain("Invented lantern");

    const done = await call(
      "POST",
      `/api/spreadsheet-imports?${Q}&skipRefused=1`,
      "cataloger",
      CSV,
    );
    expect(done.status).toBe(201);
    expect(done.json).toMatchObject({ created: 2, skippedRefused: 1 });
    const rows = done.json.rows as { row: number; recordId?: string }[];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const read = ok(
        await w.service.readRecord(
          { organizationId: w.a, actor: actorOf(w.root) },
          row.recordId as RecordId,
        ),
      );
      expect(read.state).toBe("draft");
      expect(read.record.siteId).toBe(w.a1);
    }
    // The same file again: refused until the person says it is meant (T-116 part).
    const twice = await call(
      "POST",
      `/api/spreadsheet-imports?${Q}&skipRefused=1`,
      "cataloger",
      CSV,
    );
    expect(twice.status).toBe(409);
    expect(twice.json).toMatchObject({ error: "same_file", times: 1, created: 2 });
    const planned = await call("POST", `/api/spreadsheet-imports/plan?${Q}`, "cataloger", CSV);
    expect(planned.json.alreadySaved).toMatchObject({ times: 1, created: 2 });
    expect(
      (
        await call(
          "POST",
          `/api/spreadsheet-imports?${Q}&skipRefused=1&again=yes`,
          "cataloger",
          CSV,
        )
      ).status,
    ).toBe(400);
    // Meant: more drafts, never over the first ones.
    const again = await call(
      "POST",
      `/api/spreadsheet-imports?${Q}&skipRefused=1&again=1`,
      "cataloger",
      CSV,
    );
    expect(again.status).toBe(201);
    const after = await call("POST", `/api/spreadsheet-imports/plan?${Q}`, "cataloger", CSV);
    expect(after.json.alreadySaved).toMatchObject({ times: 2, created: 2 });
    const ids = new Set([...rows, ...(again.json.rows as typeof rows)].map((x) => x.recordId));
    expect(ids.size).toBe(4);
  });

  it("refuses hostile or malformed files, bad queries, no CSRF and people who may not make records", async () => {
    const plan = (query: string, payload: string | Buffer, as = "cataloger") =>
      call("POST", `/api/spreadsheet-imports/plan?${query}`, as, payload);
    expect((await plan(Q, "Title\n\u0007bell\n")).status).toBe(422);
    expect((await plan(Q, 'Title\n"open\n')).status).toBe(422);
    expect((await plan(Q, Buffer.from([0xff, 0xfe, 0x41]))).status).toBe(422);
    expect((await plan("template=t-object&kind=agent", CSV)).status).toBe(400);
    expect((await plan("template=t-object", CSV)).status).toBe(400);
    expect((await plan("template=../x&kind=object", CSV)).status).toBe(400);
    expect((await plan("template=t-object&kind=archival_unit", CSV)).status).toBe(422);
    expect((await plan(Q, "")).status).toBe(400);
    expect((await plan(Q, Buffer.alloc(8 * 1024 * 1024 + 10, 32))).status).toBe(413);
    expect(
      (await call("POST", `/api/spreadsheet-imports?${Q}&skipRefused=1`, "cataloger", CSV, false))
        .status,
    ).toBe(403);
    expect(
      (await call("POST", `/api/spreadsheet-imports?${Q}&skipRefused=2`, "cataloger", CSV)).status,
    ).toBe(400);
    expect(
      (await call("POST", `/api/spreadsheet-imports?${Q}&skipRefused=1`, "reader", CSV)).status,
    ).toBe(403);
  });

  it("keeps a formula-like cell as text and says so", async () => {
    const r = await call(
      "POST",
      `/api/spreadsheet-imports/plan?${Q}`,
      "cataloger",
      'Title,note\nInvented sign,"=1+1"\n',
    );
    expect(r.status).toBe(200);
    expect(r.json.formulaLike).toEqual([{ row: 2, column: "note" }]);
  });

  it("reads an Excel workbook's first sheet, and refuses one it can't read (T-116 part)", async () => {
    const enc = (x: string) => new TextEncoder().encode(x);
    const cell = (ref: string, text: string) =>
      `<c r="${ref}" t="inlineStr"><is><t>${text}</t></is></c>`;
    const book = writeZip([
      {
        name: "xl/workbook.xml",
        data: enc(
          `<workbook xmlns:r="r"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        ),
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        data: enc(
          `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
        ),
      },
      {
        name: "xl/worksheets/sheet1.xml",
        data: enc(
          `<worksheet><sheetData><row r="1">${cell("A1", "Title")}${cell("B1", "note")}</row><row r="2">${cell("A2", "Invented kettle")}${cell("B2", "Copper, dented")}</row></sheetData></worksheet>`,
        ),
      },
    ]);
    const r = await call("POST", `/api/spreadsheet-imports/plan?${Q}`, "cataloger", book);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ header: ["Title", "note"], wouldCreate: 1, refused: 0 });
    const broken = await call(
      "POST",
      `/api/spreadsheet-imports/plan?${Q}`,
      "cataloger",
      Buffer.from("PK\u0003\u0004 broken"),
    );
    expect(broken.status).toBe(422);
    expect((broken.json.issues as { code: string }[]).map((i) => i.code)).toEqual([
      "xlsx_unreadable",
    ]);
  });
});

describe("names in term and record-link columns (T-116 part)", () => {
  it("links a row to the one record its name gives, keeps a new local term, and refuses an unknown name", async () => {
    ok(
      await insertTemplateVersion(w.db, {
        key: "t-sheet-links",
        organizationId: w.a,
        label: "Linked",
        appliesTo: ["object"],
        fields: [
          field("rights", "rights"),
          field("related", "record_link", { recordKinds: ["object"] }),
          field("topics", "controlled_term", { repeatable: true }),
        ],
      }),
    );
    const target = await makeObject(w, w.a, w.a1, "Invented sheet target");
    const LQ = "template=t-sheet-links&kind=object";
    const csv =
      "Title,related,topics\nInvented linked row,invented SHEET target,Old | Older\nInvented bad row,Nobody Known,\n";
    const p = await call("POST", `/api/spreadsheet-imports/plan?${LQ}`, "cataloger", csv);
    expect(p.status).toBe(200);
    expect(p.json).toMatchObject({ wouldCreate: 1, refused: 1 });
    const rows = p.json.rows as { status: string; problems: string[] }[];
    expect(rows[1]?.problems[0]).toMatch(/Nobody Known.*no record on this site/);
    const saved = await call(
      "POST",
      `/api/spreadsheet-imports?${LQ}&skipRefused=1`,
      "cataloger",
      csv,
    );
    expect(saved.status).toBe(201);
    const id = (saved.json.rows as { recordId?: string }[])[0]?.recordId as RecordId;
    const read = ok(
      await w.service.readRecord({ organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 }, id),
    );
    expect(read.record.fields).toMatchObject({
      related: { recordId: target.id, label: "Invented sheet target" },
      topics: [{ label: "Old" }, { label: "Older" }],
    });
  });
});
