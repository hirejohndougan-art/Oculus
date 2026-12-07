// Request bodies spooled to a file by index.php (S-199, D-282): the path the
// front passes is checked as if anyone had written it. Only a private plain
// file named like the front's, directly in this install's body folder, is
// ever opened; links, pipes, hard links, files others can read, other
// folders and other names are refused. Every file here is invented.
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  linkSync,
  lutimesSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  BODY_DIR_ENV,
  bodyDirOf,
  openSpooledBody,
  sweepSpooledBodies,
  SPOOLED_BODY_MAX_AGE_MS,
} from "./spooled-body.js";

const root = mkdtempSync(join(tmpdir(), "oculus-spool-"));
const dir = join(root, ".oculus-bodies");
const elsewhere = join(root, "elsewhere");
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const NAME = `body-${"ab".repeat(16)}.tmp`;
const OTHER = `body-${"cd".repeat(16)}.tmp`;

beforeEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(elsewhere, { recursive: true, force: true });
  mkdirSync(dir, { mode: 0o700 });
  chmodSync(dir, 0o700);
  mkdirSync(elsewhere, { mode: 0o700 });
});

function spool(name: string, bytes: Buffer | string, mode = 0o600, at = dir): string {
  const path = join(at, name);
  writeFileSync(path, bytes, { mode });
  chmodSync(path, mode);
  return path;
}

async function readAll(path: unknown, bodyDir = dir) {
  const opened = await openSpooledBody(path, bodyDir);
  if (!opened.ok) return opened;
  const chunks: Buffer[] = [];
  for await (const chunk of opened.body.stream) chunks.push(chunk as Buffer);
  await opened.body.close();
  return { ok: true as const, size: opened.body.size, bytes: Buffer.concat(chunks) };
}

describe("the body folder", () => {
  it("is OCULUS_BODY_DIR, else .oculus-bodies in the home folder", () => {
    expect(bodyDirOf({ [BODY_DIR_ENV]: "/srv/x/bodies", HOME: "/home/u" })).toBe("/srv/x/bodies");
    expect(bodyDirOf({ [BODY_DIR_ENV]: "  ", HOME: "/home/u" })).toBe("/home/u/.oculus-bodies");
  });
});

describe("opening a spooled body (S-199)", () => {
  it("streams a private plain file of the front's in the body folder, a piece at a time", async () => {
    const bytes = Buffer.alloc(3 * 1024 * 1024 + 7, 0x5a);
    const got = await readAll(spool(NAME, bytes));
    expect(got).toMatchObject({ ok: true, size: bytes.length });
    expect(got.ok && got.bytes.equals(bytes)).toBe(true);
  });

  it("refuses anything but an absolute path to a front's file name", async () => {
    spool(NAME, "x");
    for (const path of [
      undefined,
      null,
      42,
      ["x"],
      NAME,
      `./${NAME}`,
      join(dir, "body-short.tmp"),
      join(dir, `${NAME}.php`),
      join(dir, "oculus.env"),
      join(dir, "..", "oculus.env"),
      `${dir}/../.oculus-bodies/${NAME}`,
      `${dir}//${NAME}`,
      `${join(dir, NAME)}\0`,
      `/${"a/".repeat(3000)}${NAME}`,
    ]) {
      expect((await readAll(path)).ok, String(path)).toBe(false);
    }
  });

  it("refuses a file of the right name in another folder", async () => {
    const path = spool(NAME, "secret", 0o600, elsewhere);
    expect(await readAll(path)).toEqual({ ok: false, reason: "not in the body folder" });
    // Nor through a link to that folder from the body folder's parent.
    symlinkSync(elsewhere, join(root, "via-link"));
    expect((await readAll(join(root, "via-link", NAME))).ok).toBe(false);
    rmSync(join(root, "via-link"));
  });

  it("refuses a link in the file's place, never following it", async () => {
    writeFileSync(join(root, "oculus.env"), "OCULUS_SECRET_KEY='not-a-real-secret'\n", {
      mode: 0o600,
    });
    symlinkSync(join(root, "oculus.env"), join(dir, NAME));
    expect(await readAll(join(dir, NAME))).toEqual({ ok: false, reason: "could not be opened" });
  });

  it("refuses a hard link (a second name for another file)", async () => {
    const outside = spool(OTHER, "another file", 0o600, elsewhere);
    linkSync(outside, join(dir, NAME));
    expect((await readAll(join(dir, NAME))).ok).toBe(false);
  });

  it("refuses a file others may read, a folder, and a pipe, without waiting on it", async () => {
    spool(NAME, "x", 0o644);
    expect((await readAll(join(dir, NAME))).ok).toBe(false);
    rmSync(join(dir, NAME));
    mkdirSync(join(dir, NAME), { mode: 0o700 });
    expect((await readAll(join(dir, NAME))).ok).toBe(false);
    rmSync(join(dir, NAME), { recursive: true });
    execFileSync("mkfifo", ["-m", "600", join(dir, NAME)]);
    expect(await readAll(join(dir, NAME))).toEqual({
      ok: false,
      reason: "not a private plain file",
    });
  });

  it("refuses everything when others may write to the body folder", async () => {
    const path = spool(NAME, "x");
    chmodSync(dir, 0o777);
    expect(await readAll(path)).toEqual({
      ok: false,
      reason: "the body folder is not this account's alone",
    });
    chmodSync(dir, 0o700);
  });

  it("refuses when the body folder is missing", async () => {
    const path = spool(NAME, "x");
    expect((await readAll(path, join(root, "missing"))).ok).toBe(false);
  });
});

describe("sweeping spooled bodies left behind", () => {
  it("deletes the front's files older than six hours, and nothing else", async () => {
    const now = Date.now();
    const old = (path: string) => {
      const t = new Date(now - SPOOLED_BODY_MAX_AGE_MS - 60_000);
      utimesSync(path, t, t);
    };
    old(spool(NAME, "old"));
    spool(OTHER, "fresh");
    const keep = spool("notes.txt", "not the front's");
    old(keep);
    const target = spool(`body-${"ef".repeat(16)}.tmp`, "outside", 0o600, elsewhere);
    old(target);
    const link = join(dir, `body-${"01".repeat(16)}.tmp`);
    symlinkSync(target, link);
    const t = new Date(now - SPOOLED_BODY_MAX_AGE_MS - 60_000);
    lutimesSync(link, t, t);
    expect(await sweepSpooledBodies(dir, now)).toBe(2);
    expect(readdirSync(dir).sort()).toEqual([OTHER, "notes.txt"].sort());
    // The link was removed, never the file it pointed at.
    expect(readdirSync(elsewhere)).toEqual([`body-${"ef".repeat(16)}.tmp`]);
    expect(await sweepSpooledBodies(join(root, "missing"), now)).toBe(0);
  });
});
