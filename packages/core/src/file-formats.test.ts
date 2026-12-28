import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  PUID_RISKS,
  FORMAT_HEAD_BYTES,
  identifyFormat,
  isFormatRisk,
  isPuid,
  readSiegfriedAnswer,
} from "./file-formats.js";

const ascii = (s: string): number[] => Array.from(s, (c) => c.charCodeAt(0));
const bytes = (...parts: (number[] | string)[]): Uint8Array =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === "string" ? ascii(p) : p)));
const le32 = (n: number): number[] => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const be32 = (n: number): number[] => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const pngChunk = (type: string, length = 0): number[] => [
  ...be32(length),
  ...ascii(type),
  ...new Array<number>(length).fill(0),
  0,
  0,
  0,
  0,
];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe("identifyFormat (T-144b1)", () => {
  it("tells PNG versions by the chunks PRONOM's signatures look for", () => {
    const base = [...PNG, ...pngChunk("IHDR", 13)];
    expect(identifyFormat(bytes(base, pngChunk("IDAT", 4), pngChunk("IEND"))).puid).toBe("fmt/11");
    expect(identifyFormat(bytes(base, pngChunk("sRGB", 1), pngChunk("IDAT", 4))).puid).toBe(
      "fmt/12",
    );
    const v12 = identifyFormat(bytes(base, pngChunk("iTXt", 5), pngChunk("IDAT", 4)));
    expect(v12).toEqual({
      puid: "fmt/13",
      name: "Portable Network Graphics",
      version: "1.2",
      mediaType: "image/png",
      risk: "preferred",
    });
  });

  it("reads JFIF's version and Exif's version tag, else a raw JPEG stream", () => {
    const jfif = (minor: number) =>
      bytes([0xff, 0xd8, 0xff, 0xe0, 0, 16], "JFIF\0", [1, minor, 0, 0, 1, 0, 1, 0, 0]);
    expect(identifyFormat(jfif(0)).puid).toBe("fmt/42");
    expect(identifyFormat(jfif(1)).puid).toBe("fmt/43");
    expect(identifyFormat(jfif(2)).puid).toBe("fmt/44");
    const exifLe = (version: string) =>
      bytes(
        [0xff, 0xd8, 0xff, 0xe1, 0, 40],
        "Exif\0\0II*\0",
        [8, 0, 0, 0, 1, 0],
        [0x00, 0x90, 0x07, 0x00, 0x04, 0x00, 0x00, 0x00],
        version,
        [0, 0, 0, 0, 0, 0],
      );
    expect(identifyFormat(exifLe("0221")).puid).toBe("fmt/645");
    expect(identifyFormat(exifLe("0220")).puid).toBe("x-fmt/391");
    expect(identifyFormat(exifLe("0232"))).toMatchObject({ puid: "fmt/1507", version: "2.3.x" });
    const exifBe = bytes(
      [0xff, 0xd8, 0xff, 0xe1, 0, 40],
      "Exif\0\0MM\0*",
      [0, 0, 0, 8, 0, 1],
      [0x90, 0x00, 0x00, 0x07, 0x00, 0x00, 0x00, 0x04],
      "0210",
      [0, 0, 0, 0, 0, 0],
    );
    expect(identifyFormat(exifBe).puid).toBe("x-fmt/390");
    expect(identifyFormat(bytes([0xff, 0xd8, 0xff, 0xdb, 0, 4, 0, 0]))).toMatchObject({
      puid: "fmt/41",
      risk: "acceptable",
    });
  });

  it("knows TIFF, GIF, JPEG 2000, WebP, HEIC and Photoshop with their risk", () => {
    expect(identifyFormat(bytes("II*\0", [8, 0, 0, 0]))).toMatchObject({
      puid: "fmt/353",
      risk: "preferred",
    });
    expect(identifyFormat(bytes("MM\0*", [0, 0, 0, 8])).puid).toBe("fmt/353");
    expect(identifyFormat(bytes("GIF89a", [1, 0]))).toMatchObject({
      puid: "fmt/4",
      version: "89a",
    });
    const jp2 = bytes(
      [0, 0, 0, 0x0c, 0x6a, 0x50, 0x20, 0x20, 0x0d, 0x0a, 0x87, 0x0a],
      [0, 0, 0, 0x14],
      "ftypjp2 ",
    );
    expect(identifyFormat(jp2)).toMatchObject({ puid: "x-fmt/392", risk: "preferred" });
    expect(identifyFormat(bytes("RIFF", le32(30), "WEBPVP8L")).puid).toBe("fmt/567");
    expect(identifyFormat(bytes([0, 0, 0, 24], "ftypheic", [0, 0, 0, 0]))).toMatchObject({
      puid: "fmt/1101",
      risk: "at_risk",
    });
    expect(identifyFormat(bytes("8BPS", [0, 1]))).toMatchObject({
      puid: "x-fmt/92",
      risk: "at_risk",
    });
  });

  it("gives a PDF its header's version, and PDF/A from its XMP in the head or the tail", () => {
    expect(identifyFormat(bytes("%PDF-1.4\n%\xe2\xe3\n1 0 obj"))).toMatchObject({
      puid: "fmt/18",
      version: "1.4",
      risk: "acceptable",
    });
    expect(identifyFormat(bytes("%PDF-2.0\n")).puid).toBe("fmt/1129");
    const xmp =
      '<rdf:Description xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="2" pdfaid:conformance="B"/>';
    expect(identifyFormat(bytes(`%PDF-1.7\n${xmp}`))).toMatchObject({
      puid: "fmt/477",
      version: "2b",
      risk: "preferred",
    });
    const elements =
      '<x xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>1</pdfaid:part><pdfaid:conformance>A</pdfaid:conformance></x>';
    const head = bytes("%PDF-1.4\n", "x".repeat(100));
    expect(identifyFormat(head, bytes(elements, "\n%%EOF\n")).puid).toBe("fmt/95");
    // A PDF/A claim with no namespace is not believed.
    expect(identifyFormat(bytes('%PDF-1.4 pdfaid:part="1" pdfaid:conformance="B"')).puid).toBe(
      "fmt/18",
    );
  });

  it("tells WAVE from Broadcast WAVE, and finds FLAC, Ogg Vorbis, MP3 and MP4", () => {
    const fmt16 = ["fmt ", le32(16), [1, 0, 2, 0], le32(44100), le32(176400), [4, 0, 16, 0]];
    const wav = bytes("RIFF", le32(100), "WAVE", ...fmt16, "data", le32(0));
    expect(identifyFormat(wav)).toMatchObject({ puid: "fmt/141", risk: "preferred" });
    const bext = new Array<number>(602).fill(0);
    bext[346] = 1;
    const bwf = bytes("RIFF", le32(800), "WAVE", "bext", le32(602), bext, ...fmt16);
    expect(identifyFormat(bwf).puid).toBe("fmt/2");
    expect(identifyFormat(bytes("fLaC", [0, 0, 0, 0x22])).puid).toBe("fmt/279");
    expect(identifyFormat(bytes("OggS", new Array<number>(24).fill(0), "\x01vorbis")).puid).toBe(
      "fmt/203",
    );
    expect(identifyFormat(bytes("ID3", [4, 0, 0, 0, 0, 0, 0])).puid).toBe("fmt/134");
    expect(identifyFormat(bytes([0, 0, 0, 0x18], "ftypisom", [0, 0, 2, 0])).puid).toBe("fmt/199");
    expect(identifyFormat(bytes([0, 0, 0, 0x14], "ftypqt  ", [0, 0, 0, 0])).puid).toBe("x-fmt/384");
  });

  it("looks inside ZIPs for Office Open XML, OpenDocument and EPUB", () => {
    const entry = (name: string, data = ""): number[] => [
      ...ascii("PK\x03\x04"),
      20,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      ...le32(data.length),
      ...le32(data.length),
      name.length,
      0,
      0,
      0,
      ...ascii(name),
      ...ascii(data),
    ];
    const docx = bytes(entry("[Content_Types].xml", "<x/>"), entry("word/document.xml", "<w/>"));
    expect(identifyFormat(docx)).toMatchObject({ puid: "fmt/412", risk: "acceptable" });
    const xlsx = bytes(
      entry("[Content_Types].xml"),
      entry("_rels/.rels"),
      entry("xl/workbook.xml"),
    );
    expect(identifyFormat(xlsx).puid).toBe("fmt/214");
    const odt = bytes(entry("mimetype", "application/vnd.oasis.opendocument.text"));
    expect(identifyFormat(odt)).toMatchObject({ puid: null, name: "OpenDocument Text" });
    const epub = bytes(entry("mimetype", "application/epub+zip"));
    expect(identifyFormat(epub).puid).toBe("fmt/483");
    expect(identifyFormat(bytes(entry("photo.jpg", "abc")))).toMatchObject({
      puid: "x-fmt/263",
      risk: "at_risk",
    });
    expect(
      identifyFormat(bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], [0, 0])).puid,
    ).toBe("fmt/111");
  });

  it("tells XML, SVG, HTML and text apart", () => {
    expect(identifyFormat(bytes('<?xml version="1.0"?><ead/>')).puid).toBe("fmt/101");
    expect(
      identifyFormat(bytes('<?xml version="1.0"?><svg xmlns="x" version="1.1"></svg>')).puid,
    ).toBe("fmt/92");
    expect(identifyFormat(bytes("<svg xmlns='x'></svg>"))).toMatchObject({ puid: null });
    expect(identifyFormat(bytes("<!DOCTYPE html>\n<html>")).puid).toBe("fmt/471");
    expect(identifyFormat(bytes("Minutes of the meeting, 1921.\nCafé")).puid).toBe("x-fmt/111");
    const utf8 = new TextEncoder().encode("Ünïcödé text ✓");
    // Cut in the middle of the last character: still text.
    expect(identifyFormat(utf8.subarray(0, utf8.length - 1)).puid).toBe("x-fmt/111");
  });

  it("calls anything else unidentified, and never reads past its limit", () => {
    expect(identifyFormat(new Uint8Array(0)).risk).toBe("unidentified");
    expect(identifyFormat(bytes([0, 1, 2, 3, 0xfe, 0xff, 0, 0]))).toMatchObject({
      puid: null,
      name: "Unidentified",
      risk: "unidentified",
    });
    // The PDF/A claim past the head and absent from the tail isn't seen.
    const big = new Uint8Array(FORMAT_HEAD_BYTES + 200);
    big.set(bytes("%PDF-1.4\n"));
    big.set(
      bytes(
        'xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="1" pdfaid:conformance="B"',
      ),
      FORMAT_HEAD_BYTES + 10,
    );
    expect(identifyFormat(big, new Uint8Array(10)).puid).toBe("fmt/18");
  });

  it("checks PUIDs and risk classes", () => {
    expect(isPuid("fmt/353")).toBe(true);
    expect(isPuid("x-fmt/392")).toBe(true);
    expect(isPuid("fmt/")).toBe(false);
    expect(isPuid("fmt/1;drop")).toBe(false);
    expect(isFormatRisk("at_risk")).toBe(true);
    expect(isFormatRisk("safe")).toBe(false);
  });
});

