// A full system backup (T-130c, D-286): the database backup, every stored
// file and the settings without secrets, in a tar archive any tar opens,
// with a manifest of checksums; refused when the disk would run short.
// The database backup is a stand-in here (backup.ts has its own tests).
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ARCHIVE_END,
  archivePathOk,
  entryHeader,
  hashEntry,
  listArchive,
  padding,
} from "./backup-archive.js";
import {
  FullBackupError,
  FullBackupPaused,
  fullBackup,
  partialPaths,
  removePartial,
  settingsText,
  storedFiles,
} from "./full-backup.js";
import { cleanUpNow } from "./backup-cleanup.js";
import type { BackupProgress } from "./scheduled-backups.js";

let home: string;
const ORG = "0c0c0c0c-0000-4000-8000-000000000001";

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "oculus-full-"));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** A files folder with an original, a thumbnail, a zoom tile, and things left out. */
function filesFolder(): { dir: string; original: string } {
  const dir = join(home, "files");
  const original = "an invented original";
  const hash = sha(original);
  const at = (...parts: string[]) => {
    const path = join(dir, ORG, ...parts);
    mkdirSync(join(path, ".."), { recursive: true });
    return path;
  };
  writeFileSync(at("sha256", hash.slice(0, 2), hash), original);
  writeFileSync(at("thumbnails", "400", hash.slice(0, 2), `${hash}.jpg`), "thumb");
  writeFileSync(at("iiif", hash.slice(0, 2), hash, "full.jpg"), "tile");
  writeFileSync(at("incoming", "upload.part"), "half an upload");
  writeFileSync(at("trash", hash, "content"), "removed");
  writeFileSync(join(dir, ".oculus-store-id"), "marker");
  writeFileSync(join(home, "private.txt"), "not a stored file");
  symlinkSync(join(home, "private.txt"), at("sha256", "ff", "f".repeat(64)));
  return { dir, original };
}

const fakeDatabase = (file: string) => {
  writeFileSync(file, "a database backup", { mode: 0o600 });
  return Promise.resolve();
};

async function make(filesDir?: string, extra: { freeBytes?: number } = {}) {
  const file = join(home, "backups", "oculus-full-20261207T083000Z-0a1b2c3d.oculus-full.tar");
  mkdirSync(join(home, "backups"), { recursive: true, mode: 0o700 });
  return fullBackup({
    connectionString: "postgresql://owner@localhost/invented",
    file,
    ...(filesDir === undefined ? {} : { filesDir }),
    env: {
      OCULUS_FILES_DIR: "/srv/oculus/files",
      OCULUS_DATABASE_URL: "postgresql://writer:invented-password@localhost/oculus",
      OCULUS_SECRET_KEY_FILE: "/home/x/key",
      OCULUS_SMTP_HOST: "mail.invented.example",
      OCULUS_PUBLIC_SITES: "a.example",
      HOME: "/home/x",
    },
    databaseBytes: 1000,
    freeBytes: extra.freeBytes ?? 10 * 1024 ** 3,
    makeDatabase: fakeDatabase,
  });
}

