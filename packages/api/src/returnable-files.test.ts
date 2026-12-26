// Files removed shortly before a record's deletion, back with it (S-582,
// D-591), against a fresh migrated database and a throwaway files folder
// (never OCULUS_FILES_DIR): a restored asset is offered the files removed in
// the days before its deletion, with their old names; taking them back
// attaches them again from the copies still on disk (one in the trash put
// back first); a copy gone is reported, a file removed long before isn't
// offered, a reader may neither list nor take; and over HTTP with If-Match.
// What volunteers typed up and how far its pages were comes back with a file
// taken off by itself (S-1010), and goes once it can't be taken back.
// Every person, record and file is invented.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, renameSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { sql } from "@oculus/db";
import { eraseVolunteerEmail, markFinalDeletions } from "@oculus/db/on-demand";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import type { FastifyInstance } from "fastify";
import { actorOf, grant } from "../../service/src/people.fixtures.js";
import { OCULUS_COOKIES } from "./cookies.js";
import { buildServer } from "./server.js";
import { CSRF_HEADER, SITE_HEADER, staffApiRoutes } from "./staff-api.js";
import { INC, fullSession, makeAs, makeWorld, type World } from "./staff-api.fixtures.js";
import { SAME_ORIGIN, TEST_ENV } from "./test-server.fixtures.js";

let w: World;
let dir: string;
let store: FileStore;
let service: RecordService;
let app: FastifyInstance;
let managerToken = "";

const assetDraft = (title: string) => ({
  kind: "digital_asset",
  mediaType: "image/tiff",
  title,
  templateKey: "t-asset",
  fields: { rights: { uri: INC } },
});

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-returnable-files-"));
  store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
  app = await buildServer({
    env: TEST_ENV,
    routes: staffApiRoutes({ db: w.db, service, files: store, log: () => undefined }),
  });
  managerToken = (await fullSession(w.db, w.manager, w.a)).token;
}, 120_000);