describe("readSiegfriedAnswer (T-144b1)", () => {
  const builtIn = identifyFormat(bytes("II*\0", [8, 0, 0, 0]));
  it("takes PRONOM's match and keeps the built-in risk class", () => {
    const answer = readSiegfriedAnswer(
      {
        siegfried: "1.11.2",
        signature: "default.sig",
        files: [
          {
            filename: "-",
            matches: [
              {
                ns: "pronom",
                id: "fmt/353",
                format: "Tagged Image File Format",
                version: "",
                mime: "image/tiff",
              },
            ],
          },
        ],
      },
      builtIn,
    );
    expect(answer).toEqual({
      puid: "fmt/353",
      name: "Tagged Image File Format",
      version: null,
      mediaType: "image/tiff",
      risk: "preferred",
      identifier: "siegfried 1.11.2 (default.sig)",
    });
  });

  it("reads UNKNOWN as unidentified and refuses shapes it doesn't know", () => {
    const unknown = readSiegfriedAnswer(
      { siegfried: "1.11.2", files: [{ matches: [{ ns: "pronom", id: "UNKNOWN" }] }] },
      builtIn,
    );
    // No match: the built-in answer stands.
    expect(unknown).toBeUndefined();
    expect(readSiegfriedAnswer(null, builtIn)).toBeUndefined();
    expect(readSiegfriedAnswer({ files: [] }, builtIn)).toBeUndefined();
    expect(
      readSiegfriedAnswer({ files: [{ matches: [{ ns: "pronom", id: "fmt/1" }] }, {}] }, builtIn),
    ).toBeUndefined();
    expect(
      readSiegfriedAnswer(
        { siegfried: "1;rm", files: [{ matches: [{ ns: "pronom", id: "fmt/1" }] }] },
        builtIn,
      ),
    ).toBeUndefined();
    // A name with control characters isn't kept: the PUID stands in.
    expect(
      readSiegfriedAnswer(
        { files: [{ matches: [{ ns: "pronom", id: "fmt/1", format: "A‮B" }] }] },
        builtIn,
      )?.name,
    ).toBe("fmt/1");
  });
});

