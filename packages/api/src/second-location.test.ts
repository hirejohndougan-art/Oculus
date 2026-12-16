// The second storage location's folder (T-144b7, D-549): checked as the
// backup folder is, never made, marked as this install's only when empty,
// and refused when it is another install's, holds other things, or lost its
// mark while copies are recorded there (a disk not mounted).
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SECOND_MARKER, secondLocation } from "./second-location.js";

let root: string;
const install = randomUUID();

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "oculus-second-place-"));
  mkdirSync(join(root, "files"), { mode: 0o700 });
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function folder(name: string, mode = 0o700): string {
  const dir = join(root, name);
  mkdirSync(dir, { mode, recursive: true });
  chmodSync(dir, mode);
  return dir;
}

const envFor = (dir: string) => ({
  OCULUS_FILES_DIR: join(root, "files"),
  OCULUS_BACKUP_DIR: join(root, "backups"),
  OCULUS_SECOND_COPY_DIR: dir,
  // The test's folders share one disk: meant here.
  OCULUS_SECOND_COPY_SAME_DISK: "on",
});

describe("the second location's folder (T-144b7)", () => {
  it("is not set when the variable is empty", async () => {
    expect(await secondLocation({ OCULUS_SECOND_COPY_DIR: "  " })).toEqual({ state: "not_set" });
  });

  it("refuses places it must never use, and never makes a missing folder", async () => {
    const problem = (dir: string) => secondLocation(envFor(dir));
    expect(await problem("relative/second")).toEqual({
      state: "problem",
      problem: "folder_not_absolute",
    });
    expect(await problem(join(root, "public_html", "second"))).toMatchObject({
      problem: "folder_public",
    });
    expect(await problem(join(root, "files", "second"))).toMatchObject({
      problem: "folder_in_files",
    });
    expect(await problem(root)).toMatchObject({ problem: "folder_in_files" });
    expect(await problem(join(root, "backups", "second"))).toMatchObject({
      problem: "folder_in_backups",
    });
    expect(await problem(join(process.cwd(), "second"))).toMatchObject({
      problem: "folder_in_app",
    });
    const missing = join(root, "not-mounted");
    expect(await problem(missing)).toMatchObject({ problem: "folder_missing" });
    expect(existsSync(missing)).toBe(false);
    const target = folder("real-second");
    symlinkSync(target, join(root, "linked-second"));
    expect(await problem(join(root, "linked-second"))).toMatchObject({ problem: "folder_link" });
    writeFileSync(join(root, "a-file"), "");
    expect(await problem(join(root, "a-file"))).toMatchObject({ problem: "folder_not_folder" });
    expect(await problem(folder("open-second", 0o755))).toMatchObject({ problem: "folder_open" });
  });

  it("marks an empty folder as this install's only when asked, and keeps to it", async () => {
    const dir = folder("empty-second");
    expect(await secondLocation(envFor(dir), { installId: install })).toMatchObject({
      state: "ready",
      marked: false,
      sameDisk: true,
    });
    expect(existsSync(join(dir, SECOND_MARKER))).toBe(false);
    expect(await secondLocation(envFor(dir), { installId: install, claim: true })).toMatchObject({
      state: "ready",
      marked: true,
    });
    expect(JSON.parse(readFileSync(join(dir, SECOND_MARKER), "utf8"))).toEqual({ install });
    expect(await secondLocation(envFor(dir), { installId: randomUUID() })).toEqual({
      state: "problem",
      problem: "folder_shared",
    });
    // Its mark gone while copies are recorded there: a disk not mounted.
    rmSync(join(dir, SECOND_MARKER));
    expect(
      await secondLocation(envFor(dir), { installId: install, claim: true, hasCopies: true }),
    ).toEqual({ state: "problem", problem: "folder_lost" });
    expect(existsSync(join(dir, SECOND_MARKER))).toBe(false);
  });

  it("never fills an empty folder on the files folder's disk unless that is meant", async () => {
    const dir = folder("maybe-unmounted");
    const env = { ...envFor(dir), OCULUS_SECOND_COPY_SAME_DISK: "" };
    expect(await secondLocation(env, { installId: install, claim: true })).toEqual({
      state: "problem",
      problem: "folder_same_disk",
    });
    expect(existsSync(join(dir, SECOND_MARKER))).toBe(false);
  });

  it("refuses a folder inside the files folder even when its name starts with two dots", async () => {
    mkdirSync(join(root, "files", "..copy"), { mode: 0o700 });
    expect(await secondLocation(envFor(join(root, "files", "..copy")))).toMatchObject({
      problem: "folder_in_files",
    });
  });

  it("never fills a folder holding other things", async () => {
    const dir = folder("busy-second");
    writeFileSync(join(dir, "someone-elses.txt"), "invented");
    expect(await secondLocation(envFor(dir), { installId: install, claim: true })).toEqual({
      state: "problem",
      problem: "folder_not_ours",
    });
    expect(existsSync(join(dir, SECOND_MARKER))).toBe(false);
  });

  it("refuses a mark it can't read as one", async () => {
    const dir = folder("odd-mark");
    writeFileSync(join(dir, SECOND_MARKER), "not json");
    expect(await secondLocation(envFor(dir), { installId: install })).toEqual({
      state: "problem",
      problem: "folder_unusable",
    });
  });
});
