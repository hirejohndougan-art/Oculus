// A photo or document sent with a message from the public (T-196c2, D-610),
// through the service over a fresh database as the writer role and a
// throwaway files folder (never OCULUS_FILES_DIR): the public host only,
// by the bytes (photos, PDFs, plain text), at most 10 MB; kept staff only
// with the message, shown and downloaded only by its readers; deleted with
// it, the removal logged so the purge can free the copy. Every name and
// address here is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  grantPublicReaderRole,
  grantWriterRole,
  insertOrganization,
  insertTemplateVersion,
  migrate,
  openDatabase,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import {
  freshDatabase,
  testServerUrl,
  type TestDatabase,
} from "../../db/src/test-database.fixtures.js";
import { openFileStore, type FileStore, type ReceivedFile } from "./file-store.js";
import { createService, type RecordService, type ServiceResult } from "./service.js";
import { PUBLIC_ITEM_MESSAGE_ACTOR } from "./item-messages.js";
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
let filesDir: string | undefined;
let store: FileStore | undefined;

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
    const roles = [`oculus_t196c2_writer_${suffix}`, `oculus_t196c2_reader_${suffix}`];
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
  filesDir ??= mkdtempSync(join(tmpdir(), "oculus-item-message-files-"));
  store ??= await openFileStore({ dir: filesDir, maxFileBytes: 30 * 1024 * 1024 });
  service = createService(s.writer, { files: store });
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
  if (filesDir !== undefined) rmSync(filesDir, { recursive: true, force: true });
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
  draft: RecordId;
}

let count = 0;
async function world(): Promise<World> {
  count += 1;
  const tag = String(count);
  const org = newOrganizationId();
  ok(await insertOrganization(s.owner, { id: org, name: `Invented Society ${tag}` }));
  ok(
    await insertTemplateVersion(s.owner, {
      key: "t-unit",
      organizationId: org,
      label: "t-unit",
      appliesTo: ["archival_unit"],
      fields: [
        {
          key: "rights",
          label: "rights",
          kind: "rights",
          required: false,
          repeatable: false,
          visibility: "public" as const,
          inherited: false,
        },
      ],
    }),
  );
  const root = folks.root;
  ok(
    await service.saveDublinCoreMapping(
      { organizationId: org, actor: actorOf(root) },
      "t-unit",
      { entries: [{ field: "rights", term: "rights" }] },
      { expectedVersion: 0 },
    ),
  );
  const site = await makeSite(service, root, org, `Invented archive ${tag}`);
  const otherSite = await makeSite(service, root, org, `Invented library ${tag}`);
  const manager = await folks.member(org, `manager-${tag}`);
  await grant(service, root, org, { userId: manager, role: "site_manager", siteId: site });
  const cataloger = await folks.member(org, `cataloger-${tag}`);
  await grant(service, root, org, { userId: cataloger, role: "cataloger", siteId: site });
  const at = { organizationId: org, actor: actorOf(root), siteId: site };
  const rights = { uri: "http://rightsstatements.org/vocab/InC/1.0/" };
  const make = async (title: string) =>
    ok(
      await service.createRecord(at, {
        kind: "archival_unit",
        level: "item",
        title,
        templateKey: "t-unit",
        fields: { rights },
      }),
    ).record;
  const letter = await make("Invented photograph of a picnic");
  const draft = await make("Invented unpublished ledger");
  ok(await service.publish(at, letter.id, { expectedVersion: 1 }));
  return { org, site, otherSite, manager, cataloger, root, letter: letter.id, draft: draft.id };
}

const as_ = (w: World, user: UserId) => ({ organizationId: w.org, actor: actorOf(user) });
const host = (w: World) => ({ organizationId: w.org, actor: PUBLIC_ITEM_MESSAGE_ACTOR });
const message = (over: Record<string, unknown> = {}) => ({
  kind: "know_more",
  name: "Invented Visitor",
  email: "Visitor@Example.org",
  phone: "409 555 0100",
  message: "My great-aunt is the woman on the left.",
  howKnown: "Family album",
  ...over,
});
let nonces = 0;
const nonce = () => (++nonces).toString(16).padStart(32, "0");

