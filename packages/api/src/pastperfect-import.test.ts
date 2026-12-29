// The PastPerfect import over HTTP (S-554, D-720): a check that saves
// nothing, the people and records, then what the registers keep, and the
// undo of all of it. Every person, object and amount is invented.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  csrfTokenFor,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
} from "@oculus/core";
import type { FastifyInstance } from "fastify";
import { sql } from "@oculus/db";
import { inventedPastPerfect, pastPerfectBody } from "./pastperfect.fixtures.js";
import { readPastPerfectUpload } from "./pastperfect-files.js";
import { PastPerfectImport } from "./pastperfect-import.js";
import { pastPerfectImportApiRoutes } from "./pastperfect-import-api.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import {
  CSRF_HEADER,
  PASTPERFECT_IMPORT_ROUTES,
  SITE_HEADER,
  staffApiRoutes,
} from "./staff-api.js";
import { actorOf, fullSession, makeWorld, ok, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let app: FastifyInstance;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  w = await makeWorld();
  const root = ctx();
  for (const preset of ["spectrum-object", "isaar-cpf-agent"]) {
    ok(await w.service.createTemplateFromPreset(root, { preset, key: preset }));
  }
  ok(
    await w.service.saveIdentifierType(
      root,
      { key: "accession_number", label: "Accession number", uniqueness: "all_time" },
      { expectedTag: null },
    ),
  );
  ok(
    await w.service.saveIdentifierType(
      root,
      { key: "catalog_number", label: "Catalog number", uniqueness: "current", public: true },
      { expectedTag: null },
    ),
  );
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
  await make("manager", w.manager, w.a);
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
});

const ctx = (siteId: SiteId = w.a1) => ({ organizationId: w.a, actor: actorOf(w.root), siteId });

async function call(path: string, as = "root", payload?: Buffer | object) {
  const token = tokens[as] ?? "";
  const res = await app.inject({
    method: payload === undefined ? "GET" : "POST",
    url: path,
    headers: {
      origin: SAME_ORIGIN.origin,
      cookie: `${OCULUS_COOKIES.session}=${token}`,
      [SITE_HEADER]: w.a1,
      ...(payload === undefined
        ? {}
        : {
            "content-type": Buffer.isBuffer(payload)
              ? "application/octet-stream"
              : "application/json",
            [CSRF_HEADER]: csrfTokenFor(token) ?? "",
          }),
    },
    ...(payload === undefined ? {} : { payload }),
  });
  return { status: res.statusCode, json: res.json<Json>() };
}
/** What these routes answer, as far as the tests read it. */
interface Line {
  readonly from: string;
  readonly row: number;
  readonly why: string;
}
interface Json {
  readonly importId: string;
  readonly begun: { readonly made: number } | null;
  readonly files: readonly { readonly name: string; readonly kind: string | null }[];
  readonly plan: {
    readonly catalogs: readonly unknown[];
    readonly people: unknown;
    readonly counts: Readonly<Record<string, number>>;
    readonly refused: readonly Line[];
    readonly columns: readonly {
      readonly kind: string;
      readonly column: string;
      readonly goes: string;
    }[];
  };
  readonly made: number;
  readonly refused: readonly Line[];
  readonly next?: number;
  readonly left: readonly { readonly thing: string; readonly why: string }[];
  readonly remaining: number;
}

const CHOICES = { templates: { objects: "spectrum-object", agents: "isaar-cpf-agent" } };
const send = (path: string, files = inventedPastPerfect(), choices: object = CHOICES) => {
  const { head, body } = pastPerfectBody(files, choices as Record<string, unknown>);
  return call(`${path}${path.includes("?") ? "&" : "?"}head=${String(head)}`, "root", body);
};

/** A whole stage, call after call; what it said it refused. */
async function runStage(id: string, stage: "records" | "registers", files = inventedPastPerfect()) {
  const refused: Line[] = [];
  let made = 0;
  let after = 0;
  for (;;) {
    const got = await send(
      `/api/pastperfect-imports/${id}/run?stage=${stage}${after === 0 ? "" : `&after=${String(after)}`}`,
      files,
    );
    expect(got.status, JSON.stringify(got.json)).toBe(200);
    refused.push(...got.json.refused);
    made += got.json.made;
    if (got.json.next === undefined) return { refused, made, files: got.json.files };
    after = got.json.next;
  }
}

