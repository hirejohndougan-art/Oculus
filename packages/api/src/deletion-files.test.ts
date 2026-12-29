// Deleting an item asks about its files, and restoring it brings them back
// (S-929, D-930), against a fresh migrated database with the plain writer
// role and a throwaway files folder (never OCULUS_FILES_DIR): the question;
// delete the files too, all or nothing; keep them; a scan or file changed
// between the question and the answer; restore with everything still tied;
// the purge while the deletion can be undone and after; the refusals that
// hold; the logs; and the connector's delete_record. Everything is invented.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor, type RecordId } from "@oculus/core";
import {
  deleteRecord as deleteStoredRecord,
  grantWriterRole,
  openDatabase,
  purgeCandidates,
  sql,
  type Database,
  type Queryable,
} from "@oculus/db";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import { eraseVolunteerEmail, markFinalDeletions } from "@oculus/db/on-demand";
import type { FastifyInstance } from "fastify";
import { readNagpraMark, writeNagpraMark } from "../../db/src/nagpra.js";
import { storeDirectVersion, testServerUrl } from "../../db/src/test-database.fixtures.js";
import { makePng } from "../../service/src/images.fixtures.js";
import { actorOf, grant } from "../../service/src/people.fixtures.js";
import { ASSISTANT_TOOLS } from "./assistant-tools.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import {
  INC,
  field,
  fullSession,
  makeAs,
  makeWorld,
  ok,
  type World,
} from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

const DAY = 86_400_000;
let w: World;
let dir: string;
let store: FileStore;
/** As the plain writer role, as a real server runs. */
let writer: Database;
let service: RecordService;
/** As the database's owner: the purge needs the cluster's identity. */
let owner: RecordService;
let app: FastifyInstance;
let token = "";
const role = `oculus_s929_writer_${randomBytes(4).toString("hex")}`;

async function withRole(q: Queryable, statement: string): Promise<void> {
  await q.rows(sql`SELECT set_config('oculus_test.role', ${role}, true),
                          set_config('oculus_test.statement', ${statement}, true)`);
  await q.execute(sql`DO $$ BEGIN
    EXECUTE format(current_setting('oculus_test.statement'), current_setting('oculus_test.role'));
  END $$`);
}

