// A digital item's files and pictures at their limits (review run F22): the
// file past the most an item lists is refused, not kept unseen (S-1713); the
// tools to turn and crop are offered only to someone whose Save is taken
// (S-1714); and a crop that reaches past the edge of any picture it is given
// for is refused, since that picture could be shown nowhere (S-1715). Every
// person, record and file is invented.
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { UserId } from "@oculus/core";
import { insertStoredFile, MAX_FILES_PER_LIST } from "@oculus/db";
import { createService, openFileStore, type FileStore, type RecordService } from "@oculus/service";
import { makeJpeg } from "../../service/src/images.fixtures.js";
import { fileRefusal } from "./staff-api.js";
import {
  INC,
  actorOf,
  makeAs,
  makeWorld,
  ok,
  publishAs,
  type World,
} from "./staff-api.fixtures.js";

let w: World;
let dir: string;
let store: FileStore;
let service: RecordService;

const as = (who: UserId) => ({ organizationId: w.a, actor: actorOf(who) });
const makeAsset = (title: string) =>
  makeAs(w, w.a, w.a1, {
    kind: "digital_asset",
    mediaType: "image/jpeg",
    title,
    templateKey: "t-asset",
    fields: { rights: { uri: INC } },
  });

async function attach(asset: string, bytes: Uint8Array, name: string) {
  const received = await store.receive(
    w.a,
    (async function* () {
      await Promise.resolve();
      yield bytes;
    })(),
  );
  if (!received.ok) throw new Error(received.code);
  return service.attachFile(as(w.root), asset as never, received.file, {
    name,
    expectedVersion: 1,
  });
}

beforeAll(async () => {
  w = await makeWorld();
  dir = mkdtempSync(join(tmpdir(), "oculus-asset-limits-"));
  store = await openFileStore({ dir });
  service = createService(w.db, { files: store });
  expect(await service.bindFileStore()).toEqual({ ok: true });
}, 120_000);

afterAll(async () => {
  await w.db.close();
  await w.testDb.drop();
  rmSync(dir, { recursive: true, force: true });
});

it("refuses the file past the most an item lists, and takes one again once there is room", async () => {
  const asset = await makeAsset("Invented album of a thousand pages");
  const last = randomUUID();
  await w.db.transaction(async (tx) => {
    for (let i = 0; i < MAX_FILES_PER_LIST; i += 1) {
      const id = i === 0 ? last : randomUUID();
      await insertStoredFile(tx, {
        organizationId: w.a,
        id,
        recordId: asset as never,
        sha256: createHash("sha256").update(id).digest("hex"),
        size: 10,
        mediaType: "image/jpeg",
        claimedType: null,
        name: `page-${String(i)}.jpg`,
        createdBy: actorOf(w.root),
        createdAt: new Date(1_700_000_000_000 + i),
      });
    }
  });
  const refused = { ok: false, issues: [{ code: "too_many_files" }] };
  expect(
    await service.mayAttachFile(as(w.root), asset as never, { expectedVersion: 1 }),
  ).toMatchObject(refused);
  expect(await attach(asset, Buffer.from("one page more"), "more.txt")).toMatchObject(refused);
  expect(ok(await service.listFiles(as(w.root), asset as never))).toHaveLength(MAX_FILES_PER_LIST);
  ok(await service.removeFile(as(w.root), asset as never, last, { expectedVersion: 1 }));
  ok(await attach(asset, Buffer.from("one page more"), "more.txt"));
}, 120_000);

it("answers too many files by its own name, which the upload screens have words for", () => {
  const refusal = fileRefusal({
    ok: false,
    issues: [{ path: ["files"], code: "too_many_files", message: "Full." }],
  });
  expect([refusal?.statusCode, refusal?.code]).toEqual([409, "too_many_files"]);
});

it("offers the picture tools on a published item only to someone who may publish it", async () => {
  const asset = await makeAsset("Invented published scan");
  ok(await attach(asset, makeJpeg(40, 30), "scan.jpg"));
  const offered = async (who: UserId) =>
    ok(await service.imageAdjustments(as(who), asset)).canAdjust;
  // The cataloger may edit but not publish; the reader neither.
  expect([await offered(w.cataloger), await offered(w.reader)]).toEqual([true, false]);
  await publishAs(w, w.a, asset);
  expect([await offered(w.cataloger), await offered(w.manager)]).toEqual([false, true]);
  expect(
    await service.setImageAdjustments(as(w.cataloger), asset, {
      all: true,
      steps: ["rotate_left"],
    }),
  ).toMatchObject({ ok: false, issues: [{ code: "not_permitted" }] });
});

it("refuses a crop that reaches past the edge of any picture it is for, and saves nothing", async () => {
  const asset = await makeAsset("Invented scans of two sizes");
  const large = ok(await attach(asset, makeJpeg(80, 60), "large.jpg")).file.id;
  const small = ok(await attach(asset, makeJpeg(40, 30), "small.jpg")).file.id;
  const adjust = { crop: { x: 10, y: 10, width: 60, height: 40 } };
  const outside = { ok: false, issues: [{ code: "crop_outside", path: ["adjust", "crop"] }] };
  const set = (request: object) => service.setImageAdjustments(as(w.cataloger), asset, request);
  expect(await set({ all: true, adjust })).toMatchObject(outside);
  expect(await set({ fileId: small, adjust })).toMatchObject(outside);
  expect(
    ok(await service.imageAdjustments(as(w.cataloger), asset)).files.map((f) => f.adjust),
  ).toEqual([null, null]);
  // The one it fits takes it, and a crop inside both is saved for both.
  expect(ok(await set({ fileId: large, adjust })).files[0]?.adjust).toMatchObject(adjust);
  const inside = { crop: { x: 0, y: 0, width: 20, height: 20 } };
  expect(ok(await set({ all: true, adjust: inside })).files.map((f) => f.adjust?.crop)).toEqual([
    inside.crop,
    inside.crop,
  ]);
});