async function undoAll(id: string) {
  const left: Json["left"][number][] = [];
  for (;;) {
    const got = await call(`/api/pastperfect-imports/${id}/undo`, "root", {});
    expect(got.status, JSON.stringify(got.json)).toBe(200);
    left.push(...got.json.left);
    if (got.json.remaining === 0) return { left };
  }
}

/** The records with this title, by ID. */
async function titles(title: string, kind = "object"): Promise<readonly RecordId[]> {
  const rows = await w.db.rows<{ id: RecordId }>(sql`
    SELECT id::text AS id FROM public.records
    WHERE organization_id = ${w.a}::uuid AND kind = ${kind} AND title = ${title}`);
  return rows.map((r) => r.id);
}
async function one(title: string, kind = "object"): Promise<RecordId> {
  const [id, ...more] = await titles(title, kind);
  if (id === undefined || more.length > 0) throw new Error(`Not one "${title}".`);
  return id;
}

const CHANGED = "It was changed since, so it was kept.";

describe("PastPerfect import", () => {
  it("keeps the routes staff-api lists the same as the module's", () => {
    const routes = pastPerfectImportApiRoutes({
      service: w.service,
      log: () => undefined,
      signedIn: () => () => Promise.resolve(undefined),
    });
    expect(routes.map(({ method, path, upload }) => ({ method, path, upload }))).toEqual(
      PASTPERFECT_IMPORT_ROUTES.map((r) => ({
        method: r.method,
        path: r.path,
        upload: "upload" in r ? r.upload : undefined,
      })),
    );
  });

  it("checks the files and saves nothing: what would be made, what can't, where every column goes", async () => {
    const got = await send("/api/pastperfect-imports/plan");
    expect(got.status).toBe(200);
    const { plan, files, begun } = got.json;
    expect(begun).toBeNull();
    expect(Object.fromEntries(files.map((f) => [f.name, f.kind]))).toEqual({
      "OBJECTS.DBF": "objects",
      "CONTACTS.csv": "contacts",
      "ACCESSIONS.txt": "accessions",
      "TEMPCUST.csv": "custody",
      "DONATIONS.csv": "donations",
      "EXHIBITS.csv": "exhibits",
      "LOCHIST.csv": "locations",
      "MYSTERY.csv": null,
    });
    expect(plan.catalogs).toEqual([
      {
        catalog: "objects",
        template: "spectrum-object",
        make: 2,
        here: 0,
        refused: [],
        filled: { "Brief description": 1 },
      },
    ]);
    expect(plan.counts).toEqual({
      number_type: 1,
      agent: 4,
      contact: 2,
      record: 2,
      accession: 1,
      intake: 1,
      level: 1,
      membership: 1,
      fund: 1,
      gift: 1,
      place: 5,
      move: 3,
      valuation: 1,
      condition: 1,
      exhibition: 1,
    });
    // A two-digit year, no day joined, a contact that isn't there: said, never guessed.
    expect(plan.refused.map((r) => [r.from, r.row])).toEqual([
      ["accessions", 3],
      ["contacts", 4],
      ["donations", 3],
    ]);
    const goes = Object.fromEntries(plan.columns.map((c) => [`${c.kind}.${c.column}`, c.goes]));
    expect(goes).toMatchObject({
      "objects.UDF1": "notes",
      "objects.FLAGNOTES": "notes",
      "contacts.SSN": "never",
      "contacts.TOTALGIVEN": "left",
      "contacts.SPOUSE": "notes",
    });
    // A social security number is nowhere in the answer.
    expect(JSON.stringify(got.json)).not.toContain("123-45-6789");
    expect(await titles("Invented signal lantern")).toEqual([]);
    expect(await titles("Ada Madeup", "agent")).toEqual([]);
  });

  it("is for system managers, needs a recent sign-in's session and refuses a body that doesn't add up", async () => {
    const { head, body } = pastPerfectBody(inventedPastPerfect());
    const denied = await call(
      `/api/pastperfect-imports/plan?head=${String(head)}`,
      "manager",
      body,
    );
    expect(denied.status).toBe(403);
    expect((await call("/api/pastperfect-imports", "manager")).status).toBe(403);
    const short = await call(
      `/api/pastperfect-imports/plan?head=${String(head)}`,
      "root",
      body.subarray(0, body.length - 3),
    );
    expect(short.status).toBe(400);
    const unknown = await call(`/api/pastperfect-imports/${randomUUID()}/undo`, "root", {});
    expect(unknown.status).toBe(404);
  });

  it("brings in the people and records, then the registers, and says what it left", async () => {
    const id = (await send("/api/pastperfect-imports/plan")).json.importId;
    const first = await runStage(id, "records");
    expect(first.refused).toEqual([]);
    // Four people, two contacts' details, two objects and the kind of number.
    expect(first.made).toBe(9);
    const lantern = await one("Invented signal lantern");
    const { record } = ok(await w.service.readRecord(ctx(), lantern));
    const fields = (record as unknown as { fields: Record<string, Json> }).fields;
    expect(fields.object_name).toEqual({ label: "Lantern" });
    expect(fields.production_date).toBe("1910~");
    expect(fields.materials).toEqual([{ label: "Tin" }, { label: "Glass" }]);
    expect(fields.current_location).toBe("Annex: Room 2: Shelf A");
    expect(fields.brief_description).toBe("Red globe.\nDented at the base.");
    const comments = JSON.stringify(fields.comments).replace(/\\"/g, '"');
    expect(comments).toContain('UDF1: Donor said it was "his uncle\'s"');
    expect(comments).toContain("Date in PastPerfect: ca. 1910");
    expect(comments).toContain("FLAGNOTES: Check the globe");
    // Money isn't in notes everyone who sees the record reads.
    // Its IDs and times are left out: their digits may hold a "125" by chance.
    const told = JSON.stringify(record, (key, value: unknown) =>
      /^(id|organizationId|siteId|createdAt|updatedAt)$/.test(key) ? undefined : value,
    );
    expect(told).toContain("Lantern");
    expect(told).not.toMatch(/POL-9|125/);
    const numbers = ok(await w.service.readRecordVersion(ctx(), lantern, 1));
    expect(JSON.stringify(numbers)).toContain("2001.1.1");
    // A date that can't be read is kept in words; a title is made from the name.
    const bell = await one("Bell");
    const second = ok(await w.service.readRecord(ctx(), bell)).record as unknown as {
      fields: Record<string, Json>;
    };
    expect(second.fields.production_date).toBeUndefined();
    expect(second.fields.comments).toContain("Date: when the depot burned");
    const ada = await one("Ada Madeup", "agent");
    const contact = ok(await w.service.readDonorContact(ctx(), ada)).contact;
    expect(contact.email).toBe("ada@example.org");
    expect(contact.address).toBe("1 Pretend St\nNowhere, TX 77000");
    expect(contact.note).toBe("SPOUSE: Bob");
    expect(first.files).toEqual([{ row: 1, files: ["lantern.jpg"], recordId: lantern }]);

    // A call sent again, or the files chosen again another day, makes nothing twice.
    expect((await runStage(id, "records")).made).toBe(0);
    const again = await send("/api/pastperfect-imports/plan");
    expect(again.json.importId).toBe(id);
    expect(again.json.begun?.made).toBe(9);
    expect(again.json.plan.counts.record).toBeUndefined();
    const other = await send(`/api/pastperfect-imports/${id}/run?stage=records`, {
      "OBJECTS.csv": Buffer.from("OBJECTID,OBJNAME\n9,Thing\n"),
    });
    expect(other.status).toBe(422);

    const second2 = await runStage(id, "registers");
    expect(second2.refused.map((r) => [r.from, r.row])).toEqual([
      ["accessions", 3],
      ["contacts", 4],
      ["donations", 3],
    ]);
    const { accessions } = ok(await w.service.listAccessions(ctx()));
    expect(accessions).toHaveLength(1);
    expect(accessions[0]?.accession).toMatchObject({
      number: { type: "accession_number", value: "2001.1" },
      sourceAgent: { recordId: ada },
      receivedOn: "2001-05-12",
      method: "gift",
      deedStatus: "missing",
      note: "LEGAL: Old form signed",
    });
    expect(accessions[0]?.accession.records.map((r) => r.recordId).sort()).toEqual(
      [lantern, bell].sort(),
    );
    const [intake] = ok(await w.service.listIntakes(ctx()));
    expect(intake?.intake).toMatchObject({
      number: "TC-7",
      status: "open",
      reason: "identification",
      returnBy: "2005-05-03",
    });
    const [gift] = ok(await w.service.listGifts(ctx(), ada));
    expect(gift?.gift).toMatchObject({
      receivedOn: "2011-06-07",
      amount: { amount: "50.00", currency: "USD" },
      method: "cheque",
      chequeNumber: "1042",
      fundKey: "roof_fund",
    });
    const [member] = ok(await w.service.listMemberships(ctx(), ada));
    expect(member?.membership).toMatchObject({
      levelKey: "family",
      joinedOn: "2010-03-01",
      status: "lapsed",
    });
    const [value] = ok(await w.service.valuations(ctx(), lantern));
    expect(value?.valuation).toMatchObject({
      amount: "125.50",
      valuedOn: "2004-01-02",
      valuer: "Invented Appraisals",
      note: "POLICYNO: POL-9",
    });
    const { checks } = ok(await w.service.conditionHistory(ctx(), lantern));
    expect(checks.map((c) => [c.condition, c.checkedOn])).toEqual([["good", "2003-04-05"]]);
    const storage = ok(await w.service.recordStorage(ctx(), lantern));
    expect(JSON.stringify(storage)).toContain("2004-07-01");
    const [exhibit] = ok(await w.service.listExhibitions(ctx()));
    expect(exhibit?.exhibition).toMatchObject({ number: "E1", status: "closed" });
    expect(exhibit?.exhibition.objects.map((o) => o.recordId)).toEqual([lantern]);
    expect((await runStage(id, "registers")).made).toBe(0);

    // Undone: what may go is gone; what the registers keep is named.
    const undone = await undoAll(id);
    const kept = undone.left.map((l) => l.thing);
    expect(kept).toContain("accession");
    expect(kept).toContain("valuation");
    // The bell was moved and the lantern valued, so they stay, as drafts.
    expect(kept.filter((t) => t === "record")).toHaveLength(2);
    expect(ok(await w.service.listGifts(ctx(), ada))[0]?.gift.voided).toBe(true);
    expect(ok(await w.service.listMemberships(ctx(), ada))[0]?.membership.status).toBe("cancelled");
    expect(ok(await w.service.listAccessions(ctx())).accessions[0]?.accession.records).toEqual([]);
    expect(await titles("Cyd Madeup", "agent")).toEqual([]);
    expect((await w.service.readDonorContact(ctx(), ada)).ok).toBe(false);
    const stopped = await send(`/api/pastperfect-imports/${id}/run?stage=records`);
    expect(stopped.status).toBe(422);
  });

  it("is taken back whole before the registers, and the same files come in again", async () => {
    const files = {
      "OBJECTS.csv": Buffer.from("OBJECTID,OBJNAME,TITLE\n1999.1,Kettle,Invented kettle\n"),
      "CONTACTS.csv": Buffer.from("FIRSTNAME,LASTNAME,EMAIL\nEve,Pretend,eve@example.org\n"),
    };
    const id = (await send("/api/pastperfect-imports/plan", files)).json.importId;
    expect((await runStage(id, "records", files)).made).toBe(3);
    const kettle = await one("Invented kettle");
    const undone = await undoAll(id);
    expect(undone.left).toEqual([]);
    expect(await titles("Invented kettle")).toEqual([]);
    expect(await titles("Eve Pretend", "agent")).toEqual([]);
    // It is in the Deleted list, for the days a deletion can be undone.
    const deleted = ok(await w.service.listDeletedRecords(ctx()));
    expect(deleted.records.map((r) => r.recordId)).toContain(kettle);
    // Its number went with it, and a restore would bring it back (S-717);
    // here the files come in again instead.
    const back = await w.service.restoreDeletedRecord(ctx(), kettle, { check: true });
    expect(back).toMatchObject({ ok: true, value: { checked: true } });
    const next = await send("/api/pastperfect-imports/plan", files);
    expect(next.json.importId).not.toBe(id);
    const again = await runStage(next.json.importId, "records", files);
    expect(again.refused).toEqual([]);
    expect(again.made).toBe(3);
    // One changed since isn't deleted.
    const now = await one("Invented kettle");
    const read = ok(await w.service.readRecord(ctx(), now));
    const { record } = read;
    ok(
      await w.service.updateRecord(
        ctx(),
        now,
        {
          kind: record.kind,
          templateKey: record.templateKey,
          title: "Invented kettle, mended",
          fields: "fields" in record ? record.fields : {},
        },
        { expectedVersion: 1 },
      ),
    );
    const last = await undoAll(next.json.importId);
    expect(last.left).toEqual([{ thing: "record", key: "objects:2", targetId: now, why: CHANGED }]);
  });

  it("knows a person or a body here whose name has a full stop or a comma (S-1821)", async () => {
    const here = [];
    for (const [title, agentType] of [
      ["Pretend, Otto  B. Jr.", "person"],
      ["Invented Supply Co.", "organization"],
    ] as const) {
      here.push(
        ok(
          await w.service.createRecord(ctx(), {
            kind: "agent",
            agentType,
            title,
            templateKey: "isaar-cpf-agent",
            fields: { dates_of_existence: "1950/.." },
          }),
        ).record.id,
      );
    }
    const files = {
      "CONTACTS.csv": Buffer.from('COMPANY\n"Pretend, Otto B. Jr."\nInvented Supply Co.\n'),
    };
    const plan = await send("/api/pastperfect-imports/plan", files);
    expect(plan.json.plan.people).toMatchObject({
      make: 0,
      matched: [
        { row: 2, recordId: here[0] },
        { row: 3, recordId: here[1] },
      ],
    });
  });

  it("links to people and objects already here, and makes a second person only when told", async () => {
    const eve = ok(
      await w.service.createRecord(ctx(), {
        kind: "agent",
        agentType: "person",
        title: "Fay Pretend",
        templateKey: "isaar-cpf-agent",
        fields: { dates_of_existence: "1950/.." },
      }),
    ).record.id;
    ok(
      await w.service.saveDonorContact(
        ctx(),
        eve,
        { email: "fay@example.org" },
        { expectedVersion: 0 },
      ),
    );
    const files = {
      "CONTACTS.csv": Buffer.from(
        "FIRSTNAME,LASTNAME,EMAIL,PHONE\nF.,Pretend,FAY@example.org,555-0101\nFay,Pretend,,\n",
      ),
      "OBJECTS.csv": Buffer.from("OBJECTID,OBJNAME\n1999.1,Kettle\n"),
    };
    const plan = await send("/api/pastperfect-imports/plan", files, { ...CHOICES, separate: [3] });
    expect(plan.json.plan.people).toMatchObject({
      make: 1,
      matched: [{ row: 2, name: "F. Pretend", recordId: eve, title: "Fay Pretend", by: "email" }],
    });
    expect(plan.json.plan.catalogs[0]).toMatchObject({ make: 0, here: 1 });
    const id = plan.json.importId;
    const { head, body } = pastPerfectBody(files, { ...CHOICES, separate: [3] });
    const run = await call(
      `/api/pastperfect-imports/${id}/run?stage=records&head=${String(head)}`,
      "root",
      body,
    );
    expect(run.json).toMatchObject({ made: 1 });
    expect(run.json.refused.map((r) => r.why)).toEqual([
      "This person already has contact details here, which were left as they are.",
    ]);
    // Hers are as they were, and an undo leaves her alone.
    expect(ok(await w.service.readDonorContact(ctx(), eve)).contact.phone).toBeUndefined();
    await undoAll(id);
    expect(ok(await w.service.readRecord(ctx(), eve)).version).toBe(1);
  });

  it("works out a big museum's registers with one look at each row (S-1833)", async () => {
    const [accessions, each] = [4000, 5];
    const lines = (n: number, of: (i: number) => string) =>
      Array.from({ length: n }, (_, i) => of(i)).join("\n");
    const files = {
      "ACCESSION.csv": Buffer.from(
        `ACCESSNO,RECDATE,RECFROM\n${lines(accessions, (i) => `A${String(i)},1998-05-12,Otto Pretend`)}\n`,
      ),
      // Half name their accession; half only have its number before a full stop.
      "OBJECTS.csv": Buffer.from(
        `OBJECTID,OBJNAME,ACCESSNO\n${lines(
          accessions * each,
          (i) =>
            `A${String(Math.floor(i / each))}.${String(i % each)},Kettle,${i % 2 === 0 ? `A${String(Math.floor(i / each))}` : ""}`,
        )}\n`,
      ),
    };
    const { head, body } = pastPerfectBody(files, CHOICES);
    const upload = readPastPerfectUpload(body, head);
    const opened = await PastPerfectImport.open(
      w.service,
      ctx(),
      upload,
      { today: "2026-12-29", repository: "Invented Museum" },
      [],
    );
    if (!opened.ok) throw new Error(JSON.stringify(opened.issues));
    const before = performance.now();
    const done = await opened.value.run(randomUUID(), "registers", 10_000_000, {
      perCall: 1,
      budgetMs: 60_000,
    });
    const took = performance.now() - before;
    expect(done).toMatchObject({ ok: true, value: { made: 0, total: accessions } });
    // Every object looked at for every accession took many times this.
    expect(took).toBeLessThan(4_000);
  }, 120_000);
});
