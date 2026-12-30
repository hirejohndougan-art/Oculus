// The file store on disk (M-002, D-086): paths from the organization and
// the content hash only, the per-file cap mid-stream with nothing left
// behind, a client that goes away, the checksum, placing over an existing
// copy (kept when it is the same, replaced when damaged or a link), and the
// refusals when opening (and opening a copy for the thumbnail decoder,
// T-072). Every byte is invented.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  statSync,
  utimesSync,
  mkdtempSync,
  readFileSync,
  readSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { newOrganizationId } from "@oculus/core";
import { RENDERING_VERSION } from "./thumbnail-worker.js";
import {
  LEASE_LOCK,
  STORE_MARKER,
  leaseGenerations,
  openFileStore,
  type FileStore,
  MAX_PIECES_PER_PERSON,
  STALE_PIECES_MS,
} from "./file-store.js";
import { hostKey } from "./lease-lock.js";

/**
 * `lstat` as the store calls it, passed through, but able to run something
 * right after a check (review 3: a FIFO renamed over a copy between the
 * check and the open).
 */
const race = vi.hoisted(() => ({
  after: undefined as ((path: string) => void) | undefined,
  /** Run just before a rename of `from` (S-079a: a file gone between the listing and the move). */
  beforeRename: undefined as ((from: string) => void) | undefined,
  /** An error `lstat` of this path throws instead of looking (S-079a). */
  lstatError: undefined as ((path: string) => Error | undefined) | undefined,
}));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  const lstat = async (path: string, ...rest: unknown[]): Promise<unknown> => {
    const failure = race.lstatError?.(path);
    if (failure !== undefined) throw failure;
    const info = await (real.lstat as (p: string, ...r: unknown[]) => Promise<unknown>)(
      path,
      ...rest,
    );
    race.after?.(path);
    return info;
  };
  const rename = async (from: string, to: string): Promise<void> => {
    race.beforeRename?.(from);
    await real.rename(from, to);
  };
  return { ...real, lstat, rename };
});

let dir: string;
let store: FileStore;
const org = newOrganizationId();

async function* chunksOf(...parts: Uint8Array[]): AsyncIterable<Uint8Array> {
  for (const part of parts) {
    await Promise.resolve();
    yield part;
  }
}

function tree(): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name));
      else out.push(relative(dir, join(d, e.name)));
    }
  };
  walk(dir);
  return out.sort();
}

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "oculus-store-test-"));
  store = await openFileStore({ dir, maxFileBytes: 10_000, maxOrganizationBytes: 50_000 });
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("openFileStore", () => {
  it("refuses a relative, missing or non-folder path and bad caps", async () => {
    await expect(openFileStore({ dir: "relative/files" })).rejects.toThrow(/absolute/);
    await expect(openFileStore({ dir: join(dir, "missing") })).rejects.toThrow(/existing/);
    const file = join(dir, "plain");
    writeFileSync(file, "x");
    await expect(openFileStore({ dir: file })).rejects.toThrow(/existing directory/);
    rmSync(file);
    await expect(openFileStore({ dir, maxFileBytes: 0 })).rejects.toThrow(RangeError);
    await expect(openFileStore({ dir, maxOrganizationBytes: 1.5 })).rejects.toThrow(RangeError);
    const defaults = await openFileStore({ dir });
    expect(defaults.maxFileBytes).toBe(2 * 1024 ** 3);
  });

  it("builds paths from an organization ID and a hash only", () => {
    const hash = "ab".repeat(32);
    expect(store.pathFor(org, hash)).toBe(join(dir, org, "sha256", "ab", hash));
    expect(() => store.pathFor("../x" as never, hash)).toThrow(TypeError);
    expect(() => store.pathFor(org, "../../etc/passwd")).toThrow(TypeError);
  });
});

describe("receive, place and discard", () => {
  it("streams, checks and places a file, then leaves no temporary file", async () => {
    const body = randomBytes(5000);
    const got = await store.receive(org, chunksOf(body.subarray(0, 100), body.subarray(100)));
    if (!got.ok) throw new Error(got.code);
    expect(got.file.sha256).toBe(sha(body));
    expect(got.file.size).toBe(5000);
    expect(Buffer.from(got.file.head).equals(body.subarray(0, 4096))).toBe(true);
    expect(await store.place(got.file)).toBe("stored");
    await store.discard(got.file);
    await store.discard(got.file);
    expect(readFileSync(store.pathFor(org, sha(body))).equals(body)).toBe(true);
    expect(tree().filter((p) => p.includes("incoming"))).toEqual([]);
    await expect(store.place(got.file)).rejects.toThrow(/Not a file this store received/);
  });

  it("stops at the cap and removes the partial file", async () => {
    const before = tree();
    let pulled = 0;
    async function* endless(): AsyncIterable<Uint8Array> {
      for (;;) {
        pulled++;
        await Promise.resolve();
        yield randomBytes(3000);
      }
    }
    const got = await store.receive(org, endless());
    expect(got).toEqual({ ok: false, code: "file_too_large" });
    expect(pulled).toBe(4);
    expect(tree()).toEqual(before);
    expect(await store.receive(org, chunksOf())).toEqual({ ok: false, code: "empty_file" });
    expect(tree()).toEqual(before);
  });

  it("removes the partial file when the client goes away or the request ends", async () => {
    const before = tree();
    async function* broken(): AsyncIterable<Uint8Array> {
      yield randomBytes(1000);
      await Promise.resolve();
      throw new Error("aborted");
    }
    await expect(store.receive(org, broken())).rejects.toThrow("aborted");
    const controller = new AbortController();
    async function* slow(): AsyncIterable<Uint8Array> {
      await Promise.resolve();
      yield randomBytes(1000);
      controller.abort(new Error("the request has ended"));
      yield randomBytes(1000);
    }
    await expect(store.receive(org, slow(), { signal: controller.signal })).rejects.toThrow();
    expect(tree()).toEqual(before);
  });

  it("keeps an identical copy, and replaces a damaged one or a link in its place", async () => {
    const body = randomBytes(2000);
    const first = await store.receive(org, chunksOf(body));
    if (!first.ok) throw new Error(first.code);
    expect(await store.place(first.file)).toBe("stored");
    await store.discard(first.file);
    const again = await store.receive(org, chunksOf(body));
    if (!again.ok) throw new Error(again.code);
    // Kept by the hash taken before the lock (S-171: place hashes nothing).
    expect(await store.place(again.file, await store.inspect(again.file))).toBe("already_stored");
    await store.discard(again.file);

    const target = store.pathFor(org, sha(body));
    writeFileSync(target, Buffer.alloc(2000));
    const repair = await store.receive(org, chunksOf(body));
    if (!repair.ok) throw new Error(repair.code);
    expect(await store.place(repair.file)).toBe("stored");
    await store.discard(repair.file);
    expect(readFileSync(target).equals(body)).toBe(true);

    // A link planted at the content path is replaced, never followed.
    const outside = join(dir, "outside.txt");
    writeFileSync(outside, "untouched");
    rmSync(target);
    symlinkSync(outside, target);
    const relink = await store.receive(org, chunksOf(body));
    if (!relink.ok) throw new Error(relink.code);
    expect(await store.place(relink.file)).toBe("stored");
    await store.discard(relink.file);
    expect(lstatSync(target).isSymbolicLink()).toBe(false);
    expect(readFileSync(outside, "utf8")).toBe("untouched");
    expect(existsSync(target)).toBe(true);
  });

  it("refuses chunks that aren't bytes", async () => {
    async function* strings(): AsyncIterable<Uint8Array> {
      await Promise.resolve();
      yield "text" as unknown as Uint8Array;
    }
    await expect(store.receive(org, strings())).rejects.toThrow(TypeError);
    expect(tree().filter((p) => p.includes("incoming"))).toEqual([]);
  });
});