describe("the full backup", () => {
  it("holds the database, every stored file and the settings, with checksums any tar can read", async () => {
    const { dir, original } = filesFolder();
    const made = await make(dir);
    const handle = await open(made.file, "r");
    try {
      const entries = await listArchive(handle);
      const paths = entries.map((e) => e.path);
      const hash = sha(original);
      expect(paths).toEqual([
        "oculus-full/README.txt",
        "oculus-full/database.oculus-backup",
        "oculus-full/settings.txt",
        `oculus-full/files/${ORG}/iiif/${hash.slice(0, 2)}/${hash}/full.jpg`,
        `oculus-full/files/${ORG}/sha256/${hash.slice(0, 2)}/${hash}`,
        `oculus-full/files/${ORG}/thumbnails/400/${hash.slice(0, 2)}/${hash}.jpg`,
        "oculus-full/MANIFEST.json",
      ]);
      // Every entry's checksum is in the manifest, and right.
      for (const e of entries.slice(0, -1)) {
        const m = made.manifest.entries.find((x) => x.path === e.path);
        expect(m?.sha256).toBe(await hashEntry(handle, e));
      }
      expect(made.manifest.skipped).toBe(1); // the link
    } finally {
      await handle.close();
    }
    // System tar reads it, and puts back the original byte for byte.
    const list = execFileSync("tar", ["-tf", made.file], { encoding: "utf8" });
    expect(list).toContain("oculus-full/MANIFEST.json");
    const out = join(home, "out");
    mkdirSync(out);
    execFileSync("tar", ["-xf", made.file, "-C", out]);
    const hash = sha(original);
    expect(
      readFileSync(
        join(out, "oculus-full", "files", ORG, "sha256", hash.slice(0, 2), hash),
        "utf8",
      ),
    ).toBe(original);
    const settings = readFileSync(join(out, "oculus-full", "settings.txt"), "utf8");
    expect(settings).toContain("OCULUS_PUBLIC_SITES=a.example");
    expect(settings).toContain("OCULUS_FILES_DIR=/srv/oculus/files");
    expect(settings).not.toContain("invented-password");
    expect(settings).not.toContain("mail.invented.example");
    expect(settings).not.toContain("/home/x/key");
    expect(settings).not.toContain("HOME");
  });

  it("leaves out uploads in progress, the trash, the store's markers and links", async () => {
    const { dir } = filesFolder();
    const { files, skipped } = await storedFiles(dir);
    const rels = files.map((f) => f.rel);
    expect(rels.some((r) => r.includes("incoming") || r.includes("trash"))).toBe(false);
    expect(rels.some((r) => r.includes("oculus-store-id"))).toBe(false);
    expect(skipped).toBe(1);
  });

  it("refuses when the disk would run short, and never overwrites", async () => {
    const { dir } = filesFolder();
    await expect(make(dir, { freeBytes: 1024 })).rejects.toBeInstanceOf(FullBackupError);
    await make(dir);
    await expect(make(dir)).rejects.toMatchObject({ code: "exists" });
  });

  it("works with no files folder", async () => {
    const made = await make(undefined);
    expect(made.manifest.entries.map((e) => e.path)).toEqual([
      "oculus-full/README.txt",
      "oculus-full/database.oculus-backup",
      "oculus-full/settings.txt",
    ]);
  });
});

