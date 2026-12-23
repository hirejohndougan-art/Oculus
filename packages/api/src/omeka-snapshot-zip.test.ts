// An Omeka S snapshot uploaded as a ZIP (S-525, D-842): what ordinary tools
// write is taken, and everything hostile is refused with nothing left behind:
// paths out of the folder, links, bombs (a declared size, a lying size,
// overlapping entries), too many files, too large, a full disk, and a ZIP
// that isn't the snapshot its manifest names. Every record is invented.
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newOmekaManifest, type OmekaSnapshotManifest } from "@oculus/core/omeka";
import {
  SNAPSHOT_ZIP_LIMITS,
  unpackSnapshotZip,
  type SnapshotZipLimits,
  type UnpackOptions,
} from "./omeka-snapshot-zip.js";
import { makeZip, type ZipPart, type ZipShape } from "./zip.fixtures.js";

const ORIGINAL = Buffer.from("an invented photograph, not a real one ".repeat(50));
const json = (value: unknown) => Buffer.from(JSON.stringify(value));

function manifestOf(change: Partial<OmekaSnapshotManifest> = {}): OmekaSnapshotManifest {
  const blank = newOmekaManifest("https://omeka.invalid", "2026-12-23T10:00:00.000Z", 50);
  return {
    ...blank,
    finishedAt: "2026-12-23T10:05:00.000Z",
    filesDone: true,
    resources: {
      ...blank.resources,
      items: { pages: 2, count: 2, done: true },
      media: { pages: 1, count: 1, done: true },
    },
    files: {
      "31": {
        bytes: ORIGINAL.length,
        sha256: createHash("sha256").update(ORIGINAL).digest("hex"),
      },
    },
    ...change,
  };
}

const PAGES: ZipPart[] = [
  { name: "items/page-0001.json", data: json([{ "o:id": 1 }]), deflate: true },
  { name: "items/page-0002.json", data: json([{ "o:id": 2 }]) },
  { name: "media/page-0001.json", data: json([{ "o:id": 31 }]), deflate: true },
];
const FIRST: ZipPart = { name: "items/page-0001.json" };
const FILE: ZipPart = { name: "files/31", data: ORIGINAL, deflate: true };
const MANIFEST: ZipPart = { name: "snapshot.json", data: json(manifestOf()), deflate: true };
const GOOD = [MANIFEST, ...PAGES, FILE];

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oculus-s525-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function unpack(
  parts: readonly ZipPart[] | Buffer,
  options: UnpackOptions = {},
  shape: ZipShape = {},
): Promise<string> {
  const zip = join(dir, "upload.zip");
  writeFileSync(zip, Buffer.isBuffer(parts) ? parts : makeZip(parts, shape));
  try {
    await unpackSnapshotZip(zip, join(dir, "incoming"), options);
    return "ok";
  } catch (error) {
    // Whatever was wrong, nothing of it stays, here or outside.
    expect(readdirSync(dir)).toEqual(["upload.zip"]);
    return (error as { code: string }).code;
  }
}
const limits = (change: Partial<SnapshotZipLimits>): UnpackOptions => ({
  limits: { ...SNAPSHOT_ZIP_LIMITS, ...change },
});

