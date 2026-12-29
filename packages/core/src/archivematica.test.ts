// Two-way Archivematica's pure parts (T-144b6, D-548): the ZIP pieces
// (read back by Python's zipfile and Info-ZIP's unzip where installed),
// the settings' checks, the requests and the reading of an AIP's METS.
// Every name, UUID and file is invented.
import { spawnSync } from "node:child_process";
import { crc32 } from "node:zlib";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  aipMetsPath,
  archivematicaAuthorization,
  archivematicaBase,
  extractFileUrl,
  isArchivematicaKey,
  isLocationPath,
  matchPreserved,
  packageRequest,
  payloadPathOf,
  MetsReader,
  readMets,
  readStoredPackage,
  readUnitStatus,
  storedPackageUrl,
  unitStatusUrl,
  zipCentralRecord,
  zipDataDescriptor,
  zipEnd,
  zipEntryLength,
  zipLocalHeader,
} from "./archivematica.js";

const PYTHON = spawnSync("python3", ["-I", "-c", "import zipfile"]).status === 0;
const UNZIP = spawnSync("unzip", ["-v"]).status === 0;

const REC = "0b6f1c2e-5d4a-4e3b-9c8d-7a6b5c4d3e2f";
const AIP = "11111111-2222-3333-4444-555555555555";
const F1 = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const F2 = "aaaaaaaa-bbbb-cccc-dddd-ffffffffffff";

/** A ZIP of `files` made with the pieces, as the pass makes it. */
function zipOf(files: readonly { name: string; body: Buffer }[]): Buffer {
  const at = new Date(Date.UTC(2026, 11, 15, 10, 30, 0));
  const parts: Uint8Array[] = [];
  const entries = [];
  let offset = 0;
  for (const f of files) {
    const header = zipLocalHeader(f.name, at);
    const crc = crc32(f.body);
    const descriptor = zipDataDescriptor(crc, f.body.length);
    parts.push(header, f.body, descriptor);
    expect(header.length + f.body.length + descriptor.length).toBe(
      zipEntryLength(f.name, f.body.length),
    );
    entries.push({ name: f.name, offset, size: f.body.length, crc32: crc });
    offset += header.length + f.body.length + descriptor.length;
  }
  const records = entries.map((e) => zipCentralRecord(e, at));
  const size = records.reduce((n, r) => n + r.length, 0);
  return Buffer.concat([...parts, ...records, zipEnd(entries.length, offset, size)]);
}

