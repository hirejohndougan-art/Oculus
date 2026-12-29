// Signed deed forms through the service (T-067b, D-151, on D-150), over a
// fresh database as the writer role: only the public form's job takes a
// form, only for an approved template offered on the site; the answers are
// checked against the approved version and stored with the proof D-150
// lists and a digest that matches; staff with donor access read them and
// review each once; what was signed can't change, and the public reader
// reads none of it. Every name here is invented.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  grantPublicReaderRole,
  grantWriterRole,
  insertIdentifierType,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  listDeedSubmissions,
  openDatabase,
  sql,
  type Database,
  type Queryable,
  type Row,
  type Sql,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { DEED_FORM_ACTOR } from "./deed-submissions.js";
import { openFileStore, type FileStore } from "./file-store.js";
import { DEED_FORM_FILE_HOLD_MS, DEED_FORM_FILES_PER_FORM } from "./files.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

/** A new opening's form key (S-413: the public form always sends one, D-400). */
const sealKey = (): string => createHash("sha256").update(randomBytes(16)).digest("hex");

interface Setup {
  testDb: TestDatabase;
  owner: Database;
  writer: Database;
  reader: Database;
  roles: string[];
}

let setup: Promise<Setup> | undefined;
let s: Setup;
let service: RecordService;
let folks: People;
let peopleReady: Promise<People> | undefined;

async function withRole(q: Queryable, statement: string, role: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

function as(url: string, role: string): Database {
  const u = new URL(url);
  u.username = role;
  return openDatabase(u.toString(), { max: 4 });
}

async function ready(): Promise<void> {
  setup ??= (async () => {
    const testDb = await freshDatabase();
    await migrate({ connectionString: testDb.url });
    const suffix = newRecordId().slice(0, 8);
    const roles = [`oculus_t067b_writer_${suffix}`, `oculus_t067b_reader_${suffix}`];
    const server = openDatabase(testServerUrl(), { max: 1 });
    try {
      for (const role of roles) {
        await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN", role));
      }
    } finally {
      await server.close();
    }
    const owner = openDatabase(testDb.url, { max: 4 });
    await owner.transaction(async (q) => {
      await grantWriterRole(q, roles[0] ?? "");
      await grantPublicReaderRole(q, roles[1] ?? "");
    });
    return {
      testDb,
      owner,
      writer: as(testDb.url, roles[0] ?? ""),
      reader: as(testDb.url, roles[1] ?? ""),
      roles,
    };
  })();
  s = await setup;
  service = createService(s.writer);
  peopleReady ??= (async () => {
    const holding = newOrganizationId();
    ok(await insertOrganization(s.owner, { id: holding, name: "Invented Holding Society" }));
    return people(s.owner, holding);
  })();
  folks = await peopleReady;
}

beforeAll(() => ready().catch(() => undefined));

afterAll(async () => {
  const done = await setup?.catch(() => undefined);
  if (!done) return;
  for (const pool of [done.writer, done.reader, done.owner]) await pool.close();
  await done.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  try {
    for (const role of done.roles) {
      await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I", role));
    }
  } finally {
    await server.close();
  }
});

function ok<T>(result: Validated<T> | ServiceResult<T> | undefined): T {
  if (result === undefined) throw new Error("not found");
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.value;
}

function codes(result: { ok: boolean; issues?: readonly Issue[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((i) => i.code);
}

interface World {
  org: OrganizationId;
  site: SiteId;
  otherSite: SiteId;
  root: UserId;
  donors: UserId;
  cataloger: UserId;
  templateId: string;
  agentId: string;
}

let count = 0;
const fresh = { recentlySignedIn: true };

/** An organization with an approved standard deed offered on its site. */
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-agent",
      organizationId: org,
      label: "Agent",
      appliesTo: ["agent"],
      fields: [
        {
          key: "description",
          label: "Description",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public",
          inherited: false,
        },
      ],
    }),
  );
  ok(
    await s.owner.transaction((q) =>
      insertIdentifierType(q, {
        organizationId: org,
        key: "accession_number",
        label: "Accession number",
        uniqueness: "all_time",
        public: false,
      }),
    ),
  );
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const person = async (name: string, role: string) => {
    const userId = await folks.member(org, `${name}-${tag}`);
    await grant(service, root, org, { userId, role, siteId: site });
    return userId;
  };
  const donors = await person("donors", "donor_relations");
  const cataloger = await person("cataloger", "cataloger");
  const as = { organizationId: org, actor: actorOf(donors) };
  const made = ok(await service.createDeedTemplate(as, { copyOf: { starter: "standard-deed" } }));
  ok(await service.approveDeedTemplate(as, made.id, { expectedVersion: 1, ...fresh }));
  ok(
    await service.setSiteDeedTemplates({ organizationId: org, actor: actorOf(root) }, site, {
      templateIds: [made.id],
    }),
  );
  const agent = ok(
    await service.createRecord(
      { organizationId: org, actor: actorOf(root), siteId: site },
      {
        kind: "agent",
        agentType: "person",
        title: "Invented Ada Example",
        templateKey: "t-agent",
        fields: {},
      },
    ),
  ).record;
  return { org, site, otherSite, root, donors, cataloger, templateId: made.id, agentId: agent.id };
}

