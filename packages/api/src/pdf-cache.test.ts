import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DiskPdfCache } from "./pdf-cache.js";

const dirs: string[] = [];
function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), "oculus-s353-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const key = (n: number): string =>
  createHash("sha256")
    .update(`key ${String(n)}`)
    .digest("hex");
const pdf = (size: number, fill = 1): Uint8Array => {
  const body = new Uint8Array(size).fill(fill);
  body.set(Buffer.from("%PDF-"));
  return body;
};

describe("DiskPdfCache (S-353)", () => {
  it("keeps a PDF under its key, in a folder it makes, and gives the same bytes after a restart", async () => {
    const dir = join(temp(), "cache", "finding-aid-pdf");
    const first = new DiskPdfCache(dir);
    expect(await first.get(key(1))).toBeUndefined();
    expect(await first.set(key(1), pdf(100))).toBe(true);
    const second = new DiskPdfCache(dir);
    expect(Buffer.from((await second.get(key(1))) ?? []).equals(Buffer.from(pdf(100)))).toBe(true);
    expect(readdirSync(dir)).toEqual([`${key(1)}.pdf`]);
  });

  it("refuses keys that aren't 64 hex digits, so no text of a visitor reaches a path", async () => {
    const cache = new DiskPdfCache(temp());
    for (const bad of ["", "../x", "a".repeat(63), "A".repeat(64), `${"a".repeat(60)}.pdf`]) {
      expect(await cache.set(bad, pdf(10))).toBe(false);
      expect(await cache.get(bad)).toBeUndefined();
    }
  });

  it("treats a file that isn't a PDF, or is too large, as a miss", async () => {
    const dir = temp();
    const cache = new DiskPdfCache(dir, { maxBytes: 1000 });
    writeFileSync(join(dir, `${key(2)}.pdf`), "not a pdf at all");
    expect(await cache.get(key(2))).toBeUndefined();
    expect(await cache.set(key(3), pdf(1001))).toBe(false);
    expect(await cache.set(key(3), new Uint8Array(3))).toBe(false);
  });

  it("drops the least recently used files first when it passes its bytes or entries", async () => {
    const dir = temp();
    let now = 1_000_000;
    const cache = new DiskPdfCache(dir, { maxBytes: 350, maxEntries: 10, now: () => now });
    const touch = (name: string, at: number): void => {
      utimesSync(join(dir, name), new Date(at), new Date(at));
    };
    await cache.set(key(1), pdf(100));
    touch(`${key(1)}.pdf`, 1_000);
    await cache.set(key(2), pdf(100));
    touch(`${key(2)}.pdf`, 2_000);
    await cache.set(key(3), pdf(100));
    touch(`${key(3)}.pdf`, 3_000);
    // A read of the oldest makes it the newest.
    now = 9_000_000;
    expect(await cache.get(key(1))).toBeDefined();
    await cache.set(key(4), pdf(100));
    // 400 bytes over a 350 limit: the oldest by time is key 2.
    expect(readdirSync(dir).sort()).toEqual([key(1), key(3), key(4)].map((k) => `${k}.pdf`).sort());
    const small = new DiskPdfCache(dir, { maxEntries: 2, now: () => now });
    await small.trim();
    expect(readdirSync(dir)).toHaveLength(2);
    expect(statSync(join(dir, `${key(4)}.pdf`)).size).toBe(100);
  });

  it("removes a crash's old temporary files and ignores other files", async () => {
    const dir = temp();
    const stale = join(dir, `.${key(5)}.${"0".repeat(16)}.tmp`);
    writeFileSync(stale, "half");
    utimesSync(stale, new Date(1_000), new Date(1_000));
    writeFileSync(join(dir, "notes.txt"), "mine");
    const cache = new DiskPdfCache(dir);
    await cache.set(key(6), pdf(50));
    expect(readdirSync(dir).sort()).toEqual([`${key(6)}.pdf`, "notes.txt"].sort());
  });

  it("never throws when the folder can't be made", async () => {
    const dir = temp();
    writeFileSync(join(dir, "file"), "x");
    const cache = new DiskPdfCache(join(dir, "file", "under"));
    expect(await cache.set(key(7), pdf(50))).toBe(false);
    expect(await cache.get(key(7))).toBeUndefined();
  });
});