beforeAll(async () => {
  w = await makeWorld();
  const server = openDatabase(testServerUrl(), { max: 1 });
  await server.transaction((q) => withRole(q, "CREATE ROLE %I LOGIN"));
  await server.close();
  await w.db.transaction((q) => grantWriterRole(q, role));
  const url = new URL(w.testDb.url);
  url.username = role;
  writer = openDatabase(url.toString(), { max: 6 });
  dir = mkdtempSync(join(tmpdir(), "oculus-deletion-files-"));
  store = await openFileStore({ dir });
  owner = createService(w.db, { files: store });
  expect(await owner.bindFileStore()).toEqual({ ok: true });
  service = createService(writer, { files: store });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service, files: store, log: () => undefined }),
  });
  token = (await fullSession(w.db, w.manager, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await writer.close();
  await w.db.transaction((q) => withRole(q, "DROP OWNED BY %I"));
  await w.db.close();
  await w.testDb.drop();
  const server = openDatabase(testServerUrl(), { max: 1 });
  await server.transaction((q) => withRole(q, "DROP ROLE IF EXISTS %I"));
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const bytes = () => Buffer.concat([Buffer.from("invented deletion bytes "), randomBytes(600)]);
const ctx = (who = w.root, siteId = w.a1) => ({
  organizationId: w.a,
  actor: actorOf(who),
  siteId,
});
const codes = (r: { ok: boolean; issues?: readonly { code: string }[] }) =>
  r.ok ? [] : (r.issues ?? []).map((i) => i.code);
const words = (r: { ok: boolean; issues?: readonly { message: string }[] }) =>
  r.ok ? "" : (r.issues ?? []).map((i) => i.message).join(" ");

const objectOf = (title: string, extra: Record<string, unknown> = {}) =>
  makeAs(w, w.a, w.a1, {
    kind: "object",
    title,
    templateKey: "t-object",
    fields: { rights: { uri: INC }, note: "Tin." },
    ...extra,
  }) as Promise<RecordId>;
const scanOf = (item: RecordId, title: string, siteId = w.a1) =>
  makeAs(w, w.a, siteId, {
    kind: "digital_asset",
    mediaType: "image/tiff",
    title,
    templateKey: "t-asset",
    represents: item,
    fields: { rights: { uri: INC } },
  }) as Promise<RecordId>;

async function attach(asset: RecordId, body: Buffer, name: string, who = ctx()): Promise<string> {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const at = await version(asset);
  return ok(await service.attachFile(who, asset, received.file, { name, expectedVersion: at })).file
    .id;
}

async function version(id: string): Promise<number> {
  const [row] = await w.db.rows<{ version: number }>(
    sql`SELECT version FROM public.records WHERE id = ${id}::uuid`,
  );
  return row?.version ?? 0;
}
const lives = async (...ids: string[]) =>
  (
    await w.db.rows<{ id: string }>(
      sql`SELECT id::text AS id FROM public.records WHERE id = ANY (${ids}::uuid[])`,
    )
  ).length;
const namesOn = async (id: RecordId) =>
  ok(await service.listFiles(ctx(), id))
    .map((f) => f.name)
    .sort();

/** Asks, then answers: what the person sees and does. */
async function answer(
  item: RecordId,
  files: "delete" | "keep",
  who = ctx(),
  extra: Record<string, unknown> = {},
) {
  const asked = ok(await service.askBeforeDeleting(who, item));
  return service.deleteRecord(who, item, {
    expectedVersion: asked.version,
    files,
    seen: asked.seen,
    ...extra,
  });
}

/** An item with two scans, three files, the last content shared with another record's scan. */
async function lantern(title: string) {
  const item = await objectOf(title);
  const front = await scanOf(item, `${title}, front`);
  const back = await scanOf(item, `${title}, back`);
  const body = { front: bytes(), detail: bytes(), back: bytes() };
  await attach(front, body.front, "invented front.tif");
  await attach(front, body.detail, "invented detail.tif");
  await attach(back, body.back, "invented back.tif");
  return { item, front, back, body };
}

/** Counts of everything a refused deletion or restore must leave alone. */
async function everything(): Promise<string> {
  const [row] = await w.db.rows(sql`SELECT
    (SELECT count(*)::int FROM public.records) AS records,
    (SELECT count(*)::int FROM public.record_versions) AS versions,
    (SELECT count(*)::int FROM public.stored_files) AS files,
    (SELECT count(*)::int FROM public.stored_file_events) AS events,
    (SELECT count(*)::int FROM public.removed_files) AS removed,
    (SELECT count(*)::int FROM public.deletion_sets) AS sets,
    (SELECT count(*)::int FROM public.deletion_files) AS taken,
    (SELECT count(*)::int FROM public.deletion_file_parts) AS parts,
    (SELECT count(*)::int FROM public.deletion_record_parts) AS record_parts,
    (SELECT count(*)::int FROM public.transcription_openings) AS openings,
    (SELECT count(*)::int FROM public.transcriptions) AS transcriptions,
    (SELECT count(*)::int FROM public.transcription_pages) AS pages,
    (SELECT count(*)::int FROM public.record_identifiers) AS numbers`);
  return JSON.stringify(row);
}

/** Runs owner SQL on an append-only table with one guard off. */
async function unguarded(
  table: "record_versions" | "stored_file_events",
  statement: ReturnType<typeof sql>,
): Promise<void> {
  await w.db.transaction(async (q) => {
    if (table === "record_versions") {
      await q.execute(
        sql`ALTER TABLE public.record_versions DISABLE TRIGGER zzzz_record_versions_append_only`,
      );
      await q.execute(statement);
      await q.execute(
        sql`ALTER TABLE public.record_versions ENABLE ALWAYS TRIGGER zzzz_record_versions_append_only`,
      );
      return;
    }
    await q.execute(
      sql`ALTER TABLE public.stored_file_events DISABLE TRIGGER stored_file_events_append_only`,
    );
    await q.execute(statement);
    await q.execute(
      sql`ALTER TABLE public.stored_file_events ENABLE ALWAYS TRIGGER stored_file_events_append_only`,
    );
  });
}

/** Makes these contents' removals `days` old for the purge, by both clocks. */
async function ageRemovals(days: number, ...bodies: Buffer[]): Promise<void> {
  const past = new Date(Math.floor((Date.now() - (days + 1) * DAY) / 1000) * 1000);
  for (const body of bodies) {
    const path = store.pathFor(w.a, sha(body));
    utimesSync(path, past, past);
    const ns = statSync(path, { bigint: true }).mtimeNs.toString();
    await unguarded(
      "stored_file_events",
      sql`UPDATE public.stored_file_events
          SET occurred_at = occurred_at - make_interval(days => ${days}),
              copy_mtime_ns = CASE WHEN kind = 'removed' THEN ${ns}::bigint END
          WHERE sha256 = ${sha(body)}`,
    );
  }
}
const ageDeletions = (days: number, ...ids: string[]) =>
  unguarded(
    "record_versions",
    sql`UPDATE public.record_versions
        SET recorded_at = date_trunc('milliseconds', recorded_at - make_interval(days => ${days}))
        WHERE record_id = ANY (${ids}::uuid[]) AND action = 'delete'`,
  );

describe("the question (S-929a)", () => {
  it("says how many scans and files, and which; an item with none is deleted as before", async () => {
    const { item, front, back } = await lantern("Invented asked lantern");
    const asked = ok(await service.askBeforeDeleting(ctx(), item));
    expect(asked).toMatchObject({ scanCount: 2, fileCount: 3, hiddenScans: 0, canKeep: true });
    expect(asked.scans.map((s) => s.id).sort()).toEqual([front, back].sort());
    expect(asked.scans.flatMap((s) => s.files.map((f) => f.name)).sort()).toEqual([
      "invented back.tif",
      "invented detail.tif",
      "invented front.tif",
    ]);
    // Without an answer it is refused as it always was, and nothing changes.
    const before = await everything();
    expect(codes(await service.deleteRecord(ctx(), item, { expectedVersion: 1 }))).toEqual([
      "represented",
    ]);
    expect(await everything()).toBe(before);
    const plain = await objectOf("Invented plain spoon");
    expect(ok(await service.askBeforeDeleting(ctx(), plain))).toMatchObject({
      scanCount: 0,
      fileCount: 0,
    });
    ok(await service.deleteRecord(ctx(), plain, { expectedVersion: 1 }));
  });

  it("is only for someone who may delete it, and never crosses organizations", async () => {
    const { item } = await lantern("Invented guarded lantern");
    expect(codes(await service.askBeforeDeleting(ctx(w.reader), item))).toEqual(["not_permitted"]);
    expect(codes(await service.askBeforeDeleting(ctx(w.other, w.a2), item))).toEqual([
      "unknown_record",
    ]);
    const outside = { organizationId: w.b, actor: actorOf(w.root), siteId: w.b1 };
    expect(codes(await service.askBeforeDeleting(outside, item))).toEqual(["unknown_record"]);
    const seen = ok(await service.askBeforeDeleting(ctx(), item)).seen;
    const before = await everything();
    for (const files of ["delete", "keep"] as const) {
      expect(
        codes(await service.deleteRecord(outside, item, { expectedVersion: 1, files, seen })),
      ).toEqual(["unknown_record"]);
      expect(
        codes(await service.deleteRecord(ctx(w.reader), item, { expectedVersion: 1, files, seen })),
      ).toEqual(["not_permitted"]);
    }
    expect(await everything()).toBe(before);
  });

  it("refuses an answer it can't read", async () => {
    const { item } = await lantern("Invented misread lantern");
    const bad = async (options: Record<string, unknown>) =>
      codes(await service.deleteRecord(ctx(), item, { expectedVersion: 1, ...options }));
    expect(await bad({ files: "both", seen: "x" })).toEqual(["invalid_option"]);
    expect(await bad({ files: "delete" })).toEqual(["invalid_option"]);
    expect(await bad({ seen: "x" })).toEqual(["invalid_option"]);
    expect(await bad({ files: "delete", seen: "x" })).toEqual(["files_changed"]);
    expect(await lives(item)).toBe(1);
  });
});

describe("delete the files too", () => {
  it("takes the scans and files, and a restore brings all of it back, still tied, as drafts", async () => {
    const { item, front, back, body } = await lantern("Invented returning lantern");
    const done = ok(await answer(item, "delete", ctx(), { reason: "Invented duplicate" }));
    expect(done.deletedScans?.map((s) => s.recordId).sort()).toEqual([front, back].sort());
    expect(done.deletedFiles).toBe(3);
    expect(await lives(item, front, back)).toBe(0);
    // The bytes stay on disk, and every one is kept from the purge.
    for (const b of Object.values(body)) expect(existsSync(store.pathFor(w.a, sha(b)))).toBe(true);

    // The Deleted list: the item once, saying what comes back with it.
    const listed = ok(await service.listDeletedRecords(ctx())).records;
    expect(listed.find((r) => r.recordId === item)).toMatchObject({ scans: 2, files: 3 });
    expect(listed.some((r) => r.recordId === front || r.recordId === back)).toBe(false);
    // A scan alone waits for its item.
    expect(codes(await service.restoreDeletedRecord(ctx(), front))).toEqual(["represented_gone"]);

    // Trying it says what it would do and does nothing.
    const before = await everything();
    const times = Object.values(body).map((b) => statSync(store.pathFor(w.a, sha(b))).mtimeMs);
    expect(ok(await service.restoreDeletedRecord(ctx(), item, { check: true }))).toMatchObject({
      checked: true,
      scans: 2,
      files: 3,
      missingFiles: [],
    });
    expect(await everything()).toBe(before);
    expect(Object.values(body).map((b) => statSync(store.pathFor(w.a, sha(b))).mtimeMs)).toEqual(
      times,
    );

    const back2 = ok(await service.restoreDeletedRecord(ctx(), item));
    expect(back2).toMatchObject({ scans: 2, files: 3, missingFiles: [], droppedLinks: [] });
    const { scans } = ok(await service.listScansOf(ctx(), item));
    expect(scans.map((s) => s.id).sort()).toEqual([front, back].sort());
    expect(await namesOn(front)).toEqual(["invented detail.tif", "invented front.tif"]);
    expect(await namesOn(back)).toEqual(["invented back.tif"]);
    const states = await w.db.rows<{ state: string }>(sql`
      SELECT workflow_state AS state FROM public.records
      WHERE id = ANY (${[item, front, back]}::uuid[])`);
    expect(states.map((s) => s.state)).toEqual(["draft", "draft", "draft"]);
    expect(
      ok(await service.listDeletedRecords(ctx())).records.some((r) => r.recordId === item),
    ).toBe(false);

    // History and the file log name everything that went and came back.
    const actions = await w.db.rows<{ record_id: string; action: string; actor: string }>(sql`
      SELECT record_id::text AS record_id, action, actor FROM public.record_versions
      WHERE record_id = ANY (${[item, front, back]}::uuid[]) AND action IN ('delete', 'restore')
      ORDER BY action, record_id`);
    expect(actions).toHaveLength(6);
    expect(new Set(actions.map((a) => a.actor))).toEqual(new Set([actorOf(w.root)]));
    const log = await w.db.rows<{ kind: string; n: number }>(sql`
      SELECT kind, count(*)::int AS n FROM public.stored_file_events
      WHERE record_id = ANY (${[front, back]}::uuid[]) AND kind IN ('removed', 'attached')
      GROUP BY kind ORDER BY kind`);
    expect(log).toEqual([
      { kind: "attached", n: 6 },
      { kind: "removed", n: 3 },
    ]);
    const trail = ok(await service.auditTrail(ctx(), { record: front }));
    expect(JSON.stringify(trail)).toMatch(/delete/);

    // And round again: a second deletion and restore bring it all back too.
    ok(await answer(item, "delete"));
    expect(ok(await service.restoreDeletedRecord(ctx(), item))).toMatchObject({
      scans: 2,
      files: 3,
    });
    expect(await namesOn(front)).toEqual(["invented detail.tif", "invented front.tif"]);
  });

  it("is all or nothing: one published scan stops everything, and is named", async () => {
    const { item, back } = await lantern("Invented published lantern");
    await publish(back);
    const before = await everything();
    for (const files of ["delete", "keep"] as const) {
      const refused = await answer(item, files);
      expect(codes(refused)).toEqual(["published"]);
      expect(words(refused)).toContain("Invented published lantern, back");
      expect(refused.ok ? [] : refused.issues[0]?.path).toEqual(["scans", back]);
    }
    expect(await everything()).toBe(before);
  });

  it("a published item is refused first, whatever the answer", async () => {
    const { item } = await lantern("Invented public lantern");
    await publish(item);
    const before = await everything();
    expect(codes(await answer(item, "delete"))).toContain("published");
    expect(codes(await answer(item, "keep"))).toContain("published");
    expect(await everything()).toBe(before);
  });

  it("someone who may delete the item but not a scan, or not its files, changes nothing", async () => {
    const item = await objectOf("Invented shared lantern");
    const near = await scanOf(item, "Invented near scan");
    await attach(near, bytes(), "invented near.tif");
    const far = await scanOf(item, "Invented far scan", w.a2);
    await attach(far, bytes(), "invented far.tif");
    // One on a site the manager can't see: counted, never named.
    const asked = ok(await service.askBeforeDeleting(ctx(w.manager), item));
    expect(asked).toMatchObject({ scanCount: 2, fileCount: 2, hiddenScans: 1 });
    expect(JSON.stringify(asked)).not.toMatch(/far/);
    for (const files of ["delete", "keep"] as const) {
      const refused = await answer(item, files, ctx(w.manager));
      expect(codes(refused)).toEqual(["scan_not_permitted"]);
      expect(words(refused)).not.toMatch(/far/i);
    }
    // One they can see and not delete is named.
    const reads = await w.member(w.a, "TwoSites");
    await grant(w.service, w.root, w.a, { userId: reads, role: "site_manager", siteId: w.a1 });
    await grant(w.service, w.root, w.a, { userId: reads, role: "read_only", siteId: w.a2 });
    for (const files of ["delete", "keep"] as const) {
      const refused = await answer(item, files, ctx(reads));
      expect(refused.ok).toBe(false);
      expect(words(refused)).toMatch(/Invented far scan/);
    }
    // May delete records, but not edit them, so may not remove others' files.
    ok(
      await w.service.saveCustomRole(
        ctx(),
        {
          key: "invented_weeder",
          label: "Invented weeder",
          description: "Deletes, never edits.",
          permissions: ["records.view", "records.delete"],
        },
        { expectedVersion: 0 },
      ),
    );
    const weeder = await w.member(w.a, "Weeder");
    await grant(w.service, w.root, w.a, { userId: weeder, role: "invented_weeder", siteId: w.a1 });
    const other = await lantern("Invented weeded lantern");
    const refused = await answer(other.item, "delete", ctx(weeder));
    expect(new Set(codes(refused))).toEqual(new Set(["scan_not_permitted"]));
    expect(words(refused)).toMatch(/remove its files/);
    expect(await lives(item, near, far, other.item, other.front, other.back)).toBe(6);
  });

  it("notices a scan or file added, changed or removed since the question", async () => {
    const changes: [string, (l: Awaited<ReturnType<typeof lantern>>) => Promise<unknown>][] = [
      ["scan added", (l) => scanOf(l.item, "Invented late scan")],
      ["file added", (l) => attach(l.back, bytes(), "invented late.tif")],
      [
        "scan saved",
        async (l) =>
          ok(
            await service.updateRecord(
              ctx(),
              l.front,
              {
                kind: "digital_asset",
                mediaType: "image/tiff",
                title: "Invented new title",
                templateKey: "t-asset",
                represents: l.item,
                fields: { rights: { uri: INC } },
              },
              { expectedVersion: 1 },
            ),
          ),
      ],
      [
        "file removed",
        async (l) => {
          const [file] = ok(await service.listFiles(ctx(), l.back));
          ok(await service.removeFile(ctx(), l.back, file?.id ?? "", { expectedVersion: 1 }));
        },
      ],
      [
        "scan sent for review",
        async (l) => ok(await service.submitForReview(ctx(), l.back, { expectedVersion: 1 })),
      ],
    ];
    for (const [what, change] of changes) {
      const l = await lantern(`Invented racing lantern, ${what}`);
      const asked = ok(await service.askBeforeDeleting(ctx(), l.item));
      await change(l);
      const before = await everything();
      for (const files of ["delete", "keep"] as const) {
        const refused = await service.deleteRecord(ctx(), l.item, {
          expectedVersion: asked.version,
          files,
          seen: asked.seen,
        });
        expect(codes(refused), what).toEqual(["files_changed"]);
      }
      expect(await everything(), what).toBe(before);
    }
  });

  it("two people at once: a file attached during the deletion is never lost", async () => {
    for (let round = 0; round < 4; round += 1) {
      const l = await lantern(`Invented contested lantern ${String(round)}`);
      const asked = ok(await service.askBeforeDeleting(ctx(), l.item));
      const late = bytes();
      const [deleted, added] = await Promise.allSettled([
        service.deleteRecord(ctx(), l.item, {
          expectedVersion: 1,
          files: "delete",
          seen: asked.seen,
        }),
        attach(l.back, late, "invented contested.tif"),
      ]);
      if (deleted.status !== "fulfilled") throw deleted.reason;
      // Exactly one of them won.
      expect(deleted.value.ok).toBe(added.status === "rejected");
      if (deleted.value.ok) {
        ok(await service.restoreDeletedRecord(ctx(), l.item));
        expect(await namesOn(l.back)).toEqual(["invented back.tif"]);
      } else {
        expect(codes(deleted.value)).toEqual(["files_changed"]);
        expect(await namesOn(l.back)).toEqual(["invented back.tif", "invented contested.tif"]);
      }
    }
  });

  it("never loses a file another record holds", async () => {
    const shared = bytes();
    const l = await lantern("Invented sharing lantern");
    await attach(l.back, shared, "invented shared.tif");
    const elsewhere = await objectOf("Invented keeper");
    const keeper = await scanOf(elsewhere, "Invented keeper's scan");
    await attach(keeper, shared, "invented same picture.tif");
    ok(await answer(l.item, "delete"));
    await ageRemovals(20, shared);
    // Even once the deletion is final and long past, the other's copy stays.
    await ageDeletions(40, l.item, l.front, l.back);
    const report = await owner.purgeFiles({ apply: true });
    expect(report.ok).toBe(true);
    expect(existsSync(store.pathFor(w.a, sha(shared)))).toBe(true);
    expect(await namesOn(keeper)).toEqual(["invented same picture.tif"]);
  });

  it("numbers go only when confirmed, on the item and its scans alike, and come back", async () => {
    const l = await lantern("Invented numbered lantern");
    ok(
      await service.saveIdentifiers(
        ctx(),
        l.back,
        { current: [{ type: "object_number", value: "S929.1", primary: true }], former: [] },
        { expectedVersion: 1 },
      ),
    );
    const before = await everything();
    expect(codes(await answer(l.item, "delete"))).toEqual(["holds_identifiers"]);
    expect(await everything()).toBe(before);
    ok(await answer(l.item, "delete", ctx(), { dropNumbers: true }));
    // Another record took the number since: the restore changes nothing.
    const thief = await objectOf("Invented number taker");
    const [type] = await w.db.rows<{ u: string }>(sql`
      SELECT definition ->> 'uniqueness' AS u FROM public.identifier_types
      WHERE organization_id = ${w.a}::uuid AND key = 'object_number'`);
    expect(type).toBeDefined();
    ok(
      await service.saveIdentifiers(
        ctx(),
        thief,
        { current: [{ type: "object_number", value: "S929.1", primary: true }], former: [] },
        { expectedVersion: 1 },
      ),
    );
    const held = await everything();
    const refused = await service.restoreDeletedRecord(ctx(), l.item);
    expect(codes(refused)).toEqual(["number_taken"]);
    expect(words(refused)).toMatch(/Invented numbered lantern, back/);
    expect(await everything()).toBe(held);
    expect(await lives(l.item, l.front, l.back)).toBe(0);
    ok(await service.deleteRecord(ctx(), thief, { expectedVersion: 2, dropNumbers: true }));
    ok(await service.restoreDeletedRecord(ctx(), l.item));
    const [number] = await w.db.rows<{ value: string }>(sql`
      SELECT value FROM public.record_identifiers WHERE record_id = ${l.back}::uuid`);
    expect(number?.value).toBe("S929.1");
  });

  it("the other refusals hold: exhibitions, loans, accessions, something needing a scan, a volunteer's page, a NAGPRA mark", async () => {
    // One stands for loans, accessions and the rest: record-delete.ts asks
    // all of them of every record, scans too.
    const l = await lantern("Invented needed lantern");
    ok(
      await service.saveExhibition(
        ctx(),
        null,
        {
          number: "EX-929",
          title: "Invented show",
          type: "temporary",
          status: "planned",
          opensOn: "2027-03-01",
          closesOn: "2027-06-30",
          curatorIds: [],
          objects: [{ recordId: l.item }],
        },
        { expectedVersion: 0 },
      ),
    );
    const before = await everything();
    expect(codes(await answer(l.item, "delete"))).toEqual(["in_exhibition"]);
    expect(codes(await answer(l.item, "keep"))).toEqual(["in_exhibition"]);
    expect(await everything()).toBe(before);

    // On a loan, and in an accession: refused with either answer.
    const person = await makeAs(w, w.a, w.a1, {
      kind: "agent",
      agentType: "person",
      title: "Invented Lender",
      templateKey: await agentTemplate(),
      fields: { rights: { uri: INC } },
    });
    const lent = await lantern("Invented lent lantern");
    ok(
      await service.saveLoan(
        ctx(),
        null,
        {
          direction: "in",
          number: "LI-929",
          agentId: person,
          beginOn: "2026-01-01",
          endOn: "2026-06-01",
          status: "agreed",
          statusOn: "2025-12-31",
          items: [{ recordId: lent.item }],
        },
        { expectedVersion: 0 },
      ),
    );
    const given = await lantern("Invented given lantern");
    ok(
      await service.createAccession(ctx(), {
        number: { type: "object_number", value: "ACC-929" },
        sourceAgent: { recordId: person, label: "Invented Lender" },
        receivedOn: "2026-02-01",
        materials: "Invented lanterns.",
        method: "gift",
        deedStatus: "missing",
        records: [{ recordId: given.item, label: "Invented given lantern" }],
      }),
    );
    const kept = await everything();
    for (const files of ["delete", "keep"] as const) {
      expect(codes(await answer(lent.item, files))).toEqual(["on_loan"]);
      expect(codes(await answer(given.item, files))).toEqual(["in_accession"]);
    }
    expect(await everything()).toBe(kept);

    // Something still needs a scan: a scan of it.
    const n = await lantern("Invented copied lantern");
    await scanOf(n.back, "Invented copy of the scan");
    const needed = await answer(n.item, "delete");
    expect(codes(needed)).toEqual(["represented"]);
    expect(words(needed)).toMatch(/Invented copied lantern, back/);
    expect(await lives(n.item, n.front, n.back)).toBe(3);

    const m = await lantern("Invented marked lantern");
    await w.db.execute(sql`
      INSERT INTO public.record_nagpra_marks (organization_id, record_id, category, set_by)
      VALUES (${w.a}::uuid, ${m.item}::uuid, 'undetermined', ${w.root}::uuid)`);
    expect(codes(await answer(m.item, "keep"))).toEqual(["has_nagpra_mark"]);
    expect(codes(await answer(m.item, "delete"))).toEqual(["has_nagpra_mark"]);
    // Someone who may not see marks isn't told of one.
    const manager = await answer(m.item, "delete", ctx(w.manager));
    expect(codes(manager)).toEqual(["in_use"]);
    expect(words(manager)).not.toMatch(/NAGPRA/);

    const v = await lantern("Invented transcribed lantern");
    const [file] = ok(await service.listFiles(ctx(), v.back));
    await w.db.execute(sql`
      INSERT INTO public.transcriptions (organization_id, id, site_id, record_id, file_id, page,
                                         text, volunteer_name, volunteer_email, credit)
      VALUES (${w.a}::uuid, gen_random_uuid(), ${w.a1}::uuid, ${v.back}::uuid,
              ${file?.id ?? ""}::uuid, 1, 'Invented words', 'Invented Volunteer',
              'volunteer@example.org', false)`);
    expect(codes(await answer(v.item, "delete"))).toEqual(["waiting_transcriptions"]);
    expect(await lives(l.item, m.item, v.item, v.back)).toBe(4);
  });

  it("a scan deleted by itself takes its own files, and brings them back", async () => {
    const l = await lantern("Invented lone lantern");
    expect(ok(await service.askBeforeDeleting(ctx(), l.front))).toMatchObject({
      scanCount: 0,
      fileCount: 2,
      canKeep: false,
    });
    expect(codes(await answer(l.front, "keep"))).toEqual(["cannot_keep_files"]);
    ok(await answer(l.front, "delete"));
    expect(
      ok(await service.listDeletedRecords(ctx())).records.find((r) => r.recordId === l.front),
    ).toMatchObject({ scans: 0, files: 2 });
    // Then the item with its other scan; each comes back with what it took.
    ok(await answer(l.item, "delete"));
    expect(ok(await service.restoreDeletedRecord(ctx(), l.item))).toMatchObject({
      scans: 1,
      files: 1,
    });
    expect(await lives(l.front)).toBe(0);
    expect(ok(await service.restoreDeletedRecord(ctx(), l.front))).toMatchObject({ files: 2 });
    expect(ok(await service.listScansOf(ctx(), l.item)).scans).toHaveLength(2);
  });

  it("brings back page texts, captions, adjustments and tagged people with a file", async () => {
    const item = await objectOf("Invented annotated lantern");
    const scan = await scanOf(item, "Invented annotated scan");
    const id = await attach(scan, makePng(8, 8), "invented picture.png");
    const person = (await makeAs(w, w.a, w.a1, {
      kind: "agent",
      agentType: "person",
      title: "Invented Tagged Person",
      templateKey: await agentTemplate(),
      fields: { rights: { uri: INC } },
    })) as RecordId;
    await w.db.transaction(async (q) => {
      const org = sql`${w.a}::uuid`;
      const file = sql`${id}::uuid`;
      await q.execute(sql`
        INSERT INTO public.file_texts (organization_id, file_id, page, text, source, languages, saved_by)
        VALUES (${org}, ${file}, 1, 'Invented corrected words', 'person', 'eng', ${actorOf(w.root)})`);
      await q.execute(sql`
        INSERT INTO public.file_text_words (organization_id, file_id, page, width, height, words)
        VALUES (${org}, ${file}, 1, 8, 8, 'Invented 0 0 1 1')`);
      await q.execute(sql`
        INSERT INTO public.recording_tracks (organization_id, id, file_id, kind, language, label, vtt, cue_count, saved_by)
        VALUES (${org}, gen_random_uuid(), ${file}, 'captions', 'en', 'English',
                ${"WEBVTT\n\n00:00.000 --> 00:01.000\nInvented"}, 1, ${w.root}::uuid)`);
      await q.execute(sql`
        INSERT INTO public.image_adjustments (organization_id, file_id, record_id, recipe, adjusted_by)
        VALUES (${org}, ${file}, ${scan}::uuid, '{"brightness": 10}'::jsonb, ${w.root}::uuid)`);
      await q.execute(sql`
        INSERT INTO public.old_maps (organization_id, file_id, georeference, shown, version, saved_by)
        VALUES (${org}, ${file}, '{"width": 8}'::jsonb, true, 4, ${w.root}::uuid)`);
      for (const [who, name] of [
        [person, null],
        [null, "Invented Named Person"],
      ] as const) {
        await q.execute(sql`
          INSERT INTO public.photo_tags (organization_id, id, file_id, x, y, w, h, person_id, name, staff_only, version, updated_by)
          VALUES (${org}, gen_random_uuid(), ${file}, 0.1, 0.1, 0.2, 0.2, ${who}::uuid, ${name}, false, 3, ${w.root}::uuid)`);
      }
    });
    ok(await answer(item, "delete"));
    // The tagged person was deleted meanwhile: still tagged, by name.
    ok(await service.deleteRecord(ctx(), person, { expectedVersion: 1 }));
    ok(await service.restoreDeletedRecord(ctx(), item));
    const [file] = ok(await service.listFiles(ctx(), scan));
    const on = file?.id ?? "";
    expect(on).not.toBe(id);
    const [kept] = await w.db.rows(sql`SELECT
      (SELECT text || '/' || source FROM public.file_texts WHERE file_id = ${on}::uuid) AS text,
      (SELECT words FROM public.file_text_words WHERE file_id = ${on}::uuid) AS words,
      (SELECT label FROM public.recording_tracks WHERE file_id = ${on}::uuid) AS track,
      (SELECT recipe ->> 'brightness' FROM public.image_adjustments WHERE file_id = ${on}::uuid) AS recipe,
      (SELECT string_agg(name, ', ' ORDER BY name) FROM public.photo_tags WHERE file_id = ${on}::uuid) AS tags,
      (SELECT georeference::text || '/' || shown || '/' || version FROM public.old_maps WHERE file_id = ${on}::uuid) AS old_map,
      (SELECT count(*)::int FROM public.file_text_wanted WHERE file_id = ${on}::uuid) AS wanted,
      (SELECT count(*)::int FROM public.deletion_file_parts WHERE file_id = ${id}::uuid) AS left_over`);
    expect(kept).toEqual({
      text: "Invented corrected words/person",
      words: "Invented 0 0 1 1",
      track: "English",
      recipe: "10",
      tags: "Invented Named Person, Invented Tagged Person",
      old_map: '{"width": 8}/true/4',
      wanted: 0,
      left_over: 0,
    });
  });
});

describe("what was made of a file's pages (S-1704, S-1707)", () => {
  it("leaves out word boxes that no longer held for the text, and brings the others back", async () => {
    const item = await objectOf("Invented corrected lantern");
    const scan = await scanOf(item, "Invented corrected scan");
    const id = await attach(scan, makePng(8, 8), "invented page.png");
    const org = sql`${w.a}::uuid`;
    const file = sql`${id}::uuid`;
    for (const page of [1, 2]) {
      await w.db.execute(sql`
        INSERT INTO public.file_texts (organization_id, file_id, page, text, source, languages, engine, saved_by)
        VALUES (${org}, ${file}, ${page}, 'Invemted words', 'machine', 'eng', 'invented', 'system:ocr')`);
      await w.db.execute(sql`
        INSERT INTO public.file_text_words (organization_id, file_id, page, width, height, words)
        VALUES (${org}, ${file}, ${page}, 8, 8, '0 0 1 1 Invemted')`);
    }
    // A person puts page 1 right: its boxes don't hold for it any more.
    await w.db.execute(sql`
      UPDATE public.file_texts SET text = 'Invented words', source = 'person', engine = NULL,
        saved_by = ${actorOf(w.root)}
      WHERE file_id = ${file} AND page = 1`);
    const holding = (on: string) =>
      w.db.rows<{ page: number }>(sql`
        SELECT d.page FROM public.file_text_words d
        JOIN public.file_texts t USING (organization_id, file_id, page)
        WHERE d.file_id = ${on}::uuid AND d.text_md5 = md5(t.text) ORDER BY d.page`);
    expect(await holding(id)).toEqual([{ page: 2 }]);
    ok(await answer(item, "delete"));
    ok(await service.restoreDeletedRecord(ctx(), item));
    const on = ok(await service.listFiles(ctx(), scan))[0]?.id ?? "";
    expect(await holding(on)).toEqual([{ page: 2 }]);
  });

  it("keeps a picture whose handwriting someone is still checking, until it is judged", async () => {
    const item = await objectOf("Invented handwritten letter");
    const scan = await scanOf(item, "Invented handwritten scan");
    const id = await attach(scan, makePng(8, 8), "invented letter.png");
    await w.db.execute(sql`
      INSERT INTO public.handwriting_pages (organization_id, id, site_id, record_id, file_id,
        languages, state, added_by, engine, width, height, lines, read_at, corrected)
      VALUES (${w.a}::uuid, gen_random_uuid(), ${w.a1}::uuid, ${scan}::uuid, ${id}::uuid, 'eng',
        'draft', ${w.root}::uuid, 'invented', 8, 8, '[{"text": "Deer Ada"}]'::jsonb,
        clock_timestamp(), '[{"text": "Dear Ada"}]'::jsonb)`);
    expect(codes(await answer(item, "delete"))).toEqual(["waiting_handwriting"]);
    expect(codes(await answer(scan, "delete"))).toEqual(["waiting_handwriting"]);
    expect(
      codes(await service.removeFile(ctx(), scan, id, { expectedVersion: await version(scan) })),
    ).toEqual(["waiting_handwriting"]);
    expect(await lives(item, scan)).toBe(2);
    await w.db.execute(sql`
      UPDATE public.handwriting_pages SET state = 'rejected', corrected = NULL,
        reviewed_by = ${w.root}::uuid, reviewed_at = clock_timestamp()
      WHERE file_id = ${id}::uuid`);
    ok(await answer(item, "delete"));
  });
});

describe("adjusting a picture as the plain writer role (S-942)", () => {
  it("is saved: the check takes no lock the role may not", async () => {
    const item = await objectOf("Invented adjusted lantern");
    const scan = await scanOf(item, "Invented adjusted scan");
    const id = await attach(scan, makePng(8, 8), "invented adjusted.png");
    await writer.execute(sql`
      INSERT INTO public.image_adjustments (organization_id, file_id, record_id, recipe, adjusted_by)
      VALUES (${w.a}::uuid, ${id}::uuid, ${scan}::uuid, '{"brightness": 5}'::jsonb, ${w.root}::uuid)`);
    ok(await answer(item, "delete"));
    ok(await service.restoreDeletedRecord(ctx(), item));
    expect(await namesOn(scan)).toEqual(["invented adjusted.png"]);
  });
});

describe("a deleted record's NAGPRA mark (S-942)", () => {
  it("comes back with the record when it is restored, as the plain writer role", async () => {
    const item = await objectOf("Invented marked basket");
    expect(
      await writeNagpraMark(
        w.db,
        w.a,
        item,
        { category: "undetermined", note: "Invented note.", handling: "Invented handling." },
        w.root,
      ),
    ).toBe(true);
    // As it was deleted before S-953, when a deletion with no files didn't ask.
    ok(
      await writer.transaction((q) =>
        deleteStoredRecord(q, w.a, item, { expectedVersion: 1, actor: actorOf(w.root) }),
      ),
    );
    expect(await lives(item)).toBe(0);
    expect(await readNagpraMark(w.db, w.a, item)).toBeUndefined();
    ok(await service.restoreDeletedRecord(ctx(), item));
    expect(await readNagpraMark(w.db, w.a, item)).toMatchObject({
      category: "undetermined",
      note: "Invented note.",
      handling: "Invented handling.",
    });
    // Its log says it was put back.
    const history = await w.db.rows<{ category: string | null }>(sql`
      SELECT category FROM public.record_nagpra_events
      WHERE record_id = ${item}::uuid ORDER BY occurred_at`);
    expect(history.map((h) => h.category)).toEqual(["undetermined", "undetermined"]);
  });

  it("stays off when it was taken off before the deletion", async () => {
    const item = await objectOf("Invented unmarked basket");
    const mark = { category: "undetermined", note: "", handling: "" };
    await writeNagpraMark(w.db, w.a, item, mark, w.root);
    await writeNagpraMark(w.db, w.a, item, null, w.root);
    ok(await service.deleteRecord(ctx(), item, { expectedVersion: await version(item) }));
    ok(await service.restoreDeletedRecord(ctx(), item));
    expect(await readNagpraMark(w.db, w.a, item)).toBeUndefined();
  });
});

describe("a plain delete of a marked record (S-953)", () => {
  it("is refused until the mark is off, and says why only to someone who may see marks", async () => {
    const item = await objectOf("Invented marked bowl");
    const mark = { category: "undetermined", note: "", handling: "" };
    await writeNagpraMark(w.db, w.a, item, mark, w.root);
    const before = await everything();
    const remove = async (who = ctx()) =>
      service.deleteRecord(who, item, { expectedVersion: await version(item) });
    expect(codes(await remove())).toEqual(["has_nagpra_mark"]);
    const manager = await remove(ctx(w.manager));
    expect(codes(manager)).toEqual(["in_use"]);
    expect(words(manager)).not.toMatch(/NAGPRA/);
    expect(await everything()).toBe(before);
    expect(await readNagpraMark(w.db, w.a, item)).toMatchObject({ category: "undetermined" });
    // Someone who saw an older version is told that first.
    expect(codes(await service.deleteRecord(ctx(), item, { expectedVersion: 9 }))).toEqual([
      "version_conflict",
    ]);
    await writeNagpraMark(w.db, w.a, item, null, w.root);
    ok(await remove());
    expect(await lives(item)).toBe(0);
  });
});

describe("what volunteers typed up (S-953)", () => {
  /** A page sent for `record` on `file`, and where the page stands. */
  async function sent(
    record: string,
    file: string,
    page: number,
    state: "pending" | "approved" | "rejected",
    email = "volunteer@example.org",
  ): Promise<string> {
    const [row] = await w.db.rows<{ id: string }>(sql`
      INSERT INTO public.transcriptions (organization_id, id, site_id, record_id, file_id, page,
                                         text, volunteer_name, volunteer_email, credit, table_data)
      VALUES (${w.a}::uuid, gen_random_uuid(), ${w.a1}::uuid, ${record}::uuid, ${file}::uuid,
              ${page}, 'Invented words', 'Invented Volunteer', ${email}, true,
              ${page === 1 ? '{"columns": ["Name"], "rows": [["Invented"]]}' : null}::jsonb)
      RETURNING id::text AS id`);
    if (state !== "pending") {
      await w.db.execute(sql`
        UPDATE public.transcriptions SET state = ${state}, reviewed_by = ${w.root}::uuid,
          reviewed_at = clock_timestamp(), review_note = 'Invented note'
        WHERE id = ${row?.id ?? ""}::uuid`);
    }
    await w.db.execute(sql`
      INSERT INTO public.transcription_pages (organization_id, file_id, page, record_id, state)
      VALUES (${w.a}::uuid, ${file}::uuid, ${page}, ${record}::uuid,
              ${state === "approved" ? "done" : "needs_review"})`);
    return row?.id ?? "";
  }
  const open = (record: string) =>
    w.db.execute(sql`
      INSERT INTO public.transcription_openings (organization_id, record_id, site_id, opened_by,
                                                 columns)
      VALUES (${w.a}::uuid, ${record}::uuid, ${w.a1}::uuid, ${w.root}::uuid, '["Name"]'::jsonb)`);
  /** Everything of a record's transcription but which file row it is on. */
  const typed = async (record: string) => {
    const [row] = await w.db.rows<{ all: unknown }>(sql`SELECT jsonb_build_object(
      'opening', (SELECT to_jsonb(o) FROM public.transcription_openings o
                  WHERE o.record_id = ${record}::uuid),
      'sent', (SELECT jsonb_agg(to_jsonb(t) - 'file_id' ORDER BY t.id) FROM public.transcriptions t
               WHERE t.record_id = ${record}::uuid),
      'pages', (SELECT jsonb_agg(to_jsonb(p) - 'file_id' ORDER BY p.page, p.state)
                FROM public.transcription_pages p WHERE p.record_id = ${record}::uuid)) AS all`);
    return row?.all as { opening: unknown; sent: unknown[] | null; pages: unknown[] | null };
  };
  const parts = async () => {
    const [row] = await w.db.rows<{ n: number }>(sql`
      SELECT ((SELECT count(*) FROM public.deletion_file_parts)
              + (SELECT count(*) FROM public.deletion_record_parts))::integer AS n`);
    return row?.n ?? 0;
  };

  it("comes back with the item and its files, on the files attached again", async () => {
    const start = await parts();
    const l = await lantern("Invented typed lantern");
    const [file] = ok(await service.listFiles(ctx(), l.back));
    await open(l.item);
    await sent(l.item, file?.id ?? "", 1, "approved");
    await sent(l.item, file?.id ?? "", 2, "rejected");
    const before = await typed(l.item);
    expect(before.sent).toHaveLength(2);
    ok(await answer(l.item, "delete"));
    expect(await typed(l.item)).toEqual({ opening: null, sent: null, pages: null });
    ok(await service.restoreDeletedRecord(ctx(), l.item));
    expect(await typed(l.item)).toEqual(before);
    const [again] = ok(await service.listFiles(ctx(), l.back));
    expect(again?.id).not.toBe(file?.id);
    const on = await w.db.rows<{ file: string }>(sql`
      SELECT DISTINCT file_id::text AS file FROM public.transcriptions
      WHERE record_id = ${l.item}::uuid`);
    expect(on).toEqual([{ file: again?.id }]);
    expect(await parts()).toBe(start);
  });

  it("comes back when the scans were kept, and waits for a review before a deletion", async () => {
    const l = await lantern("Invented kept typed lantern");
    const [file] = ok(await service.listFiles(ctx(), l.back));
    await open(l.item);
    await sent(l.item, file?.id ?? "", 1, "approved");
    const waits = await sent(l.item, file?.id ?? "", 2, "pending");
    const counted = await everything();
    expect(codes(await answer(l.item, "keep"))).toEqual(["waiting_transcriptions"]);
    expect(await everything()).toBe(counted);
    await w.db.execute(sql`UPDATE public.transcriptions SET state = 'rejected',
      reviewed_by = ${w.root}::uuid, reviewed_at = clock_timestamp() WHERE id = ${waits}::uuid`);
    const before = await typed(l.item);
    ok(await answer(l.item, "keep"));
    expect((await typed(l.item)).sent).toBeNull();
    ok(await service.restoreDeletedRecord(ctx(), l.item));
    expect(await typed(l.item)).toEqual(before);
  });

  it("is put on the scan itself when the record it was sent for is gone", async () => {
    const l = await lantern("Invented lost typed lantern");
    const other = await objectOf("Invented other lantern");
    const [file] = ok(await service.listFiles(ctx(), l.back));
    await sent(other, file?.id ?? "", 1, "approved");
    ok(await answer(l.back, "delete"));
    ok(await service.deleteRecord(ctx(), other, { expectedVersion: await version(other) }));
    ok(await service.restoreDeletedRecord(ctx(), l.back));
    expect((await typed(l.back)).sent).toHaveLength(1);
    expect((await typed(l.back)).pages).toHaveLength(1);
  });

  it("erases a volunteer's address from what is kept, too", async () => {
    const email = "forget@example.org";
    const l = await lantern("Invented forgotten lantern");
    const [file] = ok(await service.listFiles(ctx(), l.back));
    const [stays] = ok(await service.listFiles(ctx(), l.front));
    await sent(l.item, file?.id ?? "", 1, "approved", email);
    ok(await answer(l.item, "delete"));
    const k = await lantern("Invented forgotten kept lantern");
    const [kept] = ok(await service.listFiles(ctx(), k.back));
    await sent(k.item, kept?.id ?? "", 1, "approved", email);
    ok(await answer(k.item, "keep"));
    expect(stays).toBeDefined();
    expect(await writer.transaction((q) => eraseVolunteerEmail(q, w.a, w.a1, email))).toBe(2);
    for (const item of [l.item, k.item]) {
      ok(await service.restoreDeletedRecord(ctx(), item));
      expect((await typed(item)).sent).toMatchObject([
        { volunteer_email: null, volunteer_name: "Invented Volunteer", state: "approved" },
      ]);
    }
  });

  it("goes for good with a deletion past its days", async () => {
    const start = await parts();
    const l = await lantern("Invented final lantern");
    const [file] = ok(await service.listFiles(ctx(), l.back));
    await open(l.item);
    await sent(l.item, file?.id ?? "", 1, "approved");
    ok(await answer(l.item, "delete"));
    expect(await parts()).toBeGreaterThan(start);
    await ageDeletions(31, l.item, l.front, l.back);
    await markFinalDeletions(writer);
    expect(await parts()).toBe(start);
  });

  it("the database keeps only what was sent, and takes back only what was kept", async () => {
    const l = await lantern("Invented guarded lantern");
    const [file] = ok(await service.listFiles(ctx(), l.back));
    const id = await sent(l.item, file?.id ?? "", 2, "approved");
    const add = (content: ReturnType<typeof sql>) =>
      writer.execute(sql`
        INSERT INTO public.deletion_record_parts (organization_id, record_id, kind, part, content)
        SELECT t.organization_id, t.record_id, 'transcription', 1, ${content}
        FROM public.transcriptions t WHERE t.id = ${id}::uuid`);
    // Words nobody sent can't be kept, and what is kept can't be changed.
    await expect(add(sql`to_jsonb(t) || '{"text": "Forged"}'::jsonb`)).rejects.toMatchObject({
      constraint: "deletion_parts_true",
    });
    await add(sql`to_jsonb(t)`);
    await expect(
      writer.execute(sql`UPDATE public.deletion_record_parts
        SET content = content || '{"text": "Forged"}'::jsonb WHERE record_id = ${l.item}::uuid`),
    ).rejects.toMatchObject({ constraint: "deletion_parts_as_kept" });
    // Nor can an approved page nobody sent be added, by a new ID or by one that was kept.
    const forge = (as: ReturnType<typeof sql>, text: string) =>
      writer.execute(sql`
        INSERT INTO public.transcriptions (organization_id, id, site_id, record_id, file_id, page,
          text, volunteer_name, volunteer_email, credit, received_at, state, reviewed_by,
          reviewed_at, review_note)
        SELECT organization_id, ${as}, site_id, record_id, file_id, page, ${text}, volunteer_name,
          volunteer_email, credit, received_at, state, reviewed_by, reviewed_at, review_note
        FROM public.transcriptions WHERE id = ${id}::uuid`);
    await expect(forge(sql`gen_random_uuid()`, "Invented words")).rejects.toMatchObject({
      constraint: "transcriptions_pending",
    });
    await expect(forge(sql`id`, "Forged")).rejects.toMatchObject({
      constraint: "transcriptions_pending",
    });
    await writer.execute(
      sql`DELETE FROM public.deletion_record_parts WHERE record_id = ${l.item}::uuid`,
    );
  });
});

describe("keep the files", () => {
  it("leaves the scan records and their files in place, no longer tied to the item", async () => {
    const { item, front, back } = await lantern("Invented kept lantern");
    const done = ok(await answer(item, "keep"));
    expect(done.keptScans?.map((s) => s.recordId).sort()).toEqual([front, back].sort());
    expect(done.deletedScans).toBeUndefined();
    expect(await lives(item)).toBe(0);
    expect(await namesOn(front)).toEqual(["invented detail.tif", "invented front.tif"]);
    for (const id of [front, back]) {
      const read = ok(await service.readRecord(ctx(), id));
      expect(read.record).not.toHaveProperty("represents");
      expect(read.record.siteId).toBe(w.a1);
      expect(read.version).toBe(2);
    }
    // The item comes back alone: the scans were never deleted with it.
    expect(ok(await service.restoreDeletedRecord(ctx(), item))).toMatchObject({
      scans: 0,
      files: 0,
    });
    expect(ok(await service.listScansOf(ctx(), item)).scans).toEqual([]);
  });
});

describe("putting it back (S-929b)", () => {
  it("the clean-up takes none of the files while the deletion can be undone, then all of them", async () => {
    const l = await lantern("Invented purged lantern");
    const bodies = Object.values(l.body);
    // One of them was removed by hand before: an ordinary removed file.
    const byHand = bytes();
    const loose = await attach(l.back, byHand, "invented loose.tif");
    ok(await service.removeFile(ctx(), l.back, loose, { expectedVersion: 1 }));
    ok(await answer(l.item, "delete"));
    await ageRemovals(20, ...bodies, byHand);
    // Twenty days on (the days are 30): well past the week, but undoable.
    await ageDeletions(20, l.item, l.front, l.back);
    const candidates = async () => (await purgeCandidates(w.db, w.a, null)).map((c) => c.sha256);
    expect(await candidates()).toContain(sha(byHand));
    for (const b of bodies) expect(await candidates()).not.toContain(sha(b));
    const run = await owner.purgeFiles({ apply: true });
    if (!run.ok) throw new Error(run.problem);
    expect(existsSync(store.pathFor(w.a, sha(byHand)))).toBe(false);
    for (const b of bodies) expect(existsSync(store.pathFor(w.a, sha(b)))).toBe(true);
    // Past the days, before the hourly clean-up has marked it: a run marks it first.
    await ageDeletions(20, l.item, l.front, l.back);
    expect(codes(await service.restoreDeletedRecord(ctx(), l.item))).toEqual(["too_late"]);
    const later = await owner.purgeFiles({ apply: true });
    if (!later.ok) throw new Error(later.problem);
    for (const b of bodies) expect(existsSync(store.pathFor(w.a, sha(b)))).toBe(false);
    const [final] = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.final_deletions
      WHERE record_id = ANY (${[l.item, l.front, l.back]}::uuid[])`);
    expect(final?.n).toBe(3);
  });

  it("a restored file is an ordinary file again: the clean-up leaves it, and takes it once removed", async () => {
    const l = await lantern("Invented ordinary lantern");
    ok(await answer(l.item, "delete"));
    await ageRemovals(20, ...Object.values(l.body));
    ok(await service.restoreDeletedRecord(ctx(), l.item));
    const kept = await owner.purgeFiles({ apply: true });
    expect(kept.ok).toBe(true);
    for (const b of Object.values(l.body)) {
      expect(existsSync(store.pathFor(w.a, sha(b)))).toBe(true);
    }
    const [file] = ok(await service.listFiles(ctx(), l.back));
    ok(await service.removeFile(ctx(), l.back, file?.id ?? "", { expectedVersion: 3 }));
    await ageRemovals(20, l.body.back);
    expect((await purgeCandidates(w.db, w.a, null)).map((c) => c.sha256)).toContain(
      sha(l.body.back),
    );
  });

  it("names a file whose copy is gone or damaged, and brings back the rest", async () => {
    const l = await lantern("Invented damaged lantern");
    ok(await answer(l.item, "delete"));
    rmSync(store.pathFor(w.a, sha(l.body.detail)));
    const damaged = store.pathFor(w.a, sha(l.body.back));
    writeFileSync(damaged, Buffer.alloc(l.body.back.length, 7));
    const tried = ok(await service.restoreDeletedRecord(ctx(), l.item, { check: true }));
    expect([...tried.missingFiles].sort()).toEqual(["invented back.tif", "invented detail.tif"]);
    const done = ok(await service.restoreDeletedRecord(ctx(), l.item));
    expect(done).toMatchObject({ scans: 2, files: 1 });
    expect([...done.missingFiles].sort()).toEqual(["invented back.tif", "invented detail.tif"]);
    expect(await namesOn(l.front)).toEqual(["invented front.tif"]);
    expect(await namesOn(l.back)).toEqual([]);
  });

  it("refused part way it changes nothing: no room for the files, or a scan's site out of reach", async () => {
    const l = await lantern("Invented crowded lantern");
    ok(await answer(l.item, "delete"));
    const small = createService(writer, {
      files: Object.create(store, { maxOrganizationBytes: { value: 1 } }) as FileStore,
    });
    const before = await everything();
    expect(codes(await small.restoreDeletedRecord(ctx(), l.item))).toEqual(["quota_exceeded"]);
    expect(await everything()).toBe(before);
    expect(await lives(l.item, l.front, l.back)).toBe(0);

    const item = await objectOf("Invented two-site lantern");
    await scanOf(item, "Invented far scan", w.a2);
    ok(await answer(item, "delete"));
    const held = await everything();
    expect(codes(await service.restoreDeletedRecord(ctx(w.manager), item))).toEqual([
      "scan_not_permitted",
    ]);
    expect(await everything()).toBe(held);
    expect(ok(await service.restoreDeletedRecord(ctx(), item)).scans).toBe(1);
    // Another organization's restore finds nothing.
    const outside = { organizationId: w.b, actor: actorOf(w.root), siteId: w.b1 };
    expect(codes(await service.restoreDeletedRecord(outside, l.item))).toEqual(["not_deleted"]);
  });

  it("the database takes only true rows, and never changes them", async () => {
    const l = await lantern("Invented true lantern");
    const [file] = ok(await service.listFiles(ctx(), l.back));
    await expect(
      writer.execute(sql`
        INSERT INTO public.deletion_files (organization_id, record_id, deletion_version, file_id, sha256)
        VALUES (${w.a}::uuid, ${l.back}::uuid, 1, ${file?.id ?? ""}::uuid, ${sha(l.body.back)})`),
    ).rejects.toThrow(/Only a file taken/);
    await expect(
      writer.execute(sql`
        INSERT INTO public.deletion_sets (organization_id, item_id, item_version, scan_id, scan_version)
        VALUES (${w.a}::uuid, ${l.item}::uuid, 1, ${l.back}::uuid, 1)`),
    ).rejects.toThrow(/Only a scan deleted/);
    ok(await answer(l.item, "delete"));
    await expect(w.db.execute(sql`DELETE FROM public.deletion_files`)).rejects.toThrow();
    await expect(w.db.execute(sql`DELETE FROM public.deletion_sets`)).rejects.toThrow();
  });
});

describe("over HTTP and through Claude", () => {
  const call = (method: "GET" | "DELETE" | "POST", url: string, body?: unknown, etag?: string) =>
    app.inject({
      method,
      url,
      headers: {
        cookie: `${OCULUS_COOKIES.session}=${token}`,
        [SITE_HEADER]: w.a1,
        origin: SAME_ORIGIN.origin,
        ...(method === "GET" ? {} : { [CSRF_HEADER]: csrfTokenFor(token) ?? "" }),
        ...(etag === undefined ? {} : { "if-match": etag }),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
    });

  it("asks, takes the answer, says when things changed, and restores", async () => {
    const l = await lantern("Invented wired lantern");
    const asked = await call("GET", `/api/records/${l.item}/deletion`);
    expect(asked.statusCode, asked.body).toBe(200);
    const question = asked.json<{ seen: string; scanCount: number; version: number }>();
    expect(question.scanCount).toBe(2);
    const stale = await call(
      "DELETE",
      `/api/records/${l.item}`,
      { files: "delete", seen: "0".repeat(64) },
      '"v1"',
    );
    expect(stale.statusCode).toBe(409);
    expect(stale.json<{ error: string }>().error).toBe("files_changed");
    const gone = await call(
      "DELETE",
      `/api/records/${l.item}`,
      { files: "delete", seen: question.seen },
      '"v1"',
    );
    expect(gone.statusCode, gone.body).toBe(200);
    const back = await call("POST", `/api/deleted-records/${l.item}/restore`, {});
    expect(back.statusCode, back.body).toBe(200);
    expect(back.json()).toMatchObject({ scans: 2, files: 3 });
  });

  it("delete_record asks about the files before it does anything", async () => {
    const tool = ASSISTANT_TOOLS.find((t) => t.name === "delete_record");
    if (tool === undefined) throw new Error("no delete_record");
    const l = await lantern("Invented spoken lantern");
    const input = { recordId: l.item, expectedVersion: 1 };
    const before = await everything();
    const first = await tool.run(service, ctx(), input);
    expect(first).toMatchObject({
      ok: true,
      value: { notDone: true, question: { scanCount: 2, fileCount: 3 } },
    });
    expect(await tool.ask?.(service, ctx(), input)).toMatchObject({
      ok: true,
      value: { scanCount: 2 },
    });
    expect(await everything()).toBe(before);
    const seen = (first as { value: { question: { seen: string } } }).value.question.seen;
    expect(await tool.run(service, ctx(), { ...input, files: "delete" })).toMatchObject({
      ok: false,
      code: "invalid_option",
    });
    expect(await tool.run(service, ctx(), { ...input, files: "delete", seen })).toMatchObject({
      ok: true,
      value: { deletedFiles: 3 },
    });
    const restore = ASSISTANT_TOOLS.find((t) => t.name === "restore_deleted_record");
    expect(await restore?.run(service, ctx(), { recordId: l.item })).toMatchObject({
      ok: true,
      value: { scans: 2, files: 3 },
    });
    // One with nothing to ask about is deleted when called.
    const plain = await objectOf("Invented spoken spoon");
    expect(await tool.run(service, ctx(), { recordId: plain, expectedVersion: 1 })).toMatchObject({
      ok: true,
      value: { recordId: plain },
    });
  });
});

describe("an item with many scans (S-1438)", () => {
  it("is searched for links once, not once for each scan, and every link still counts", async () => {
    let searches = 0;
    const each = (q: Queryable): Queryable => ({
      ...q,
      rows: (statement) => {
        // The whole of every record's fields, gone through.
        if (statement.text.includes("$.**")) searches += 1;
        return q.rows(statement);
      },
    });
    const counted = createService(
      {
        ...writer,
        transaction: (work, ...rest) => writer.transaction((q) => work(each(q)), ...rest),
      },
      { files: store },
    );
    const item = await objectOf("Invented thick album");
    const scans: RecordId[] = [];
    for (let n = 0; n < 8; n += 1) scans.push(await scanOf(item, `Page ${String(n)}`));
    const [linked] = scans;
    const linker = await makeAs(w, w.a, w.a1, {
      kind: "object",
      title: "Invented linker",
      templateKey: "t-object",
      fields: { rights: { uri: INC } },
    });
    const link = (id: string | undefined) =>
      w.db.transaction(async (q) => {
        await q.execute(sql`
        UPDATE public.records SET version = version + 1,
          fields = fields || ${JSON.stringify({ see: [{ deep: { recordId: id } }] })}::jsonb
        WHERE id = ${linker}::uuid`);
        await storeDirectVersion(q, w.a, linker);
      });
    await link(linked);
    const ask = async () => ok(await counted.askBeforeDeleting(ctx(), item));
    const first = await ask();
    const refused = await counted.deleteRecord(ctx(), item, {
      expectedVersion: 1,
      files: "delete",
      seen: first.seen,
    });
    expect(codes(refused)).toEqual(["linked_from"]);
    expect(words(refused)).toContain("Page 0");
    expect(await lives(item, ...scans)).toBe(9);
    await link(randomUUID());
    searches = 0;
    ok(
      await counted.deleteRecord(ctx(), item, {
        expectedVersion: 1,
        files: "delete",
        seen: (await ask()).seen,
      }),
    );
    // Once for the scans, once for the item.
    expect(searches).toBe(2);
    expect(await lives(item, ...scans)).toBe(0);
  });
});

describe("what is kept beside a record comes back with it (S-1431)", () => {
  /** Everything of these records kept in tables of its own, as stored. */
  const beside = async (...ids: string[]) =>
    w.db.rows(sql`
      SELECT 'position' AS kind, to_jsonb(p) AS row FROM public.record_positions p
      WHERE p.record_id = ANY (${ids}::uuid[])
      UNION ALL SELECT 'care', to_jsonb(p) FROM public.record_care_needs p
      WHERE p.record_id = ANY (${ids}::uuid[])
      UNION ALL SELECT 'salvage', to_jsonb(p) FROM public.salvage_priorities p
      WHERE p.record_id = ANY (${ids}::uuid[])
      UNION ALL SELECT 'copy', to_jsonb(p) FROM public.reproduction_details p
      WHERE p.record_id = ANY (${ids}::uuid[])
      UNION ALL SELECT 'scan', to_jsonb(p) FROM public.scan_order p
      WHERE p.scan_id = ANY (${ids}::uuid[])
      ORDER BY 1, 2`);
  const kept = async () =>
    (
      await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.deletion_record_parts`)
    )[0]?.n;

  /** A lantern with a hidden position, care notes saved twice, a rescue priority and its scans in order. */
  async function kitted(title: string) {
    const l = await lantern(title);
    ok(
      await service.setRecordPosition(ctx(), l.item, {
        position: { latitude: 29.460912, longitude: -95.051234, precision: "hidden" },
      }),
    );
    const needs = { hazards: "", handling: "", packing: "", storage: "", display: "" };
    ok(
      await service.saveCareNeeds(
        ctx(),
        l.item,
        { ...needs, hazards: "Arsenic.", nextCheckOn: null },
        0,
      ),
    );
    ok(
      await service.saveCareNeeds(
        ctx(),
        l.item,
        { ...needs, hazards: "Arsenic and lead.", nextCheckOn: "2031-02-03" },
        1,
      ),
    );
    ok(
      await service.setSalvagePriority(
        ctx(),
        { recordId: l.item },
        { priority: 1, note: "First out." },
      ),
    );
    ok(await service.setScanOrder(ctx(), l.item, { scans: [l.back, l.front] }));
    await w.db.execute(sql`
      INSERT INTO public.reproduction_details
        (organization_id, record_id, version, definition, saved_by)
      VALUES (${w.a}::uuid, ${l.front}::uuid, 1, '{"reason": "Invented"}'::jsonb, ${w.root}::uuid)`);
    return l;
  }

  it("a hidden place on the map stays hidden, and care, rescue, copy details and order are as they were", async () => {
    const l = await kitted("Invented kitted lantern");
    const before = await beside(l.item, l.front, l.back);
    expect(before).toHaveLength(7);
    ok(await answer(l.item, "delete"));
    expect(await beside(l.item, l.front, l.back)).toEqual([]);
    ok(await service.restoreDeletedRecord(ctx(), l.item));
    expect(await beside(l.item, l.front, l.back)).toEqual(before);
    expect(await kept()).toBe(0);
  });

  it("goes for good once the deletion is final", async () => {
    const l = await kitted("Invented forgotten lantern");
    ok(await answer(l.item, "delete"));
    expect(await kept()).toBe(7);
    await ageDeletions(40, l.item, l.front, l.back);
    await markFinalDeletions(w.db);
    expect(await kept()).toBe(0);
  });

  it("its work stage comes back, unless the stage was removed since (S-1430a)", async () => {
    const set = randomUUID();
    const define = (version: number, ...stages: string[]) => sql`
      INSERT INTO public.stage_sets (organization_id, id, kind, definition, version)
      VALUES (${w.a}::uuid, ${set}::uuid, 'object',
              ${JSON.stringify({ stages: stages.map((key) => ({ key })) })}::jsonb, ${version})
      ON CONFLICT (organization_id, id)
      DO UPDATE SET definition = EXCLUDED.definition, version = EXCLUDED.version`;
    const stage = (id: string) =>
      w.db.rows(sql`SELECT to_jsonb(p) AS row FROM public.record_stages p
                    WHERE p.record_id = ${id}::uuid`);
    await w.db.execute(define(1, "cleaning", "ready"));
    const { item } = await lantern("Invented staged lantern");
    await w.db.execute(sql`
      INSERT INTO public.record_stages (organization_id, record_id, stage_set_id, stage_key, entered_by)
      VALUES (${w.a}::uuid, ${item}::uuid, ${set}::uuid, 'cleaning', ${w.root}::uuid)`);
    const before = await stage(item);
    ok(await answer(item, "delete"));
    expect(await stage(item)).toEqual([]);
    ok(await service.restoreDeletedRecord(ctx(), item));
    expect(before).toHaveLength(1);
    expect(await stage(item)).toEqual(before);
    ok(await answer(item, "delete"));
    await w.db.execute(define(2, "ready"));
    ok(await service.restoreDeletedRecord(ctx(), item));
    expect(await stage(item)).toEqual([]);
    expect(await kept()).toBe(0);
  });

  it("the database still dates a save itself, and keeps only what is there", async () => {
    const item = await objectOf("Invented dated lantern");
    const save = (at: string) => sql`
      INSERT INTO public.record_care_needs
        (organization_id, record_id, version, hazards, saved_by, saved_at)
      VALUES (${w.a}::uuid, ${item}::uuid, 1, 'Mercury.', ${w.root}::uuid, ${at}::timestamptz)`;
    await expect(
      w.db.execute(sql`
        INSERT INTO public.deletion_record_parts (organization_id, record_id, kind, part, content)
        VALUES (${w.a}::uuid, ${item}::uuid, 'care', 1,
                '{"version": 1, "hazards": "Mercury.", "saved_at": "2001-01-01T00:00:00Z"}'::jsonb)`),
    ).rejects.toThrow();
    await w.db.execute(save("2001-01-01T00:00:00Z"));
    const [row] = await w.db.rows<{ old: boolean }>(sql`
      SELECT saved_at < now() - interval '1 day' AS old FROM public.record_care_needs
      WHERE record_id = ${item}::uuid`);
    expect(row?.old).toBe(false);
  });
});

/** Published by the owner's hand: what a publish checks isn't this file's subject. */
async function publish(id: RecordId): Promise<void> {
  ok(await w.service.publish(ctx(), id, { expectedVersion: await version(id) }));
}

let agents: string | undefined;
async function agentTemplate(): Promise<string> {
  if (agents !== undefined) return agents;
  const { insertTemplateVersion } = await import("@oculus/db");
  ok(
    await insertTemplateVersion(w.db, {
      key: "t-agent",
      organizationId: w.a,
      label: "Person",
      appliesTo: ["agent"],
      fields: [field("rights", "rights")],
    }),
  );
  agents = "t-agent";
  return agents;
}