const form = (w: World) => ({ organizationId: w.org, actor: DEED_FORM_ACTOR });
const as_ = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });

function answers(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    "donor-name": "Invented Ada Example",
    "donor-address": "1 Invented Lane",
    items: [{ description: "Invented family letters" }],
    restriction: "none",
    disposal: "return",
    ownership: true,
    "electronic-signature-consent": true,
    "donor-signature": { kind: "typed", name: "Invented Ada Example" },
    ...over,
  };
}

describe("taking a signed form (T-067b)", () => {
  it("stores an offered, approved form's answers with their proof and a digest that matches", async () => {
    await ready();
    const w = await world();
    const taken = ok(
      await service.submitDeedForm(form(w), {
        formKey: sealKey(),
        siteId: w.site,
        templateId: w.templateId,
        answers: answers(),
        clientAddress: "198.51.100.7",
        userAgent: "Invented browser",
      }),
    );
    expect(Object.keys(taken).sort()).toEqual(["digest", "id", "signedAt"]);
    // Times are plain ISO 8601 (no quotes from the format string, review of T-067b).
    expect(taken.signedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    const template = ok(await service.readDeedTemplate(as_(w, w.donors), w.templateId));
    expect(template.changedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    const read = ok(await service.readDeedSubmission(as_(w, w.donors), taken.id));
    expect(read).toMatchObject({
      state: "waiting_review",
      templateVersion: 1,
      donorName: "Invented Ada Example",
      digest: taken.digest,
      digestMatches: true,
      clientAddress: "198.51.100.7",
      userAgent: "Invented browser",
      accessionId: null,
    });
    expect(read.merged["organization.name"]).toMatch(/^Invented Society/);
    expect(read.consentText).toContain("I agree to sign this form electronically.");
    expect(read.consentText).not.toContain("{{");
    expect(read.linked["donor.name"]).toBe("Invented Ada Example");
    expect(ok(await service.listDeedSubmissions(as_(w, w.donors))).map((x) => x.id)).toEqual([
      taken.id,
    ]);
    // Its fixed PDF (T-067e), for donor staff only.
    const pdf = ok(await service.readSignedDeedPdf(as_(w, w.donors), taken.id));
    expect(Buffer.from(pdf.pdf).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.fileName).toMatch(/^signed-deed-\d{4}-\d\d-\d\d-[0-9a-f]{8}\.pdf$/);
    expect(pdf.digest).toBe(taken.digest);
    expect(codes(await service.readSignedDeedPdf(as_(w, w.cataloger), taken.id))).toEqual([
      "not_permitted",
    ]);
    // A change to what was signed shows as a digest that no longer matches.
    await s.owner.transaction(async (q) => {
      await q.execute(
        sql`ALTER TABLE public.deed_submissions DISABLE TRIGGER deed_submissions_keep_signed`,
      );
      await q.execute(
        sql`UPDATE public.deed_submissions SET consent_text = 'Changed' WHERE id = ${taken.id}::uuid`,
      );
      await q.execute(
        sql`ALTER TABLE public.deed_submissions ENABLE ALWAYS TRIGGER deed_submissions_keep_signed`,
      );
    });
    expect(ok(await service.readDeedSubmission(as_(w, w.donors), taken.id)).digestMatches).toBe(
      false,
    );
  });

  it("lists those waiting first, reading no answer or signature out of the database (S-1743)", async () => {
    await ready();
    const w = await world();
    const send = async (name: string) =>
      ok(
        await service.submitDeedForm(form(w), {
          formKey: sealKey(),
          siteId: w.site,
          templateId: w.templateId,
          answers: answers({ "donor-name": name }),
        }),
      ).id;
    const first = await send("Invented First Donor");
    const second = await send("Invented Second Donor");
    ok(await service.reviewDeedSubmission(as_(w, w.donors), second, { state: "rejected" }));
    const read: string[] = [];
    const watched: Queryable = {
      async rows<R extends Row = Row>(query: Sql): Promise<R[]> {
        const rows = await s.writer.rows<R>(query);
        read.push(JSON.stringify(rows));
        return rows;
      },
      execute: (query) => s.writer.execute(query),
    };
    const listed = await listDeedSubmissions(watched, w.org);
    // The one still waiting, though it is the older.
    expect(listed.map((x) => [x.id, x.state, x.donorName])).toEqual([
      [first, "waiting_review", "Invented First Donor"],
      [second, "rejected", "Invented Second Donor"],
    ]);
    expect(read.join()).not.toContain("Invented family letters");
    expect(read.join()).not.toContain("1 Invented Lane");
    expect(ok(await service.listDeedSubmissions(as_(w, w.donors)))).toEqual(listed);
  });

  it("is dated the organization's day, not the day in UTC (S-1745)", async () => {
    await ready();
    const w = await world();
    // Two places never on the same day: one of them is not on UTC's.
    for (const zone of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
      await s.owner.execute(sql`
        UPDATE public.organizations SET time_zone = ${zone} WHERE id = ${w.org}::uuid`);
      const [there] = await s.owner.rows<{ day: string }>(sql`
        SELECT to_char(now() AT TIME ZONE ${zone}, 'YYYY-MM-DD') AS day`);
      const shown = ok(await service.deedFormForSite(form(w), w.site, w.templateId));
      expect(shown.today).toBe(there?.day);
      const taken = ok(
        await service.submitDeedForm(form(w), {
          formKey: sealKey(),
          siteId: w.site,
          templateId: w.templateId,
          answers: answers(),
        }),
      );
      const read = ok(await service.readDeedSubmission(as_(w, w.donors), taken.id));
      expect([read.merged.today, read.merged["gift.date"]]).toEqual([there?.day, there?.day]);
      expect(read.digestMatches).toBe(true);
    }
  });

  it("takes forms only from the public form's job, for a template approved and offered on that site", async () => {
    await ready();
    const w = await world();
    const input = { siteId: w.site, templateId: w.templateId, answers: answers() };
    expect(
      codes(await service.submitDeedForm(as_(w, w.donors), { formKey: sealKey(), ...input })),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.submitDeedForm(form(w), {
          formKey: sealKey(),
          ...input,
          siteId: w.otherSite,
        }),
      ),
    ).toEqual(["unknown_deed_template"]);
    expect(
      codes(
        await service.submitDeedForm(form(w), {
          formKey: sealKey(),
          ...input,
          templateId: newRecordId(),
        }),
      ),
    ).toEqual(["unknown_deed_template"]);
    const draft = ok(
      await service.createDeedTemplate(as_(w, w.donors), { copyOf: { starter: "standard-deed" } }),
    );
    expect(
      codes(
        await service.submitDeedForm(form(w), {
          formKey: sealKey(),
          ...input,
          templateId: draft.id,
        }),
      ),
    ).toEqual(["unknown_deed_template"]);
    const other = await world();
    expect(
      codes(await service.submitDeedForm(form(other), { formKey: sealKey(), ...input })),
    ).toEqual(["unknown_deed_template"]);
    // Answers core refuses, under answers.
    const bad = await service.submitDeedForm(form(w), {
      formKey: sealKey(),
      ...input,
      answers: answers({ "accession-number": "1" }),
    });
    expect(bad.ok ? [] : bad.issues.map((i) => i.path.join("."))).toEqual([
      "answers.accession-number",
    ]);
    expect(
      codes(await service.submitDeedForm(form(w), { formKey: sealKey(), ...input, extra: 1 })),
    ).toEqual(["invalid_request"]);
  });

  it("takes a translation of an offered template once it is approved itself", async () => {
    await ready();
    const w = await world();
    const spanish = ok(
      await service.createDeedTranslation(as_(w, w.donors), w.templateId, { language: "es" }),
    );
    const input = { siteId: w.site, templateId: spanish.id, answers: answers() };
    expect(codes(await service.submitDeedForm(form(w), { formKey: sealKey(), ...input }))).toEqual([
      "unknown_deed_template",
    ]);
    ok(
      await service.approveDeedTemplate(as_(w, w.donors), spanish.id, {
        expectedVersion: 1,
        ...fresh,
      }),
    );
    expect((await service.submitDeedForm(form(w), { formKey: sealKey(), ...input })).ok).toBe(true);
  });
});

describe("a deed form's seal, spent with the form it carried (S-399, D-400)", () => {
  it("signs one form per seal: the same post again, from any process or at once, signs nothing", async () => {
    await ready();
    const w = await world();
    const formKey = createHash("sha256").update(randomBytes(16)).digest("hex");
    const input = { siteId: w.site, templateId: w.templateId, answers: answers(), formKey };
    ok(await service.submitDeedForm(form(w), input));
    expect(codes(await createService(s.writer).submitDeedForm(form(w), input))).toEqual([
      "form_spent",
    ]);
    const again = createHash("sha256").update(randomBytes(16)).digest("hex");
    const results = await Promise.all(
      [0, 1, 2].map(() =>
        createService(s.writer).submitDeedForm(form(w), { ...input, formKey: again }),
      ),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok).flatMap((r) => codes(r))).toEqual([
      "form_spent",
      "form_spent",
    ]);
    const signed = ok(await service.listDeedSubmissions(as_(w, w.donors)));
    expect(signed).toHaveLength(2);
  });
});