afterAll(async () => {
  await app.close();
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const bytes = () => Buffer.concat([Buffer.from("invented returnable bytes "), randomBytes(600)]);
const ctx = () => ({ organizationId: w.a, actor: actorOf(w.root), siteId: w.a1 });

async function attach(asset: string, body: Buffer, name: string): Promise<string> {
  return attachAs(ctx(), asset, body, name);
}

async function attachAs(
  who: ReturnType<typeof ctx>,
  asset: string,
  body: Buffer,
  name: string,
): Promise<string> {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield body;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  const done = await service.attachFile(who, asset as never, received.file, {
    name,
    expectedVersion: 1,
  });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
  return done.value.file.id;
}

async function remove(asset: string, fileId: string): Promise<void> {
  const done = await service.removeFile(ctx(), asset as never, fileId, { expectedVersion: 1 });
  if (!done.ok) throw new Error(JSON.stringify(done.issues));
}

/** Deletes the asset (at version 1) and restores it: version 3. */
async function deleteAndRestore(asset: string): Promise<void> {
  const gone = await service.deleteRecord(ctx(), asset as never, { expectedVersion: 1 });
  if (!gone.ok) throw new Error(JSON.stringify(gone.issues));
  const back = await service.restoreDeletedRecord(ctx(), asset as never);
  if (!back.ok) throw new Error(JSON.stringify(back.issues));
}

/** Moves a removal back `days` (the database's clock), as the owner. */
async function ageRemoval(fileId: string, days: number): Promise<void> {
  await w.db.transaction(async (q) => {
    await q.execute(
      sql`ALTER TABLE public.removed_files DISABLE TRIGGER removed_files_append_only`,
    );
    await q.execute(sql`
      UPDATE public.removed_files SET removed_at = removed_at - make_interval(days => ${days})
      WHERE file_id = ${fileId}::uuid`);
    await q.execute(
      sql`ALTER TABLE public.removed_files ENABLE ALWAYS TRIGGER removed_files_append_only`,
    );
  });
}

describe("files removed before a record's deletion, back with it (S-582)", () => {
  it("offers them with their names, and attaches again those whose copies are still there", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented returning scan"));
    const kept = bytes();
    const trashed = bytes();
    const lost = bytes();
    const old = bytes();
    const damaged = bytes();
    const ids = {
      kept: await attach(asset, kept, "invented front.tif"),
      trashed: await attach(asset, trashed, "invented back.tif"),
      lost: await attach(asset, lost, "invented spine.tif"),
      old: await attach(asset, old, "invented old.tif"),
      damaged: await attach(asset, damaged, "invented cover.tif"),
    };
    for (const id of Object.values(ids)) await remove(asset, id);
    // Removed 40 days before the deletion: past the days, not offered.
    await ageRemoval(ids.old, 40);
    // Before the restore, nothing is offered (never restored).
    const before = await service.listReturnableFiles(ctx(), asset as never);
    expect(before.ok && before.value).toEqual([]);
    await deleteAndRestore(asset);
    const offered = await service.listReturnableFiles(ctx(), asset as never);
    if (!offered.ok) throw new Error(JSON.stringify(offered.issues));
    expect(offered.value.map((f) => f.name).sort()).toEqual([
      "invented back.tif",
      "invented cover.tif",
      "invented front.tif",
      "invented spine.tif",
    ]);
    // One copy moved to the trash (as the purge's first step would), one gone.
    mkdirSync(join(dir, w.a, "trash", sha(trashed)), { recursive: true });
    renameSync(store.pathFor(w.a, sha(trashed)), join(dir, w.a, "trash", sha(trashed), "content"));
    rmSync(store.pathFor(w.a, sha(lost)));
    // One damaged in place, its size kept: never attached as that content.
    writeFileSync(store.pathFor(w.a, sha(damaged)), Buffer.alloc(damaged.length, 7));
    // A reader may not see or take them.
    const readerCtx = { organizationId: w.a, actor: actorOf(w.reader), siteId: w.a1 };
    expect((await service.listReturnableFiles(readerCtx, asset as never)).ok).toBe(false);
    expect(
      (
        await service.returnRemovedFiles(readerCtx, asset as never, {
          fileIds: [ids.kept],
          expectedVersion: 3,
        })
      ).ok,
    ).toBe(false);
    // A stale version, or a file never offered, is refused or reported.
    const stale = await service.returnRemovedFiles(ctx(), asset as never, {
      fileIds: [ids.kept],
      expectedVersion: 1,
    });
    expect(stale.ok ? [] : stale.issues.map((i) => i.code)).toEqual(["version_conflict"]);
    const done = await service.returnRemovedFiles(ctx(), asset as never, {
      fileIds: [ids.kept, ids.trashed, ids.lost, ids.old, ids.damaged],
      expectedVersion: 3,
    });
    if (!done.ok) throw new Error(JSON.stringify(done.issues));
    expect(done.value.returned.map((r) => r.file.name).sort()).toEqual([
      "invented back.tif",
      "invented front.tif",
    ]);
    expect([...done.value.gone].sort()).toEqual([ids.lost, ids.old, ids.damaged].sort());
    expect(done.value.returned.every((r) => !r.held)).toBe(true);
    const listed = await service.listFiles(ctx(), asset as never);
    if (!listed.ok) throw new Error(JSON.stringify(listed.issues));
    expect(listed.value.map((f) => f.name).sort()).toEqual([
      "invented back.tif",
      "invented front.tif",
    ]);
    // Taken back, they are no longer offered; the lost one still is (its
    // copy is checked only when it is taken).
    const after = await service.listReturnableFiles(ctx(), asset as never);
    expect(after.ok && after.value.map((f) => f.name).sort()).toEqual([
      "invented cover.tif",
      "invented spine.tif",
    ]);
  });

  it("offers someone with media.attach alone only the files they attached themselves", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented scanner's scan"));
    const scanner = await w.member(w.a, "ReturnScanner");
    await grant(service, w.root, w.a, { userId: scanner, role: "scanner", siteId: w.a1 });
    const scannerCtx = { organizationId: w.a, actor: actorOf(scanner), siteId: w.a1 };
    const theirs = await attachAs(scannerCtx, asset, bytes(), "invented scanner page.tif");
    const editors = await attach(asset, bytes(), "invented editor page.tif");
    await remove(asset, theirs);
    await remove(asset, editors);
    await deleteAndRestore(asset);
    const offered = await service.listReturnableFiles(scannerCtx, asset as never);
    expect(offered.ok && offered.value.map((f) => f.name)).toEqual(["invented scanner page.tif"]);
    const done = await service.returnRemovedFiles(scannerCtx, asset as never, {
      fileIds: [theirs, editors],
      expectedVersion: 3,
    });
    if (!done.ok) throw new Error(JSON.stringify(done.issues));
    expect(done.value.returned.map((r) => r.file.name)).toEqual(["invented scanner page.tif"]);
    expect(done.value.gone).toEqual([editors]);
  });

  it("over HTTP: lists them, and takes them back with If-Match and the CSRF token", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented returning map"));
    const id = await attach(asset, bytes(), "invented map.tif");
    await remove(asset, id);
    await deleteAndRestore(asset);
    const cookie = `${OCULUS_COOKIES.session}=${managerToken}`;
    const listed = await app.inject({
      method: "GET",
      url: `/api/records/${asset}/returnable-files`,
      headers: { cookie, [SITE_HEADER]: w.a1 },
    });
    expect(listed.statusCode, listed.body).toBe(200);
    expect(listed.json<{ files: { fileId: string }[] }>().files.map((f) => f.fileId)).toEqual([id]);
    const post = (headers: Record<string, string>) =>
      app.inject({
        method: "POST",
        url: `/api/records/${asset}/returnable-files`,
        headers: {
          cookie,
          [SITE_HEADER]: w.a1,
          "content-type": "application/json",
          origin: SAME_ORIGIN.origin,
          ...headers,
        },
        payload: JSON.stringify({ fileIds: [id] }),
      });
    expect((await post({ "if-match": '"v3"' })).statusCode).toBe(403);
    const res = await post({ "if-match": '"v3"', [CSRF_HEADER]: csrfTokenFor(managerToken) ?? "" });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json<{ returned: unknown[] }>().returned).toHaveLength(1);
  });
});