describe("a full backup put aside and carried on (S-3190)", () => {
  const file = () => join(home, "backups", "oculus-full-20261207T083000Z-0a1b2c3d.oculus-full.tar");

  /** Ten originals of 3 KB, so there is something left after a pause. */
  function manyFiles(): string {
    const dir = join(home, "files");
    for (let i = 0; i < 10; i++) {
      const data = `original ${String(i)} `.repeat(250);
      const hash = sha(data);
      mkdirSync(join(dir, ORG, "sha256", hash.slice(0, 2)), { recursive: true });
      writeFileSync(join(dir, ORG, "sha256", hash.slice(0, 2), hash), data);
    }
    return dir;
  }

  async function step(
    filesDir: string,
    options: {
      pauseAt?: number;
      signal?: AbortSignal;
      keep?: boolean;
      database?: () => void;
      said?: BackupProgress[];
      onProgress?: (p: BackupProgress) => void;
    } = {},
  ) {
    mkdirSync(join(home, "backups"), { recursive: true, mode: 0o700 });
    let done = 0;
    return fullBackup({
      connectionString: "postgresql://owner@localhost/invented",
      file: file(),
      filesDir,
      databaseBytes: 1000,
      makeDatabase: (path) => {
        options.database?.();
        return fakeDatabase(path);
      },
      ...(options.signal === undefined ? {} : { signal: options.signal }),
      onProgress: (p) => {
        done = p.filesDone;
        options.said?.push(p);
        options.onProgress?.(p);
      },
      resumable: {
        pausing: () => done >= (options.pauseAt ?? Infinity),
        keepWhenStopped: () => options.keep === true,
      },
    });
  }

  async function checkWhole(): Promise<void> {
    const handle = await open(file(), "r");
    try {
      const listed = await listArchive(handle);
      const manifest = listed.at(-1);
      expect(manifest?.path).toBe("oculus-full/MANIFEST.json");
      const text = execFileSync("tar", ["-xOf", file(), "oculus-full/MANIFEST.json"], {
        encoding: "utf8",
      });
      const { entries } = JSON.parse(text) as { entries: { path: string; sha256: string }[] };
      expect(entries.map((e) => e.path)).toEqual(listed.slice(0, -1).map((e) => e.path));
      expect(new Set(entries.map((e) => e.path)).size).toBe(13);
      for (const e of entries) {
        const data = execFileSync("tar", ["-xOf", file(), e.path]);
        expect(sha(data)).toBe(e.sha256);
      }
    } finally {
      await handle.close();
    }
  }

  it("carries on after the last whole file, copying the database only once", async () => {
    const dir = manyFiles();
    let databases = 0;
    const database = () => {
      databases++;
    };
    await expect(step(dir, { pauseAt: 4, database })).rejects.toBeInstanceOf(FullBackupPaused);
    expect(readdirSync(join(home, "backups")).sort()).toEqual(
      Object.values(partialPaths(file()))
        .map((p) => p.slice(join(home, "backups").length + 1))
        .sort(),
    );
    await expect(step(dir, { pauseAt: 7, database })).rejects.toBeInstanceOf(FullBackupPaused);
    const said: BackupProgress[] = [];
    await step(dir, { database, said });
    expect(databases).toBe(1);
    expect(said[0]).toMatchObject({ step: "files", filesDone: 7, filesTotal: 10 });
    expect(said.at(-1)).toMatchObject({ step: "finishing", filesDone: 10 });
    expect(said.at(-1)?.bytesDone).toBe(said.at(-1)?.bytesTotal);
    expect(readdirSync(join(home, "backups"))).toHaveLength(1);
    await checkWhole();
  });

  it("carries on from a file cut off partway, and from a journal cut short", async () => {
    const dir = manyFiles();
    await expect(step(dir, { pauseAt: 5 })).rejects.toBeInstanceOf(FullBackupPaused);
    const { partial, journal } = partialPaths(file());
    // A process killed while writing: half a file more, half a line more.
    appendFileSync(partial, "half of the next file");
    appendFileSync(journal, '{"path":"oculus-full/files/x');
    await step(dir);
    await checkWhole();
  });

  it("copies again what the journal lists but the disk lost", async () => {
    const dir = manyFiles();
    await expect(step(dir, { pauseAt: 5 })).rejects.toBeInstanceOf(FullBackupPaused);
    const { partial } = partialPaths(file());
    truncateSync(partial, statSync(partial).size - 5000);
    await step(dir);
    await checkWhole();
  });

  it("holds a file added while it was paused", async () => {
    const dir = manyFiles();
    await expect(step(dir, { pauseAt: 5 })).rejects.toBeInstanceOf(FullBackupPaused);
    const hash = sha("added later");
    mkdirSync(join(dir, ORG, "sha256", hash.slice(0, 2)), { recursive: true });
    writeFileSync(join(dir, ORG, "sha256", hash.slice(0, 2), hash), "added later");
    const { manifest } = await step(dir);
    expect(manifest.entries.some((e) => e.path.endsWith(hash))).toBe(true);
    expect(manifest.entries).toHaveLength(14);
  });

  it("starts from the beginning when the unfinished file is gone", async () => {
    const dir = manyFiles();
    await expect(step(dir, { pauseAt: 5 })).rejects.toBeInstanceOf(FullBackupPaused);
    await removePartial(file());
    expect(readdirSync(join(home, "backups"))).toEqual([]);
    let databases = 0;
    await step(dir, {
      database: () => {
        databases++;
      },
    });
    expect(databases).toBe(1);
    await checkWhole();
  });

  it("keeps the unfinished file when its process is stopping, not when a person stopped it", async () => {
    const dir = manyFiles();
    const ending = (keep: boolean) => {
      const controller = new AbortController();
      return step(dir, {
        signal: controller.signal,
        keep,
        onProgress: (p) => {
          if (p.filesDone >= 6) controller.abort();
        },
      });
    };
    await expect(ending(true)).rejects.toThrow();
    expect(readdirSync(join(home, "backups"))).toHaveLength(2);
    await expect(ending(false)).rejects.toThrow();
    expect(readdirSync(join(home, "backups"))).toEqual([]);
  });

  it("keeps the unfinished file when its process is told to exit at once", async () => {
    const dir = manyFiles();
    let left: string[] = [];
    await step(dir, {
      onProgress: (p) => {
        if (p.step !== "files" || p.filesDone !== 6) return;
        cleanUpNow(); // What the process does on its way out.
        left = readdirSync(join(home, "backups"));
      },
    });
    expect(left).toHaveLength(2);
    await checkWhole();
  });
});

