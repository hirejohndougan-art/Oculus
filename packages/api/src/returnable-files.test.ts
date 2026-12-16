// Files removed shortly before a record's deletion, back with it (S-582,
// D-591), against a fresh migrated database and a throwaway files folder
// (never OCULUS_FILES_DIR): a restored asset is offered the files removed in
// the days before its deletion, with their old names; taking them back
// attaches them again from the copies still on disk (one in the trash put
// back first); a copy gone is reported, a file removed long before isn't
// offered, a reader may neither list nor take; and over HTTP with If-Match.
// Every person, record and file is invented.
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, renameSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { csrfTokenFor } from "@oculus/core";
import { sql } from "@oculus/db";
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