describe("the safety and limits added after review", () => {
  it("refuses a root writable by group or others", async () => {
    const open = mkdtempSync(join(tmpdir(), "oculus-store-open-"));
    chmodSync(open, 0o777);
    await expect(openFileStore({ dir: open })).rejects.toThrow(/writable by it alone/);
    chmodSync(open, 0o770);
    await expect(openFileStore({ dir: open })).rejects.toThrow(/writable by it alone/);
    chmodSync(open, 0o700);
    await expect(openFileStore({ dir: open })).resolves.toBeDefined();
    rmSync(open, { recursive: true, force: true });
  });

  it("never follows a link planted for a folder below the root", async () => {
    const other = newOrganizationId();
    const outside = mkdtempSync(join(tmpdir(), "oculus-store-outside-"));
    mkdirSync(join(dir, other));
    symlinkSync(outside, join(dir, other, "incoming"));
    await expect(store.receive(other, chunksOf(randomBytes(10)))).rejects.toThrow(/plain folder/);
    expect(readdirSync(outside)).toEqual([]);
    rmSync(join(dir, other, "incoming"));
    // A folder writable by others is refused too.
    mkdirSync(join(dir, other, "incoming"));
    chmodSync(join(dir, other, "incoming"), 0o777);
    await expect(store.receive(other, chunksOf(randomBytes(10)))).rejects.toThrow(/plain folder/);
    rmSync(join(dir, other), { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });

  it("leaves a stored copy with one link, and replaces a copy with another link to it", async () => {
    const body = randomBytes(3000);
    const got = await store.receive(org, chunksOf(body));
    if (!got.ok) throw new Error(got.code);
    expect(await store.place(got.file)).toBe("stored");
    const target = store.pathFor(org, sha(body));
    expect(statSync(target).nlink).toBe(1);
    expect(tree().filter((p) => p.includes("incoming"))).toEqual([]);
    await store.discard(got.file);
    // Someone keeps a second link to the copy (to change it later in place).
    const planted = join(dir, "planted-link");
    linkSync(target, planted);
    const again = await store.receive(org, chunksOf(body));
    if (!again.ok) throw new Error(again.code);
    expect(await store.place(again.file)).toBe("stored");
    await store.discard(again.file);
    expect(statSync(target).nlink).toBe(1);
    rmSync(planted);
  });

  it("counts every upload of an organization in flight against its total", async () => {
    const small = await openFileStore({ dir, maxFileBytes: 10_000, maxOrganizationBytes: 6_000 });
    const other = newOrganizationId();
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => {
      release = r;
    });
    async function* slowFirst(): AsyncIterable<Uint8Array> {
      yield randomBytes(4000);
      await held;
    }
    const first = small.receive(other, slowFirst(), { usedBytes: 0 });
    await new Promise((r) => setTimeout(r, 20));
    // While 4,000 bytes are in flight, 3,000 more don't fit in 6,000.
    expect(await small.receive(other, chunksOf(randomBytes(3000)), { usedBytes: 0 })).toEqual({
      ok: false,
      code: "quota_exceeded",
    });
    release();
    const done = await first;
    if (!done.ok) throw new Error(done.code);
    // Released when discarded: now it fits.
    await small.discard(done.file);
    const later = await small.receive(other, chunksOf(randomBytes(3000)), { usedBytes: 0 });
    expect(later.ok).toBe(true);
    if (later.ok) await small.discard(later.file);
    // What the organization stores counts too.
    expect(await small.receive(other, chunksOf(randomBytes(3000)), { usedBytes: 4000 })).toEqual({
      ok: false,
      code: "quota_exceeded",
    });
    expect(tree().filter((p) => p.includes("incoming") && p.includes(other))).toEqual([]);
  });

  it("refuses when the disk would drop below the free-space floor", async () => {
    let free = 10 * 1024 * 1024 * 1024;
    const total = 100 * 1024 * 1024 * 1024;
    const watched = await openFileStore({
      dir,
      freeSpace: () => Promise.resolve({ free, total }),
    });
    expect(await watched.lowOnSpace(0)).toBe(false);
    // The floor: 5% of 100 GiB is 5 GiB, more than 2 GiB, so 2 GiB.
    expect(await watched.lowOnSpace(8 * 1024 * 1024 * 1024 + 1)).toBe(true);
    free = 1024 * 1024 * 1024;
    expect(await watched.receive(org, chunksOf(randomBytes(10)))).toEqual({
      ok: false,
      code: "disk_full",
    });
    const configured = await openFileStore({
      dir,
      minFreeBytes: 0,
      freeSpace: () => Promise.resolve({ free: 0, total }),
    });
    expect(await configured.lowOnSpace(1)).toBe(false);
  });

  it("sweeps old temporary files and removes copies on request, never fresh ones", async () => {
    const other = newOrganizationId();
    const incoming = join(dir, other, "incoming");
    mkdirSync(incoming, { recursive: true, mode: 0o700 });
    writeFileSync(join(incoming, "old.part"), "x");
    writeFileSync(join(incoming, "new.part"), "x");
    writeFileSync(join(incoming, "other.txt"), "x");
    const past = new Date(Date.now() - 3 * 3600_000);
    utimesSync(join(incoming, "old.part"), past, past);
    expect(await store.staleIncoming(3600_000)).toBe(1);
    expect(readdirSync(incoming).sort()).toEqual(["new.part", "other.txt"]);
    const body = randomBytes(100);
    const got = await store.receive(other, chunksOf(body));
    if (!got.ok) throw new Error(got.code);
    await store.place(got.file);
    await store.discard(got.file);
    expect(await store.organizations()).toContain(other);
    expect(await store.contents(other)).toEqual([sha(body)]);
    rmSync(join(dir, other), { recursive: true, force: true });
  });
});

describe("the second review's changes", () => {
  it("writes, replaces and reads the marker with its epoch, never over an existing one", async () => {
    const fresh = mkdtempSync(join(tmpdir(), "oculus-store-marker-"));
    const own = await openFileStore({ dir: fresh });
    expect(await own.isEmpty()).toBe(true);
    expect(await own.readMarker()).toBeUndefined();
    expect(await own.markerAge()).toBeUndefined();
    const id = "11111111-2222-4333-8444-555555555555";
    const epoch = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    await own.writeMarker({ storeId: id, database: "7001:16384", epoch });
    expect(await own.readMarker()).toEqual({ storeId: id, database: "7001:16384", epoch });
    expect(statSync(join(fresh, STORE_MARKER)).mode & 0o777).toBe(0o600);
    await expect(
      own.writeMarker({ storeId: id, database: "7001:16384", epoch: id }),
    ).rejects.toThrow();
    expect((await own.readMarker())?.epoch).toBe(epoch);
    const next = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";
    await own.replaceMarker({ storeId: id, database: "7001:16384", epoch: next });
    expect((await own.readMarker())?.epoch).toBe(next);
    const age = await own.markerAge();
    expect(age).toBeGreaterThanOrEqual(0);
    expect(age).toBeLessThan(60_000);
    const past = new Date(Date.now() - 2 * 3600_000);
    utimesSync(join(fresh, STORE_MARKER), past, past);
    expect(await own.markerAge()).toBeGreaterThan(3600_000);
    expect(await own.markerInProgress()).toBe(false);
    // A marker that isn't one is an error, never taken as one.
    writeFileSync(join(fresh, STORE_MARKER), "../../etc\n");
    await expect(own.readMarker()).rejects.toThrow(/can't be read/);
    writeFileSync(join(fresh, STORE_MARKER), `${id}\n7001:20000\nnot-an-epoch\n`);
    await expect(own.readMarker()).rejects.toThrow(/can't be read/);
    writeFileSync(join(fresh, STORE_MARKER), `${id}\n`);
    expect(await own.readMarker()).toEqual({ storeId: id });
    // Another server's marker being written shows as in progress.
    writeFileSync(join(fresh, `${STORE_MARKER}.0123456789abcdef`), "");
    expect(await own.markerInProgress()).toBe(true);
    rmSync(join(fresh, `${STORE_MARKER}.0123456789abcdef`));
    expect(own.boundTo()).toBeUndefined();
    own.bind(id);
    expect(own.boundTo()).toBe(id);
    expect(() => {
      own.bind("../not-an-id");
    }).toThrow(TypeError);
    rmSync(fresh, { recursive: true, force: true });
  });

  it("lets servers of one database share the folder and refuses a second database's", async () => {
    const fresh = mkdtempSync(join(tmpdir(), "oculus-store-servers-"));
    const own = await openFileStore({ dir: fresh });
    const folder = join(fresh, ".oculus-servers");
    const notes = (): string[] => readdirSync(folder).sort();
    const first = await own.claimServer("7001:16384|oculus|5432");
    expect(first.ok).toBe(true);
    expect(notes()).toHaveLength(1);
    // The same database (this process stands in for a second server of it).
    const same = await own.claimServer("7001:16384|oculus|5432");
    expect(same.ok).toBe(true);
    expect(notes()).toHaveLength(2);
    // Another database in this very process: refused, and its note gone.
    expect((await own.claimServer("7001:20000|copy|5432")).ok).toBe(false);
    expect(notes()).toHaveLength(2);
    if (same.ok) same.release();
    // Another live server with another database: a stand-in note for the
    // parent process, which is alive. Refused, and nothing of ours is left.
    const host = hostname()
      .replace(/[^A-Za-z0-9.-]/g, "_")
      .slice(0, 100);
    const theirs = join(folder, `${host}-${String(process.ppid)}-0123456789abcdef`);
    writeFileSync(theirs, "7001:20000|copy|5432\n");
    const before = notes();
    expect((await own.claimServer("7001:16384|oculus|5432")).ok).toBe(false);
    expect(notes()).toEqual(before);
    // A note being written (its temporary name) is not read as one.
    rmSync(theirs);
    writeFileSync(join(folder, `.${host}-${String(process.ppid)}-0123456789abcdef.tmp`), "");
    const meanwhile = await own.claimServer("7001:16384|oculus|5432");
    expect(meanwhile.ok).toBe(true);
    if (meanwhile.ok) meanwhile.release();
    rmSync(join(folder, `.${host}-${String(process.ppid)}-0123456789abcdef.tmp`));
    // A server that has gone doesn't count, nor a note of this process's
    // PID that this process doesn't hold (left by an earlier process).
    const gone = join(folder, `${host}-999999999-0123456789abcdef`);
    const earlier = join(folder, `${host}-${String(process.pid)}-fedcba9876543210`);
    // (Notes say which host, boot and PID namespace their PID belongs to.)
    writeFileSync(gone, `7001:20000|copy|5432\n${hostKey() ?? "-"}\n`);
    writeFileSync(earlier, `7001:20000|copy|5432\n${hostKey() ?? "-"}\n`);
    const later = await own.claimServer("7001:16384|oculus|5432");
    expect(later.ok).toBe(true);
    expect(existsSync(gone)).toBe(false);
    expect(existsSync(earlier)).toBe(false);
    if (later.ok) later.release();
    // A note from another PID namespace (another container): its PID means
    // nothing here, so only its age counts. Fresh, it refuses; 30 minutes
    // still, it is gone (S-052 third review).
    const elsewhere = join(folder, `${host}-1-0123456789abcdef`);
    writeFileSync(elsewhere, "7001:20000|copy|5432\nhost|other-boot|pid:[1]\n");
    expect((await own.claimServer("7001:16384|oculus|5432")).ok).toBe(false);
    const old = new Date(Date.now() - 31 * 60_000);
    utimesSync(elsewhere, old, old);
    const after = await own.claimServer("7001:16384|oculus|5432");
    expect(after.ok).toBe(true);
    expect(existsSync(elsewhere)).toBe(false);
    if (after.ok) after.release();
    if (first.ok) first.release();
    expect(notes()).toEqual([]);
    expect(await own.isEmpty()).toBe(true);
    rmSync(fresh, { recursive: true, force: true });
  });

  it("touches a stored copy by the file system's clock, and only a plain copy of its own", async () => {
    const fresh = mkdtempSync(join(tmpdir(), "oculus-store-touch-"));
    const own = await openFileStore({ dir: fresh });
    const org = newOrganizationId();
    const got = await own.receive(org, chunksOf(Buffer.from("touched")));
    if (!got.ok) throw new Error(got.code);
    await own.place(got.file);
    const path = own.pathFor(org, got.file.sha256);
    const past = new Date(Date.now() - 30 * 86_400_000);
    utimesSync(path, past, past);
    expect(await own.touch(org, got.file.sha256)).toBe("touched");
    expect(Date.now() - statSync(path).mtimeMs).toBeLessThan(60_000);
    // None there.
    expect(await own.touch(org, "0".repeat(64))).toBe("missing");
    // A link where the copy should be is never followed.
    const target = join(fresh, "elsewhere");
    writeFileSync(target, "x");
    utimesSync(target, past, past);
    const linked = "a".repeat(64);
    mkdirSync(dirname(own.pathFor(org, linked)), { recursive: true });
    symlinkSync(target, own.pathFor(org, linked));
    expect(await own.touch(org, linked)).toBe("missing");
    expect(Date.now() - lstatSync(target).mtimeMs).toBeGreaterThan(86_400_000);
    rmSync(fresh, { recursive: true, force: true });
  });

  it("forgets refusals the decoder made before it read large JPEGs (T-074a)", async () => {
    const fresh = mkdtempSync(join(tmpdir(), "oculus-store-none-"));
    const own = await openFileStore({ dir: fresh });
    const o = newOrganizationId();
    // A stored copy first: a thumbnail is kept only beside its copy (S-079a).
    const got = await own.receive(o, chunksOf(Buffer.from("an invented file no decoder reads")));
    if (!got.ok) throw new Error(got.code);
    expect(await own.place(got.file)).toBe("stored");
    const hash = got.file.sha256;
    await own.writeThumbnail(o, hash, "small", "none");
    const folder = join(fresh, o, "thumbnails", "small", hash.slice(0, 2));
    expect(readdirSync(folder)).toEqual([`${hash}.v2.none`]);
    expect(await own.readThumbnail(o, hash, "small")).toBe("none");
    // An older install's marker alone: not remembered, so it is tried again.
    rmSync(join(folder, `${hash}.v2.none`));
    writeFileSync(join(folder, `${hash}.v1.none`), "", { mode: 0o600 });
    expect(await own.readThumbnail(o, hash, "small")).toBeUndefined();
    rmSync(fresh, { recursive: true, force: true });
  });

  it("never leaves a thumbnail behind that finished after its copy was trashed (S-079a)", async () => {
    // A thumbnail being made while the purge trashed its copy was written
    // afterwards, and nothing ever removed it: a picture of a file the
    // organization had deleted, kept for good.
    const fresh = mkdtempSync(join(tmpdir(), "oculus-store-late-"));
    const own = await openFileStore({ dir: fresh });
    const o = newOrganizationId();
    const keep = async (body: Buffer): Promise<string> => {
      const got = await own.receive(o, chunksOf(body));
      if (!got.ok) throw new Error(got.code);
      expect(await own.place(got.file)).toBe("stored");
      return got.file.sha256;
    };
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const gone = await keep(Buffer.from("an invented file, soon removed"));
    const stays = await keep(Buffer.from("an invented file that stays"));
    // Same folder for both names, whatever the hashes: checked by listing every size's.
    const names = (): string[] =>
      ["small", "medium"].flatMap((size) => {
        const base = join(fresh, o, "thumbnails", size);
        if (!existsSync(base)) return [];
        return readdirSync(base).flatMap((sub) => readdirSync(join(base, sub)));
      });
    await own.writeThumbnail(o, gone, "small", jpeg);
    const stamp = await own.copyStamp(o, gone);
    if (stamp === undefined) throw new Error("no stamp");
    expect(await own.trashContent(o, gone, stamp.mtimeNs)).toBe("trashed");
    expect(names()).toEqual([]);
    // Each kind of late write, after the copy has gone: none stays, and none is read back.
    await own.writeThumbnail(o, gone, "small", jpeg);
    await own.writeThumbnail(o, gone, "medium", "none");
    await own.writeThumbnail(o, gone, "medium", "timeout");
    expect(names()).toEqual([]);
    expect(await own.readThumbnail(o, gone, "small")).toBeUndefined();
    expect(await own.readThumbnail(o, gone, "medium")).toBeUndefined();
    // The trash holds only what was there when the copy was moved.
    expect(readdirSync(join(fresh, o, "trash", gone)).sort()).toEqual([
      "content",
      "marked",
      `thumbnail-small-${RENDERING_VERSION}.jpg`,
    ]);
    // While the copy is there, a thumbnail stays; another content's late write doesn't touch it.
    await own.writeThumbnail(o, stays, "small", jpeg);
    await own.writeThumbnail(o, gone, "small", jpeg);
    expect(names()).toEqual([`${stays}.${RENDERING_VERSION}.jpg`]);
    const read = await own.readThumbnail(o, stays, "small");
    expect(read instanceof Uint8Array && Buffer.from(read).equals(jpeg)).toBe(true);

    // Review: the late thumbnail takes itself out between the purge's
    // listing of the folder and its move. The purge carries on (it threw
    // here, with the copy already in the trash, and the whole run stopped).
    const racing = await keep(Buffer.from("an invented file trashed while its thumbnail is made"));
    await own.writeThumbnail(o, racing, "small", jpeg);
    const racingStamp = await own.copyStamp(o, racing);
    if (racingStamp === undefined) throw new Error("no stamp");
    const thumbnail = join(
      fresh,
      o,
      "thumbnails",
      "small",
      racing.slice(0, 2),
      `${racing}.${RENDERING_VERSION}.jpg`,
    );
    let removed = false;
    race.beforeRename = (from) => {
      if (from !== thumbnail) return;
      rmSync(thumbnail);
      removed = true;
    };
    try {
      expect(await own.trashContent(o, racing, racingStamp.mtimeNs)).toBe("trashed");
    } finally {
      race.beforeRename = undefined;
    }
    expect(removed).toBe(true);
    expect(readdirSync(join(fresh, o, "trash", racing)).sort()).toEqual(["content", "marked"]);

    // Review: a copy that is there but can't be looked at just now (a
    // permission or disk error) isn't taken for gone: its thumbnail stays.
    race.lstatError = (path) =>
      path === own.pathFor(o, stays)
        ? Object.assign(new Error("invented"), { code: "EACCES" })
        : undefined;
    try {
      await own.writeThumbnail(o, stays, "medium", "none");
    } finally {
      race.lstatError = undefined;
    }
    expect(await own.readThumbnail(o, stays, "medium")).toBe("none");
    rmSync(fresh, { recursive: true, force: true });
  });

  it("names thumbnails by the rendering version and never reads one made the old way (S-079b)", async () => {
    const fresh = mkdtempSync(join(tmpdir(), "oculus-store-version-"));
    const own = await openFileStore({ dir: fresh });
    const o = newOrganizationId();
    // A stored copy: a thumbnail of content that isn't there removes itself (S-079a).
    const got = await own.receive(
      o,
      chunksOf(Buffer.from("an invented file with an old thumbnail")),
    );
    if (!got.ok) throw new Error(got.code);
    expect(await own.place(got.file)).toBe("stored");
    const hash = got.file.sha256;
    const folder = join(fresh, o, "thumbnails", "small", hash.slice(0, 2));
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    // An older install's thumbnail: a plain JPEG, never served now.
    const old = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    writeFileSync(join(folder, `${hash}.v1.jpg`), old, { mode: 0o600 });
    expect(await own.readThumbnail(o, hash, "small")).toBeUndefined();
    const made = new Uint8Array([0xff, 0xd8, 0x00, 0xff, 0xd9]);
    await own.writeThumbnail(o, hash, "small", made);
    expect(readdirSync(folder).sort()).toEqual([
      `${hash}.${RENDERING_VERSION}.jpg`,
      `${hash}.v1.jpg`,
    ]);
    expect(Buffer.from((await own.readThumbnail(o, hash, "small")) as Uint8Array)).toEqual(
      Buffer.from(made),
    );
    rmSync(fresh, { recursive: true, force: true });
  });

  it("opens a stored copy as a descriptor for the decoder process, and only a plain copy of its own (T-072)", async () => {
    const fresh = mkdtempSync(join(tmpdir(), "oculus-store-fd-"));
    const own = await openFileStore({ dir: fresh });
    const org = newOrganizationId();
    const body = Buffer.from("invented stored bytes");
    const got = await own.receive(org, chunksOf(body));
    if (!got.ok) throw new Error(got.code);
    await own.place(got.file);
    const fd = await own.openContentDescriptor(org, got.file.sha256, body.length);
    if (fd === undefined) throw new Error("not opened");
    const back = Buffer.alloc(body.length);
    expect(readSync(fd, back, 0, back.length, 0)).toBe(body.length);
    expect(back.equals(body)).toBe(true);
    closeSync(fd);
    // The wrong size, none there, or a link where the copy should be: nothing opened.
    expect(await own.openContentDescriptor(org, got.file.sha256, body.length + 1)).toBeUndefined();
    expect(await own.openContentDescriptor(org, "0".repeat(64), 1)).toBeUndefined();
    const target = join(fresh, "elsewhere");
    writeFileSync(target, body);
    const linked = "b".repeat(64);
    mkdirSync(dirname(own.pathFor(org, linked)), { recursive: true });
    symlinkSync(target, own.pathFor(org, linked));
    expect(await own.openContentDescriptor(org, linked, body.length)).toBeUndefined();
    rmSync(fresh, { recursive: true, force: true });
  });

  // S-101b: the open ran on the main thread when the reply went out
  // (openSync), so a storage mount that had stopped answering stopped every
  // request of the server, not just this download.
  it("opens a download's copy off the main thread: nothing is opened until the stream is read, and a link put in its place is refused", async () => {
    const fresh = mkdtempSync(join(tmpdir(), "oculus-store-open-"));
    try {
      const own = await openFileStore({ dir: fresh });
      const org = newOrganizationId();
      const body = Buffer.from("invented bytes read through an asynchronous open");
      const got = await own.receive(org, chunksOf(body));
      if (!got.ok) throw new Error(got.code);
      await own.place(got.file);
      const opener = await own.openContent(org, got.file.sha256, body.length);
      if (opener === undefined) throw new Error("not opened");
      const stream = opener() as ReturnType<typeof opener> & { pending?: boolean };
      // The opener has returned and no descriptor exists yet.
      expect(stream.pending).toBe(true);
      const read: Buffer[] = [];
      for await (const chunk of stream) read.push(chunk as Buffer);
      expect(Buffer.concat(read).equals(body)).toBe(true);

      // After the check, a link to another file takes the copy's place: the
      // open doesn't follow it, and the stream fails before any byte.
      const again = await own.openContent(org, got.file.sha256, body.length);
      if (again === undefined) throw new Error("not opened");
      const copy = own.pathFor(org, got.file.sha256);
      const elsewhere = join(fresh, "elsewhere");
      writeFileSync(elsewhere, "someone else's bytes");
      rmSync(copy);
      symlinkSync(elsewhere, copy);
      const outcome = await new Promise<unknown>((resolve) => {
        const linked = again();
        linked.once("error", resolve);
        linked.once("data", () => {
          resolve("read something");
        });
      });
      expect(outcome).toBeInstanceOf(Error);
      expect((outcome as NodeJS.ErrnoException).code).toBe("ELOOP");
    } finally {
      rmSync(fresh, { recursive: true, force: true });
    }
  });

  // T-141a: a played recording's byte range reads just those bytes.
  it("opens one slice of a stored copy, and refuses a slice outside it before opening anything", async () => {
    const fresh = mkdtempSync(join(tmpdir(), "oculus-store-slice-"));
    try {
      const own = await openFileStore({ dir: fresh });
      const org = newOrganizationId();
      const body = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));
      const got = await own.receive(org, chunksOf(body));
      if (!got.ok) throw new Error(got.code);
      await own.place(got.file);
      const opener = await own.openContent(org, got.file.sha256, body.length);
      if (opener === undefined) throw new Error("not opened");
      for (const [start, end] of [
        [0, 0],
        [10, 19],
        [999, 999],
        [0, 999],
      ] as const) {
        const read: Buffer[] = [];
        for await (const chunk of opener({ start, end })) read.push(chunk as Buffer);
        expect(Buffer.concat(read).equals(body.subarray(start, end + 1))).toBe(true);
      }
      for (const slice of [
        { start: -1, end: 5 },
        { start: 5, end: 4 },
        { start: 0, end: 1000 },
        { start: 1000, end: 1000 },
        { start: 0.5, end: 3 },
        { start: 0, end: Number.NaN },
      ]) {
        expect(() => opener(slice), JSON.stringify(slice)).toThrow(/lies within it/);
      }
    } finally {
      rmSync(fresh, { recursive: true, force: true });
    }
  });

  it("never hangs on a FIFO renamed over a copy after its check, downloading or decoding (review 3)", async () => {
    const fresh = mkdtempSync(join(tmpdir(), "oculus-store-race-"));
    const own = await openFileStore({ dir: fresh });
    const org = newOrganizationId();
    const body = Buffer.from("invented bytes about to be swapped");
    const got = await own.receive(org, chunksOf(body));
    if (!got.ok) throw new Error(got.code);
    await own.place(got.file);
    const copy = own.pathFor(org, got.file.sha256);
    const fifo = join(fresh, "a-fifo");
    if (spawnSync("mkfifo", [fifo]).status !== 0) {
      rmSync(fresh, { recursive: true, force: true });
      return;
    }
    // Right after the copy's own check, a FIFO takes its place.
    const swapAfterCheck = (): void => {
      race.after = (path) => {
        if (path !== copy) return;
        race.after = undefined;
        renameSync(fifo, copy);
      };
    };
    try {
      swapAfterCheck();
      let at = Date.now();
      expect(await own.openContentDescriptor(org, got.file.sha256, body.length)).toBeUndefined();
      expect(Date.now() - at).toBeLessThan(2000);
      // The swap did happen, between the check and the open.
      expect(race.after).toBeUndefined();
      // The same for a download: the check passes, the open finds the FIFO and refuses it.
      renameSync(copy, fifo);
      writeFileSync(copy, body, { mode: 0o600 });
      swapAfterCheck();
      const opener = await own.openContent(org, got.file.sha256, body.length);
      expect(opener).toBeDefined();
      expect(race.after).toBeUndefined();
      at = Date.now();
      // The open is asynchronous since S-101b: the refusal is the stream's
      // error, before a byte is read, and nothing waits on the FIFO.
      const refused = await new Promise<unknown>((resolve) => {
        const stream = opener?.();
        if (stream === undefined) {
          resolve(undefined);
          return;
        }
        stream.once("error", resolve);
        stream.once("data", () => {
          resolve("read something");
        });
        stream.once("end", () => {
          resolve("ended");
        });
      });
      expect(refused).toBeInstanceOf(Error);
      expect((refused as Error).message).toBe("Not a plain file.");
      expect(Date.now() - at).toBeLessThan(2000);
    } finally {
      race.after = undefined;
      rmSync(fresh, { recursive: true, force: true });
    }
  });

  it("holds declared lengths against the free-space floor, so uploads starting together can't overshoot", async () => {
    const MiB = 1024 * 1024;
    const tight = await openFileStore({
      dir,
      minFreeBytes: 100 * MiB,
      // 150 MiB free above a 100 MiB floor: room for one 30 MiB upload, not two.
      freeSpace: () => Promise.resolve({ free: 150 * MiB, total: 1000 * MiB }),
    });
    const other = newOrganizationId();
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => {
      release = r;
    });
    async function* waits(): AsyncIterable<Uint8Array> {
      yield randomBytes(10);
      await held;
    }
    const first = tight.receive(other, waits(), { declaredBytes: 30 * MiB });
    await new Promise((r) => setTimeout(r, 20));
    // 30 MiB already reserved: another 30 would leave 90 MiB, under the floor.
    expect(
      await tight.receive(other, chunksOf(randomBytes(10)), { declaredBytes: 30 * MiB }),
    ).toEqual({ ok: false, code: "disk_full" });
    release();
    const done = await first;
    if (done.ok) await tight.discard(done.file);
    // Released: now it fits.
    const later = await tight.receive(other, chunksOf(randomBytes(10)), {
      declaredBytes: 30 * MiB,
    });
    expect(later.ok).toBe(true);
    if (later.ok) await tight.discard(later.file);
    rmSync(join(dir, other), { recursive: true, force: true });
  });

  it("never sweeps a temporary file it is still writing, and moves copies to the trash before deleting them", async () => {
    const other = newOrganizationId();
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => {
      release = r;
    });
    async function* waits(): AsyncIterable<Uint8Array> {
      yield randomBytes(10);
      await held;
    }
    const writing = store.receive(other, waits());
    await new Promise((r) => setTimeout(r, 20));
    // Even with a maximum age of 0, the upload in progress stays.
    expect(await store.staleIncoming(0)).toBe(0);
    release();
    const done = await writing;
    if (!done.ok) throw new Error(done.code);
    expect(await store.place(done.file)).toBe("stored");
    await store.discard(done.file);
    const listed = await store.listContents(other);
    expect(listed).toEqual({ hashes: [done.file.sha256], skipped: 0 });
    const hash = done.file.sha256;
    // The purge's two steps (S-052): only while the copy's time is the one given.
    const stamp = await store.copyStamp(other, hash);
    if (stamp === undefined) throw new Error("no stamp");
    expect(stamp.size).toBe(done.file.size);
    expect(await store.trashContent(other, hash, stamp.mtimeNs + 1n)).toBe("changed");
    expect(await store.contents(other)).toEqual([hash]);
    await store.writeThumbnail(other, hash, "small", "none");
    expect(await store.trashContent(other, hash, stamp.mtimeNs)).toBe("trashed");
    expect(await store.contents(other)).toEqual([]);
    expect(await store.readThumbnail(other, hash, "small")).toBeUndefined();
    const [entry] = await store.trashEntries(other);
    expect(entry).toMatchObject({ sha256: hash, size: done.file.size, mtimeNs: stamp.mtimeNs });
    expect(Number.isFinite(entry?.markedMs)).toBe(true);
    expect(readdirSync(join(dir, other, "trash", hash)).sort()).toEqual([
      "content",
      "marked",
      "thumbnail-small-v2.none",
    ]);
    expect(await store.trashContent(other, hash, stamp.mtimeNs)).toBe("missing");
    // Put back: the same bytes, the same time.
    expect(await store.restoreFromTrash(other, hash)).toBe("restored");
    expect((await store.copyStamp(other, hash))?.mtimeNs).toBe(stamp.mtimeNs);
    expect(existsSync(join(dir, other, "trash", hash))).toBe(false);
    expect(await store.restoreFromTrash(other, hash)).toBe("none");
    // Trashed again, then deleted only with the right time.
    expect(await store.trashContent(other, hash, stamp.mtimeNs)).toBe("trashed");
    expect(await store.deleteTrashed(other, hash, stamp.mtimeNs - 1n)).toBe("changed");
    expect(await store.deleteTrashed(other, hash, stamp.mtimeNs)).toBe("deleted");
    expect(await store.deleteTrashed(other, hash, stamp.mtimeNs)).toBe("missing");
    expect(await store.trashEntries(other)).toEqual([]);
    expect(tree().filter((p) => p.includes(other) && !p.includes("incoming"))).toEqual([]);
    // Something that isn't a regular file at a content path is counted, never moved.
    mkdirSync(join(dir, other, "sha256", "ef", "ef".repeat(32)), { recursive: true });
    expect(await store.listContents(other)).toEqual({ hashes: [], skipped: 1 });
    expect(await store.copyStamp(other, "ef".repeat(32))).toBeUndefined();
    expect(await store.trashContent(other, "ef".repeat(32), 0n)).toBe("changed");
    expect(existsSync(join(dir, other, "sha256", "ef", "ef".repeat(32)))).toBe(true);
    rmSync(join(dir, other), { recursive: true, force: true });
  });

  it("puts a trashed copy back for an upload, or drops it when the same content is stored again", async () => {
    const other = newOrganizationId();
    const body = randomBytes(300);
    const first = await store.receive(other, chunksOf(body));
    if (!first.ok) throw new Error(first.code);
    await store.place(first.file);
    await store.discard(first.file);
    const stamp = await store.copyStamp(other, sha(body));
    if (stamp === undefined) throw new Error("no stamp");
    expect(await store.trashContent(other, sha(body), stamp.mtimeNs)).toBe("trashed");
    // An upload placed the same bytes again meanwhile: the trashed copy goes.
    const again = await store.receive(other, chunksOf(body));
    if (!again.ok) throw new Error(again.code);
    expect(await store.place(again.file)).toBe("stored");
    await store.discard(again.file);
    expect(await store.restoreFromTrash(other, sha(body))).toBe("already_stored");
    expect(readFileSync(store.pathFor(other, sha(body))).equals(body)).toBe(true);
    expect(existsSync(join(dir, other, "trash", sha(body)))).toBe(false);
    rmSync(join(dir, other), { recursive: true, force: true });
  });
});