describe("a snapshot's ZIP", () => {
  it("is unpacked as the snapshot it is, telling how far it is", async () => {
    const told: string[] = [];
    expect(
      await unpack(GOOD, {
        onProgress: (done, total) => told.push(`${String(done)}/${String(total)}`),
      }),
    ).toBe("ok");
    expect(told).toEqual(["1/4", "2/4", "3/4", "4/4"]);
    const at = (name: string) => readFileSync(join(dir, "incoming", name));
    expect(at("files/31").equals(ORIGINAL)).toBe(true);
    expect(JSON.parse(at("items/page-0002.json").toString())).toEqual([{ "o:id": 2 }]);
    expect(JSON.parse(at("snapshot.json").toString())).toEqual(manifestOf());
  });

  it("is taken as ordinary tools write it: in a folder, with folders, system files, ZIP64, a comment", async () => {
    const inside = GOOD.map((p) => ({ ...p, name: `My export/snapshot/${p.name}`, wide: true }));
    expect(
      await unpack(
        [
          { name: "My export/", mode: 0o040755 },
          { name: "My export/snapshot/", mode: 0o040755 },
          ...inside,
          { name: "My export/.DS_Store", data: Buffer.from("x") },
          { name: "__MACOSX/My export/snapshot/._snapshot.json", data: Buffer.from("x") },
          { name: "My export/snapshot/files/Thumbs.db", data: Buffer.from("x") },
        ],
        {},
        { wide: true, comment: "made by hand" },
      ),
    ).toBe("ok");
    // The systems' files aren't unpacked.
    expect(readdirSync(join(dir, "incoming")).sort()).toEqual([
      "files",
      "items",
      "media",
      "snapshot.json",
    ]);
    expect(readdirSync(join(dir, "incoming", "files"))).toEqual(["31"]);
  });

  it("is refused when a name leads out of its folder, whatever way it is written", async () => {
    for (const name of [
      "../escaped",
      "files/../../escaped",
      "/tmp/escaped",
      "..\\escaped",
      "files\\31",
      "C:/escaped",
      "files//31",
      "files/./31",
      "files/31\u0000.json",
      "..",
      "../",
    ]) {
      expect(await unpack([...GOOD, { name, data: Buffer.from("x") }]), name).toBe("unsafe_zip");
    }
    expect(existsSync(join(dirname(dir), "escaped"))).toBe(false);
    // One in a system's own folder is no safer.
    expect(await unpack([...GOOD, { name: "__MACOSX/../../escaped" }])).toBe("unsafe_zip");
  });

  it("is refused for a link, a device, a folder with contents and a name given twice", async () => {
    const link = (name: string): ZipPart => ({
      name,
      data: Buffer.from("/etc/passwd"),
      mode: 0o120777,
    });
    expect(await unpack([MANIFEST, ...PAGES, link("files/31")])).toBe("unsafe_zip");
    expect(await unpack([...GOOD, link("files")])).toBe("unsafe_zip");
    expect(await unpack([...GOOD, { name: "pipe", mode: 0o010644 }])).toBe("unsafe_zip");
    expect(await unpack([...GOOD, { name: "files/", data: ORIGINAL, mode: 0o040755 }])).toBe(
      "unsafe_zip",
    );
    expect(await unpack([...GOOD, FILE])).toBe("unsafe_zip");
  });

  it("is refused when it would unpack too large, before anything is written", async () => {
    const zeros = Buffer.alloc(3 * 2 ** 20);
    const bomb = {
      ...manifestOf(),
      files: {
        "31": { bytes: zeros.length, sha256: createHash("sha256").update(zeros).digest("hex") },
      },
    };
    const parts = [
      { ...MANIFEST, data: json(bomb) },
      ...PAGES,
      { name: "files/31", data: zeros, deflate: true },
    ];
    expect(makeZip(parts).length).toBeLessThan(10_000);
    expect(await unpack(parts, limits({ maxTotalBytes: 2 ** 20 }))).toBe("unpacks_too_large");
    expect(await unpack(parts, limits({ maxOriginalBytes: 2 ** 20 }))).toBe("unpacks_too_large");
    expect(await unpack(GOOD, limits({ maxPageBytes: 5 }))).toBe("unpacks_too_large");
    expect(await unpack(GOOD, limits({ maxManifestBytes: 100 }))).toBe("unpacks_too_large");
    expect(await unpack(parts)).toBe("ok");
  });

  it("stops an entry that goes on past the size it claims", async () => {
    const zeros = Buffer.alloc(8 * 2 ** 20);
    const lying = manifestOf({
      files: { "31": { bytes: 10, sha256: "0".repeat(64) } },
    });
    expect(
      await unpack([
        { ...MANIFEST, data: json(lying) },
        ...PAGES,
        { name: "files/31", data: zeros, deflate: true, claims: 10 },
      ]),
    ).toBe("unsafe_zip");
    // The manifest itself, read first, is held to its size too.
    expect(await unpack([{ ...MANIFEST, data: Buffer.alloc(8 * 2 ** 20, 32), claims: 10 }])).toBe(
      "unsafe_zip",
    );
  });

  it("is refused when entries share their bytes, the way one small file unpacks many times over", async () => {
    expect(await unpack([...GOOD, { ...FILE, name: "files/32", sameAs: 4 }])).toBe("unsafe_zip");
  });

  it("is refused for too many files, and for a directory that claims more than it has", async () => {
    expect(await unpack(GOOD, limits({ maxEntries: 4 }))).toBe("too_many_files");
    expect(await unpack(GOOD, {}, { count: 60_000 })).toBe("not_zip");
    expect(await unpack(GOOD, {}, { wide: true, count: 10_000_000 })).toBe("too_many_files");
  });

  it("is refused when the disk hasn't room for it", async () => {
    expect(await unpack(GOOD, { freeBytes: () => Promise.resolve(1000) })).toBe("disk_full");
  });

  it("must be exactly the snapshot its manifest names", async () => {
    expect(await unpack([...PAGES, FILE])).toBe("not_a_snapshot");
    expect(await unpack([{ ...MANIFEST, data: Buffer.from("{") }, ...PAGES, FILE])).toBe(
      "not_a_snapshot",
    );
    expect(await unpack([...GOOD, { ...MANIFEST, name: "again/snapshot.json" }])).toBe(
      "not_a_snapshot",
    );
    // Something more.
    for (const name of [
      "run-me.php",
      "mapping.json",
      "items/page-0003.json",
      "items/page-3.json",
      "users/page-0001.json",
      "files/32",
      "files/31.php",
    ]) {
      expect(await unpack([...GOOD, { name, data: json([]) }]), name).toBe("unexpected_file");
    }
    // Something less, or not what it names.
    expect(await unpack([MANIFEST, ...PAGES])).toBe("incomplete_snapshot");
    expect(await unpack([MANIFEST, ...PAGES.slice(1), FILE])).toBe("incomplete_snapshot");
    const other = Buffer.from(ORIGINAL);
    other[0] = 0;
    expect(await unpack([MANIFEST, ...PAGES, { ...FILE, data: other }])).toBe(
      "incomplete_snapshot",
    );
    expect(await unpack([MANIFEST, { ...FIRST, data: json({}) }, ...PAGES.slice(1), FILE])).toBe(
      "incomplete_snapshot",
    );
  });

  it("is refused when it isn't a ZIP, is damaged, encrypted or packed another way", async () => {
    expect(await unpack(Buffer.from("not a zip at all"))).toBe("not_zip");
    expect(await unpack(Buffer.alloc(0))).toBe("not_zip");
    const good = makeZip(GOOD);
    expect(await unpack(good.subarray(0, good.length - 30))).toBe("not_zip");
    expect(await unpack([MANIFEST, ...PAGES, { ...FILE, crc: 1 }])).toBe("not_zip");
    expect(await unpack([MANIFEST, ...PAGES, { ...FILE, flags: 1 }])).toBe("unsupported_zip");
    expect(await unpack([MANIFEST, ...PAGES, { ...FILE, method: 12 }])).toBe("unsupported_zip");
  });

  it("can be stopped part way", async () => {
    const stop = new AbortController();
    expect(
      await unpack(GOOD, {
        signal: stop.signal,
        onProgress: () => {
          stop.abort();
        },
      }),
    ).toBe("stopped");
  });
});
