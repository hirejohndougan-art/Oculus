// Checking a bag (S-593, D-773): a right one, a folder or a tar file, has
// nothing wrong; every way a bag can be wrong is found and named by its
// file; a check goes on where it stopped; what isn't a bag is said so; and a
// hostile tar file is only read. Every bag here is made in the test.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { recordMets } from "@oculus/core/mets";
import { writePremis } from "@oculus/core/premis";
import { NOTHING_CHECKED, checkBag, openBag, type BagCheckReport } from "./bag-check.js";

const temp: string[] = [];
let dir: string;
afterAll(() => {
  for (const d of temp) rmSync(d, { recursive: true, force: true });
});

const sum = (name: string, body: string | Buffer) => createHash(name).update(body).digest("hex");
const put = (path: string, body: string | Buffer) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), body);
};
const get = (path: string) => readFileSync(join(dir, path), "utf8");

const LETTER = "An invented letter.\n";
const PREMIS = writePremis({
  objects: [{ sha256: sum("sha256", LETTER), bytes: LETTER.length, mediaType: "text/plain" }],
  events: [],
  agents: [],
});
const METS = recordMets({
  id: "one",
  title: "One",
  kind: "record",
  createdAt: "2026-12-23T16:00:00Z",
  organization: "Invented Society",
  software: "Oculus",
  descriptive: [],
  history: {
    path: "premis.xml",
    mediaType: "application/xml",
    bytes: PREMIS.length,
    sha256: sum("sha256", PREMIS),
    type: "PREMIS",
  },
  files: [
    {
      path: "files/letter.txt",
      mediaType: "text/plain",
      bytes: LETTER.length,
      sha256: sum("sha256", LETTER),
    },
  ],
});
const DATA = {
  "data/one/files/letter.txt": LETTER,
  "data/one/premis.xml": PREMIS,
  "data/one/mets.xml": METS,
  "data/50% off.txt": "",
};

/** Writes the manifests and tag files for what is in `files`. */
function tags(files: Readonly<Record<string, string>> = DATA) {
  const manifest = (name: string) =>
    Object.entries(files)
      .map(([path, body]) => `${sum(name, body)}  ${path.replace(/%/g, "%25")}\n`)
      .join("");
  const bytes = Object.values(files).reduce((n, body) => n + Buffer.byteLength(body), 0);
  put("bagit.txt", "BagIt-Version: 1.0\nTag-File-Character-Encoding: UTF-8\n");
  put(
    "bag-info.txt",
    `Payload-Oxum: ${String(bytes)}.${String(Object.keys(files).length)}\nContact-Name: Nobody\n`,
  );
  put("manifest-sha256.txt", manifest("sha256"));
  put("manifest-md5.txt", manifest("md5"));
  tagManifest();
}
function tagManifest(
  names = ["bagit.txt", "bag-info.txt", "manifest-sha256.txt", "manifest-md5.txt"],
) {
  put("tagmanifest-sha512.txt", names.map((n) => `${sum("sha512", get(n))}  ${n}\n`).join(""));
}

beforeEach(() => {
  dir = join(mkdtempSync(join(tmpdir(), "oculus-bag-check-")), "the-bag");
  temp.push(dirname(dir));
  for (const [path, body] of Object.entries(DATA)) put(path, body);
  tags();
});

async function check(path = dir): Promise<BagCheckReport> {
  const bag = await openBag(path);
  try {
    return await checkBag(bag);
  } finally {
    await bag.close();
  }
}
const found = async (path?: string) =>
  (await check(path)).problems.map((p) => [p.code, p.path].filter((x) => x !== undefined));
function tar(): string {
  const file = `${dir}.tar`;
  const run = spawnSync("tar", ["-cf", file, "-C", dirname(dir), "the-bag"]);
  expect(run.status).toBe(0);
  return file;
}