describe("the S-052 review's store changes", () => {
  it("keeps sub-second times (the purge's self-test), and every touch changes a copy's time", async () => {
    expect(await store.mtimeSelfTest()).toBe(true);
    expect(readdirSync(dir).filter((n) => n.startsWith(".mtime-"))).toEqual([]);
    const other = newOrganizationId();
    const body = randomBytes(64);
    const got = await store.receive(other, chunksOf(body));
    if (!got.ok) throw new Error(got.code);
    await store.place(got.file);
    await store.discard(got.file);
    const time = () => lstatSync(store.pathFor(other, sha(body)), { bigint: true }).mtimeNs;
    let before = time();
    for (let i = 0; i < 5; i++) {
      expect(await store.touch(other, sha(body))).toBe("touched");
      expect(time()).not.toBe(before);
      before = time();
    }
    rmSync(join(dir, other), { recursive: true, force: true });
  });

  it("takes the lease lock one at a time, and takes over a lock its holder left", async () => {
    const order: string[] = [];
    let release: () => void = () => undefined;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const first = store.withLeaseLock(async () => {
      order.push("first in");
      await held;
      order.push("first out");
    });
    await new Promise((r) => setTimeout(r, 30));
    const second = store.withLeaseLock(() => {
      order.push("second");
      return Promise.resolve(7);
    });
    await new Promise((r) => setTimeout(r, 150));
    expect(order).toEqual(["first in"]);
    release();
    expect(await second).toBe(7);
    await first;
    expect(order).toEqual(["first in", "first out", "second"]);
    // Released: its generation says so.
    expect(readFileSync(await current(dir), "utf8")).toBe("released\n");
    // A lock left by a process on this host that is gone.
    writeFileSync(await next(dir), `${hostKey() ?? "-"}\n999999999\nabcd\n`);
    expect(await store.withLeaseLock(() => Promise.resolve("taken"))).toBe("taken");
    // A lock from elsewhere, older than two minutes by the file system's clock.
    const elsewhere = await next(dir);
    writeFileSync(elsewhere, "another-host\n12\nabcd\n");
    const old = new Date(Date.now() - 5 * 60_000);
    utimesSync(elsewhere, old, old);
    expect(await store.withLeaseLock(() => Promise.resolve("taken"))).toBe("taken");
    // A holder deletes only the generations below its own.
    expect((await leaseGenerations(dir)).length).toBe(1);
    // Nor are lock files counted as the folder's content.
    const empty = mkdtempSync(join(tmpdir(), "oculus-store-lock-"));
    writeFileSync(join(empty, `${LEASE_LOCK}.1`), "x");
    // Nor a clock probe a crash left (L-d).
    writeFileSync(join(empty, ".now-0123456789abcdef"), "");
    writeFileSync(join(empty, ".mtime-0123456789abcdef"), "");
    expect(await (await openFileStore({ dir: empty })).isEmpty()).toBe(true);
    rmSync(empty, { recursive: true, force: true });
  });

  it("reports a trashed copy with a second link as stuck and never deletes or moves it", async () => {
    const other = newOrganizationId();
    const body = randomBytes(80);
    const got = await store.receive(other, chunksOf(body));
    if (!got.ok) throw new Error(got.code);
    await store.place(got.file);
    await store.discard(got.file);
    const stamp = await store.copyStamp(other, sha(body));
    if (stamp === undefined) throw new Error("no stamp");
    expect(await store.trashContent(other, sha(body), stamp.mtimeNs)).toBe("trashed");
    const trashed = join(dir, other, "trash", sha(body), "content");
    const extra = join(dir, other, "kept-elsewhere");
    linkSync(trashed, extra);
    expect(await store.trashEntries(other)).toEqual([
      expect.objectContaining({ sha256: sha(body), stuck: true, size: body.length }),
    ]);
    expect(await store.deleteTrashed(other, sha(body), stamp.mtimeNs)).toBe("changed");
    expect(await store.restoreFromTrash(other, sha(body))).toBe("none");
    expect(readFileSync(trashed).equals(body)).toBe(true);
    expect(existsSync(store.pathFor(other, sha(body)))).toBe(false);
    rmSync(join(dir, other), { recursive: true, force: true });
  });
});