describe("what volunteers typed up on a file taken off by itself (S-1010)", () => {
  /** A page sent on the file, and where the page stands. */
  async function sent(
    asset: string,
    file: string,
    page: number,
    state: "pending" | "approved" | "rejected",
    email = "volunteer@example.org",
  ): Promise<void> {
    const [row] = await w.db.rows<{ id: string }>(sql`
      INSERT INTO public.transcriptions (organization_id, id, site_id, record_id, file_id, page,
                                         text, volunteer_name, volunteer_email, credit)
      VALUES (${w.a}::uuid, gen_random_uuid(), ${w.a1}::uuid, ${asset}::uuid, ${file}::uuid,
              ${page}, 'Invented words', 'Invented Volunteer', ${email}, true)
      RETURNING id::text AS id`);
    if (state !== "pending") {
      await w.db.execute(sql`
        UPDATE public.transcriptions SET state = ${state}, reviewed_by = ${w.root}::uuid,
          reviewed_at = clock_timestamp(), review_note = 'Invented note'
        WHERE id = ${row?.id ?? ""}::uuid`);
    }
    await w.db.execute(sql`
      INSERT INTO public.transcription_pages (organization_id, file_id, page, record_id, state)
      VALUES (${w.a}::uuid, ${file}::uuid, ${page}, ${asset}::uuid,
              ${state === "approved" ? "done" : "needs_review"})`);
    await w.db.execute(sql`
      INSERT INTO public.file_texts (organization_id, file_id, page, text, source, languages,
                                     public, saved_by)
      VALUES (${w.a}::uuid, ${file}::uuid, ${page}, 'Invented words', 'person', 'eng', true,
              ${`user:${w.root}`})`);
  }
  /** Everything typed up on the asset's files but which file row it is on. */
  const typed = async (asset: string) => {
    const [row] = await w.db.rows<{ all: unknown }>(sql`SELECT jsonb_build_object(
      'sent', (SELECT jsonb_agg(to_jsonb(t) - 'file_id' ORDER BY t.id) FROM public.transcriptions t
               WHERE t.record_id = ${asset}::uuid),
      'pages', (SELECT jsonb_agg(to_jsonb(p) - 'file_id' ORDER BY p.page)
                FROM public.transcription_pages p WHERE p.record_id = ${asset}::uuid),
      'texts', (SELECT jsonb_agg(jsonb_build_object('page', x.page, 'text', x.text) ORDER BY x.page)
                FROM public.file_texts x JOIN public.stored_files f
                  ON f.organization_id = x.organization_id AND f.id = x.file_id
                WHERE f.record_id = ${asset}::uuid)) AS all`);
    return row?.all as { sent: unknown[] | null; pages: unknown[] | null; texts: unknown[] | null };
  };
  const nothing = { sent: null, pages: null, texts: null };
  const kept = async (file: string) => {
    const [row] = await w.db.rows<{ n: number }>(sql`
      SELECT count(*)::integer AS n FROM public.deletion_file_parts WHERE file_id = ${file}::uuid`);
    return row?.n ?? 0;
  };
  const takeBack = async (asset: string, fileIds: string[]) => {
    const done = await service.returnRemovedFiles(ctx(), asset as never, {
      fileIds,
      expectedVersion: 3,
    });
    if (!done.ok) throw new Error(JSON.stringify(done.issues));
    return done.value;
  };

  it("comes back with it as it was: every page, its review and its progress", async () => {
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented typed letter"));
    const id = await attach(asset, bytes(), "invented letter.tif");
    const other = await attach(asset, bytes(), "invented envelope.tif");
    await sent(asset, id, 1, "approved");
    await sent(asset, id, 2, "rejected");
    await sent(asset, id, 3, "pending");
    const before = await typed(asset);
    expect(before.sent).toHaveLength(3);
    await remove(asset, id);
    await remove(asset, other);
    expect(await typed(asset)).toEqual(nothing);
    await deleteAndRestore(asset);
    // The clean-up leaves what can still be taken back.
    await markFinalDeletions(w.db);
    expect((await takeBack(asset, [other])).returned).toHaveLength(1);
    expect(await typed(asset)).toEqual(nothing);
    const [back] = (await takeBack(asset, [id])).returned;
    expect(await typed(asset)).toEqual(before);
    const on = await w.db.rows<{ file: string }>(sql`
      SELECT DISTINCT file_id::text AS file FROM public.transcriptions
      WHERE record_id = ${asset}::uuid`);
    expect(on).toEqual([{ file: back?.file.id }]);
    expect(await kept(id)).toBe(0);
  });

  it("comes back without the address of a volunteer who asked for it to be erased", async () => {
    const email = "forget@example.org";
    const asset = await makeAs(w, w.a, w.a1, assetDraft("An invented forgotten letter"));
    const id = await attach(asset, bytes(), "invented letter.tif");
    await sent(asset, id, 1, "approved", email);
    await remove(asset, id);
    expect(await w.db.transaction((q) => eraseVolunteerEmail(q, w.a, w.a1, email))).toBe(1);
    await deleteAndRestore(asset);
    await takeBack(asset, [id]);
    expect((await typed(asset)).sent).toMatchObject([
      { volunteer_email: null, volunteer_name: "Invented Volunteer", state: "approved" },
    ]);
  });

  it("goes once the file can't be taken back, and not before", async () => {
    const make = async (title: string, body = bytes()) => {
      const asset = await makeAs(w, w.a, w.a1, assetDraft(title));
      const id = await attach(asset, body, "invented page.tif");
      await sent(asset, id, 1, "approved");
      await remove(asset, id);
      expect(await kept(id)).toBeGreaterThan(0);
      return { asset, id, body };
    };
    const recent = await make("Invented recent removal");
    const old = await make("Invented old removal");
    const waiting = await make("Invented removal with its deletion");
    const purged = await make("Invented purged removal");
    const again = await make("Invented removal attached again");
    // Removed 20 days before a deletion that was undone: still offered.
    const offered = await make("Invented offered removal");
    await ageRemoval(old.id, 31);
    await ageRemoval(offered.id, 20);
    await deleteAndRestore(offered.asset);
    const gone = await service.deleteRecord(ctx(), waiting.asset as never, { expectedVersion: 1 });
    expect(gone.ok).toBe(true);
    await attach(again.asset, again.body, "invented page again.tif");
    for (const kind of ["trashed", "deleted"]) {
      await w.db.execute(sql`
        INSERT INTO public.file_purge_steps (organization_id, id, kind, sha256, byte_size,
                                             removal_id, copy_mtime_ns, epoch, actor)
        VALUES (${w.a}::uuid, gen_random_uuid(), ${kind}, ${sha(purged.body)},
                ${purged.body.length}, ${purged.id}::uuid, 0, gen_random_uuid(),
                ${`user:${w.root}`})`);
    }
    await markFinalDeletions(w.db);
    expect(await kept(recent.id)).toBeGreaterThan(0);
    expect(await kept(waiting.id)).toBeGreaterThan(0);
    expect(await kept(offered.id)).toBeGreaterThan(0);
    expect(await kept(old.id)).toBe(0);
    expect(await kept(purged.id)).toBe(0);
    expect(await kept(again.id)).toBe(0);
  });
});
