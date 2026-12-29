// BagIt bags (T-144b5, D-547): the tag files against RFC 8493, the payload
// names, and Oculus's BagIt profile, checked with bagit-python and the
// profile validator where they are installed.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  BAGIT_TXT,
  BAG_PROFILE,
  BAG_PROFILE_ID,
  bagInfoTxt,
  bagName,
  bagPathOk,
  bagSize,
  isBagName,
  manifest,
  manifestPath,
  payloadNames,
  tagFiles,
  type BagEntry,
  type BagInfo,
} from "./bagit.js";
import {
  ownBagProblems,
  pythonBagProblems,
  pythonBagValidatorsInstalled,
} from "./bagit.validators.fixtures.js";

const PROFILE_PATH = new URL("../../../docs/bagit/oculus-bag-profile-v1.0.json", import.meta.url);
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

function entry(path: string, bytes: Buffer): BagEntry {
  return {
    path,
    bytes: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    sha512: createHash("sha512").update(bytes).digest("hex"),
  };
}

const INFO: BagInfo = {
  sourceOrganization: "Dickinson\nHistorical Society",
  organizationAddress: "PO Box 1\r\nDickinson, TX",
  contactEmail: "info@example.org",
  externalDescription: "A test bag",
  externalIdentifier: "oculus:record:0b7b9f0e-6c2a-4c55-9a51-6f3c2f4d9a10",
  baggedAt: new Date("2026-12-15T10:30:00Z"),
  payloadBytes: 0,
  payloadFiles: 0,
  contents: "public",
  scope: "record",
  software: "Oculus",
};

/** Writes a whole bag to a new folder, as the builder lays it out. */
function writeBag(payload: { path: string; bytes: Buffer }[], info: BagInfo = INFO): string {
  const dir = mkdtempSync(join(tmpdir(), "oculus-bag-test-"));
  dirs.push(dir);
  const entries = payload.map((p) => entry(p.path, p.bytes));
  for (const p of payload) {
    mkdirSync(dirname(join(dir, p.path)), { recursive: true });
    writeFileSync(join(dir, p.path), p.bytes);
  }
  const total = entries.reduce((n, e) => n + e.bytes, 0);
  const tags = tagFiles({ ...info, payloadBytes: total, payloadFiles: entries.length }, entries);
  const tagEntries = tags.map((t) => entry(t.path, Buffer.from(t.text, "utf8")));
  for (const t of tags) writeFileSync(join(dir, t.path), t.text, "utf8");
  for (const alg of ["sha512", "sha256"] as const) {
    writeFileSync(join(dir, `tagmanifest-${alg}.txt`), manifest(tagEntries, alg), "utf8");
  }
  return dir;
}

describe("the tag files (RFC 8493)", () => {
  it("bagit.txt is exactly the two lines, in order", () => {
    expect(BAGIT_TXT).toBe("BagIt-Version: 1.0\nTag-File-Character-Encoding: UTF-8\n");
  });

  it("bag-info.txt: one line a value, the reserved forms, the profile named", () => {
    const text = bagInfoTxt({ ...INFO, payloadBytes: 1_234_567, payloadFiles: 3 });
    expect(text).toBe(
      [
        "Source-Organization: Dickinson Historical Society",
        "Organization-Address: PO Box 1 Dickinson, TX",
        "Contact-Email: info@example.org",
        "External-Description: A test bag",
        "External-Identifier: oculus:record:0b7b9f0e-6c2a-4c55-9a51-6f3c2f4d9a10",
        "Bagging-Date: 2026-12-15",
        "Payload-Oxum: 1234567.3",
        "Bag-Size: 1.23 MB",
        "Bag-Software-Agent: Oculus",
        `BagIt-Profile-Identifier: ${BAG_PROFILE_ID}`,
        "Oculus-Bag-Contents: public",
        "Oculus-Bag-Scope: record",
        "",
      ].join("\n"),
    );
    const bare = bagInfoTxt({ ...INFO, organizationAddress: null, contactEmail: "  " });
    expect(bare).not.toContain("Organization-Address");
    expect(bare).not.toContain("Contact-Email");
  });

  it("Bag-Size in decimal units, as the RFC's examples", () => {
    expect(bagSize(0)).toBe("0 bytes");
    expect(bagSize(999)).toBe("999 bytes");
    expect(bagSize(42_600_000_000)).toBe("42.6 GB");
    expect(bagSize(43_000_000_000_000)).toBe("43 TB");
    expect(() => bagSize(-1)).toThrow(RangeError);
  });

  it("manifests: sorted, each path once, only CR, LF and % encoded", () => {
    expect(manifestPath("a%b\r\nc d")).toBe("a%25b%0D%0Ac d");
    const a = entry("data/b.txt", Buffer.from("b"));
    const b = entry("data/a.txt", Buffer.from("a"));
    expect(manifest([a, b], "sha256")).toBe(`${b.sha256}  data/a.txt\n${a.sha256}  data/b.txt\n`);
    expect(() => manifest([a, a], "sha512")).toThrow(RangeError);
    expect(() => manifest([{ ...a, sha512: "zz" }], "sha512")).toThrow(RangeError);
  });

  it("bag names and paths", () => {
    const name = bagName(new Date("2026-12-15T10:30:00.123Z"), "0123abcd");
    expect(name).toBe("oculus-bag-20261215T103000Z-0123abcd");
    expect(isBagName(name)).toBe(true);
    expect(isBagName("../x")).toBe(false);
    expect(() => bagName(new Date(), "xyz")).toThrow(RangeError);
    expect(bagPathOk("data/abc/files/file-1.jpg")).toBe(true);
    for (const bad of ["", "/data", "data/../x", "data/.hidden", "data//x", "data/é"]) {
      expect(bagPathOk(bad)).toBe(false);
    }
  });
});

