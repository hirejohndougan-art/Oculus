// Finding pg_dump and pg_restore on a host with several PostgreSQL versions
// (S-175, D-271): stand-in tools that only print a version, in throwaway
// folders. No database needed. Skipped on Windows (the stand-ins are shell
// scripts).
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BackupError,
  findTools,
  findToolsAtLeast,
  findToolsFor,
  installTools,
  restoresInto,
  toolCandidates,
  versionedInstallBins,
} from "./backup.js";

let root: string;

/** A folder with stand-in `tools` that print `pg_dump (PostgreSQL) <major>.1`. */
function bin(name: string, major: number | "broken", tools = ["pg_dump", "pg_restore"]): string {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  for (const tool of tools) {
    const file = join(dir, tool);
    writeFileSync(
      file,
      major === "broken"
        ? "#!/bin/sh\nexit 3\n"
        : `#!/bin/sh\necho "${tool} (PostgreSQL) ${String(major)}.1"\n`,
    );
    chmodSync(file, 0o755);
  }
  return dir;
}

/** Only these folders: no pg_config on PATH, no real versioned installs. */
const env = (path: string[], extra: Record<string, string> = {}) => ({
  PATH: path.join(":"),
  ...extra,
});
const none = { versioned: () => [] };

describe.skipIf(process.platform === "win32")("finding the PostgreSQL tools (S-175)", () => {
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "oculus-pgtools-"));
  });
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("lists versioned install folders newest first, and ignores other names", () => {
    const parent = join(root, "usr-lib-postgresql");
    for (const name of ["12", "16", "9", "common", "17beta"]) {
      mkdirSync(join(parent, name, "bin"), { recursive: true });
    }
    const pgsql = join(root, "usr");
    for (const name of ["pgsql-15", "pgsql", "lib"])
      mkdirSync(join(pgsql, name), { recursive: true });
    const found = versionedInstallBins([
      { parent, name: /^(\d+)$/, bin: "bin" },
      { parent: pgsql, name: /^pgsql-(\d+)$/, bin: "bin" },
      { parent: join(root, "missing"), name: /^(\d+)$/, bin: "bin" },
    ]);
    expect(found).toEqual([
      join(parent, "16", "bin"),
      join(pgsql, "pgsql-15", "bin"),
      join(parent, "12", "bin"),
      join(parent, "9", "bin"),
    ]);
  });

  it("tries PATH, then the versioned folders, dropping folders without both tools", async () => {
    const old = bin("path-old", 13);
    const half = bin("path-half", 17, ["pg_dump"]);
    const v17 = bin("v17", 17);
    const dirs = await toolCandidates(
      env([half, old, old, "", ".", "bin", "/nonexistent"]),
      ["pg_dump", "pg_restore"],
      {
        versioned: () => [v17, old],
      },
    );
    expect(dirs).toEqual([old, v17]);
  });

  it("PG_BIN alone, when set: a person's choice is never second-guessed", async () => {
    const chosen = bin("chosen", 12);
    const newer = bin("newer", 17);
    const dirs = await toolCandidates(env([newer], { PG_BIN: chosen }), ["pg_dump"], none);
    expect(dirs).toEqual([chosen]);
    const found = await findToolsAtLeast(env([newer], { PG_BIN: chosen }), ["pg_dump"], 16, none);
    expect(found).toMatchObject({ dir: chosen, major: 12 });
  });

  it("PG_BIN without the tools is refused by name, not passed over", async () => {
    const empty = join(root, "empty");
    mkdirSync(empty, { recursive: true });
    const newer = bin("newer2", 17);
    const error = await findTools(
      env([newer], { PG_BIN: empty }),
      ["pg_dump"],
      "linux",
      none,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BackupError);
    expect((error as BackupError).code).toBe("no_tools");
    expect((error as BackupError).message).toContain("PG_BIN is set");
  });

  it("finds a newer pg_dump past an older one first on PATH (the shared-host case)", async () => {
    const old = bin("host-old", 13);
    const v16 = bin("host-16", 16);
    const v17 = bin("host-17", 17);
    expect(await findTools(env([old]), ["pg_dump"], "linux", { versioned: () => [v17, v16] })).toBe(
      old,
    );
    const found = await findToolsAtLeast(env([old]), ["pg_dump"], 16, {
      versioned: () => [v17, v16],
    });
    // The first that is new enough, in search order (newest versioned first).
    expect(found).toMatchObject({ dir: v17, major: 17 });
    expect(found.text).toBe("pg_dump (PostgreSQL) 17.1");
  });

  it("when none is new enough, the newest found, so the caller can name the gap", async () => {
    const a = bin("short-12", 12);
    const b = bin("short-14", 14);
    const found = await findToolsAtLeast(env([a]), ["pg_dump"], 16, { versioned: () => [b] });
    expect(found).toMatchObject({ dir: b, major: 14 });
  });

  it("passes over a tool that won't report its version", async () => {
    const broken = bin("broken", "broken");
    const good = bin("good-16", 16);
    const found = await findToolsAtLeast(env([broken]), ["pg_dump"], 16, {
      versioned: () => [good],
    });
    expect(found.dir).toBe(good);
  });

  it("no tools anywhere: no_tools, with the way to fix it", async () => {
    const error = await findToolsAtLeast(
      env([join(root, "nothing")]),
      ["pg_restore"],
      16,
      none,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BackupError);
    expect((error as BackupError).code).toBe("no_tools");
    expect((error as BackupError).message).toContain("PG_BIN");
  });

  it("for a server, its own version wherever it is, else the nearest newer one (S-1150)", async () => {
    const v14 = bin("fit-14", 14);
    const v15 = bin("fit-15", 15);
    const v16 = bin("fit-16", 16);
    const v17 = bin("fit-17", 17);
    const v18 = bin("fit-18", 18);
    const find = (path: string[], versioned: string[], server: number, atLeast?: number) =>
      findToolsFor(env(path), ["pg_dump", "pg_restore"], server, {
        versioned: () => versioned,
        ...(atLeast === undefined ? {} : { atLeast }),
      });
    // A newer one first on PATH, the server's own last in the list.
    expect(await find([v18], [v17, v16, v15, v14], 15)).toMatchObject({ dir: v15, major: 15 });
    // Not there: the nearest newer one, never the newest.
    expect(await find([v18], [v17, v16, v14], 15)).toMatchObject({ dir: v16, major: 16 });
    // One that can read a backup made by 16's pg_dump.
    expect(await find([v15], [v18, v17, v16], 15, 16)).toMatchObject({ dir: v16, major: 16 });
    // None new enough: the newest, so the caller can say how far short it is.
    expect(await find([v14], [v15], 16)).toMatchObject({ dir: v15, major: 15 });
    // A person's choice stands, whatever else is installed.
    expect(
      await findToolsFor(env([v15], { PG_BIN: v17 }), ["pg_restore"], 15, {
        versioned: () => [v15],
      }),
    ).toMatchObject({ dir: v17, major: 17 });
    // One that won't say its version is passed over; none at all is no_tools.
    const broken = bin("fit-broken", "broken");
    expect((await find([broken], [v16], 16)).dir).toBe(v16);
    await expect(find([broken], [], 16)).rejects.toMatchObject({ code: "no_tools" });
  });
});

describe("which pg_restore can restore into which server (S-1150)", () => {
  it("never an older one, and never 17 or newer into a server before 17", () => {
    expect([15, 16, 17, 18, 19].map((tool) => restoresInto(tool, 15))).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect([15, 16, 17].map((tool) => restoresInto(tool, 16))).toEqual([false, true, false]);
    expect([16, 17, 18, 19].map((tool) => restoresInto(tool, 17))).toEqual([
      false,
      true,
      true,
      true,
    ]);
  });

  it("names the packages to install, and PG_BIN", () => {
    expect(installTools(15)).toContain("postgresql-client-15");
    expect(installTools(15)).toContain("PG_BIN");
  });
});