describe("checkBag (S-593)", () => {
  it("finds nothing wrong with a right bag, as a folder and as a tar file", async () => {
    for (const path of [dir, tar()]) {
      expect(await check(path)).toMatchObject({
        finished: true,
        problems: [],
        problemCount: 0,
        files: 9,
        metadataFiles: 2,
        tooLarge: 0,
      });
    }
  });

  it("finds a file changed, missing, added or listed wrongly", async () => {
    appendFileSync(join(dir, "data/one/files/letter.txt"), "x");
    expect(await found()).toEqual([
      ["wrong_total", "bag-info.txt"],
      ["wrong_checksum", "data/one/files/letter.txt"],
    ]);
    unlinkSync(join(dir, "data/one/files/letter.txt"));
    const missing = await check();
    expect(missing.problems.filter((p) => p.code === "missing_file")).toEqual([
      { code: "missing_file", path: "data/one/files/letter.txt", detail: "manifest-md5.txt" },
      { code: "missing_file", path: "data/one/files/letter.txt", detail: "manifest-sha256.txt" },
    ]);
    // The METS file names it too.
    expect(missing.problems.at(-1)).toEqual({
      code: "mets_wrong_file",
      path: "data/one/mets.xml",
      detail: "files/letter.txt",
    });
  });

  it("finds a file no manifest lists, and one only some do", async () => {
    put("data/extra.txt", "x");
    const codes = await found();
    expect(codes.filter(([c]) => c === "not_in_manifest")).toHaveLength(2);
    unlinkSync(join(dir, "data/extra.txt"));
    put("manifest-md5.txt", get("manifest-md5.txt").split("\n").slice(1).join("\n"));
    tagManifest();
    expect(await found()).toEqual([["not_in_manifest", "data/one/files/letter.txt"]]);
  });

  it("finds a tag file changed, and a manifest nothing vouches for", async () => {
    appendFileSync(join(dir, "bag-info.txt"), "Changed: yes\n");
    expect(await found()).toEqual([["wrong_checksum", "bag-info.txt"]]);
    tagManifest(["bagit.txt", "bag-info.txt", "manifest-sha256.txt"]);
    expect(await found()).toEqual([["manifest_not_in_tag_manifest", "manifest-md5.txt"]]);
  });

  it("finds what the tag files say wrongly", async () => {
    put("bagit.txt", "BagIt-Version: 9\nTag-File-Character-Encoding: UTF-8\n");
    put("fetch.txt", "https://example.org/x 1 data/x\n");
    put(
      "manifest-sha256.txt",
      `${get("manifest-sha256.txt")}not a line\n${"0".repeat(64)}  ../x\n`,
    );
    tagManifest();
    expect(await found()).toEqual([
      ["bad_bagit_txt", "bagit.txt"],
      ["fetch_not_supported", "fetch.txt"],
      ["bad_manifest", "manifest-sha256.txt"],
      ["bad_manifest", "manifest-sha256.txt"],
    ]);
    unlinkSync(join(dir, "manifest-sha256.txt"));
    unlinkSync(join(dir, "manifest-md5.txt"));
    expect((await found()).map(([c]) => c)).toContain("no_manifest");
  });

  it("checks METS and PREMIS against their schemas, each file by name", async () => {
    const files = {
      ...DATA,
      "data/one/premis.xml": PREMIS.replace("<size>", "<weight>").replace("</size>", "</weight>"),
      "data/two/premis.xml": PREMIS,
      "data/three/mets.xml": '<!DOCTYPE x [<!ENTITY a "b">]><mets/>',
      "data/four/mets.xml": "<mets",
    };
    for (const [path, body] of Object.entries(files)) put(path, body);
    tags(files);
    const report = await check();
    expect(report.problems.map((p) => [p.code, p.path])).toEqual([
      ["bad_xml", "data/three/mets.xml"],
      ["bad_xml", "data/four/mets.xml"],
      ["bad_xml", "data/four/mets.xml"],
      // Its METS gives the PREMIS file's checksum as it was.
      ["mets_wrong_file", "data/one/mets.xml"],
      ["bad_xml", "data/one/premis.xml"],
    ]);
    expect(report.problems.at(-1)?.detail).toContain("weight");
  });

  it("follows a METS file's links written with ./ or ../ (S-1876)", async () => {
    const files = {
      ...DATA,
      "data/one/mets.xml": METS.replace("files/letter.txt", "../one/./files/letter.txt"),
    };
    expect(files["data/one/mets.xml"]).not.toBe(METS);
    put("data/one/mets.xml", files["data/one/mets.xml"]);
    tags(files);
    expect((await check()).problems).toEqual([]);
    // One that leaves the bag still names no file of it.
    const out = METS.replace("files/letter.txt", "../../../files/letter.txt");
    put("data/one/mets.xml", out);
    tags({ ...DATA, "data/one/mets.xml": out });
    expect((await check()).problems.map((p) => p.code)).toEqual(["mets_wrong_file"]);
  });

  it("goes on where it stopped, and ends as a check in one go does", async () => {
    appendFileSync(join(dir, "data/one/files/letter.txt"), "x");
    const once = await check();
    let progress: BagCheckReport | typeof NOTHING_CHECKED = NOTHING_CHECKED;
    let runs = 0;
    for (; runs < 50; runs++) {
      const bag = await openBag(dir);
      let left = 2;
      const report: BagCheckReport = await checkBag(bag, progress, () => left-- > 0);
      await bag.close();
      progress = report;
      if (report.finished) break;
    }
    expect(runs).toBeGreaterThan(3);
    expect(progress).toEqual(once);
  });

  it("says a tar file cut short is broken, and what isn't a bag isn't one", async () => {
    const file = tar();
    const bytes = readFileSync(file);
    writeFileSync(file, bytes.subarray(0, 3000));
    await expect(check(file)).rejects.toMatchObject({ code: "broken_archive" });
    writeFileSync(file, Buffer.alloc(2048));
    await expect(check(file)).rejects.toMatchObject({ code: "not_a_bag" });
    writeFileSync(file, "An invented text, long enough to hold a header. ".repeat(20));
    await expect(check(file)).rejects.toMatchObject({ code: "not_a_bag" });
    unlinkSync(join(dir, "bagit.txt"));
    await expect(check()).rejects.toMatchObject({ code: "not_a_bag" });
    await expect(check(join(dir, "nowhere"))).rejects.toMatchObject({ code: "not_a_bag" });
  });

  it("never follows a link, and refuses paths that leave the bag", async () => {
    symlinkSync("/etc/hostname", join(dir, "data/link.txt"));
    for (const path of [dir, tar()]) {
      expect((await check(path)).problems[0]).toMatchObject({ code: "unsafe_path" });
    }
    unlinkSync(join(dir, "data/link.txt"));
    // A tar file whose entry climbs out of its folder.
    const file = `${dir}-climbs.tar`;
    const run = spawnSync("tar", [
      "-cf",
      file,
      "-C",
      dirname(dir),
      "--transform",
      "s,the-bag/data/one/mets.xml,the-bag/../../evil.txt,",
      "-P",
      "the-bag",
    ]);
    expect(run.status).toBe(0);
    const codes = (await check(file)).problems.map((p) => p.code);
    expect(codes).toContain("unsafe_path");
    expect(codes).toContain("missing_file");
  });

  it("reads long names and tar files other programs write", async () => {
    const long = `data/${"long-folder-name/".repeat(9)}letter.txt`;
    const files = { ...DATA, [long]: LETTER };
    put(long, LETTER);
    tags(files);
    for (const format of ["gnu", "pax", "ustar"]) {
      const file = `${dir}-${format}.tar`;
      const run = spawnSync("tar", [
        `--format=${format}`,
        "-cf",
        file,
        "-C",
        dirname(dir),
        "the-bag",
      ]);
      expect(run.status).toBe(0);
      expect(await check(file)).toMatchObject({ problemCount: 0, files: 10 });
    }
  });
});
