// The background job's sweep of the public copies goes on past a folder it
// can't delete (S-1558, review run F06): emails, backups and updates are the
// same run's later work. Every name is invented.
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { removeOldCardCopies } from "./static-cache.js";

vi.mock("node:fs", async (original) => {
  const fs = await original<typeof import("node:fs")>();
  return {
    ...fs,
    // A folder something is still being written into, as the system says it.
    rmSync: (path: string, options?: Parameters<typeof fs.rmSync>[1]) => {
      if (path.includes(".old-") && !path.endsWith(".old-0123456789abcdef")) {
        throw Object.assign(new Error("directory not empty"), { code: "ENOTEMPTY" });
      }
      fs.rmSync(path, options);
    },
  };
});

let web: string;
beforeEach(() => {
  web = mkdtempSync(join(tmpdir(), "oculus-sweep-"));
});
afterEach(() => {
  rmSync(web, { recursive: true, force: true });
});

it("deletes what it can and never throws for the rest", () => {
  const root = join(web, "oculus-cache");
  const stuck = join(root, ".old-00000000deadbeef");
  const gone = join(root, ".old-0123456789abcdef");
  const card = join(root, "archives", "card", "record", "file.jpg");
  for (const dir of [stuck, gone, join(card, "..")]) mkdirSync(dir, { recursive: true });
  writeFileSync(card, "x");
  const longAgo = new Date(Date.now() - 7 * 3_600_000);
  utimesSync(card, longAgo, longAgo);
  expect(removeOldCardCopies(web)).toBe(1);
  expect(existsSync(stuck)).toBe(true);
  expect(existsSync(gone)).toBe(false);
  expect(existsSync(card)).toBe(false);
});
