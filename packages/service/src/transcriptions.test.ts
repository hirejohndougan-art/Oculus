// Volunteer transcription through the service (T-140a, D-504), over a
// fresh database as the writer role: only a publisher opens a record; the
// public host alone sends pages, only for an open, public record's public
// files; reviewers approve into the page's text (public only when a
// publisher says so) or reject; email addresses only for the site's
// managers; credits name only those who agreed. Every name and address
// here is invented.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type RecordId,
  type SiteId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  deleteStoredFile,
  grantPublicReaderRole,
  grantWriterRole,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  sql,
  takeRequestCount,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import {
  MAX_TRANSCRIPTIONS_PER_SENDER_PER_DAY,
  PUBLIC_TRANSCRIPTION_ACTOR,
} from "./transcriptions.js";
import { deleteOldRejectedTranscriptions, keepFileParts } from "@oculus/db/on-demand";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";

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
    const roles = [`oculus_t140a_writer_${suffix}`, `oculus_t140a_reader_${suffix}`];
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
  manager: UserId;
  cataloger: UserId;
  root: UserId;
  letter: RecordId;
  scan: RecordId;
  file: string;
  draft: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  const field = (key: string, kind = "text") => ({
    key,
    label: key,
    kind,
    required: false,
    repeatable: false,
    visibility: "public" as const,
    inherited: false,
  });
  for (const [key, appliesTo] of [
    ["t-unit", ["archival_unit"]],
    ["t-asset", ["digital_asset"]],
  ] as const) {
    ok(
      await insertTemplateVersion(s.owner, {
        key,
        organizationId: org,
        label: key,
        appliesTo: [...appliesTo],
        fields: [field("description"), field("rights", "rights")],
      }),
    );
  }
  const root = folks.root;
  for (const template of ["t-unit", "t-asset"]) {
    ok(
      await service.saveDublinCoreMapping(
        { organizationId: org, actor: actorOf(root) },
        template,
        { entries: [{ field: "rights", term: "rights" }] },
        { expectedVersion: 0 },
      ),
    );
  }
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  const at = { organizationId: org, actor: actorOf(root), siteId: site };
  const rights = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
  const make = async (input: Record<string, unknown>) =>
    ok(await service.createRecord(at, input as never)).record;
  const letter = await make({
    kind: "archival_unit",
    level: "item",
    title: "Invented diary of 1900",
    templateKey: "t-unit",
    fields: { rights },
  });
  const scan = await make({
    kind: "digital_asset",
    title: "Invented scan of the diary",
    mediaType: "image/jpeg",
    represents: letter.id,
    templateKey: "t-asset",
    fields: { rights },
  });
  const draft = await make({
    kind: "archival_unit",
    level: "item",
    title: "Invented unpublished ledger",
    templateKey: "t-unit",
    fields: { rights },
  });
  // The scan's file, stored before it is published (so no hold waits on it).
  const file = newRecordId();
  await s.owner.transaction(async (tx) => {
    await tx.execute(sql`
      INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
        media_type, original_name, created_by, created_at)
      VALUES (${org}::uuid, ${file}::uuid, ${scan.id}::uuid, ${"cd".repeat(32)}, 5, 'application/pdf',
        'diary.pdf', ${actorOf(root)}, date_trunc('milliseconds', now()))`);
  });
  for (const r of [letter, scan]) {
    ok(await service.publish(at, r.id, { expectedVersion: 1 }));
  }
  return {
    org,
    site,
    otherSite,
    manager,
    cataloger,
    root,
    letter: letter.id,
    scan: scan.id,
    file,
    draft: draft.id,
  };
}

const as_ = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });
const host = (w: World) => ({ organizationId: w.org, actor: PUBLIC_TRANSCRIPTION_ACTOR });
const page = (over: Record<string, unknown> = {}) => ({
  name: "Invented Volunteer",
  email: "volunteer@example.org",
  text: "Dear Mother,\r\nThe storm has passed.   \n\n",
  credit: true,
  ...over,
});

