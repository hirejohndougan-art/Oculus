// The Text tab's server side (S-624, D-625), over a fresh database: a
// record's page files with their states for whoever may view it, and "Read
// the text of every file here", which needs records.edit on the record,
// notes only files with no text and no note, and at most READ_ALL_LIMIT a
// press. Every name here is invented; no file content is ever opened.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  newOrganizationId,
  newRecordId,
  type Issue,
  type OrganizationId,
  type RecordId,
  type UserId,
  type Validated,
} from "@oculus/core";
import {
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  sql,
  type Database,
} from "@oculus/db";
import { freshDatabase, type TestDatabase } from "../../db/src/test-database.fixtures.js";
import { READ_ALL_LIMIT } from "./file-texts.js";
import { actorOf, grant, makeSite, people, type People } from "./people.fixtures.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";

let testDb: TestDatabase | undefined;
let db: Database;
let service: RecordService;
let folks: People;

beforeAll(async () => {
  testDb = await freshDatabase();
  await migrate({ connectionString: testDb.url });
  db = openDatabase(testDb.url, { max: 4 });
  service = createService(db);
  const holding = newOrganizationId();
  ok(await insertOrganization(db, { id: holding, name: "Invented Holding Society" }));
  folks = await people(db, holding);
}, 120_000);

afterAll(async () => {
  await db.close();
  await testDb?.drop();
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
  root: UserId;
  cataloger: UserId;
  watcher: UserId;
  stranger: UserId;
  scan: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(db, { id: org, name: `Invented Society ${tag}` }));
  ok(
    await insertTemplateVersion(db, {
      key: "t-scan",
      organizationId: org,
      label: "t-scan",
      appliesTo: ["digital_asset"],
      fields: [
        {
          key: "description",
          label: "description",
          kind: "text",
          required: false,
          repeatable: false,
          visibility: "public" as const,
          inherited: false,
        },
      ],
    }),
  );
  const root = folks.root;
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  const watcher = await folks.member(org, `watcher-${tag}`);
  await grant(service, root, org, { userId: watcher, role: "read_only", siteId: site });
  const stranger = await folks.member(org, `stranger-${tag}`);
  await grant(service, root, org, { userId: stranger, role: "cataloger", siteId: otherSite });
  const scan = ok(
    await service.createRecord(
      { organizationId: org, actor: actorOf(root), siteId: site },
      {
        kind: "digital_asset",
        title: "Invented letters",
        mediaType: "image/jpeg",
        templateKey: "t-scan",
        fields: { description: "Invented." },
      },
    ),
  ).record;
  return { org, root, cataloger, watcher, stranger, scan: scan.id };
}

const who = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });

let files = 0;
async function addFile(w: World, mediaType: string, name: string): Promise<string> {
  files += 1;
  const id = newRecordId();
  const sha = files.toString(16).padStart(64, "0");
  await db.execute(sql`
    INSERT INTO public.stored_files (organization_id, id, record_id, sha256, byte_size,
      media_type, original_name, created_by, created_at)
    VALUES (${w.org}::uuid, ${id}::uuid, ${w.scan}::uuid, ${sha}, 5,
      ${mediaType}, ${name}, ${actorOf(w.root)},
      '2026-12-01T00:00:00Z'::timestamptz + ${files}::integer * interval '1 second')`);
  return id;
}

async function notes(w: World): Promise<{ file_id: string; requested_by: string }[]> {
  return db.rows<{ file_id: string; requested_by: string }>(sql`
    SELECT file_id::text, requested_by FROM public.file_text_wanted
    WHERE organization_id = ${w.org}::uuid ORDER BY file_id`);
}

describe("a record's page files and their states (S-624)", () => {
  it("lists the files that take text with their pages, checks and notes", async () => {
    const w = await world();
    const checked = await addFile(w, "image/jpeg", "letter-1.jpg");
    const waiting = await addFile(w, "application/pdf", "ledger.pdf");
    const unread = await addFile(w, "image/png", "letter-2.png");
    await addFile(w, "audio/mpeg", "song.mp3");
    ok(
      await service.saveFileText(
        who(w, w.cataloger),
        w.scan,
        checked,
        1,
        { text: "Dear invented cousin", languages: "eng" },
        { expectedVersion: 0 },
      ),
    );
    ok(await service.readFileTextAgain(who(w, w.cataloger), w.scan, waiting, {}));

    const states = ok(await service.recordTextStates(who(w, w.watcher), w.scan));
    expect(states.map((s) => [s.fileId, s.pages, s.checked, s.reading?.problem])).toEqual([
      [checked, 1, 1, undefined],
      [waiting, 0, 0, null],
      [unread, 0, 0, undefined],
    ]);
    // Someone of another site hears of no such record.
    expect(codes(await service.recordTextStates(who(w, w.stranger), w.scan))).toEqual([
      "unknown_record",
    ]);
  });
});

describe("Read the text of every file here (S-624, D-625)", () => {
  it("is refused to someone who can't edit the record", async () => {
    const w = await world();
    await addFile(w, "image/jpeg", "letter.jpg");
    expect(codes(await service.readRecordTexts(who(w, w.watcher), w.scan))).toEqual([
      "not_permitted",
    ]);
    expect(codes(await service.readRecordTexts(who(w, w.stranger), w.scan))).toEqual([
      "unknown_record",
    ]);
    expect(await notes(w)).toEqual([]);
  });

  it("notes only the files with no text and no note", async () => {
    const w = await world();
    const withText = await addFile(w, "image/jpeg", "letter-1.jpg");
    const noted = await addFile(w, "application/pdf", "ledger.pdf");
    const unread = await addFile(w, "image/tiff", "letter-2.tif");
    await addFile(w, "audio/mpeg", "song.mp3");
    ok(
      await service.saveFileText(
        who(w, w.root),
        w.scan,
        withText,
        1,
        { text: "Dear invented cousin", languages: "eng" },
        { expectedVersion: 0 },
      ),
    );
    ok(await service.readFileTextAgain(who(w, w.root), w.scan, noted, {}));

    expect(ok(await service.readRecordTexts(who(w, w.cataloger), w.scan))).toEqual({
      queued: 1,
      left: 0,
    });
    const after = await notes(w);
    expect(after.map((n) => n.file_id).sort()).toEqual([noted, unread].sort());
    // The note already there is the root's, untouched; the new one the cataloger's.
    expect(after.find((n) => n.file_id === noted)?.requested_by).toBe(actorOf(w.root));
    expect(after.find((n) => n.file_id === unread)?.requested_by).toBe(actorOf(w.cataloger));
    // Pressed again: nothing left to note.
    expect(ok(await service.readRecordTexts(who(w, w.cataloger), w.scan))).toEqual({
      queued: 0,
      left: 0,
    });
  });

  it(`notes at most ${String(READ_ALL_LIMIT)} files a press`, async () => {
    const w = await world();
    for (let i = 0; i < READ_ALL_LIMIT + 2; i += 1) {
      await addFile(w, "image/jpeg", `page-${String(i)}.jpg`);
    }
    expect(ok(await service.readRecordTexts(who(w, w.cataloger), w.scan))).toEqual({
      queued: READ_ALL_LIMIT,
      left: 2,
    });
    expect(await notes(w)).toHaveLength(READ_ALL_LIMIT);
    expect(ok(await service.readRecordTexts(who(w, w.cataloger), w.scan))).toEqual({
      queued: 2,
      left: 0,
    });
    expect(await notes(w)).toHaveLength(READ_ALL_LIMIT + 2);
  });
});
