// A picture made again for a reader outside Oculus (T-176b2): a JPEG of at
// most 2,000 pixels a side, without what the original carries inside it, by
// the same checks as any read. Every record and picture is invented.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createService, openFileStore } from "@oculus/service";
import { expect, it } from "vitest";
import { decodeJpeg, makeJpeg } from "../../service/src/images.fixtures.js";
import { actorOf, makeAs, makeWorld, ok } from "./staff-api.fixtures.js";

/** `jpeg` with an Exif block after its first marker, saying where it was taken. */
function withPlace(jpeg: Buffer): Buffer {
  const said = Buffer.from("Exif\0\0INVENTED-GPS-29.46N-95.05W", "latin1");
  const head = Buffer.from([0xff, 0xe1, 0, said.length + 2]);
  return Buffer.concat([jpeg.subarray(0, 2), head, said, jpeg.subarray(2)]);
}

it("makes a smaller JPEG without the original's own notes, only for someone who may see it", async () => {
  const w = await makeWorld();
  const dir = mkdtempSync(join(tmpdir(), "oculus-large-"));
  try {
    const store = await openFileStore({ dir });
    const service = createService(w.db, { files: store });
    ok(
      await service
        .bindFileStore()
        .then((b) => (b.ok ? { ok: true, value: b } : { ok: false, issues: [] })),
    );
    const asset = await makeAs(w, w.a, w.a1, {
      kind: "digital_asset",
      title: "Invented picture",
      templateKey: "t-asset",
      mediaType: "image/jpeg",
      fields: {},
    });
    const bytes = withPlace(makeJpeg(2_400, 1_200));
    const received = await store.receive(
      w.a,
      (async function* () {
        await Promise.resolve();
        yield bytes;
      })(),
    );
    if (!received.ok) throw new Error(received.code);
    const at = (user: string) => ({ organizationId: w.a, actor: actorOf(user as never) });
    ok(
      await service.attachFile(at(w.root), asset as never, received.file, {
        name: "picture.jpg",
        expectedVersion: 1,
      }),
    );
    const [file] = ok(await service.listFiles(at(w.reader), asset as never));
    const made = ok(await service.fileLargeImage(at(w.reader), asset as never, file?.id ?? ""));
    const { width, height } = decodeJpeg(made.jpeg);
    expect([width, height]).toEqual([2_000, 1_000]);
    expect(Buffer.from(made.jpeg).toString("latin1")).not.toContain("INVENTED-GPS");
    const other = await service.fileLargeImage(at(w.other), asset as never, file?.id ?? "");
    expect(other.ok).toBe(false);
  } finally {
    await w.db.close();
    await w.testDb.drop();
    rmSync(dir, { recursive: true, force: true });
  }
}, 120_000);