describe("volunteer transcription (T-140a, D-504)", () => {
  it("takes pages only for an open, public record's public files, from the public host", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    // Closed: refused.
    expect(
      codes(await service.receiveTranscription(host(w), w.site, w.letter, w.file, 1, page())),
    ).toEqual(["not_open"]);
    // A cataloger may not open it; the manager may.
    expect(
      codes(await service.setTranscriptionOpening(as_(w, w.cataloger), w.letter, { open: true })),
    ).toEqual(["not_permitted"]);
    const opened = ok(await service.setTranscriptionOpening(me, w.letter, { open: true }));
    expect(opened).toMatchObject({ open: true, siteId: w.site, canChange: true });
    // Only as the public host.
    expect(
      codes(await service.receiveTranscription(me, w.site, w.letter, w.file, 1, page())),
    ).toEqual(["not_permitted"]);
    // Another site, another file, a bad page, bad details.
    expect(
      codes(await service.receiveTranscription(host(w), w.otherSite, w.letter, w.file, 1, page())),
    ).toEqual(["not_open"]);
    expect(
      codes(
        await service.receiveTranscription(host(w), w.site, w.letter, newRecordId(), 1, page()),
      ),
    ).toEqual(["unknown_page"]);
    expect(
      codes(await service.receiveTranscription(host(w), w.site, w.letter, w.file, 0, page())),
    ).toEqual(["unknown_page"]);
    expect(
      codes(
        await service.receiveTranscription(
          host(w),
          w.site,
          w.letter,
          w.file,
          1,
          page({ email: "not an address", name: "" }),
        ),
      ),
    ).toEqual(["invalid_name", "invalid_email"]);
    const taken = ok(
      await service.receiveTranscription(host(w), w.site, w.letter, w.file, 1, page()),
    );
    expect(Object.keys(taken).sort()).toEqual(["id", "receivedAt"]);
    expect(ok(await service.transcriptionOpening(me, w.letter))).toMatchObject({
      pagesNeedingReview: 1,
      pagesDone: 0,
    });
    // Withdrawn from the public: no more pages, though still open.
    ok(
      await service.withdraw(
        { organizationId: w.org, actor: actorOf(w.root), siteId: w.site },
        w.letter,
        { expectedVersion: 2 },
      ),
    );
    expect(
      codes(await service.receiveTranscription(host(w), w.site, w.letter, w.file, 2, page())),
    ).toEqual(["not_open"]);
  });

  it("are listed a page at a time, down to the oldest waiting (S-1755)", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    // 60 waiting pages, thirty received at each of two moments.
    for (const first of [1, 31]) {
      await s.owner.execute(sql`
        INSERT INTO public.transcriptions (organization_id, id, site_id, record_id, file_id, page,
          text, volunteer_name, volunteer_email, credit)
        SELECT ${w.org}::uuid, gen_random_uuid(), ${w.site}::uuid, ${w.letter}::uuid,
          ${w.file}::uuid, n, 'Invented ' || n, 'Invented Volunteer', 'v@example.org', true
        FROM generate_series(${first}::integer, ${first + 29}::integer) AS n`);
    }
    const seen: string[] = [];
    const sizes: number[] = [];
    let after: string | null = null;
    do {
      const found = ok(
        await service.transcriptionQueue(me, w.site, after === null ? {} : { after }),
      ) as { transcriptions: readonly { id: string }[]; next: string | null };
      seen.push(...found.transcriptions.map((t) => t.id));
      sizes.push(found.transcriptions.length);
      after = found.next;
    } while (after !== null && sizes.length < 10);
    expect(sizes).toEqual([25, 25, 10]);
    expect(new Set(seen).size).toBe(60);
    expect(seen).toEqual(ok(await service.listTranscriptions(me, w.site)).map((t) => t.id));
    expect(codes(await service.transcriptionQueue(me, w.site, { after: "x" }))).toEqual([
      "invalid_cursor",
    ]);
    expect(codes(await service.transcriptionQueue(me, w.otherSite))).toEqual(["unknown_site"]);
  });

  it("are reviewed into the page's text, public only when a publisher says so", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const cat = as_(w, w.cataloger);
    ok(await service.setTranscriptionOpening(me, w.letter, { open: true }));
    const first = ok(
      await service.receiveTranscription(host(w), w.site, w.letter, w.file, 1, page()),
    );
    ok(
      await service.receiveTranscription(
        host(w),
        w.site,
        w.letter,
        w.file,
        2,
        page({ name: "Invented Shy Helper", email: "shy@example.org", credit: false }),
      ),
    );
    // The cataloger reviews but sees no email address; the manager does.
    const queue = ok(await service.listTranscriptions(cat, w.site));
    expect(queue).toHaveLength(2);
    expect(queue.every((t) => t.volunteerEmail === null)).toBe(true);
    const managed = ok(await service.listTranscriptions(me, w.site));
    expect(managed.map((t) => t.volunteerEmail).sort()).toEqual([
      "shy@example.org",
      "volunteer@example.org",
    ]);
    expect(managed.find((t) => t.id === first.id)?.text).toBe(
      "Dear Mother,\nThe storm has passed.",
    );
    // The page is read through the scan its file belongs to (T-140d3).
    expect(managed.find((t) => t.id === first.id)).toMatchObject({
      recordId: w.letter,
      fileRecordId: w.scan,
      fileMediaType: "application/pdf",
      fileName: "diary.pdf",
    });
    // A cataloger may approve, but not make it public.
    expect(codes(await service.approveTranscription(cat, first.id, { public: true }))).toEqual([
      "not_permitted",
    ]);
    const approved = ok(
      await service.approveTranscription(me, first.id, { public: true, note: "Thank you." }),
    );
    expect(approved).toMatchObject({ state: "approved", reviewedBy: w.manager });
    const [text] = await s.owner.rows<{ text: string; source: string; public: boolean }>(sql`
      SELECT text, source, public FROM public.file_texts
      WHERE organization_id = ${w.org}::uuid AND file_id = ${w.file}::uuid AND page = 1`);
    expect(text).toEqual({
      text: "Dear Mother,\nThe storm has passed.",
      source: "person",
      public: true,
    });
    expect(codes(await service.approveTranscription(me, first.id, { public: false }))).toEqual([
      "already_reviewed",
    ]);
    // A reviewer who can't publish doesn't replace public text either.
    const again = ok(
      await service.receiveTranscription(
        host(w),
        w.site,
        w.letter,
        w.file,
        1,
        page({ text: "Other" }),
      ),
    );
    expect(codes(await service.approveTranscription(cat, again.id, { public: false }))).toEqual([
      "not_permitted",
    ]);
    ok(await service.rejectTranscription(me, again.id, {}));
    // At most 10,000 pages.
    expect(
      codes(await service.receiveTranscription(host(w), w.site, w.letter, w.file, 10_001, page())),
    ).toEqual(["unknown_page"]);
    // The second, rejected by the cataloger: the page is open again.
    const second = ok(await service.listTranscriptions(cat, w.site))[0]?.id;
    ok(await service.rejectTranscription(cat, second, { note: "Not this page." }));
    expect(ok(await service.transcriptionOpening(me, w.letter))).toMatchObject({
      pagesNeedingReview: 0,
      pagesDone: 1,
    });
    // Credits: names of those who agreed, no addresses.
    ok(
      await service.receiveTranscription(
        host(w),
        w.site,
        w.letter,
        w.file,
        3,
        page({ name: "Invented Shy Helper", email: "shy@example.org", credit: false }),
      ),
    );
    const shy = ok(await service.listTranscriptions(me, w.site))[0]?.id;
    ok(await service.approveTranscription(cat, shy, { public: false }));
    expect(ok(await service.transcriptionCredits(host(w), w.site))).toEqual([
      { name: "Invented Volunteer", pages: 1 },
    ]);
    expect(ok(await service.transcriptionProgress(host(w), w.site, w.letter, 4))).toEqual({
      done: 2,
      needsReview: 0,
      percent: 50,
    });
    // The volunteer's text is never changed by staff tables' guard.
    const tried = await s.owner
      .transaction((tx) =>
        tx.execute(sql`UPDATE public.transcriptions SET text = 'changed'
                       WHERE organization_id = ${w.org}::uuid AND id = ${first.id}::uuid`),
      )
      .then(
        () => "done",
        (e: unknown) => (e as { constraint?: string }).constraint,
      );
    expect(tried).toBe("transcriptions_as_sent");
  });

  it("are not open to a record off any site or a site the person can't review", async () => {
    await ready();
    const w = await world();
    expect(codes(await service.listTranscriptions(as_(w, w.manager), w.otherSite))).toEqual([
      "unknown_site",
    ]);
    expect(
      codes(await service.setTranscriptionOpening(as_(w, w.manager), w.draft, { open: "yes" })),
    ).toEqual(["invalid_request"]);
  });
});