describe("the ZIP pieces", () => {
  const files = [
    {
      name: "oculus-bag-20261215T103000Z-0a1b2c3d/bagit.txt",
      body: Buffer.from("BagIt-Version: 1.0\n"),
    },
    {
      name: `oculus-bag-20261215T103000Z-0a1b2c3d/data/${REC}/files/file-1.jpg`,
      body: Buffer.alloc(70_000, 9),
    },
    { name: "oculus-bag-20261215T103000Z-0a1b2c3d/empty.txt", body: Buffer.alloc(0) },
  ];
  const zip = zipOf(files);

  it("ends with the ZIP64 end record, its locator and the end record", () => {
    const end = zip.subarray(zip.length - 22);
    expect(end.readUInt32LE(0)).toBe(0x06054b50);
    expect(end.readUInt16LE(10)).toBe(3);
    const locator = zip.subarray(zip.length - 42, zip.length - 22);
    expect(locator.readUInt32LE(0)).toBe(0x07064b50);
    const end64At = Number(locator.readBigUInt64LE(8));
    expect(zip.readUInt32LE(end64At)).toBe(0x06064b50);
  });

  it.skipIf(!PYTHON)("is read back whole by Python's zipfile", () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-zip-"));
    try {
      const path = join(dir, "t.zip");
      writeFileSync(path, zip);
      const run = spawnSync(
        "python3",
        [
          "-I",
          "-c",
          "import sys, zipfile, json; z = zipfile.ZipFile(sys.argv[1]); print(json.dumps([z.testzip(), [(i.filename, i.file_size, len(z.read(i))) for i in z.infolist()]]))",
          path,
        ],
        { encoding: "utf8" },
      );
      expect(run.stderr).toBe("");
      expect(JSON.parse(run.stdout)).toEqual([
        null,
        files.map((f) => [f.name, f.body.length, f.body.length]),
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(!UNZIP)("is tested clean by Info-ZIP's unzip", () => {
    const dir = mkdtempSync(join(tmpdir(), "oculus-zip-"));
    try {
      const path = join(dir, "t.zip");
      writeFileSync(path, zip);
      const run = spawnSync("unzip", ["-t", path], { encoding: "utf8" });
      expect(run.status).toBe(0);
      expect(run.stdout).toContain("No errors detected");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses an empty or very long name", () => {
    expect(() => zipLocalHeader("", new Date())).toThrow(RangeError);
    expect(() => zipLocalHeader("x".repeat(1025), new Date())).toThrow(RangeError);
  });
});

describe("the settings", () => {
  it("keeps an HTTPS address without user, query or fragment, and no slash at the end", () => {
    expect(archivematicaBase("https://am.invented.example.org/")).toBe(
      "https://am.invented.example.org",
    );
    expect(archivematicaBase("https://am.invented.example.org:8000/am")).toBe(
      "https://am.invented.example.org:8000/am",
    );
    for (const bad of [
      "http://am.invented.example.org",
      "https://user:pw@am.invented.example.org",
      "https://am.invented.example.org/?x=1",
      "https://am.invented.example.org/#x",
      "https://am.invented.example.org/a b",
      "ftp://am.invented.example.org",
      "not a url",
      42,
    ]) {
      expect(archivematicaBase(bad)).toBeUndefined();
    }
  });

  it("checks keys and the path in the location", () => {
    expect(isArchivematicaKey("0123456789abcdef0123456789abcdef01234567")).toBe(true);
    expect(isArchivematicaKey("short")).toBe(false);
    expect(isArchivematicaKey("has space in it")).toBe(false);
    expect(isLocationPath("")).toBe(true);
    expect(isLocationPath("oculus/transfers")).toBe(true);
    expect(isLocationPath("../etc")).toBe(false);
    expect(isLocationPath("/abs")).toBe(false);
    expect(isLocationPath("a//b")).toBe(false);
  });
});

describe("the requests", () => {
  it("starts a zipped-bag transfer from the location, its path in base64, approved at once", () => {
    const r = packageRequest({
      base: "https://am.invented.example.org",
      name: "oculus-bag-20261215T103000Z-0a1b2c3d",
      locationUuid: AIP,
      relativePath: "oculus/org/oculus-bag-20261215T103000Z-0a1b2c3d.zip",
      processingConfig: "automated",
      accession: "oculus:bag:x",
    });
    expect(r.url).toBe("https://am.invented.example.org/api/v2beta/package");
    expect(r.body).toMatchObject({
      type: "zipped bag",
      auto_approve: true,
      processing_config: "automated",
    });
    expect(Buffer.from(String(r.body.path), "base64").toString("utf8")).toBe(
      `${AIP}:oculus/org/oculus-bag-20261215T103000Z-0a1b2c3d.zip`,
    );
    expect(archivematicaAuthorization("archivist", "k3y")).toBe("ApiKey archivist:k3y");
    expect(unitStatusUrl("https://am.x", "ingest", AIP)).toBe(
      `https://am.x/api/ingest/status/${AIP}/`,
    );
    expect(storedPackageUrl("https://ss.x", AIP)).toBe(`https://ss.x/api/v2/file/${AIP}/`);
    expect(extractFileUrl("https://ss.x", AIP, "a b/METS.xml")).toBe(
      `https://ss.x/api/v2/file/${AIP}/extract_file/?relative_path_to_file=a%20b%2FMETS.xml`,
    );
  });

  it("reads a unit's status", () => {
    expect(readUnitStatus({ status: "COMPLETE", sip_uuid: AIP })).toEqual({
      state: "complete",
      sipUuid: AIP,
      backlog: false,
    });
    expect(readUnitStatus({ status: "COMPLETE", sip_uuid: "BACKLOG" })?.backlog).toBe(true);
    expect(readUnitStatus({ status: "USER_INPUT" })?.state).toBe("waiting_for_person");
    expect(readUnitStatus({ status: "SOMETHING" })).toBeUndefined();
    expect(readUnitStatus("x")).toBeUndefined();
  });

  it("reads a stored package and finds its METS", () => {
    const pkg = readStoredPackage({
      uuid: AIP,
      package_type: "AIP",
      status: "UPLOADED",
      current_path: `1111/2222/oculus-bag-20261215T103000Z-0a1b2c3d-${AIP}.7z`,
      related_packages: [`/api/v2/file/${F1}/`, "junk"],
    });
    expect(pkg?.related).toEqual([F1]);
    expect(aipMetsPath(pkg?.currentPath ?? "", AIP)).toBe(
      `oculus-bag-20261215T103000Z-0a1b2c3d-${AIP}/data/METS.${AIP}.xml`,
    );
    expect(aipMetsPath(`x/other-${F1}.7z`, AIP)).toBeUndefined();
    expect(readStoredPackage({ uuid: "nope" })).toBeUndefined();
  });
});

const METS = `<?xml version="1.0" encoding="UTF-8"?>
<mets:mets xmlns:mets="http://www.loc.gov/METS/" xmlns:premis="http://www.loc.gov/premis/v3"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <mets:amdSec ID="amdSec_1"><mets:techMD ID="techMD_1"><mets:mdWrap MDTYPE="PREMIS:OBJECT"><mets:xmlData>
    <premis:object xsi:type="premis:file">
      <premis:objectIdentifier><premis:objectIdentifierType>UUID</premis:objectIdentifierType>
        <premis:objectIdentifierValue>${F1}</premis:objectIdentifierValue></premis:objectIdentifier>
      <premis:objectCharacteristics><premis:fixity>
        <premis:messageDigestAlgorithm>sha256</premis:messageDigestAlgorithm>
        <premis:messageDigest>${"a".repeat(64)}</premis:messageDigest></premis:fixity></premis:objectCharacteristics>
      <premis:originalName>%transferDirectory%objects/data/${REC}/files/file-1.jpg</premis:originalName>
    </premis:object></mets:xmlData></mets:mdWrap></mets:techMD></mets:amdSec>
  <mets:amdSec ID="amdSec_2"><mets:techMD ID="techMD_2"><mets:mdWrap MDTYPE="PREMIS:OBJECT"><mets:xmlData>
    <premis:object xsi:type="premis:file">
      <premis:objectIdentifier><premis:objectIdentifierType>UUID</premis:objectIdentifierType>
        <premis:objectIdentifierValue>${F2}</premis:objectIdentifierValue></premis:objectIdentifier>
      <premis:objectCharacteristics><premis:fixity>
        <premis:messageDigestAlgorithm>SHA-256</premis:messageDigestAlgorithm>
        <premis:messageDigest>${"b".repeat(64)}</premis:messageDigest></premis:fixity></premis:objectCharacteristics>
      <premis:originalName>%transferDirectory%objects/renamed-by-archivematica.txt</premis:originalName>
    </premis:object></mets:xmlData></mets:mdWrap></mets:techMD></mets:amdSec>
  <mets:amdSec ID="amdSec_3"><mets:techMD ID="techMD_3"><mets:mdWrap MDTYPE="PREMIS:OBJECT"><mets:xmlData>
    <premis:object xsi:type="premis:file">
      <premis:objectIdentifier><premis:objectIdentifierType>UUID</premis:objectIdentifierType>
        <premis:objectIdentifierValue>99999999-2222-3333-4444-555555555555</premis:objectIdentifierValue></premis:objectIdentifier>
      <premis:originalName>%SIPDirectory%objects/data/${REC}/files/file-1-normalized.tif</premis:originalName>
    </premis:object></mets:xmlData></mets:mdWrap></mets:techMD></mets:amdSec>
  <mets:fileSec>
    <mets:fileGrp USE="original"><mets:file ID="file-1" ADMID="amdSec_1"/><mets:file ID="file-2" ADMID="amdSec_2"/></mets:fileGrp>
    <mets:fileGrp USE="preservation"><mets:file ID="file-3" ADMID="amdSec_3"/></mets:fileGrp>
  </mets:fileSec>
</mets:mets>`;

describe("reading an AIP's METS", () => {
  it("lists the originals only, with their payload path and SHA-256", () => {
    const read = readMets(METS);
    expect(read.ok && read.files).toEqual([
      { uuid: F1, payloadPath: `${REC}/files/file-1.jpg`, sha256: "a".repeat(64) },
      { uuid: F2, payloadPath: null, sha256: "b".repeat(64) },
    ]);
  });

  it("reads the same a byte at a time, and refuses what isn't safe or well-formed", () => {
    const reader = new MetsReader();
    for (const byte of Buffer.from(METS, "utf8")) reader.write(Uint8Array.of(byte));
    const whole = readMets(METS);
    expect(reader.end()).toEqual(whole);
    expect(readMets('<!DOCTYPE m [<!ENTITY x "y">]><m>&x;</m>')).toEqual({
      ok: false,
      code: "doctype_subset",
    });
    expect(readMets("<m><unclosed></m>").ok).toBe(false);
    expect(readMets("<m>&nbsp;</m>").ok).toBe(false);
    expect(readMets(Uint8Array.of(0x3c, 0x6d, 0x3e, 0xff, 0x3c, 0x2f, 0x6d, 0x3e))).toEqual({
      ok: false,
      code: "not_utf8",
    });
  });

  it("reads a digest in CDATA, and keeps only what it is asked to", () => {
    const cdata = METS.replace(
      `<premis:messageDigest>${"a".repeat(64)}`,
      `<premis:messageDigest><![CDATA[${"a".repeat(64)}]]>`,
    );
    const read = readMets(cdata);
    expect(read.ok && read.files[0]?.sha256).toBe("a".repeat(64));
    const reader = new MetsReader((f) => f.uuid === F2);
    reader.write(Buffer.from(METS, "utf8"));
    const kept = reader.end();
    expect(kept.ok && kept.files.map((f) => f.uuid)).toEqual([F2]);
    const bad = new MetsReader();
    bad.write(Buffer.from("<m><x></m>", "utf8"));
    expect(bad.failed).toBe(true);
  });

  it("never links a path whose content Archivematica says differs", () => {
    const sent = [{ payloadPath: `${REC}/files/file-1.jpg`, sha256: "c".repeat(64) }];
    expect(
      matchPreserved(sent, [
        { uuid: F1, payloadPath: `${REC}/files/file-1.jpg`, sha256: "a".repeat(64) },
      ]),
    ).toEqual([]);
  });

  it("finds a payload path behind objects/, data/ or the bag's folder only", () => {
    expect(payloadPathOf(`%transferDirectory%data/${REC}/files/f.txt`)).toBe(`${REC}/files/f.txt`);
    expect(
      payloadPathOf(
        `%transferDirectory%oculus-bag-20261215T103000Z-0a1b2c3d/data/${REC}/files/f.txt`,
      ),
    ).toBe(`${REC}/files/f.txt`);
    expect(payloadPathOf(`%transferDirectory%objects/data/${REC}/dc.xml`)).toBeNull();
    expect(payloadPathOf(`%transferDirectory%../${REC}/files/f.txt`)).toBeNull();
  });

  it("matches by path first, then by a SHA-256 only one file has", () => {
    const sent = [
      { payloadPath: `${REC}/files/file-1.jpg`, sha256: "a".repeat(64) },
      { payloadPath: `${REC}/files/file-2.txt`, sha256: "b".repeat(64) },
      { payloadPath: `${REC}/files/file-3.txt`, sha256: "c".repeat(64) },
    ];
    const read = readMets(METS);
    if (!read.ok) throw new Error("METS");
    expect(matchPreserved(sent, read.files).map((m) => [m.sent.payloadPath, m.uuid])).toEqual([
      [`${REC}/files/file-1.jpg`, F1],
      [`${REC}/files/file-2.txt`, F2],
    ]);
    // A whole collection matched by checksum alone is one look at each file (S-1876).
    const many = Array.from({ length: 30_000 }, (_, i) => ({
      payloadPath: `${REC}/files/file-${String(i)}.jpg`,
      sha256: i.toString(16).padStart(64, "0"),
    }));
    let looks = 0;
    const counted = many.map((s) =>
      Object.defineProperty({ ...s }, "sha256", { get: () => (looks++, s.sha256) }),
    );
    expect(
      matchPreserved(
        counted,
        many.map((s, i) => ({ uuid: `u${String(i)}`, payloadPath: null, sha256: s.sha256 })),
      ),
    ).toHaveLength(many.length);
    expect(looks).toBeLessThan(10 * many.length);
    // Two sent files with one checksum: neither is guessed.
    const twins = [
      { payloadPath: `${REC}/files/a.txt`, sha256: "b".repeat(64) },
      { payloadPath: `${REC}/files/b.txt`, sha256: "b".repeat(64) },
    ];
    expect(
      matchPreserved(twins, [{ uuid: F2, payloadPath: null, sha256: "b".repeat(64) }]),
    ).toEqual([]);
  });
});