describe("the form a site offers (T-067c1, T-067c2b)", () => {
  it("lists the languages it is offered in: the family's approved members only, on this site only", async () => {
    await ready();
    const w = await world();
    const languages = async (templateId: string) => {
      const r = await service.deedFormForSite(form(w), w.site, templateId);
      return r.ok ? r.value.languages : r.issues.map((i) => i.code);
    };
    expect(await languages(w.templateId)).toEqual([{ templateId: w.templateId, language: "en" }]);
    const spanish = ok(
      await service.createDeedTranslation(as_(w, w.donors), w.templateId, { language: "es" }),
    );
    // A draft translation is neither offered nor listed.
    expect(await languages(spanish.id)).toEqual(["unknown_deed_template"]);
    expect(await languages(w.templateId)).toEqual([{ templateId: w.templateId, language: "en" }]);
    ok(
      await service.approveDeedTemplate(as_(w, w.donors), spanish.id, {
        expectedVersion: 1,
        ...fresh,
      }),
    );
    const both = [
      { templateId: w.templateId, language: "en" },
      { templateId: spanish.id, language: "es" },
    ];
    expect(await languages(w.templateId)).toEqual(both);
    expect(await languages(spanish.id)).toEqual(both);
    const elsewhere = await service.deedFormForSite(form(w), w.otherSite, w.templateId);
    expect(elsewhere.ok ? "offered" : elsewhere.issues[0]?.code).toBe("unknown_deed_template");
  });
});

