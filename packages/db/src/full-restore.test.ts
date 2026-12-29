// Restoring a downloaded backup (T-130d, D-287): a full backup made for
// real (pg_dump) and put back into an empty database and an empty files
// folder; parts joined; and every tampered or unexpected file refused
// before anything changes.
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, transform } from "esbuild";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { findTools } from "./backup.js";
import { SAME_STOP_MS } from "./backup-cli.js";
import { ARCHIVE_END, entryHeader, padding } from "./backup-archive.js";
import { openDatabase } from "./client.js";
import { fullBackup, type FullManifest } from "./full-backup.js";
import { runFullRestoreCli } from "./full-restore-cli.js";
import { checkFullBackup, joinParts, restoreFullBackup } from "./full-restore.js";
import { migrate } from "./migrate.js";
import { sql } from "./sql.js";
import { insertFileStoreBinding } from "./stored-files.js";
import { freshDatabase, type TestDatabase } from "./test-database.fixtures.js";

let home: string;
let source: TestDatabase;
let made: string;
const ORG = "0c0c0c0c-0000-4000-8000-000000000003";
const ORIGINAL = "an invented original for the restore";
const HASH = createHash("sha256").update(ORIGINAL).digest("hex");
const databases: TestDatabase[] = [];

beforeAll(async () => {
  home = mkdtempSync(join(tmpdir(), "oculus-restore-"));
  source = await freshDatabase();
  await migrate({ connectionString: source.url });
  const files = join(home, "files");
  mkdirSync(join(files, ORG, "sha256", HASH.slice(0, 2)), { recursive: true });
  writeFileSync(join(files, ORG, "sha256", HASH.slice(0, 2), HASH), ORIGINAL);
  mkdirSync(join(files, ORG, "thumbnails", "400"), { recursive: true });
  writeFileSync(join(files, ORG, "thumbnails", "400", `${HASH}.jpg`), "thumb");
  mkdirSync(join(home, "backups"), { mode: 0o700 });
  made = join(home, "backups", "oculus-full-20261207T083000Z-0a1b2c3d.oculus-full.tar");
  await fullBackup({ connectionString: source.url, file: made, filesDir: files, env: {} });
}, 180_000);

afterAll(async () => {
  for (const d of databases) await d.drop();
  await source.drop();
  rmSync(home, { recursive: true, force: true });
});

/** A copy of the backup with `change` applied to its bytes. */
function tampered(name: string, change: (bytes: Buffer) => Buffer): string {
  const path = join(home, name);
  writeFileSync(path, change(Buffer.from(readFileSync(made))));
  return path;
}

const neverRestore = vi.fn(() => Promise.reject(new Error("must not be reached")));

