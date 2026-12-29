// The list of stored files a full backup is made from (S-1851): a file or
// folder that goes while the list is made is left out, as the purge would
// leave it; a folder that is there and can't be read stops the backup.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { storedFiles } from "./full-backup.js";

/** Paths that answer with an error, as the system would. */
const answers = vi.hoisted(() => new Map<string, string>());

vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  const or =
    <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
    (...args: A): Promise<R> => {
      const code = answers.get(String(args[0]));
      return code === undefined
        ? call(...args)
        : Promise.reject(Object.assign(new Error(code), { code }));
    };
  return { ...real, lstat: or(real.lstat), readdir: or(real.readdir as never) };
});

const ORG = "0c0c0c0c-0000-4000-8000-000000000004";
const KEPT = "a".repeat(64);
const GONE = "b".repeat(64);
let dir: string;

beforeEach(() => {
  answers.clear();
  dir = mkdtempSync(join(tmpdir(), "oculus-listing-"));
  for (const hash of [KEPT, GONE]) {
    const folder = join(dir, ORG, "sha256", hash.slice(0, 2));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, hash), "invented");
  }
  mkdirSync(join(dir, ORG, "thumbnails", "400"), { recursive: true });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

it("leaves out what is removed while the list is made", async () => {
  answers.set(join(dir, ORG, "sha256", "bb", GONE), "ENOENT");
  answers.set(join(dir, ORG, "thumbnails", "400"), "ENOENT");
  const { files, skipped } = await storedFiles(dir);
  expect(files.map((f) => f.rel)).toEqual([`${ORG}/sha256/aa/${KEPT}`]);
  expect(skipped).toBe(2);
});

it("stops on a folder that is there and can't be read, never taking it for an empty one", async () => {
  answers.set(join(dir, ORG, "sha256"), "EIO");
  await expect(storedFiles(dir)).rejects.toMatchObject({ code: "EIO" });
});