describe("reviewing signed forms (T-067b)", () => {
  it("is for donor staff, once, with an accession of the organization's", async () => {
    await ready();
    const w = await world();
    const taken = ok(
      await service.submitDeedForm(form(w), {
        formKey: sealKey(),
        siteId: w.site,
        templateId: w.templateId,
        answers: answers(),
      }),
    );
    expect(codes(await service.readDeedSubmission(as_(w, w.cataloger), taken.id))).toEqual([
      "not_permitted",
    ]);
    expect(
      codes(await service.reviewDeedSubmission(as_(w, w.donors), taken.id, { state: "reviewed" })),
    ).toEqual(["unknown_accession"]);
    expect(
      codes(
        await service.reviewDeedSubmission(as_(w, w.donors), taken.id, {
          state: "reviewed",
          accessionId: newRecordId(),
        }),
      ),
    ).toEqual(["unknown_accession"]);
    const accession = ok(
      await service.createAccession(as_(w, w.donors), {
        number: { type: "accession_number", value: `2026.${String(count)}` },
        sourceAgent: { recordId: w.agentId, label: "Invented Ada Example" },
        receivedOn: "2026-11-30",
        method: "gift",
        materials: "Invented family letters",
        deedStatus: "missing",
        records: [],
      }),
    );
    const reviewed = ok(
      await service.reviewDeedSubmission(as_(w, w.donors), taken.id, {
        state: "reviewed",
        accessionId: accession.accession.id,
      }),
    );
    expect(reviewed).toMatchObject({ state: "reviewed", accessionId: accession.accession.id });
    expect(
      codes(await service.reviewDeedSubmission(as_(w, w.donors), taken.id, { state: "rejected" })),
    ).toEqual(["already_reviewed"]);
    // Another organization sees nothing.
    const other = await world();
    expect(codes(await service.readDeedSubmission(as_(other, other.donors), taken.id))).toEqual([
      "unknown_deed_submission",
    ]);
  });

  it("keeps what was signed unchanged and out of the public reader's reach", async () => {
    await ready();
    const w = await world();
    const taken = ok(
      await service.submitDeedForm(form(w), {
        formKey: sealKey(),
        siteId: w.site,
        templateId: w.templateId,
        answers: answers(),
      }),
    );
    await expect(
      s.writer.execute(
        sql`UPDATE public.deed_submissions SET answers = '{}' WHERE id = ${taken.id}::uuid`,
      ),
    ).rejects.toMatchObject({ code: "23000" });
    await expect(
      s.writer.execute(sql`DELETE FROM public.deed_submissions WHERE id = ${taken.id}::uuid`),
    ).rejects.toMatchObject({
      code: "42501",
    });
    await expect(s.reader.rows(sql`SELECT 1 FROM public.deed_submissions`)).rejects.toMatchObject({
      code: "42501",
    });
    ok(await service.reviewDeedSubmission(as_(w, w.donors), taken.id, { state: "rejected" }));
    await expect(
      s.writer.execute(
        sql`UPDATE public.deed_submissions SET state = 'waiting_review', reviewed_by = NULL, reviewed_at = NULL WHERE id = ${taken.id}::uuid`,
      ),
    ).rejects.toMatchObject({ code: "23000" });
  });
});

/**
 * The files folder of the database's one file store binding: every service
 * with files in this file uses it (a second folder would be refused as
 * another store, `marker_missing`).
 */
let filesDir: string | undefined;
function filesFolder(): string {
  filesDir ??= mkdtempSync(join(tmpdir(), "oculus-deed-form-files-"));
  return filesDir;
}

afterAll(() => {
  if (filesDir !== undefined) rmSync(filesDir, { recursive: true, force: true });
});