describe("structured transcription (T-140b, D-509)", () => {
  const sheet = (over: Record<string, unknown> = {}) => ({
    name: "Invented Volunteer",
    email: "volunteer@example.org",
    rows: [
      ["Invented Person", "34", "Bohemia"],
      ["Another Invented Person", "", "Texas"],
    ],
    credit: true,
    ...over,
  });

  it("opens a record with columns, takes rows, and keeps the approved rows as a table and text", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    // Bad columns, and columns when closing.
    expect(
      codes(
        await service.setTranscriptionOpening(me, w.letter, { open: true, columns: ["A", "a"] }),
      ),
    ).toEqual(["invalid_columns"]);
    expect(
      codes(await service.setTranscriptionOpening(me, w.letter, { open: false, columns: ["A"] })),
    ).toEqual(["invalid_request"]);
    // A cataloger may not open it with columns either.
    expect(
      codes(
        await service.setTranscriptionOpening(as_(w, w.cataloger), w.letter, {
          open: true,
          columns: ["Name"],
        }),
      ),
    ).toEqual(["not_permitted"]);
    const opened = ok(
      await service.setTranscriptionOpening(me, w.letter, {
        open: true,
        columns: ["Name", "Age", "Born in"],
      }),
    );
    expect(opened).toMatchObject({ open: true, columns: ["Name", "Age", "Born in"] });
    // Free text is refused now; rows that don't fit too.
    expect(
      codes(await service.receiveTranscription(host(w), w.site, w.letter, w.file, 1, page())),
    ).toEqual(["unknown_field", "invalid_rows"]);
    expect(
      codes(
        await service.receiveTranscription(
          host(w),
          w.site,
          w.letter,
          w.file,
          1,
          sheet({ rows: [["only one"]] }),
        ),
      ),
    ).toEqual(["invalid_row"]);
    const taken = ok(
      await service.receiveTranscription(host(w), w.site, w.letter, w.file, 1, sheet()),
    );
    // Changing the columns: what was sent keeps its own.
    ok(
      await service.setTranscriptionOpening(me, w.letter, {
        open: true,
        columns: ["Name", "Age"],
      }),
    );
    expect(ok(await service.transcriptionOpening(me, w.letter)).columns).toEqual(["Name", "Age"]);
    const [queued] = ok(await service.listTranscriptions(me, w.site));
    expect(queued?.id).toBe(taken.id);
    expect(queued?.table).toEqual({
      columns: ["Name", "Age", "Born in"],
      rows: [
        ["Invented Person", "34", "Bohemia"],
        ["Another Invented Person", "", "Texas"],
      ],
    });
    expect(queued?.text).toBe(
      "Name\tAge\tBorn in\nInvented Person\t34\tBohemia\nAnother Invented Person\t\tTexas",
    );
    expect(ok(await service.transcriptionTables(me, w.letter))).toEqual([]);
    ok(await service.approveTranscription(me, taken.id, { public: false }));
    const tables = ok(await service.transcriptionTables(me, w.letter));
    expect(tables).toHaveLength(1);
    expect(tables[0]).toMatchObject({
      fileId: w.file,
      page: 1,
      columns: ["Name", "Age", "Born in"],
    });
    // The page's text is the table as text.
    const [text] = await s.owner.rows<{ text: string }>(sql`
      SELECT text FROM public.file_texts
      WHERE organization_id = ${w.org}::uuid AND file_id = ${w.file}::uuid AND page = 1`);
    expect(text?.text).toBe(queued?.text);
    // Back to free text: rows are refused, text taken.
    ok(await service.setTranscriptionOpening(me, w.letter, { open: true, columns: null }));
    expect(
      codes(await service.receiveTranscription(host(w), w.site, w.letter, w.file, 2, sheet())),
    ).toEqual(["unknown_field", "invalid_text"]);
    ok(await service.receiveTranscription(host(w), w.site, w.letter, w.file, 2, page()));
    // Someone who can't see the record can't read its tables.
    const stranger = await folks.member(w.org, `t140b-stranger-${String(count)}`);
    expect(codes(await service.transcriptionTables(as_(w, stranger), w.letter))).not.toEqual([]);
  });

  it("keeps the table as sent, like the rest of what a volunteer sent", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    ok(
      await service.setTranscriptionOpening(me, w.letter, { open: true, columns: ["A", "B", "C"] }),
    );
    const taken = ok(
      await service.receiveTranscription(host(w), w.site, w.letter, w.file, 1, sheet()),
    );
    const tried = await s.writer
      .execute(
        sql`UPDATE public.transcriptions SET table_data = '{"columns":["A"],"rows":[["x"]]}'
            WHERE organization_id = ${w.org}::uuid AND id = ${taken.id}::uuid`,
      )
      .then(
        () => "done",
        (e: unknown) => (e as { constraint?: string }).constraint,
      );
    expect(tried).toBe("transcriptions_as_sent");
  });
});

