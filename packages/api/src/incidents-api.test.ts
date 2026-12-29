// Damage and loss over HTTP (S-628, D-673): incidents recorded and changed
// by people who may edit the site's whole catalog and read by those who may
// view it; who is told tracked, the lender offered only to someone who may
// edit all the loan names; a condition report written on the object with its
// pictures; the incident and the description for the police as PDFs, only
// pictures of the object itself in it; nothing deleted; out of reach a 404.
// Everything is invented.
import { inflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { newRecordId } from "@oculus/core";
import { sql, type Row, type Sql } from "@oculus/db";
import { readIncidentVersions } from "@oculus/db/on-demand";
import { createService } from "@oculus/service";
import { makeJpeg } from "../../service/src/images.fixtures.js";
import { codesOf, makeCareWorld, type CareWorld, type PersonName } from "./care.fixtures.js";
import { MAX_DRAWN, picturesOf } from "./incidents-api.js";

let c: CareWorld;
let today = "";
let cup = "";
let quilt = "";
let onTwo = "";
let photo = "";
let lender = "";

beforeAll(async () => {
  c = await makeCareWorld();
  today = await c.today();
  cup = await c.record(c.w.a1, "Invented silver cup");
  quilt = await c.record(c.w.a1, "Invented quilt");
  onTwo = await c.record(c.w.a2, "Invented other-site map");
  photo = await c.record(c.w.a1, "Invented photo of the cup", {
    kind: "digital_asset",
    represents: cup,
    mediaType: "image/jpeg",
  });
  lender = await c.record(c.w.a1, "Invented Lender", { kind: "agent", agentType: "person" });
}, 120_000);
afterAll(() => c.close());

interface View {
  id: string;
  version: number;
  mayEdit: boolean;
  titles: Record<string, string>;
  reports: { recordId: string; photos: { id: string; title: string }[] }[];
  lenders: { loanId: string; number: string; lender: string }[];
  incident: { status: string; told: Record<string, unknown>[] };
}
const incident = (extra: Record<string, unknown> = {}) => ({
  kind: "theft",
  summary: "Case forced overnight.",
  happenedOn: today,
  reportedBy: "Invented Guard",
  objects: [{ recordId: cup, outcome: "missing" }],
  ...extra,
});
const post = (as: PersonName, extra: Record<string, unknown> = {}, siteId: string = c.w.a1) =>
  c.call("POST", "/api/incidents", as, { siteId, incident: incident(extra) });
const viewOf = (r: { json: Record<string, unknown> }) => r.json as unknown as View;

/** The words a PDF draws, as in report-pdf.test.ts. */
function textOf(pdf: Uint8Array): string {
  const out: string[] = [];
  for (const m of Buffer.from(pdf)
    .toString("latin1")
    .matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let text: string;
    try {
      text = inflateSync(Buffer.from(m[1] ?? "", "latin1")).toString("latin1");
    } catch {
      continue;
    }
    for (const h of text.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
      out.push(new TextDecoder("windows-1252").decode(Buffer.from(h[1] ?? "", "hex")));
    }
  }
  return out.join("\n");
}

describe("incidents", () => {
  it("are recorded, listed and changed at the version read, and never deleted", async () => {
    expect((await post("reader")).status).toBe(403);
    expect((await post("other")).status).toBe(404);
    expect((await post("cataloger", {}, c.w.a2)).status).toBe(404);
    expect(
      codesOf(await post("cataloger", { objects: [{ recordId: onTwo, outcome: "missing" }] })),
    ).toEqual(["unknown_object"]);
    expect(
      codesOf(
        await post("cataloger", { objects: [{ recordId: newRecordId(), outcome: "missing" }] }),
      ),
    ).toEqual(["unknown_object"]);
    expect(codesOf(await post("cataloger", { price: 5 }))).toEqual(["invalid_request"]);
    const made = await post("cataloger");
    expect(made.status).toBe(201);
    const one = viewOf(made);
    expect(one).toMatchObject({
      version: 1,
      mayEdit: true,
      titles: { [cup]: "Invented silver cup" },
      incident: { status: "open", told: [] },
    });
    const list = await c.call("GET", `/api/incidents?siteId=${c.w.a1}`, "reader");
    expect(list.json).toMatchObject({
      mayAdd: false,
      incidents: [{ id: one.id, kind: "theft", status: "open", objects: 1, untold: 0 }],
    });
    expect((await c.call("GET", "/api/incidents", "other")).json.incidents).toEqual([]);
    expect(
      (await c.call("GET", `/api/incidents?recordId=${quilt}`, "reader")).json.incidents,
    ).toEqual([]);
    expect(
      (await c.call("GET", `/api/incidents?recordId=${cup}`, "reader")).json.incidents,
    ).toHaveLength(1);
    const url = `/api/incidents/${one.id}`;
    expect((await c.call("GET", url, "other")).status).toBe(404);
    expect((await c.call("GET", url, "stranger")).status).toBe(404);
    expect(viewOf(await c.call("GET", url, "reader")).mayEdit).toBe(false);
    const put = (as: PersonName, expectedVersion: number, extra = {}) =>
      c.call("PUT", url, as, { incident: incident(extra), expectedVersion });
    expect((await put("reader", 1)).status).toBe(403);
    const told = [{ name: "Invented Police", as: "police", note: "Case 12." }];
    expect((await put("cataloger", 1, { told })).json).toMatchObject({ version: 2 });
    expect((await put("cataloger", 1)).status).toBe(412);
    expect(codesOf(await put("cataloger", 2, { told, status: "closed" }))).toEqual(["untold"]);
    const closed = await put("cataloger", 2, {
      told: [{ ...told[0], toldOn: today }],
      status: "closed",
    });
    expect(closed.json).toMatchObject({ version: 3, incident: { status: "closed" } });
    expect(closed.json.history).toHaveLength(3);
    // Only the newest version is read with what it says (S-1977).
    const versions = await readIncidentVersions(c.w.db, c.w.a, one.id);
    expect(versions.map((v) => v.definition !== null)).toEqual([true, false, false]);
    await expect(
      c.w.db.execute(sql`DELETE FROM public.incidents WHERE id = ${one.id}::uuid`),
    ).rejects.toThrow();
    const gone = await c.w.service.deleteRecord(
      { organizationId: c.w.a, actor: `user:${c.w.root}`, siteId: c.w.a1 },
      cup as never,
      { expectedVersion: 1 },
    );
    expect(gone.ok ? [] : gone.issues.map((i) => i.code)).toContain("has_incidents");
  });

  it("offer the lender until they are listed, only to someone who may edit the loan's records", async () => {
    const loan = await c.call("POST", "/api/loans", "cataloger", {
      loan: {
        direction: "in",
        number: "LI-1",
        agentId: lender,
        status: "agreed",
        statusOn: "2026-05-20",
        beginOn: "2026-06-01",
        endOn: "2027-06-30",
        items: [{ recordId: quilt }],
      },
    });
    expect(loan.status, loan.body).toBe(201);
    const loanId = (loan.json.loan as { id: string }).id;
    const objects = [{ recordId: quilt, outcome: "damaged", note: "Wet." }];
    const made = viewOf(await post("cataloger", { kind: "damage", objects }));
    expect(made.lenders).toEqual([{ loanId, number: "LI-1", lender: "Invented Lender" }]);
    const url = `/api/incidents/${made.id}`;
    expect(viewOf(await c.call("GET", url, "reader")).lenders).toEqual([]);
    const told = [{ name: "Invented Lender", as: "lender", loanId, toldOn: today }];
    const next = await c.call("PUT", url, "cataloger", {
      incident: incident({ kind: "damage", objects, told }),
      expectedVersion: 1,
    });
    expect(viewOf(next).lenders).toEqual([]);
  });
});

describe("a condition report", () => {
  it("is a damage check on the object, tied to the incident with its pictures", async () => {
    const made = viewOf(await post("cataloger", { kind: "damage" }));
    const report = (as: PersonName, extra: Record<string, unknown> = {}) =>
      c.call("POST", `/api/incidents/${made.id}/reports`, as, {
        report: {
          recordId: cup,
          checkedOn: today,
          condition: "needs_conservation",
          note: "The handle is bent.",
          photos: [photo],
          ...extra,
        },
      });
    expect((await report("reader")).status).toBe(403);
    expect((await report("other")).status).toBe(404);
    expect((await report("cataloger", { recordId: quilt })).status).toBe(404);
    expect(codesOf(await report("cataloger", { photos: [quilt] }))).toEqual(["unknown_photo"]);
    expect(codesOf(await report("cataloger", { photos: [photo, photo] }))).toEqual([
      "invalid_photos",
    ]);
    expect((await report("cataloger", { condition: "bad" })).status).toBe(422);
    const written = await report("cataloger");
    expect(written.status).toBe(201);
    expect(viewOf(written).reports).toMatchObject([
      {
        recordId: cup,
        check: { condition: "needs_conservation", reason: "damage", note: "The handle is bent." },
        photos: [{ id: photo, title: "Invented photo of the cup" }],
      },
    ]);
    // Its picture is evidence: kept as the report is (S-1631).
    const gone = await c.w.service.deleteRecord(
      { organizationId: c.w.a, actor: `user:${c.w.root}`, siteId: c.w.a1 },
      photo as never,
      { expectedVersion: 1 },
    );
    expect(gone.ok ? [] : gone.issues.map((i) => i.code)).toEqual(["incident_picture"]);
    const checks = await c.call("GET", `/api/records/${cup}/condition-checks`, "reader");
    expect(checks.json).toMatchObject({
      checks: [{ reason: "damage" }],
      fitToday: { fit: false, because: "unfit" },
    });
    const ctx = { organizationId: c.w.a, actor: `user:${c.w.reader}`, siteId: c.w.a1 };
    const pdf = await c.w.service.incidentPdf(
      ctx,
      made.id,
      new Map([[photo, { format: "jpeg" as const, bytes: makeJpeg(40, 30) }]]),
    );
    if (!pdf.ok) throw new Error(JSON.stringify(pdf.issues));
    const text = textOf(pdf.value);
    for (const words of [
      "Damage: Case forced overnight.",
      "Invented silver cup",
      "The handle is bent.",
      "Picture: Invented photo of the cup",
      "No one is listed.",
    ]) {
      expect(text).toContain(words);
    }
    // One picture is drawn (its title alone when it can't be read).
    expect(
      Buffer.from(pdf.value)
        .toString("latin1")
        .match(/\/Subtype \/Image/g),
    ).toHaveLength(1);
    const over = await c.call("GET", `/api/incidents/${made.id}/report.pdf`, "reader");
    expect(over.status).toBe(200);
    expect(over.body.startsWith("%PDF")).toBe(true);
    expect((await c.call("GET", `/api/incidents/${made.id}/report.pdf`, "other")).status).toBe(404);
  });
});

describe("a description for the police", () => {
  it("starts from the record and is printed as sent", async () => {
    const made = viewOf(await post("cataloger"));
    const url = `/api/incidents/${made.id}/objects/${cup}/description`;
    const draft = await c.call("GET", url, "reader");
    expect(draft.json).toMatchObject({ fields: { title: "Invented silver cup", maker: "" } });
    expect((await c.call("GET", url, "other")).status).toBe(404);
    expect(
      (await c.call("GET", `/api/incidents/${made.id}/objects/${quilt}/description`, "reader"))
        .status,
    ).toBe(404);
    const print = (body: Record<string, unknown>) => c.call("POST", `${url}.pdf`, "reader", body);
    const printed = await print({ fields: { type: "Cup" }, photos: [photo] });
    expect(printed.status).toBe(200);
    expect(printed.body.startsWith("%PDF")).toBe(true);
    expect(codesOf(await print({ fields: { price: "5" } }))).toEqual(["invalid_request"]);
    expect((await print({ fields: [] })).status).toBe(400);
    expect(
      (await print({ fields: {}, photos: Array.from({ length: MAX_DRAWN + 1 }, () => photo) }))
        .status,
    ).toBe(400);
    const pdf = await c.w.service.objectDescriptionPdf(
      { organizationId: c.w.a, actor: `user:${c.w.reader}`, siteId: c.w.a1 },
      made.id,
      cup,
      { type: "Cup", distinguishing: "A dent under the rim." },
    );
    if (!pdf.ok) throw new Error(JSON.stringify(pdf.issues));
    const text = textOf(pdf.value);
    expect(text).toContain("A dent under the rim.");
    expect(text).toContain("Distinguishing features");
    expect(text).toContain("Not known");
    expect(text).toContain("None are attached.");
  });

  it("reads each picture as the person, leaving out what can't be read", async () => {
    const asked: string[] = [];
    const bytes = makeJpeg(4, 4);
    const pictures = await picturesOf(
      {
        listFiles: (_context: unknown, id: unknown) => {
          asked.push(String(id));
          return Promise.resolve(
            id === "hidden"
              ? { ok: false, issues: [] }
              : {
                  ok: true,
                  value: [
                    { id: `${String(id)}-pdf`, mediaType: "application/pdf" },
                    { id: `${String(id)}-tif`, mediaType: "image/tiff" },
                    { id: `${String(id)}-jpg`, mediaType: "image/jpeg" },
                  ],
                },
          );
        },
        fileThumbnail: (_context: unknown, _id: unknown, fileId: unknown) =>
          Promise.resolve(
            fileId === "a-jpg" ? { ok: true, value: { jpeg: bytes } } : { ok: false, issues: [] },
          ),
      } as never,
      {} as never,
      ["a", "a", "b", "hidden"],
    );
    expect([...pictures.keys()]).toEqual(["a"]);
    expect(asked).toEqual(["a", "b", "hidden"]);
  });
});

describe("an incident of many objects", () => {
  it("asks as much of the database for many objects as for one (S-1974)", async () => {
    let asked = 0;
    const counted = createService({
      rows: (q) => c.w.db.rows(q),
      execute: (q) => c.w.db.execute(q),
      close: () => Promise.resolve(),
      transaction: (work) =>
        c.w.db.transaction((tx) =>
          work({
            rows: <R extends Row = Row>(q: Sql): Promise<R[]> => {
              asked += 1;
              return tx.rows<R>(q);
            },
            execute: (q) => tx.execute(q),
          }),
        ),
    });
    const cost = async (count: number): Promise<number> => {
      const objects = [];
      for (let i = 0; i < count; i += 1) {
        const recordId = await c.record(c.w.a1, `Invented wet book ${String(i)}`);
        objects.push({ recordId, outcome: "damaged" });
      }
      const made = viewOf(await post("cataloger", { kind: "damage", objects }));
      asked = 0;
      const me = { organizationId: c.w.a, actor: `user:${c.w.reader}` };
      const read = await counted.readIncident(me, made.id);
      expect(read.ok ? Object.keys(read.value.titles) : read.issues).toHaveLength(count);
      return asked;
    };
    expect(await cost(4)).toBe(await cost(1));
  });
});

describe("the missing flag (S-3210)", () => {
  const flag = async (recordId: string) =>
    (await c.call("GET", `/api/missing-records?record=${recordId}`, "cataloger")).json.missing as {
      incidentId: string | null;
    }[];
  const save = (one: View, objects: unknown[]) =>
    c.call("PUT", `/api/incidents/${one.id}`, "cataloger", {
      incident: incident({ objects }),
      expectedVersion: one.version,
    });

  it("is set by an incident that says an object is missing, and cleared once it is recovered", async () => {
    const plate = await c.record(c.w.a1, "Invented flagged plate");
    const made = viewOf(
      await post("cataloger", { objects: [{ recordId: plate, outcome: "missing" }] }),
    );
    expect(await flag(plate)).toMatchObject([{ incidentId: made.id }]);
    // Saving it again as it is marks nothing new.
    const again = viewOf(await save(made, [{ recordId: plate, outcome: "missing", note: "x" }]));
    const marks = await c.w.db.rows(
      sql`SELECT 1 FROM public.missing_marks WHERE record_id = ${plate}::uuid`,
    );
    expect(marks).toHaveLength(1);
    const back = await save(again, [{ recordId: plate, outcome: "recovered" }]);
    expect(back.status).toBe(200);
    expect(await flag(plate)).toEqual([]);
  });

  it("gives each missing item's first picture, by title, to print (S-3220)", async () => {
    const jug = await c.record(c.w.a1, "Invented pictured jug");
    const pictures: { assetId: string; fileId: string }[] = [];
    for (const [i, title] of ["B back", "A front"].entries()) {
      const assetId = await c.record(c.w.a1, title, {
        kind: "digital_asset",
        represents: jug,
        mediaType: "image/png",
      });
      const fileId = newRecordId();
      await c.w.db.execute(sql`
        INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
          media_type, original_name, created_by, created_at)
        VALUES (${c.w.a}::uuid, ${fileId}::uuid, ${assetId}::uuid, ${String(i).repeat(64)}, 10,
          'image/png', 'scan.png', ${`user:${c.w.root}`}, date_trunc('milliseconds', now()))`);
      pictures.push({ assetId, fileId });
    }
    await c.call("POST", "/api/missing-records", "cataloger", { recordId: jug, missing: true });
    const list = (await c.call("GET", "/api/missing-records?details=1", "reader")).json
      .missing as unknown as { recordId: string; picture: unknown }[];
    expect(list.find((m) => m.recordId === jug)?.picture).toEqual(pictures[1]);
  });

  it("goes when an object is taken off the incident, but not one something else set", async () => {
    const mine = await c.record(c.w.a1, "Invented wrongly listed bowl");
    const theirs = await c.record(c.w.a1, "Invented bowl missing already");
    await c.call("POST", "/api/missing-records", "cataloger", { recordId: theirs, missing: true });
    const made = viewOf(
      await post("cataloger", {
        objects: [mine, theirs, cup].map((recordId) => ({
          recordId,
          outcome: recordId === cup ? "unharmed" : "missing",
        })),
      }),
    );
    expect(await flag(mine)).toHaveLength(1);
    expect(await flag(theirs)).toMatchObject([{ incidentId: null }]);
    expect((await save(made, [{ recordId: cup, outcome: "unharmed" }])).status).toBe(200);
    expect(await flag(mine)).toEqual([]);
    expect(await flag(theirs)).toHaveLength(1);
  });
});