describe("the S-052 second review's store changes", () => {
  it("L1: two takers of a stale lock never hold it at once", async () => {
    for (let round = 0; round < 5; round++) {
      writeFileSync(await next(dir), `${hostKey() ?? "-"}\n999999999\nstale\n`);
      let inside = 0;
      let most = 0;
      const work = async () => {
        inside++;
        most = Math.max(most, inside);
        await new Promise((r) => setTimeout(r, 20));
        inside--;
      };
      await Promise.all([store.withLeaseLock(work), store.withLeaseLock(work)]);
      expect(most).toBe(1);
      expect(readFileSync(await current(dir), "utf8")).toBe("released\n");
    }
  });

  it("L3: a lock with this PID but a nonce it doesn't hold, or a time in the future, is stale; a live PID here never is", async () => {
    writeFileSync(await next(dir), `${hostKey() ?? "-"}\n${String(process.pid)}\nnot-mine\n`);
    expect(await store.withLeaseLock(() => Promise.resolve("taken"))).toBe("taken");
    const future = await next(dir);
    writeFileSync(future, "another-host\n12\nabcd\n");
    const later = new Date(Date.now() + 3600_000);
    utimesSync(future, later, later);
    expect(await store.withLeaseLock(() => Promise.resolve("taken"))).toBe("taken");
  });

  it("L2: a held lock's time moves on while the work runs, and a release leaves a later generation alone", async () => {
    const beating = await openFileStore({ dir, leaseLockBeatMs: 30 });
    await beating.withLeaseLock(async (held) => {
      const mine = await current(dir);
      const old = new Date(Date.now() - 10 * 60_000);
      utimesSync(mine, old, old);
      // It beats every 30 ms; a machine that stops for a while beats once it goes on.
      await vi.waitFor(
        () => {
          expect(Date.now() - statSync(mine).mtimeMs).toBeLessThan(60_000);
        },
        { timeout: 10_000 },
      );
      // Someone took a later generation meanwhile: no longer held.
      writeFileSync(await next(dir), "another-host\n12\ntheirs\n");
      expect(await held()).toBe(false);
    });
    expect(readFileSync(await current(dir), "utf8")).toBe("another-host\n12\ntheirs\n");
    // (Released for the next tests, as its holder would.)
    writeFileSync(await current(dir), "released\n");
  });

  // S-171: nothing is hashed under the organization's file lock.
  it("S-171: without a hash from before the lock, place replaces the copy there and never reads it", async () => {
    const other = newOrganizationId();
    const body = randomBytes(4096);
    const first = await store.receive(other, chunksOf(body));
    if (!first.ok) throw new Error(first.code);
    // Nothing there yet when the second attach inspects…
    const second = await store.receive(other, chunksOf(body));
    if (!second.ok) throw new Error(second.code);
    expect(await store.inspect(second.file)).toBeUndefined();
    // …then the first attach places it before the second takes the lock.
    expect(await store.place(first.file)).toBe("stored");
    await store.discard(first.file);
    const path = store.pathFor(other, sha(body));
    const before = statSync(path, { bigint: true }).ino;
    // A copy no one may read: a place that hashed it would fail (as root, the
    // mode is ignored, so the inode is what shows it was replaced, not read).
    chmodSync(path, 0o000);
    try {
      expect(await store.place(second.file, undefined)).toBe("stored");
    } finally {
      chmodSync(path, 0o600);
    }
    await store.discard(second.file);
    expect(statSync(path, { bigint: true }).ino).not.toBe(before);
    expect(readFileSync(path).equals(body)).toBe(true);
    expect(statSync(path).nlink).toBe(1);
    rmSync(join(dir, other), { recursive: true, force: true });
  });

  it("L2: place trusts the hash taken before the lock only while the copy is the one hashed", async () => {
    const other = newOrganizationId();
    const body = randomBytes(90);
    const first = await store.receive(other, chunksOf(body));
    if (!first.ok) throw new Error(first.code);
    await store.place(first.file);
    await store.discard(first.file);
    const again = await store.receive(other, chunksOf(body));
    if (!again.ok) throw new Error(again.code);
    const prior = await store.inspect(again.file);
    expect(prior?.same).toBe(true);
    expect(await store.place(again.file, prior)).toBe("already_stored");
    await store.discard(again.file);
    // The copy changed after it was hashed (same size, other bytes): replaced.
    const third = await store.receive(other, chunksOf(body));
    if (!third.ok) throw new Error(third.code);
    const seen = await store.inspect(third.file);
    const path = store.pathFor(other, sha(body));
    writeFileSync(path, randomBytes(90));
    const later = new Date(Date.now() + 5000);
    utimesSync(path, later, later);
    expect(await store.place(third.file, seen)).toBe("stored");
    expect(readFileSync(path).equals(body)).toBe(true);
    await store.discard(third.file);
    rmSync(join(dir, other), { recursive: true, force: true });
  });
});