describe("putting a full backup back", () => {
  it("restores the database and every stored file into empty places", async () => {
    const target = await freshDatabase();
    databases.push(target);
    const into = join(home, "restored-files");
    const result = await restoreFullBackup({
      connectionString: target.url,
      file: made,
      filesInto: into,
      allowSuperuser: true,
    });
    expect(result.files).toBe(2);
    expect(readFileSync(join(into, ORG, "sha256", HASH.slice(0, 2), HASH), "utf8")).toBe(ORIGINAL);
    expect(readFileSync(join(into, ORG, "thumbnails", "400", `${HASH}.jpg`), "utf8")).toBe("thumb");
    const db = openDatabase(target.url, { max: 1 });
    try {
      const rows = await db.rows<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM public.oculus_migrations`,
      );
      expect(rows[0]?.n).toBeGreaterThan(100);
    } finally {
      await db.close();
    }
  }, 120_000);

  it("never writes over stored files: the folder must be empty", async () => {
    const into = join(home, "not-empty");
    mkdirSync(into);
    writeFileSync(join(into, "something"), "x");
    await expect(
      restoreFullBackup({
        connectionString: "postgresql://invented@localhost/none",
        file: made,
        filesInto: into,
        restoreDatabase: neverRestore,
      }),
    ).rejects.toMatchObject({ code: "files_not_empty" });
    expect(neverRestore).not.toHaveBeenCalled();
  });

  it("refuses a disk without room for the stored files before the database is touched (S-1852)", async () => {
    await expect(
      restoreFullBackup({
        connectionString: "postgresql://invented@localhost/none",
        file: made,
        filesInto: join(home, "no-room"),
        freeBytes: ORIGINAL.length,
        restoreDatabase: neverRestore,
      }),
    ).rejects.toMatchObject({ code: "not_enough_space" });
    expect(neverRestore).not.toHaveBeenCalled();
  });

  it("says the database is in and what to do when the files can't all be put back (S-1852)", async () => {
    const into = join(home, "half-way");
    const err: string[] = [];
    const code = await runFullRestoreCli(
      ["--files-into", into, made],
      { OCULUS_DATABASE_URL: "postgresql://invented@localhost/none" },
      () => undefined,
      (l) => err.push(l),
      {
        restoreDatabase: () => {
          // Something gets in the way of the files once the database is in.
          writeFileSync(join(into, ORG), "x");
          return Promise.resolve({} as never);
        },
      },
    );
    expect(code).toBe(1);
    expect(err.join("\n")).toContain("Restore not finished (files_unfinished): the database was");
    expect(err.join("\n")).toContain("restore again.");
    expect(err.join("\n")).not.toContain("..");
    // No copy of the database is left beside the backup.
    expect(readdirSync(join(home, "backups")).filter((n) => n.startsWith("."))).toEqual([]);
  });

  it("refuses a stored file changed inside the backup, before anything changes", async () => {
    const at = readFileSync(made).indexOf(ORIGINAL);
    expect(at).toBeGreaterThan(0);
    const changed = tampered("changed.tar", (b) => {
      b[at] = (b[at] ?? 0) ^ 1;
      return b;
    });
    await expect(checkFullBackup(changed)).rejects.toThrow(/checksum differs/);
    await expect(
      restoreFullBackup({
        connectionString: "postgresql://invented@localhost/none",
        file: changed,
        filesInto: join(home, "never"),
        restoreDatabase: neverRestore,
      }),
    ).rejects.toMatchObject({ code: "bad_archive" });
    expect(neverRestore).not.toHaveBeenCalled();
    expect(() => readdirSync(join(home, "never"))).toThrow();
  });

  /** A hand-made archive: the given entries, then a manifest listing them truthfully. */
  function archive(name: string, entries: [string, string][]): string {
    const parts: Buffer[] = [];
    const listed: FullManifest["entries"][number][] = [];
    for (const [path, body] of entries) {
      parts.push(
        entryHeader(path, body.length),
        Buffer.from(body),
        Buffer.alloc(padding(body.length)),
      );
      listed.push({
        path,
        bytes: body.length,
        sha256: createHash("sha256").update(body).digest("hex"),
      });
    }
    const manifest = Buffer.from(
      JSON.stringify({
        format: "oculus-full-backup",
        formatVersion: 1,
        createdAt: "x",
        entries: listed,
        skipped: 0,
      }),
    );
    parts.push(
      entryHeader("oculus-full/MANIFEST.json", manifest.length),
      manifest,
      Buffer.alloc(padding(manifest.length)),
      ARCHIVE_END,
    );
    const path = join(home, name);
    writeFileSync(path, Buffer.concat(parts));
    return path;
  }
  const fixed: [string, string][] = [
    ["oculus-full/README.txt", "r"],
    ["oculus-full/database.oculus-backup", "d"],
    ["oculus-full/settings.txt", "s"],
  ];

  it("refuses an original whose content isn't what its name says, even with a matching manifest", async () => {
    const wrong = "f".repeat(64);
    const path = archive("renamed.tar", [
      ...fixed,
      [`oculus-full/files/${ORG}/sha256/ff/${wrong}`, "something else"],
    ]);
    await expect(checkFullBackup(path)).rejects.toThrow(/isn't the file its name says/);
  });

  it("refuses entries a full backup never has: outside the store's areas or the backup", async () => {
    for (const odd of [
      `oculus-full/files/${ORG}/trash/x`,
      `oculus-full/files/${ORG}/sha256/ab/short`,
      "oculus-full/files/not-an-org/sha256/x",
      "oculus-full/extra.sh",
      "elsewhere/file",
    ]) {
      const path = archive("odd.tar", [...fixed, [odd, "x"]]);
      await expect(checkFullBackup(path)).rejects.toThrow(/never has/);
      rmSync(path);
    }
  });

  it("refuses a name that is both a file and another's folder, before anything changes", async () => {
    const path = archive("clash.tar", [
      ...fixed,
      [`oculus-full/files/${ORG}/thumbnails/a`, "x"],
      [`oculus-full/files/${ORG}/thumbnails/a/b`, "y"],
    ]);
    await expect(checkFullBackup(path)).rejects.toThrow(/inside a name that is a file/);
  });

  it("refuses two names that differ only by case (a disk that ignores case)", async () => {
    const path = archive("case.tar", [
      ...fixed,
      [`oculus-full/files/${ORG}/thumbnails/A.jpg`, "x"],
      [`oculus-full/files/${ORG}/thumbnails/a.jpg`, "y"],
    ]);
    await expect(checkFullBackup(path)).rejects.toThrow(/only by case/);
  });

  it("refuses a manifest that doesn't list exactly what is there", async () => {
    const path = archive("short.tar", fixed.slice(0, 2));
    await expect(checkFullBackup(path)).rejects.toThrow(/missing/);
    const text = readFileSync(made);
    const at = text.indexOf('"entries":[');
    const dropped = tampered("dropped.tar", (b) => {
      // Breaks the manifest's JSON: the reader can't take it.
      b[at] = 0x20;
      return b;
    });
    await expect(checkFullBackup(dropped)).rejects.toThrow(/manifest/);
  });
});

describe("the files folder a backup is made from (S-1851)", () => {
  it("must be this install's: a missing, empty or another's folder makes no backup", async () => {
    const owner = await freshDatabase();
    databases.push(owner);
    await migrate({ connectionString: owner.url });
    const storeId = randomUUID();
    const db = openDatabase(owner.url, { max: 1 });
    try {
      await insertFileStoreBinding(db, storeId);
    } finally {
      await db.close();
    }
    const dir = join(home, "bound-files");
    const file = join(home, "backups", "bound.oculus-full.tar");
    const attempt = () => fullBackup({ connectionString: owner.url, file, filesDir: dir, env: {} });
    await expect(attempt()).rejects.toMatchObject({ code: "files_missing" });
    // The empty folder a disk is put on, while the disk isn't there.
    mkdirSync(dir);
    await expect(attempt()).rejects.toMatchObject({ code: "files_missing" });
    writeFileSync(join(dir, ".oculus-store-id"), `${randomUUID()}\ndb\n`);
    await expect(attempt()).rejects.toMatchObject({ code: "files_missing" });
    expect(existsSync(file)).toBe(false);
    writeFileSync(join(dir, ".oculus-store-id"), `${storeId}\ndb\n`);
    expect((await attempt()).bytes).toBeGreaterThan(0);
  }, 120_000);
});

/**
 * The command as a real process: this package's sources with their types
 * taken off, beside a bundle of core and the installed `pg`.
 */
async function compiledRestore(): Promise<string> {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = join(home, "command");
  const modules = join(root, "node_modules");
  mkdirSync(join(root, "src"), { recursive: true });
  mkdirSync(join(modules, "@oculus", "core"), { recursive: true });
  for (const name of readdirSync(here)) {
    if (!/^[a-z0-9-]+\.ts$/.test(name)) continue;
    const { code } = await transform(readFileSync(join(here, name), "utf8"), {
      loader: "ts",
      format: "esm",
      target: "node22",
    });
    writeFileSync(join(root, "src", name.replace(/ts$/, "js")), code);
  }
  const packageJson = '{ "type": "module", "main": "index.js" }\n';
  writeFileSync(join(root, "package.json"), packageJson);
  writeFileSync(join(modules, "@oculus", "core", "package.json"), packageJson);
  await build({
    entryPoints: [join(here, "..", "..", "core", "src", "index.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(modules, "@oculus", "core", "index.js"),
    logLevel: "silent",
  });
  for (const name of ["pg", "pgpass"]) {
    symlinkSync(join(here, "..", "..", "..", "node_modules", name), join(modules, name));
  }
  symlinkSync(join(here, "..", "migrations"), join(root, "migrations"));
  return join(root, "src", "full-restore-cli.js");
}

describe("the restore command stopped (S-1852)", () => {
  it("takes one Ctrl-C that arrives twice as one, and leaves no copy of the backup however it ends", async () => {
    const script = await compiledRestore();
    const whole = readFileSync(made);
    const dir = join(home, "stop-parts");
    mkdirSync(dir);
    const base = "oculus-full-20261207T083000Z-0a1b2c3d.oculus-full.tar";
    const half = Math.ceil(whole.length / 2);
    writeFileSync(join(dir, `${base}.part-001-of-002`), whole.subarray(0, half));
    writeFileSync(join(dir, `${base}.part-002-of-002`), whole.subarray(half));
    // A pg_restore that has committed and is slow to end, whatever it is told.
    const real = join(await findTools(process.env, ["pg_restore"]), "pg_restore");
    const bin = join(home, "slow-bin");
    const flag = join(home, "committed");
    mkdirSync(bin);
    writeFileSync(
      join(bin, "pg_restore"),
      `#!/bin/sh\n[ "$1" = "--version" ] && exec '${real}' "$@"\ntrap '' TERM INT\n'${real}' "$@" || exit $?\ntouch '${flag}'\nsleep 60\n`,
      { mode: 0o755 },
    );
    const run = async (gapMs: number) => {
      rmSync(flag, { force: true });
      const target = await freshDatabase();
      databases.push(target);
      const child = spawn(
        process.execPath,
        [
          script,
          "--allow-superuser",
          "--files-into",
          join(home, `stopped-files-${String(gapMs)}`),
          join(dir, `${base}.part-001-of-002`),
        ],
        {
          env: { ...process.env, OCULUS_DATABASE_URL: target.url, PG_BIN: bin },
          stdio: ["ignore", "pipe", "pipe"],
        },
      );
      let output = "";
      const collect = (d: Buffer) => {
        output += d.toString();
      };
      child.stdout.on("data", collect);
      child.stderr.on("data", collect);
      const exited = new Promise<number | null>((resolve) => child.on("close", resolve));
      const deadline = Date.now() + 60_000;
      while (!existsSync(flag)) {
        if (Date.now() > deadline || child.exitCode !== null) throw new Error(output);
        await new Promise((r) => setTimeout(r, 20));
      }
      child.kill("SIGINT");
      await new Promise((r) => setTimeout(r, gapMs));
      child.kill("SIGINT");
      return { code: await exited, output };
    };
    const once = await run(3);
    expect(once.code, once.output).toBe(1);
    expect(once.output).not.toContain("Stopping at once");
    // The database was in already, so its check was finished; the files were not put back.
    expect(once.output).toContain("Restore not finished (files_unfinished)");
    expect(readdirSync(dir).sort()).toEqual([`${base}.part-001-of-002`, `${base}.part-002-of-002`]);
    const twice = await run(SAME_STOP_MS + 200);
    expect(twice.code, twice.output).toBe(1);
    expect(twice.output).toContain("Stopping at once");
    expect(readdirSync(dir).sort()).toEqual([`${base}.part-001-of-002`, `${base}.part-002-of-002`]);
  }, 180_000);
});

