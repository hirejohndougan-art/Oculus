// A backup the host killed leaves its private folder, with the password
// file, in the temporary folder (S-226). The next backup removes only
// Oculus's own, real, owned folders older than a day. No database needed.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  removeStaleWorkspaces,
  resolveConnection,
  STALE_WORKSPACE_MS,
  workspace,
} from "./backup-connection.js";

let root: string;
const DAY_AGO = (Date.now() - STALE_WORKSPACE_MS - 60_000) / 1000;

function folder(name: string, old: boolean): string {
  const dir = join(root, name);
  mkdirSync(dir, { mode: 0o700 });
  writeFileSync(join(dir, "pgpass"), "*:*:*:*:not-a-real-password\n", { mode: 0o600 });
  if (old) utimesSync(dir, DAY_AGO, DAY_AGO);
  return dir;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "oculus-s226-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("removeStaleWorkspaces (S-226)", () => {
  it("removes an old leftover workspace and keeps a recent one", async () => {
    const old = folder("oculus-backup-Ab12Cd", true);
    const recent = folder("oculus-backup-Zz99Yy", false);
    expect(await removeStaleWorkspaces(root)).toEqual(["oculus-backup-Ab12Cd"]);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(recent)).toBe(true);
  });

  it("leaves other names alone, however old", async () => {
    const others = [
      folder("oculus-backup-toolong1", true),
      folder("oculus-backup-ab", true),
      folder("oculus-restore-Ab12Cd", true),
      folder("someone-elses", true),
      folder("oculus-backup-Ab12C.", true),
    ];
    expect(await removeStaleWorkspaces(root)).toEqual([]);
    for (const dir of others) expect(existsSync(dir)).toBe(true);
  });

  it("never follows or removes a link with an Oculus name, nor what it points at", async () => {
    const target = folder("precious", true);
    const link = join(root, "oculus-backup-Lnk001");
    symlinkSync(target, link);
    expect(await removeStaleWorkspaces(root)).toEqual([]);
    expect(existsSync(join(target, "pgpass"))).toBe(true);
    expect(existsSync(link)).toBe(true);
  });

  it("leaves a plain file with an Oculus name alone", async () => {
    const file = join(root, "oculus-backup-File01");
    writeFileSync(file, "x");
    utimesSync(file, DAY_AGO, DAY_AGO);
    expect(await removeStaleWorkspaces(root)).toEqual([]);
    expect(existsSync(file)).toBe(true);
  });

  it("skips folders owned by another account", async () => {
    const old = folder("oculus-backup-Ab12Cd", true);
    const realGetuid = process.getuid;
    if (realGetuid === undefined) return;
    process.getuid = () => realGetuid() + 1;
    try {
      expect(await removeStaleWorkspaces(root)).toEqual([]);
    } finally {
      process.getuid = realGetuid;
    }
    expect(existsSync(old)).toBe(true);
  });

  it("is quiet when the temporary folder can't be read", async () => {
    expect(await removeStaleWorkspaces(join(root, "missing"))).toEqual([]);
  });

  it("runs at the start of every new workspace", async () => {
    const old = folder("oculus-backup-Old001", true);
    const connection = resolveConnection("postgresql://someone:fake@localhost:5432/oculus");
    const space = await workspace(connection, {}, "oculus-backup", root);
    try {
      expect(existsSync(old)).toBe(false);
      expect(existsSync(space.dir)).toBe(true);
    } finally {
      await space.remove();
    }
  });
});