describe("payload names", () => {
  it("public bags never carry the uploaded name", () => {
    expect(
      payloadNames(
        [
          { name: "Smith family letter.pdf", mediaType: "application/pdf" },
          { name: null, mediaType: "image/jpeg" },
          { mediaType: "application/x-unknown" },
        ],
        false,
      ),
    ).toEqual(["file-1.pdf", "file-2.jpg", "file-3.bin"]);
  });

  it("keeps clear of Windows' device names, and many files of one name stay unique (S-1876)", () => {
    const file = (name: string) => ({ name, mediaType: "text/plain" });
    expect(
      payloadNames([file("nul.old.txt"), file("Con.2.txt"), file("console.txt")], true),
    ).toEqual(["nul-file.old.txt", "Con-file.2.txt", "console.txt"]);
    expect(
      payloadNames(
        ["scan.txt", "scan-2.txt", "Scan.txt", "scan.txt", "scan-2.txt"].map(file),
        true,
      ),
    ).toEqual(["scan.txt", "scan-2.txt", "Scan-3.txt", "scan-4.txt", "scan-2-2.txt"]);
  });

  it("full bags keep a plain-ASCII, unique form of it", () => {
    const names = payloadNames(
      [
        { name: "Ünïcödé photo (1).JPG", mediaType: "image/jpeg" },
        { name: "unicode-photo-1.jpg", mediaType: "image/jpeg" },
        { name: "../../etc/passwd", mediaType: "text/plain" },
        { name: "日本語.png", mediaType: "image/png" },
        { name: `${"x".repeat(300)}.tif`, mediaType: "image/tiff" },
        { name: ".htaccess", mediaType: "text/plain" },
        { name: "NUL.txt", mediaType: "text/plain" },
      ],
      true,
    );
    expect(names.slice(0, 4)).toEqual([
      "Unicode-photo-1.jpg",
      "unicode-photo-1-2.jpg",
      "passwd.txt",
      "file-4.png",
    ]);
    expect(names[6]).toBe("NUL-file.txt");
    for (const n of names) {
      expect(bagPathOk(`data/${n}`)).toBe(true);
      expect(Buffer.byteLength(n)).toBeLessThanOrEqual(96);
    }
  });
});

describe("Oculus's BagIt profile", () => {
  it("is the JSON served at its identifier", () => {
    const doc = JSON.parse(readFileSync(PROFILE_PATH, "utf8")) as unknown;
    expect(doc).toEqual(JSON.parse(JSON.stringify(BAG_PROFILE)));
    expect(BAG_PROFILE["BagIt-Profile-Info"]["BagIt-Profile-Identifier"]).toBe(BAG_PROFILE_ID);
    expect(BAG_PROFILE_ID).toMatch(/oculus-bag-profile-v1\.0\.json$/);
  });

  const payload = [
    { path: "data/0b7b9f0e-6c2a-4c55-9a51-6f3c2f4d9a10/dc.xml", bytes: Buffer.from("<x/>") },
    {
      path: "data/0b7b9f0e-6c2a-4c55-9a51-6f3c2f4d9a10/files/file-1.jpg",
      bytes: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
    },
  ];

  it("a bag laid out as the builder lays it out passes Oculus's own RFC checks", () => {
    expect(ownBagProblems(writeBag(payload))).toEqual([]);
  });

  it.skipIf(!pythonBagValidatorsInstalled())(
    "bagit-python and the profile validator find nothing wrong (needs pip: bagit, bagit_profile)",
    () => {
      const dir = writeBag(payload);
      expect(pythonBagProblems(dir, PROFILE_PATH.pathname)).toEqual([]);
    },
  );

  it.skipIf(!pythonBagValidatorsInstalled())("and they do find a changed payload file", () => {
    const dir = writeBag(payload);
    writeFileSync(join(dir, payload[0]?.path ?? ""), "<y/>");
    expect(pythonBagProblems(dir, PROFILE_PATH.pathname).join("\n")).toMatch(/bagit:/);
    expect(ownBagProblems(dir).length).toBeGreaterThan(0);
  });
});