describe("parts and the command", () => {
  it("puts everything back when an original was damaged already as it was backed up, and says so", async () => {
    const dir = join(home, "damaged-files");
    const at = (...parts: string[]) => {
      const path = join(dir, ORG, ...parts);
      mkdirSync(join(path, ".."), { recursive: true });
      return path;
    };
    const bad = "b".repeat(64);
    writeFileSync(at("sha256", HASH.slice(0, 2), HASH), ORIGINAL);
    writeFileSync(at("sha256", "bb", bad), "no longer what it was");
    // Left by hand among the stored files: never Oculus's, and never backed up.
    writeFileSync(at("sha256", "bb", "Thumbs.db"), "x");
    writeFileSync(at("sha256", "list.txt"), "x");
    const file = join(home, "backups", "damaged.oculus-full.tar");
    const { manifest } = await fullBackup({
      connectionString: "postgresql://invented@localhost/none",
      file,
      filesDir: dir,
      env: {},
      databaseBytes: 1000,
      makeDatabase: (to) => {
        writeFileSync(to, "a database backup", { mode: 0o600 });
        return Promise.resolve();
      },
    });
    expect(manifest.damaged).toEqual([`oculus-full/files/${ORG}/sha256/bb/${bad}`]);
    expect(manifest.skipped).toBe(2);
    const into = join(home, "damaged-restored");
    const result = await restoreFullBackup({
      connectionString: "postgresql://invented@localhost/none",
      file,
      filesInto: into,
      restoreDatabase: () => Promise.resolve({} as never),
    });
    expect(result).toMatchObject({ files: 2, damaged: 1 });
    expect(readFileSync(join(into, ORG, "sha256", HASH.slice(0, 2), HASH), "utf8")).toBe(ORIGINAL);
    expect(readFileSync(join(into, ORG, "sha256", "bb", bad), "utf8")).toBe(
      "no longer what it was",
    );
  });

  it("joins every part and refuses when one is missing", async () => {
    const whole = readFileSync(made);
    const dir = join(home, "parts");
    mkdirSync(dir);
    const third = Math.ceil(whole.length / 3);
    const name = (i: number) =>
      join(dir, `oculus-full-20261207T083000Z-0a1b2c3d.oculus-full.tar.part-00${String(i)}-of-003`);
    for (let i = 0; i < 3; i++)
      writeFileSync(name(i + 1), whole.subarray(i * third, (i + 1) * third));
    await joinParts(name(2), join(dir, "joined"));
    expect(readFileSync(join(dir, "joined")).equals(whole)).toBe(true);
    rmSync(name(3));
    await expect(joinParts(name(1), join(dir, "joined-again"))).rejects.toThrow(/part 3 of 3/);
  });

  it("restores from one part through npm run restore, joining them, and cleans up", async () => {
    const whole = readFileSync(made);
    const dir = join(home, "cli-parts");
    mkdirSync(dir);
    const half = Math.ceil(whole.length / 2);
    const base = "oculus-full-20261207T083000Z-0a1b2c3d.oculus-full.tar";
    writeFileSync(join(dir, `${base}.part-001-of-002`), whole.subarray(0, half));
    writeFileSync(join(dir, `${base}.part-002-of-002`), whole.subarray(half));
    const restoreDatabase = vi.fn((options: { file: string }) => {
      expect(readFileSync(options.file, "utf8").length).toBeGreaterThan(0);
      return Promise.resolve({
        manifest: { tables: [], migrations: [] },
        pending: [],
        stoppedAfterCommit: false,
        signedOut: {},
      } as never);
    });
    const out: string[] = [];
    const err: string[] = [];
    const code = await runFullRestoreCli(
      ["--files-into", join(home, "cli-files"), `${base}.part-001-of-002`],
      { OCULUS_DATABASE_URL: "postgresql://invented:secret-pw@localhost/none", INIT_CWD: dir },
      (l) => out.push(l),
      (l) => err.push(l),
      { restoreDatabase },
    );
    expect([code, err]).toEqual([0, []]);
    expect(restoreDatabase).toHaveBeenCalledOnce();
    expect(out.join("\n")).toContain("Put back 2 stored files");
    expect(out.join("\n")).not.toContain("secret-pw");
    expect(readdirSync(dir).sort()).toEqual([`${base}.part-001-of-002`, `${base}.part-002-of-002`]);
  });

  it("asks where stored files go, and refuses unknown options", async () => {
    const err: string[] = [];
    const env = { OCULUS_DATABASE_URL: "postgresql://invented@localhost/none" };
    expect(
      await runFullRestoreCli(
        [made],
        env,
        () => undefined,
        (l) => err.push(l),
      ),
    ).toBe(1);
    expect(err.join("\n")).toContain("--files-into");
    expect(
      await runFullRestoreCli(
        ["--wipe", made],
        env,
        () => undefined,
        () => undefined,
      ),
    ).toBe(2);
    expect(
      await runFullRestoreCli(
        [],
        env,
        () => undefined,
        () => undefined,
      ),
    ).toBe(2);
  });
});