/** The current lease lock generation's path. */
async function current(root: string): Promise<string> {
  return join(root, `${LEASE_LOCK}.${String((await leaseGenerations(root))[0] ?? 0)}`);
}

/** The next lease lock generation's path (as a taker would make it). */
async function next(root: string): Promise<string> {
  return join(root, `${LEASE_LOCK}.${String(((await leaseGenerations(root))[0] ?? 0) + 1)}`);
}

describe("an upload in pieces (S-3110)", () => {
  const person = "7b0c1a52-6f0e-4c55-9d0a-3a1f5e0b9c11";
  const other = "11111111-6f0e-4c55-9d0a-3a1f5e0b9c22";
  const whole = Uint8Array.from({ length: 9_000 }, (_, i) => (i * 7) % 251);
  let root: string;
  let pieces: FileStore;
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "oculus-pieces-test-"));
    pieces = await openFileStore({ dir: root, maxFileBytes: 10_000, maxOrganizationBytes: 30_000 });
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const begin = async (size = whole.length, used = 0): Promise<string> => {
    const begun = await pieces.beginPieces(org, person, size, used);
    if (!begun.ok) throw new Error(begun.code);
    return begun.id;
  };

  it("joins pieces into the very same file, sent twice, late and carried on by another process", async () => {
    const id = await begin();
    expect(await pieces.addPiece(org, person, id, 0, chunksOf(whole.slice(0, 4_000)))).toEqual({
      ok: true,
      received: 4_000,
    });
    // One request is one process on a shared host.
    const next = await openFileStore({ dir: root, maxFileBytes: 10_000 });
    expect(
      await next.addPiece(org, person, id, 4_000, chunksOf(whole.slice(4_000, 8_000))),
    ).toEqual({ ok: true, received: 8_000 });
    // The first piece again, late: nothing after it is lost.
    expect(await next.addPiece(org, person, id, 0, chunksOf(whole.slice(0, 4_000)))).toEqual({
      ok: true,
      received: 8_000,
    });
    expect(await next.finishPieces(org, person, id)).toBeUndefined();
    await next.addPiece(org, person, id, 8_000, chunksOf(whole.slice(8_000)));
    const [a, b] = await Promise.all([
      next.finishPieces(org, person, id),
      next.finishPieces(org, person, id),
    ]);
    const file = a ?? b;
    if (file === undefined) throw new Error("not joined");
    expect([a, b].filter((f) => f !== undefined)).toHaveLength(1);
    expect(file.sha256).toBe(sha(whole));
    expect(file.size).toBe(whole.length);
    expect(await next.place(file)).toBe("stored");
    expect(sha(readFileSync(next.pathFor(org, file.sha256)))).toBe(sha(whole));
    expect(await next.piecesReceived(org, person, id)).toBeUndefined();
  });

  it("changes nothing of a file once it is joined, however late a piece's bytes come", async () => {
    const id = await begin();
    await pieces.addPiece(org, person, id, 0, chunksOf(whole));
    let start: () => void = () => undefined;
    let goOn: () => void = () => undefined;
    const started = new Promise<void>((resolve) => (start = resolve));
    const joined = new Promise<void>((resolve) => (goOn = resolve));
    // Sent again with other bytes, by a connection still open as the file is joined and checked.
    async function* late() {
      yield whole.slice(0, 10);
      start();
      await joined;
      yield new Uint8Array(100).fill(7);
    }
    const again = pieces.addPiece(org, person, id, 0, late());
    await started;
    const file = await pieces.finishPieces(org, person, id);
    if (file === undefined) throw new Error("not joined");
    expect(await pieces.place(file)).toBe("stored");
    goOn();
    expect(await again).toMatchObject({ ok: false, code: "missing" });
    expect(sha(readFileSync(pieces.pathFor(org, file.sha256)))).toBe(sha(whole));
  });

  it("keeps what arrived before a broken connection, and refuses a gap or too much", async () => {
    const id = await begin();
    async function* broken() {
      yield whole.slice(0, 1_000);
      await Promise.resolve();
      throw new Error("gone");
    }
    await expect(pieces.addPiece(org, person, id, 0, broken())).rejects.toThrow("gone");
    expect(await pieces.piecesReceived(org, person, id)).toBe(1_000);
    expect(await pieces.addPiece(org, person, id, 2_000, chunksOf(whole.slice(0, 10)))).toEqual({
      ok: false,
      code: "out_of_order",
      received: 1_000,
    });
    expect(
      await pieces.addPiece(org, person, id, 1_000, chunksOf(new Uint8Array(9_000))),
    ).toMatchObject({ ok: false, code: "file_too_large" });
  });

  it("is reached only by who started it, and never by a made-up path", async () => {
    const id = await begin();
    expect(await pieces.piecesReceived(org, other, id)).toBeUndefined();
    expect(await pieces.addPiece(org, other, id, 0, chunksOf(whole))).toMatchObject({
      ok: false,
      code: "missing",
    });
    for (const bad of ["../../x", `${id}/..`, "", id.replace(/-.*/, "-0"), `${id}\0`]) {
      expect(await pieces.piecesReceived(org, person, bad)).toBeUndefined();
      expect(await pieces.finishPieces(org, person, bad)).toBeUndefined();
    }
    expect(await pieces.piecesReceived(org, person, id)).toBe(0);
  });

  it("holds unfinished ones against the organization's total, a cap and a count", async () => {
    expect(await pieces.beginPieces(org, person, 10_001, 0)).toEqual({
      ok: false,
      code: "file_too_large",
    });
    await begin(10_000, 5_000);
    const second = await begin(10_000, 5_000);
    expect(await pieces.beginPieces(org, person, 10_000, 5_000)).toEqual({
      ok: false,
      code: "quota_exceeded",
    });
    await pieces.dropPieces(org, person, second);
    await begin(10_000, 5_000);
    await pieces.dropPieces(org, person, second);
    for (let i = 2; i < MAX_PIECES_PER_PERSON; i++) await begin(1);
    expect(await pieces.beginPieces(org, person, 1, 0)).toEqual({
      ok: false,
      code: "too_many_uploads",
    });
    expect((await pieces.beginPieces(org, other, 1, 0)).ok).toBe(true);
  });

  it("is swept after two days without a piece, not before", async () => {
    const id = await begin();
    const path = join(root, org, "incoming", `${id}.${person}.upload`);
    const ago = (ms: number) => new Date(Date.now() - ms);
    utimesSync(path, ago(STALE_PIECES_MS - 60_000), ago(STALE_PIECES_MS - 60_000));
    expect(await pieces.staleIncoming(1_000)).toBe(0);
    utimesSync(path, ago(STALE_PIECES_MS + 60_000), ago(STALE_PIECES_MS + 60_000));
    expect(await pieces.staleIncoming(1_000)).toBe(1);
    expect(existsSync(path)).toBe(false);
  });
});