async function* chunksOf(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  await Promise.resolve();
  yield bytes;
}

async function received(org: OrganizationId, bytes: Uint8Array): Promise<ReceivedFile> {
  if (store === undefined) throw new Error("no store");
  const got = await store.receive(org, chunksOf(bytes));
  if (!got.ok) throw new Error(got.code);
  return got.file;
}

const PNG = Buffer.concat([
  Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489", "hex"),
  Buffer.from("invented picture bytes"),
]);
const PDF = Buffer.from("%PDF-1.7\ninvented letter\n%%EOF\n");

async function events(org: OrganizationId): Promise<string[]> {
  const rows = await s.owner.rows<{ kind: string }>(sql`
    SELECT kind FROM public.item_message_file_events WHERE organization_id = ${org}::uuid
    ORDER BY occurred_at, kind`);
  return rows.map((r) => r.kind);
}

describe("a photo or document with a message (T-196c2)", () => {
  it("keeps a file with the message, staff only, and lets its readers download it", async () => {
    await ready();
    const w = await world();
    expect(
      ok(await service.mayAttachItemMessageFile(host(w), w.site, w.letter, { declaredBytes: 100 })),
    ).toEqual({ maxFileBytes: 10 * 1024 * 1024 });
    expect(
      codes(
        await service.mayAttachItemMessageFile(host(w), w.site, w.letter, {
          declaredBytes: 11 * 1024 * 1024,
        }),
      ),
    ).toEqual(["file_too_large"]);
    expect(
      codes(await service.mayAttachItemMessageFile(as_(w, w.manager), w.site, w.letter, {})),
    ).toEqual(["not_permitted"]);
    expect(codes(await service.mayAttachItemMessageFile(host(w), w.site, w.draft, {}))).toEqual([
      "unknown_item",
    ]);
    const taken = ok(
      await service.receiveItemMessageWithFile(host(w), w.site, w.letter, message(), nonce(), {
        received: await received(w.org, PNG),
        name: "C:\\photos\\picnic.png",
      }),
    );
    expect(await events(w.org)).toEqual(["placing", "attached"]);
    const read = ok(await service.readItemMessage(as_(w, w.manager), w.site, taken.id));
    expect(read.file).toEqual({
      name: "picnic.png",
      size: PNG.length,
      mediaType: "image/png",
      scan: expect.any(String) as unknown,
    });
    const listed = ok(await service.listItemMessages(as_(w, w.manager), w.site));
    expect(listed.messages[0]?.file?.name).toBe("picnic.png");
    const content = ok(await service.itemMessageFileContent(as_(w, w.manager), w.site, taken.id));
    const chunks: Buffer[] = [];
    for await (const chunk of content.open()) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).equals(PNG)).toBe(true);
    // A cataloger who wasn't chosen to read the messages can't.
    expect(
      codes(await service.itemMessageFileContent(as_(w, w.cataloger), w.site, taken.id)),
    ).toEqual(["unknown_site"]);
    // A message without a file has none to download.
    const plain = ok(
      await service.receiveItemMessage(host(w), w.site, w.letter, message(), nonce()),
    );
    expect(ok(await service.readItemMessage(as_(w, w.manager), w.site, plain.id)).file).toBeNull();
    expect(
      codes(await service.itemMessageFileContent(as_(w, w.manager), w.site, plain.id)),
    ).toEqual(["unknown_file"]);
    // The public reader has no privilege on the files.
    await expect(
      s.reader.rows(sql`SELECT 1 FROM public.item_message_files LIMIT 1`),
    ).rejects.toThrow();
  });

  it("refuses a file by its bytes, its size and its name, and keeps nothing", async () => {
    await ready();
    const w = await world();
    const send = async (bytes: Uint8Array, name: unknown = "file.bin") =>
      codes(
        await service.receiveItemMessageWithFile(host(w), w.site, w.letter, message(), nonce(), {
          received: await received(w.org, bytes),
          name,
        }),
      );
    // An executable, whatever it is called.
    expect(await send(Buffer.from("4d5a90000300000004000000ffff0000", "hex"), "photo.jpg")).toEqual(
      ["file_type_refused"],
    );
    expect(await send(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "a.svg")).toEqual([
      "file_type_refused",
    ]);
    expect(await send(Buffer.alloc(10 * 1024 * 1024 + 1, 0x41), "big.txt")).toEqual([
      "file_too_large",
    ]);
    expect(await send(PDF, "\u0000")).toEqual(["invalid_file_name"]);
    // A message core refuses takes no file either.
    expect(
      codes(
        await service.receiveItemMessageWithFile(
          host(w),
          w.site,
          w.letter,
          message({ email: "nope" }),
          nonce(),
          { received: await received(w.org, PDF), name: "letter.pdf" },
        ),
      ),
    ).toEqual(["invalid_email"]);
    expect(await events(w.org)).toEqual([]);
    // A seal spent already: the message isn't taken, and neither is the file.
    const seal = nonce();
    ok(await service.receiveItemMessage(host(w), w.site, w.letter, message(), seal));
    expect(
      codes(
        await service.receiveItemMessageWithFile(host(w), w.site, w.letter, message(), seal, {
          received: await received(w.org, PDF),
          name: "letter.pdf",
        }),
      ),
    ).toEqual(["seal_spent"]);
    const [held] = await s.owner.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.item_message_files WHERE organization_id = ${w.org}::uuid`);
    expect(held?.n).toBe(0);
  });

  it("deletes the file with its message and logs the removal for the purge", async () => {
    await ready();
    const w = await world();
    const taken = ok(
      await service.receiveItemMessageWithFile(host(w), w.site, w.letter, message(), nonce(), {
        received: await received(w.org, PDF),
        name: "letter.pdf",
      }),
    );
    ok(await service.deleteItemMessage(as_(w, w.manager), w.site, taken.id));
    expect(await events(w.org)).toEqual(["placing", "attached", "removed"]);
    const [removed] = await s.owner.rows<{ mtime: string | null }>(sql`
      SELECT copy_mtime_ns::text AS mtime FROM public.item_message_file_events
      WHERE organization_id = ${w.org}::uuid AND kind = 'removed'`);
    expect(removed?.mtime).not.toBeNull();
  });
  it("logs the removal of a message's file when its record is deleted (S-485)", async () => {
    await ready();
    const w = await world();
    ok(
      await service.receiveItemMessageWithFile(host(w), w.site, w.letter, message(), nonce(), {
        received: await received(w.org, PDF),
        name: "letter.pdf",
      }),
    );
    const at = { ...as_(w, w.root), siteId: w.site };
    ok(await service.withdraw(at, w.letter, { expectedVersion: 2 }));
    const [row] = await s.owner.rows<{ version: number }>(sql`
      SELECT version FROM public.records WHERE organization_id = ${w.org}::uuid
        AND id = ${w.letter}::uuid`);
    ok(
      await service.deleteRecord(as_(w, w.root), w.letter, {
        expectedVersion: row?.version ?? 0,
      }),
    );
    expect(await events(w.org)).toEqual(["placing", "attached", "removed"]);
    const [removed] = await s.owner.rows<{ mtime: string | null }>(sql`
      SELECT copy_mtime_ns::text AS mtime FROM public.item_message_file_events
      WHERE organization_id = ${w.org}::uuid AND kind = 'removed'`);
    expect(removed?.mtime).not.toBeNull();
  });
});
