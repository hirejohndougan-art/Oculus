// The import folders and the files folder kept apart (S-602): one inside
// the other is refused either way round, through a link too, before the
// folder is even made; a neighbour with a longer name is fine.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importFolderFrom, newspaperDirFrom, omekaDirFrom } from "./admin-server.js";

let base: string;
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), "oculus-s602-"));
  mkdirSync(join(base, "files", "org"), { recursive: true });
  mkdirSync(join(base, "files-import"));
  symlinkSync(join(base, "files"), join(base, "link"));
});
afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

describe("importFolderFrom", () => {
  it("refuses a folder in the files folder, the files folder itself, and one that holds it", () => {
    const OCULUS_FILES_DIR = join(base, "files");
    for (const dir of [
      join(base, "files"),
      join(base, "files", "org"),
      join(base, "files", "not", "made", "yet"),
      join(base, "link", "imports"),
      join(base, "files-import", "..", "files"),
      base,
    ]) {
      expect(
        importFolderFrom({ OCULUS_FILES_DIR, OCULUS_OMEKA_DIR: dir }, "OCULUS_OMEKA_DIR"),
        dir,
      ).toEqual({ problem: "in_files" });
      expect(omekaDirFrom({ OCULUS_FILES_DIR, OCULUS_OMEKA_DIR: dir })).toBeUndefined();
      expect(newspaperDirFrom({ OCULUS_FILES_DIR, OCULUS_NEWSPAPER_DIR: dir })).toBeUndefined();
    }
  });

  it("takes a folder of its own, made yet or not", () => {
    const OCULUS_FILES_DIR = join(base, "files");
    for (const dir of [join(base, "files-import"), join(base, "..files"), join(base, "later")]) {
      expect(newspaperDirFrom({ OCULUS_FILES_DIR, OCULUS_NEWSPAPER_DIR: ` ${dir} ` })).toBe(dir);
    }
    expect(newspaperDirFrom({ OCULUS_NEWSPAPER_DIR: "batches" })).toBeUndefined();
    expect(newspaperDirFrom({})).toBeUndefined();
  });
});