describe("photos and files sent with the form (T-067c2c1, D-158)", () => {
  let store: FileStore;
  let withFiles: RecordService;
  let later: RecordService;

  beforeAll(async () => {
    await ready();
    store = await openFileStore({ dir: filesFolder(), maxFileBytes: 30 * 1024 * 1024 });
    withFiles = createService(s.writer, { files: store });
    expect(await withFiles.bindFileStore()).toEqual({ ok: true });
    later = createService(s.writer, {
      files: store,
      now: () => new Date(Date.now() + DEED_FORM_FILE_HOLD_MS + 60_000),
    });
  });

  const formKey = () => createHash("sha256").update(randomBytes(16)).digest("hex");
  const jpeg = (size = 2048) =>
    Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(size)]);

  async function send(
    w: World,
    key: string,
    bytes: Buffer,
    over: Partial<{ blockId: string; name: string; templateId: string }> = {},
  ) {
    const received = await store.receive(
      w.org,
      (async function* () {
        yield await Promise.resolve(bytes);
      })(),
    );
    if (!received.ok) throw new Error(received.code);
    return withFiles.addDeedFormFile(
      form(w),
      {
        siteId: w.site,
        templateId: over.templateId ?? w.templateId,
        formKey: key,
        blockId: over.blockId ?? "photos",
      },
      received.file,
      { name: over.name ?? "Invented photo.jpg", clientAddress: "198.51.100.7" },
    );
  }

  it("holds a photo for its form, once per content, and only photos, PDFs and text", async () => {
    const w = await world();
    const key = formKey();
    const photo = jpeg();
    const first = ok(await send(w, key, photo));
    expect(first.created).toBe(true);
    expect(first.file).toMatchObject({ blockId: "photos", mediaType: "image/jpeg" });
    expect(ok(await send(w, key, photo)).created).toBe(false);
    expect(ok(await withFiles.heldDeedFormFiles(form(w), key)).map((f) => f.id)).toEqual([
      first.file.id,
    ]);
    // Another opening of the form holds its own files.
    expect(ok(await withFiles.heldDeedFormFiles(form(w), formKey()))).toEqual([]);
    expect(codes(await send(w, key, Buffer.from("MZ\x90\x00not a photo")))).toEqual([
      "file_type_not_accepted",
    ]);
    expect(codes(await send(w, key, jpeg(), { blockId: "donor-name" }))).toEqual(["unknown_block"]);
    expect(codes(await send(w, key, jpeg(), { blockId: "nope" }))).toEqual(["unknown_block"]);
    const staffSend = await withFiles.mayAddDeedFormFile(
      as_(w, w.donors),
      { siteId: w.site, templateId: w.templateId, formKey: key, blockId: "photos" },
      {},
    );
    expect(codes(staffSend)).toEqual(["not_permitted"]);
    const elsewhere = await withFiles.mayAddDeedFormFile(
      form(w),
      { siteId: w.otherSite, templateId: w.templateId, formKey: key, blockId: "photos" },
      {},
    );
    expect(codes(elsewhere)).toEqual(["unknown_deed_template"]);
    const tooBig = await withFiles.mayAddDeedFormFile(
      form(w),
      { siteId: w.site, templateId: w.templateId, formKey: key, blockId: "photos" },
      { declaredBytes: 26 * 1024 * 1024 },
    );
    expect(codes(tooBig)).toEqual(["file_too_large"]);
  });

  it("takes at most the per-form number of files", async () => {
    const w = await world();
    const key = formKey();
    for (let i = 0; i < DEED_FORM_FILES_PER_FORM; i++) ok(await send(w, key, jpeg(64)));
    expect(codes(await send(w, key, jpeg(64)))).toEqual(["too_many_files"]);
  });

  it("joins the form's files to the signed form, for donor staff only, and refuses another form's", async () => {
    const w = await world();
    const key = formKey();
    const photo = ok(await send(w, key, jpeg())).file;
    const otherKey = formKey();
    const stray = ok(await send(w, otherKey, jpeg())).file;
    const input = (ids: string[], k = key) => ({
      siteId: w.site,
      templateId: w.templateId,
      formKey: k,
      answers: answers({ photos: ids }),
    });
    const before = await s.owner.rows<{ n: number }>(
      sql`SELECT count(*)::integer AS n FROM public.deed_submissions`,
    );
    expect(codes(await withFiles.submitDeedForm(form(w), input([stray.id])))).toEqual([
      "unknown_file",
    ]);
    expect(codes(await withFiles.submitDeedForm(form(w), input([photo.id], otherKey)))).toEqual([
      "unknown_file",
    ]);
    const after = await s.owner.rows<{ n: number }>(
      sql`SELECT count(*)::integer AS n FROM public.deed_submissions`,
    );
    expect(after).toEqual(before);
    const taken = ok(await withFiles.submitDeedForm(form(w), input([photo.id])));
    expect(ok(await withFiles.heldDeedFormFiles(form(w), key))).toEqual([]);
    const listed = ok(await withFiles.listDeedSubmissionFiles(as_(w, w.donors), taken.id));
    expect(listed.map((f) => [f.id, f.name, f.submissionId, f.scan])).toEqual([
      [photo.id, "Invented photo.jpg", taken.id, "not_scanned"],
    ]);
    expect(codes(await withFiles.listDeedSubmissionFiles(as_(w, w.cataloger), taken.id))).toEqual([
      "not_permitted",
    ]);
    const content = ok(
      await withFiles.deedSubmissionFileContent(as_(w, w.donors), taken.id, photo.id, "download"),
    );
    expect(content.file.size).toBe(photo.size);
    // A joined file stays with the signed form: not taken off, not expired.
    expect(codes(await withFiles.removeDeedFormFile(form(w), key, photo.id))).toEqual([
      "unknown_file",
    ]);
    await expect(
      s.writer.execute(sql`DELETE FROM public.deed_form_files WHERE id = ${photo.id}::uuid`),
    ).rejects.toThrow(/kept with it/);
  });

  it("takes a held file off, and expires files whose form ran out", async () => {
    const w = await world();
    const key = formKey();
    const off = ok(await send(w, key, jpeg())).file;
    const stays = ok(await send(w, key, jpeg())).file;
    ok(await withFiles.removeDeedFormFile(form(w), key, off.id));
    expect(ok(await withFiles.heldDeedFormFiles(form(w), key)).map((f) => f.id)).toEqual([
      stays.id,
    ]);
    expect(await withFiles.expireDeedFormFiles()).toBe(0);
    expect(await later.expireDeedFormFiles()).toBeGreaterThanOrEqual(1);
    expect(ok(await withFiles.heldDeedFormFiles(form(w), key))).toEqual([]);
    const removed = await s.owner.rows<{ kind: string }>(sql`
      SELECT kind FROM public.deed_form_file_events WHERE file_id = ${stays.id}::uuid
      ORDER BY occurred_at`);
    expect(removed.map((r) => r.kind)).toEqual(["placing", "attached", "removed"]);
  });

  it("is read by no public reader", async () => {
    await expect(s.reader.rows(sql`SELECT count(*) FROM public.deed_form_files`)).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe("links that open the form for one donor (T-067d1, D-160)", () => {
  it("is made by donor staff for an approved template, keeps only the secret's hash, and opens that form once", async () => {
    await ready();
    const w = await world();
    // A draft, not offered anywhere: a link may still open it once approved.
    const own = ok(
      await service.createDeedTemplate(as_(w, w.donors), {
        copyOf: { starter: "standard-deed" },
      }),
    );
    expect(
      codes(
        await service.createDeedFormLink(as_(w, w.donors), {
          siteId: w.site,
          templateId: own.id,
        }),
      ),
    ).toEqual(["unknown_deed_template"]);
    ok(
      await service.approveDeedTemplate(as_(w, w.donors), own.id, { expectedVersion: 1, ...fresh }),
    );
    expect(
      codes(
        await service.createDeedFormLink(as_(w, w.cataloger), {
          siteId: w.site,
          templateId: own.id,
        }),
      ),
    ).toEqual(["not_permitted"]);
    expect(
      codes(
        await service.createDeedFormLink(as_(w, w.donors), {
          siteId: w.site,
          templateId: own.id,
          days: 31,
        }),
      ),
    ).toEqual(["invalid_days"]);
    const made = ok(
      await service.createDeedFormLink(as_(w, w.donors), {
        siteId: w.site,
        templateId: own.id,
        note: "For Invented Ada Example",
        days: 7,
      }),
    );
    expect(made.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(made.link).toMatchObject({ templateId: own.id, note: "For Invented Ada Example" });
    expect(JSON.stringify(made.link)).not.toContain(made.token);
    const stored = await s.owner.rows<{ token_hash: string }>(sql`
      SELECT token_hash FROM public.deed_form_links WHERE id = ${made.link.id}::uuid`);
    expect(stored[0]?.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored[0]?.token_hash).not.toBe(made.token);
    // The linked form: this template, on this site only.
    const view = ok(await service.deedFormForLink(form(w), w.site, made.token));
    expect(view.templateId).toBe(own.id);
    expect(codes(await service.deedFormForLink(form(w), w.otherSite, made.token))).toEqual([
      "unknown_deed_template",
    ]);
    expect(codes(await service.deedFormForLink(as_(w, w.donors), w.site, made.token))).toEqual([
      "not_permitted",
    ]);
    // Not offered on the site, so not without the link.
    const input = { siteId: w.site, templateId: own.id, answers: answers() };
    expect(codes(await service.submitDeedForm(form(w), { formKey: sealKey(), ...input }))).toEqual([
      "unknown_deed_template",
    ]);
    const taken = ok(
      await service.submitDeedForm(form(w), { formKey: sealKey(), ...input, link: made.token }),
    );
    expect(
      codes(
        await service.submitDeedForm(form(w), { formKey: sealKey(), ...input, link: made.token }),
      ),
    ).toEqual(["link_closed"]);
    expect(codes(await service.deedFormForLink(form(w), w.site, made.token))).toEqual([
      "unknown_deed_template",
    ]);
    const listed = ok(await service.listDeedFormLinks(as_(w, w.donors)));
    expect(listed.find((l) => l.id === made.link.id)).toMatchObject({ submissionId: taken.id });
    expect(codes(await service.revokeDeedFormLink(as_(w, w.donors), made.link.id))).toEqual([
      "link_closed",
    ]);
  });

  it("is withdrawn while open, and a link for another template opens nothing else", async () => {
    await ready();
    const w = await world();
    const made = ok(
      await service.createDeedFormLink(as_(w, w.donors), {
        siteId: w.site,
        templateId: w.templateId,
      }),
    );
    const other = ok(
      await service.createDeedTemplate(as_(w, w.donors), { copyOf: { starter: "standard-deed" } }),
    );
    ok(
      await service.approveDeedTemplate(as_(w, w.donors), other.id, {
        expectedVersion: 1,
        ...fresh,
      }),
    );
    expect(
      codes(
        await service.submitDeedForm(form(w), {
          formKey: sealKey(),
          siteId: w.site,
          templateId: other.id,
          answers: answers(),
          link: made.token,
        }),
      ),
    ).toEqual(["link_closed"]);
    expect(
      codes(
        await service.submitDeedForm(form(w), {
          formKey: sealKey(),
          siteId: w.site,
          templateId: w.templateId,
          answers: answers(),
          link: "not-a-token",
        }),
      ),
    ).toEqual(["link_closed"]);
    const revoked = ok(await service.revokeDeedFormLink(as_(w, w.donors), made.link.id));
    expect(revoked.revokedAt).not.toBeNull();
    expect(codes(await service.deedFormForLink(form(w), w.site, made.token))).toEqual([
      "unknown_deed_template",
    ]);
    await expect(
      s.writer.execute(sql`UPDATE public.deed_form_links SET revoked_at = NULL, revoked_by = NULL
        WHERE id = ${made.link.id}::uuid`),
    ).rejects.toThrow(/doesn't change/);
    await expect(s.reader.rows(sql`SELECT count(*) FROM public.deed_form_links`)).rejects.toThrow(
      /permission denied/,
    );
  });
});

describe("a link made for an accession (S-617, D-692)", () => {
  it("keeps its accession and donor, says when it was first opened, and gives the signed form its accession", async () => {
    await ready();
    const w = await world();
    const donors = as_(w, w.donors);
    const root = as_(w, folks.root);
    const old = ok(
      await service.createRecord(
        { ...root, siteId: w.site },
        {
          kind: "agent",
          agentType: "person",
          title: "Invented Earlier Donor",
          templateKey: "t-agent",
          fields: {},
        },
      ),
    ).record;
    const fields = {
      number: { type: "accession_number", value: "2026.617" },
      receivedOn: "2026-11-30",
      method: "gift",
      materials: "Invented family letters",
      deedStatus: "sent",
      records: [],
    };
    const accession = ok(
      await service.createAccession(root, {
        ...fields,
        sourceAgent: { recordId: old.id, label: "Invented Earlier Donor" },
      }),
    ).accession;
    const make = (accessionId: unknown) =>
      service.createDeedFormLink(donors, { siteId: w.site, templateId: w.templateId, accessionId });
    for (const bad of [newRecordId(), "x", 3]) {
      expect(codes(await make(bad))).toEqual(["unknown_accession"]);
    }
    const made = ok(await make(accession.id));
    expect(made.link).toMatchObject({
      accessionId: accession.id,
      donorId: old.id,
      openedAt: null,
      note: null,
    });
    const plain = ok(
      await service.createDeedFormLink(donors, { siteId: w.site, templateId: w.templateId }),
    );
    expect(plain.link).toMatchObject({ accessionId: null, donorId: null });
    const mine = async () => ok(await service.listDeedFormLinks(donors, accession.id));
    expect((await mine()).map((l) => l.id)).toEqual([made.link.id]);
    expect(ok(await service.listDeedFormLinks(donors, "x"))).toEqual([]);
    expect(ok(await service.listDeedFormLinks(donors))).toHaveLength(2);

    // Asked for by someone else, on another site or with a bad token: not opened.
    await service.deedFormForLink(form(w), w.otherSite, made.token);
    await service.deedFormForLink(donors, w.site, made.token);
    expect((await mine())[0]?.openedAt).toBeNull();
    ok(await service.deedFormForLink(form(w), w.site, made.token));
    const first = (await mine())[0]?.openedAt;
    expect(first).toMatch(/^\d{4}-/);
    ok(await service.deedFormForLink(form(w), w.site, made.token));
    expect((await mine())[0]?.openedAt).toBe(first);

    // The accession is renumbered and given another donor: the link stays its own.
    ok(
      await service.updateAccession(
        root,
        accession.id,
        {
          ...fields,
          number: { type: "accession_number", value: "2026.618" },
          sourceAgent: { recordId: w.agentId, label: "Invented Ada Example" },
        },
        { expectedVersion: 1 },
      ),
    );
    expect((await mine())[0]).toMatchObject({ donorId: old.id });

    const taken = ok(
      await service.submitDeedForm(form(w), {
        formKey: sealKey(),
        siteId: w.site,
        templateId: w.templateId,
        answers: answers(),
        link: made.token,
      }),
    );
    const read = ok(await service.readDeedSubmission(donors, taken.id));
    expect([read.linkAccessionId, read.accessionId]).toEqual([accession.id, null]);

    // The earlier donor's record can still be deleted: the used link only forgets them.
    ok(await service.deleteRecord(root, old.id, { expectedVersion: 1 }));
    expect((await mine())[0]).toMatchObject({ donorId: null, submissionId: taken.id });
    await expect(
      s.writer.execute(sql`UPDATE public.deed_form_links SET accession_id = NULL
        WHERE id = ${made.link.id}::uuid`),
    ).rejects.toThrow(/never changes/);
    await expect(
      s.writer.execute(sql`UPDATE public.deed_form_links SET opened_at = clock_timestamp()
        WHERE id = ${made.link.id}::uuid`),
    ).rejects.toThrow(/never changes/);
  });
});

describe("filing the signed PDF on the accession (T-067f1)", () => {
  it("files it once on review, scanned and in the change log, and again on asking only as the same file", async () => {
    await ready();
    // The database's one bound files folder (the T-067c2c1 tests' too).
    const dir = filesFolder();
    {
      const store = await openFileStore({ dir, maxFileBytes: 1024 * 1024 });
      const scanned: string[] = [];
      const withFiles = createService(s.writer, {
        files: store,
        scanner: {
          maxBytes: 1024 * 1024,
          timeoutMs: 10_000,
          async scan(source, size) {
            let read = 0;
            for await (const chunk of source as AsyncIterable<Buffer>) read += chunk.length;
            scanned.push(String(read === size ? size : -1));
            return { ok: true as const, verdict: "clean" as const };
          },
        },
      });
      expect(await withFiles.bindFileStore()).toEqual({ ok: true });
      const w = await world();
      const taken = ok(
        await withFiles.submitDeedForm(form(w), {
          formKey: sealKey(),
          siteId: w.site,
          templateId: w.templateId,
          answers: answers(),
        }),
      );
      const accession = ok(
        await withFiles.createAccession(as_(w, w.donors), {
          number: { type: "accession_number", value: `2026.f${String(count)}` },
          sourceAgent: { recordId: w.agentId, label: "Invented Ada Example" },
          receivedOn: "2026-11-30",
          method: "gift",
          materials: "Invented family letters",
          deedStatus: "missing",
          records: [],
        }),
      ).accession.id;
      // Not filed before a review, nor by someone who can't edit donors.
      expect(codes(await withFiles.fileSignedDeed(as_(w, w.donors), taken.id))).toEqual([
        "not_reviewed",
      ]);
      expect(codes(await withFiles.fileSignedDeed(as_(w, w.cataloger), taken.id))).toEqual([
        "not_permitted",
      ]);
      const reviewed = ok(
        await withFiles.reviewDeedSubmission(as_(w, w.donors), taken.id, {
          state: "reviewed",
          accessionId: accession,
        }),
      );
      expect(reviewed.filing).toMatchObject({ ok: true, created: true });
      const fileId = reviewed.filing?.ok === true ? reviewed.filing.fileId : "";
      const listed = ok(await withFiles.listAccessionFiles(as_(w, w.donors), accession));
      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({ id: fileId, mediaType: "application/pdf" });
      expect(listed[0]?.name).toMatch(/^signed-deed-\d{4}-\d\d-\d\d-[0-9a-f]{8}\.pdf$/);
      // The very bytes staff download.
      const pdf = ok(await withFiles.readSignedDeedPdf(as_(w, w.donors), taken.id));
      expect(listed[0]?.sha256).toBe(createHash("sha256").update(pdf.pdf).digest("hex"));
      // In the change log, by the reviewer.
      const events = await s.owner.rows<{ kind: string; actor: string }>(sql`
        SELECT kind, actor FROM public.accession_file_events
        WHERE accession_id = ${accession}::uuid ORDER BY kind`);
      expect(events.map((e) => e.actor)).toContain(actorOf(w.donors));
      expect(events.length).toBeGreaterThan(0);
      // Scanned like an upload.
      await withFiles.scanQueuedFiles();
      expect(scanned).toContain(String(listed[0]?.size));
      expect(
        ok(await withFiles.listAccessionFiles(as_(w, w.donors), accession)).map((f) => f.scan),
      ).toEqual(["clean"]);
      // Asking again keeps the one file.
      expect(ok(await withFiles.fileSignedDeed(as_(w, w.donors), taken.id))).toEqual({
        fileId,
        created: false,
        accessionId: accession,
      });
      expect(ok(await withFiles.listAccessionFiles(as_(w, w.donors), accession))).toHaveLength(1);
      // A rejected form is never filed; another organization's answers as missing.
      const other = await world();
      expect(codes(await withFiles.fileSignedDeed(as_(other, other.donors), taken.id))).toEqual([
        "unknown_deed_submission",
      ]);
      await withFiles.stopFileScans();
    }
  });

  it("leaves the review standing and says why when the server keeps no files", async () => {
    await ready();
    const w = await world();
    const taken = ok(
      await service.submitDeedForm(form(w), {
        formKey: sealKey(),
        siteId: w.site,
        templateId: w.templateId,
        answers: answers(),
      }),
    );
    const accession = ok(
      await service.createAccession(as_(w, w.donors), {
        number: { type: "accession_number", value: `2026.n${String(count)}` },
        sourceAgent: { recordId: w.agentId, label: "Invented Ada Example" },
        receivedOn: "2026-11-30",
        method: "gift",
        materials: "Invented family letters",
        deedStatus: "missing",
        records: [],
      }),
    ).accession.id;
    const reviewed = ok(
      await service.reviewDeedSubmission(as_(w, w.donors), taken.id, {
        state: "reviewed",
        accessionId: accession,
      }),
    );
    expect(reviewed).toMatchObject({
      state: "reviewed",
      filing: { ok: false, code: "files_unavailable" },
    });
    const rejected = ok(
      await service.reviewDeedSubmission(
        as_(w, w.donors),
        ok(
          await service.submitDeedForm(form(w), {
            formKey: sealKey(),
            siteId: w.site,
            templateId: w.templateId,
            answers: answers(),
          }),
        ).id,
        { state: "rejected" },
      ),
    );
    expect(rejected.filing).toBeUndefined();
  });
});