describe("one sender's limits, and the purge (S-507, D-562)", () => {
  it("takes at most MAX_TRANSCRIPTIONS_PER_SENDER_PER_DAY a day from one address, by email and by client", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    ok(await service.setTranscriptionOpening(me, w.letter, { open: true }));
    // A busy volunteer's day, stored as the owner.
    await s.owner.execute(sql`
      INSERT INTO public.transcriptions
        (organization_id, id, site_id, record_id, file_id, page, text, volunteer_name,
         volunteer_email, credit)
      SELECT ${w.org}::uuid, gen_random_uuid(), ${w.site}::uuid, ${w.letter}::uuid,
             ${w.file}::uuid, 1 + (n % 5), 'Invented page text', 'Invented Busy Volunteer',
             'busy@example.org', true
      FROM generate_series(1, ${MAX_TRANSCRIPTIONS_PER_SENDER_PER_DAY}) n`);
    expect(
      codes(
        await service.receiveTranscription(
          host(w),
          w.site,
          w.letter,
          w.file,
          1,
          page({ email: "Busy@Example.org" }),
        ),
      ),
    ).toEqual(["too_many_from_sender"]);
    // Someone else still sends.
    ok(await service.receiveTranscription(host(w), w.site, w.letter, w.file, 1, page()));
    // By client address, counted in the database: a new email doesn't help.
    const sender = "203.0.113.9";
    for (let i = 0; i < MAX_TRANSCRIPTIONS_PER_SENDER_PER_DAY; i += 1) {
      await takeRequestCount(
        s.owner,
        "transcriptionSender",
        `${w.org}:${w.site}:${sender}`,
        MAX_TRANSCRIPTIONS_PER_SENDER_PER_DAY,
        86_400,
      );
    }
    const refused = await service.receiveTranscription(
      host(w),
      w.site,
      w.letter,
      w.file,
      2,
      page({ email: "fresh@example.org" }),
      { sender },
    );
    expect(codes(refused)).toEqual(["too_many_from_sender"]);
    ok(
      await service.receiveTranscription(
        host(w),
        w.site,
        w.letter,
        w.file,
        2,
        page({ email: "fresh@example.org" }),
        { sender: "203.0.113.10" },
      ),
    );
    expect(
      codes(
        await service.receiveTranscription(host(w), w.site, w.letter, w.file, 2, page(), {
          sender: 7,
        }),
      ),
    ).toEqual(["invalid_sender"]);
  });

  it("erases a volunteer's address at their request, keeping the text and the credit", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const cat = as_(w, w.cataloger);
    ok(await service.setTranscriptionOpening(me, w.letter, { open: true }));
    const sent = ok(
      await service.receiveTranscription(host(w), w.site, w.letter, w.file, 1, page()),
    );
    ok(await service.approveTranscription(cat, sent.id, { public: false }));
    ok(await service.receiveTranscription(host(w), w.site, w.letter, w.file, 2, page()));
    // Only those who see addresses erase them.
    expect(
      codes(await service.eraseTranscriptionEmail(cat, w.site, { email: "volunteer@example.org" })),
    ).toEqual(["not_permitted"]);
    expect(codes(await service.eraseTranscriptionEmail(me, w.site, { email: "nope" }))).toEqual([
      "invalid_email",
    ]);
    expect(
      ok(await service.eraseTranscriptionEmail(me, w.site, { email: "Volunteer@Example.org" })),
    ).toEqual({ erased: 2 });
    const approved = ok(await service.listTranscriptions(me, w.site, { state: "approved" }));
    expect(approved.map((t) => [t.volunteerEmail, t.volunteerName, t.credit])).toEqual([
      [null, "Invented Volunteer", true],
    ]);
    expect(approved[0]?.text).toBe("Dear Mother,\nThe storm has passed.");
    expect(ok(await service.transcriptionCredits(me, w.site))).toEqual([
      { name: "Invented Volunteer", pages: 1 },
    ]);
    // An erased address never comes back, and nothing else changes with it.
    await expect(
      s.writer.execute(sql`
        UPDATE public.transcriptions SET volunteer_email = 'volunteer@example.org'
        WHERE organization_id = ${w.org}::uuid AND id = ${sent.id}::uuid`),
    ).rejects.toMatchObject({ constraint: "transcriptions_as_sent" });
  });

  it("deletes rejected sends three months after their review, and nothing else", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    const cat = as_(w, w.cataloger);
    ok(await service.setTranscriptionOpening(me, w.letter, { open: true }));
    const old = ok(
      await service.receiveTranscription(host(w), w.site, w.letter, w.file, 1, page()),
    );
    const recent = ok(
      await service.receiveTranscription(host(w), w.site, w.letter, w.file, 2, page()),
    );
    const waiting = ok(
      await service.receiveTranscription(host(w), w.site, w.letter, w.file, 3, page()),
    );
    ok(await service.rejectTranscription(cat, old.id, {}));
    ok(await service.rejectTranscription(cat, recent.id, {}));
    await s.owner.transaction(async (q) => {
      await q.execute(sql`ALTER TABLE public.transcriptions DISABLE TRIGGER transcriptions_check`);
      await q.execute(sql`UPDATE public.transcriptions SET reviewed_at = reviewed_at - interval '91 days'
        WHERE organization_id = ${w.org}::uuid AND id = ${old.id}::uuid`);
      await q.execute(
        sql`ALTER TABLE public.transcriptions ENABLE ALWAYS TRIGGER transcriptions_check`,
      );
    });
    // The writer can't delete what the purge keeps.
    await expect(
      s.writer.execute(sql`DELETE FROM public.transcriptions
        WHERE organization_id = ${w.org}::uuid AND id = ${waiting.id}::uuid`),
    ).rejects.toMatchObject({ constraint: "transcriptions_kept" });
    // Found by R1 (2026-12-16): nor from inside a trigger of its own (a
    // temporary table's), which 0590's `pg_trigger_depth() > 1` let through.
    await expect(
      s.writer.transaction(async (q) => {
        await q.execute(sql`CREATE TEMPORARY TABLE r1_nudge (id uuid) ON COMMIT DROP`);
        await q.execute(sql`
          CREATE FUNCTION pg_temp.r1_nudge() RETURNS trigger LANGUAGE plpgsql AS $f$
          BEGIN
            DELETE FROM public.transcriptions WHERE id = NEW.id;
            RETURN NEW;
          END $f$`);
        await q.execute(sql`
          CREATE TRIGGER r1_nudge BEFORE INSERT ON pg_temp.r1_nudge
          FOR EACH ROW EXECUTE FUNCTION pg_temp.r1_nudge()`);
        await q.execute(sql`INSERT INTO pg_temp.r1_nudge VALUES (${waiting.id}::uuid)`);
      }),
    ).rejects.toMatchObject({ constraint: "transcriptions_kept" });
    // Those kept with a removed file go too (S-1010).
    await keepFileParts(s.writer, w.org, [w.file]);
    expect(await deleteOldRejectedTranscriptions(s.writer)).toBeGreaterThanOrEqual(2);
    const kept = await s.owner.rows<{ id: string }>(sql`
      SELECT content ->> 'id' AS id FROM public.deletion_file_parts
      WHERE organization_id = ${w.org}::uuid AND kind = 'transcription'
      ORDER BY content -> 'page'`);
    expect(kept.map((r) => r.id)).toEqual([recent.id, waiting.id]);
    const left = await s.owner.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.transcriptions WHERE organization_id = ${w.org}::uuid
      ORDER BY page`);
    expect(left.map((r) => r.id)).toEqual([recent.id, waiting.id]);
  });
});

describe("a NAGPRA-marked record's sends (T-171b3b)", () => {
  it("leave the queue of a reviewer without nagpra.view and can't be decided by them", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    ok(await service.setTranscriptionOpening(me, w.letter, { open: true }));
    const sent = ok(
      await service.receiveTranscription(host(w), w.site, w.letter, w.file, 1, page()),
    );
    expect(ok(await service.listTranscriptions(as_(w, w.cataloger), w.site))).toHaveLength(1);
    // Marked (the scan the page is on): the text is the page's content.
    await s.owner.execute(sql`
      INSERT INTO public.record_nagpra_marks (organization_id, record_id, category, set_by)
      VALUES (${w.org}::uuid, ${w.scan}::uuid, 'sacred_object', ${w.root}::uuid)`);
    for (const user of [w.cataloger, w.manager]) {
      expect(ok(await service.listTranscriptions(as_(w, user), w.site))).toEqual([]);
      expect(
        codes(await service.approveTranscription(as_(w, user), sent.id, { public: false })),
      ).toEqual(["nagpra_restricted"]);
    }
    // A system manager holds nagpra.view.
    const queue = ok(await service.listTranscriptions(as_(w, w.root), w.site));
    expect(queue.map((t) => t.id)).toEqual([sent.id]);
    // The item marked itself: its approved tables too.
    await s.owner.execute(sql`
      INSERT INTO public.record_nagpra_marks (organization_id, record_id, category, set_by)
      VALUES (${w.org}::uuid, ${w.letter}::uuid, 'sacred_object', ${w.root}::uuid)`);
    expect(codes(await service.transcriptionTables(as_(w, w.cataloger), w.letter))).toEqual([
      "nagpra_restricted",
    ]);
    expect(ok(await service.transcriptionTables(as_(w, w.root), w.letter))).toEqual([]);
  });
});

describe("the public item page's transcription (T-140c)", () => {
  it("lists an open record's pages with where each stands, and spends the form's seal once", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    // Closed: nothing offered.
    expect(ok(await service.transcriptionOpenHere(host(w), w.site, w.letter))).toBe(false);
    expect(codes(await service.transcriptionTarget(host(w), w.site, w.letter))).not.toEqual([]);
    ok(await service.setTranscriptionOpening(me, w.letter, { open: true }));
    expect(ok(await service.transcriptionOpenHere(host(w), w.site, w.letter))).toBe(true);
    // Another site, and a staff member, are refused.
    expect(ok(await service.transcriptionOpenHere(host(w), w.otherSite, w.letter))).toBe(false);
    expect(codes(await service.transcriptionTarget(me, w.site, w.letter))).not.toEqual([]);
    const first = ok(await service.transcriptionTarget(host(w), w.site, w.letter));
    expect(first).toMatchObject({ recordId: w.letter, columns: null, done: 0, percent: 0 });
    // A PDF with no text yet: its first page, open.
    expect(first.pages).toEqual([
      {
        fileRecordId: w.scan,
        fileId: w.file,
        mediaType: "application/pdf",
        page: 1,
        state: "open",
      },
    ]);
    const nonce = "ab".repeat(16);
    ok(
      await service.receiveTranscription(host(w), w.site, w.letter, w.file, 1, page(), {
        sealNonce: nonce,
      }),
    );
    // The same seal again adds nothing.
    expect(
      codes(
        await service.receiveTranscription(host(w), w.site, w.letter, w.file, 2, page(), {
          sealNonce: nonce,
        }),
      ),
    ).toEqual(["seal_spent"]);
    expect(
      codes(
        await service.receiveTranscription(host(w), w.site, w.letter, w.file, 2, page(), {
          sealNonce: "not a seal",
        }),
      ),
    ).toEqual(["invalid_seal"]);
    // Page 1 waits for review; the PDF's next page is offered.
    const after = ok(await service.transcriptionTarget(host(w), w.site, w.letter));
    expect(after.pages.map((p) => [p.page, p.state])).toEqual([
      [1, "needs_review"],
      [2, "open"],
    ]);
    expect(after).toMatchObject({ needsReview: 1, done: 0 });
    ok(await service.setTranscriptionOpening(me, w.letter, { open: false }));
    expect(ok(await service.transcriptionOpenHere(host(w), w.site, w.letter))).toBe(false);
  });
});

// Found by R1 (2026-12-16): 0621's guard lets a send go with its file
// (the foreign key's cascade) without trusting a trigger's nesting.
describe("a send deleted with its file (0621)", () => {
  it("goes when the writer removes its file", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    ok(await service.setTranscriptionOpening(me, w.letter, { open: true }));
    const sent = ok(
      await service.receiveTranscription(host(w), w.site, w.letter, w.file, 1, page()),
    );
    expect(
      await s.writer.transaction((tx) => deleteStoredFile(tx, w.org, w.scan as never, w.file)),
    ).toBe(true);
    const left = await s.owner.rows<{ id: string }>(sql`
      SELECT id::text AS id FROM public.transcriptions
      WHERE organization_id = ${w.org}::uuid AND id = ${sent.id}::uuid`);
    expect(left).toEqual([]);
  });
});

// Found by the full review (F25, 2026-12-28).
describe("a document no machine read, page after page (S-1740)", () => {
  const offered = async (w: World) =>
    ok(await service.transcriptionTarget(host(w), w.site, w.letter)).pages.map((p) => [
      p.page,
      p.state,
    ]);

  it("goes on past an approved page, and stops at the pages the server read", async () => {
    await ready();
    const w = await world();
    const me = as_(w, w.manager);
    ok(await service.setTranscriptionOpening(me, w.letter, { open: true }));
    for (const n of [1, 2]) {
      const sent = ok(
        await service.receiveTranscription(host(w), w.site, w.letter, w.file, n, page()),
      );
      ok(await service.approveTranscription(me, sent.id, { public: true }));
    }
    expect(await offered(w)).toEqual([
      [1, "done"],
      [2, "done"],
      [3, "open"],
    ]);
    // The server reads the document: it has three pages, and no fourth is offered.
    await s.owner.execute(sql`
      INSERT INTO public.file_texts (organization_id, file_id, page, text, source, languages,
        engine, public, saved_by)
      VALUES (${w.org}::uuid, ${w.file}::uuid, 3, 'Dear Mother', 'machine', 'eng',
        'tesseract 5', false, 'system:ocr')`);
    expect((await offered(w)).map(([n]) => n)).toEqual([1, 2, 3]);
    // Nor once a person's text has replaced everything it read.
    const last = ok(
      await service.receiveTranscription(host(w), w.site, w.letter, w.file, 3, page()),
    );
    ok(await service.approveTranscription(me, last.id, { public: true }));
    expect(await offered(w)).toEqual([
      [1, "done"],
      [2, "done"],
      [3, "done"],
    ]);
  });
});

describe("a record opened for transcription, then moved to another site (S-1741)", () => {
  it("is closed until it is opened where it is, and then takes pages there", async () => {
    await ready();
    const w = await world();
    const root = as_(w, w.root);
    ok(await service.setTranscriptionOpening(root, w.letter, { open: true }));
    // Both the diary and its scan move, as records are moved: the site is part of a version.
    for (const id of [w.scan, w.letter]) {
      const now = ok(await service.readRecord(root, id));
      ok(
        await service.updateRecord(
          { ...root, siteId: w.otherSite },
          id,
          { ...now.record, siteId: w.otherSite },
          { expectedVersion: now.version },
        ),
      );
    }
    expect(ok(await service.transcriptionOpening(root, w.letter))).toMatchObject({
      open: false,
      siteId: null,
    });
    expect(ok(await service.transcriptionOpenHere(host(w), w.site, w.letter))).toBe(false);
    expect(ok(await service.setTranscriptionOpening(root, w.letter, { open: true }))).toMatchObject(
      { open: true, siteId: w.otherSite },
    );
    expect(ok(await service.transcriptionOpenHere(host(w), w.otherSite, w.letter))).toBe(true);
    ok(await service.receiveTranscription(host(w), w.otherSite, w.letter, w.file, 1, page()));
  });
});