describe("PUID_RISKS (T-144b1)", () => {
  it("classes every PUID the built-in table gives, as the table does", () => {
    const source = readFileSync(new URL("./file-formats.ts", import.meta.url), "utf8");
    const given = [
      ...source.matchAll(
        /format\(\s*"((?:x-)?fmt\/\d+)",[^;]*?"(preferred|acceptable|at_risk)",?\s*\)/g,
      ),
    ];
    expect(given.length).toBeGreaterThan(60);
    for (const [, puid, risk] of given) {
      expect(PUID_RISKS[puid ?? ""], puid).toBe(risk);
    }
  });

  it("classes a format Siegfried knows and the table doesn't as at risk, and a known one as the table does", () => {
    const text = identifyFormat(bytes("Plain words."));
    const psd = readSiegfriedAnswer(
      { files: [{ matches: [{ ns: "pronom", id: "x-fmt/92", format: "Adobe Photoshop" }] }] },
      text,
    );
    expect(psd?.risk).toBe("at_risk");
    const other = readSiegfriedAnswer(
      { files: [{ matches: [{ ns: "pronom", id: "fmt/9999", format: "Invented" }] }] },
      text,
    );
    expect(other?.risk).toBe("at_risk");
  });
});

describe("hostile and awkward input (independent review)", () => {
  it("reads many leading comments in linear time", () => {
    const started = Date.now();
    const out = identifyFormat(bytes("<!---->".repeat(500), "x"));
    expect(Date.now() - started).toBeLessThan(500);
    expect(out.puid).toBe("x-fmt/111");
    expect(identifyFormat(bytes("<!-- a --><!-- b -->\n<!DOCTYPE html>")).puid).toBe("fmt/471");
  });

  it("calls a file SVG only when svg is its root element", () => {
    expect(identifyFormat(bytes("<!DOCTYPE html><html><body><svg></svg>")).puid).toBe("fmt/471");
    expect(identifyFormat(bytes("Notes on the <svg> element.")).puid).toBe("x-fmt/111");
    expect(
      identifyFormat(
        bytes(
          '<?xml version="1.0"?>\n<!-- drawn -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x">\n<svg version="1.1">',
        ),
      ).puid,
    ).toBe("fmt/92");
  });

  it("finds Office entries past one written with a data descriptor, and in the central directory", () => {
    const local = (name: string, flags: number, data: string): number[] => [
      ...ascii("PK\x03\x04"),
      20,
      0,
      flags,
      0,
      ...new Array<number>(14).fill(0),
      ...le32(flags === 8 ? 0 : data.length),
      name.length,
      0,
      0,
      0,
      ...ascii(name),
      ...ascii(data),
      ...(flags === 8 ? [...ascii("PK\x07\x08"), ...new Array<number>(12).fill(0)] : []),
    ];
    const docx = bytes(
      local("_rels/.rels", 8, "<r/>"),
      local("[Content_Types].xml", 8, "<t/>"),
      local("word/document.xml", 8, "<w/>"),
    );
    expect(identifyFormat(docx).puid).toBe("fmt/412");
    const central = (name: string): number[] => [
      ...ascii("PK\x01\x02"),
      ...new Array<number>(24).fill(0),
      name.length,
      0,
      0,
      0,
      0,
      0,
      ...new Array<number>(12).fill(0),
      ...ascii(name),
    ];
    // Only the first entry is in the head; the rest are named at the end.
    const head = bytes(local("[Content_Types].xml", 0, "<t/>"), "compressed data…");
    const tail = bytes(
      "…",
      central("[Content_Types].xml"),
      central("xl/workbook.xml"),
      "PK\x05\x06",
      new Array<number>(18).fill(0),
    );
    expect(identifyFormat(head, tail).puid).toBe("fmt/214");
  });

  it("tells Ogg Theora video from Vorbis audio, and doesn't take text starting BM for a bitmap", () => {
    expect(
      identifyFormat(bytes("OggS", new Array<number>(24).fill(0), "\x80theora", "\x01vorbis")).puid,
    ).toBe("fmt/945");
    expect(identifyFormat(bytes("BMW owners' club minutes, 1962.")).puid).toBe("x-fmt/111");
  });

  it("names films by the kinds they are compatible with, and text saved as UTF-16 (S-1701, S-1700)", () => {
    const ftyp = (major: string, ...compatible: string[]) =>
      bytes([0, 0, 0, 16 + compatible.length * 4], "ftyp", major, [0, 0, 0, 0], ...compatible);
    expect(identifyFormat(ftyp("XAVC", "XAVC", "mp42")).puid).toBe("fmt/199");
    expect(identifyFormat(ftyp("iso5", "iso5", "mp41")).puid).toBe("fmt/199");
    expect(identifyFormat(ftyp("crx ", "crx ", "isom")).risk).toBe("unidentified");
    const words = Array.from("\ufeffAn invented ledger.").flatMap((c) => [
      c.charCodeAt(0) & 255,
      c.charCodeAt(0) >> 8,
    ]);
    expect(identifyFormat(Uint8Array.from(words)).puid).toBe("x-fmt/111");
  });

  it("takes a ZIP that holds a PDF as it is for a ZIP (S-1706)", () => {
    const zip = bytes(
      [0x50, 0x4b, 3, 4, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      [8, 0, 0, 0, 8, 0, 0, 0, 8, 0, 0, 0],
      "deed.pdf",
      "%PDF-1.4",
    );
    expect(identifyFormat(zip).puid).toBe("x-fmt/263");
  });

  it("takes a ZIP whose first entry names no media type it knows for a ZIP (S-1706)", () => {
    for (const odd of ["constructor", "toString", "__proto__"]) {
      const zip = bytes(
        [0x50, 0x4b, 3, 4, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        [odd.length, 0, 0, 0, odd.length, 0, 0, 0, 8, 0, 0, 0],
        "mimetype",
        odd,
      );
      expect(identifyFormat(zip)).toMatchObject({ puid: "x-fmt/263", name: "ZIP Format" });
    }
  });
});