describe("the archive reader", () => {
  function archive(parts: Buffer[]): string {
    const path = join(home, `a-${String(Math.random()).slice(2)}.tar`);
    writeFileSync(path, Buffer.concat(parts));
    return path;
  }
  const read = async (path: string) => {
    const h = await open(path, "r");
    try {
      return await listArchive(h);
    } finally {
      await h.close();
    }
  };
  const entry = (path: string, body: string) => [
    entryHeader(path, body.length),
    Buffer.from(body),
    Buffer.alloc(padding(body.length)),
  ];

  it("takes only plain relative names", () => {
    expect(archivePathOk("oculus-full/files/a/b")).toBe(true);
    for (const bad of ["../x", "a/../b", "/etc/passwd", "a//b", "a/./b", ".hidden", "a\\b", ""]) {
      expect([bad, archivePathOk(bad)]).toEqual([bad, false]);
    }
    expect(() => entryHeader("../x", 1)).toThrow();
  });

  it("refuses a link, a name that climbs out and a damaged header", async () => {
    // A symbolic link entry, made by hand.
    const link = entryHeader("oculus-full/x", 0);
    link.write("2", 156, "ascii");
    link.fill(" ", 148, 156);
    let sum = 0;
    for (const b of link) sum += b;
    link.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "ascii");
    await expect(read(archive([link, ARCHIVE_END]))).rejects.toThrow(/plain file/);
    // A name that climbs out, written past the writer's own check.
    const climb = entryHeader("oculus-full/aaaa", 1);
    climb.write("../../etc", 0, "ascii");
    climb.fill(" ", 148, 156);
    sum = 0;
    for (const b of climb) sum += b;
    climb.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, "ascii");
    await expect(read(archive([climb, Buffer.alloc(512), ARCHIVE_END]))).rejects.toThrow(/outside/);
    const damagedHeader = entryHeader("oculus-full/a", 1);
    damagedHeader[0] = 0x41;
    const damaged = [damagedHeader, Buffer.from("x"), Buffer.alloc(padding(1))];
    await expect(read(archive([...damaged, ARCHIVE_END]))).rejects.toThrow(/damaged/);
    await expect(read(archive(entry("oculus-full/a", "x")))).rejects.toThrow(/ends early/);
    await expect(
      read(archive([...entry("oculus-full/a", "x"), ...entry("oculus-full/a", "y"), ARCHIVE_END])),
    ).rejects.toThrow(/twice/);
  });

  it("reads an entry larger than ustar's size field through its pax header", async () => {
    const big = 9 * 1024 ** 3; // 9 GiB, as a sparse file
    const header = entryHeader("oculus-full/big", big);
    const path = join(home, "big.tar");
    writeFileSync(path, header);
    truncateSync(path, header.length + big + padding(big));
    const h = await open(path, "r+");
    await h.write(ARCHIVE_END, 0, ARCHIVE_END.length, header.length + big + padding(big));
    await h.close();
    const entries = await read(path);
    expect(entries).toEqual([{ path: "oculus-full/big", size: big, offset: header.length }]);
    const list = execFileSync("tar", ["-tvf", path], { encoding: "utf8" });
    expect(list).toContain(String(big));
  });
});

describe("the settings", () => {
  it("keeps names and leaves out every value that may be secret", () => {
    const text = settingsText({
      OCULUS_DATABASE_URL: "postgresql://u:p@h/d",
      OCULUS_BACKUP_DATABASE_URL: "postgresql://o:p@h/d",
      OCULUS_SECRET_KEY: "k",
      OCULUS_CLAUDE_API_KEY: "sk-invented",
      OCULUS_SITE_NOTE: "someone@example.org",
      OCULUS_FILES_DIR: "/srv/files",
      PATH: "/bin",
    });
    expect(text).toContain("OCULUS_FILES_DIR=/srv/files");
    for (const secret of ["u:p", "o:p", "=k\n", "sk-invented", "someone@example.org", "PATH"]) {
      expect([secret, text.includes(secret)]).toEqual([secret, false]);
    }
    expect(text).toContain("OCULUS_SECRET_KEY=(left out");
  });
});
