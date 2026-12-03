// @vitest-environment jsdom
// A photo's own details (T-115, D-235): read from XMP, IPTC and EXIF's text
// tags in JPEG, TIFF and PNG files built here byte by byte; XMP first, then
// IPTC, then EXIF; never EXIF's camera date; bounded and quiet on broken or
// hostile files; and put into the template's fields by their Dublin Core
// elements. Every name and value is invented.
import { describe, expect, it } from "vitest";
import {
  NO_DETAILS,
  detailsText,
  edtfDate,
  fieldsFromDetails,
  iptcDate,
  parsePhotoDetails,
  readPhotoDetails,
} from "./photoMetadata";

const enc = new TextEncoder();
const bytes = (...parts: (Uint8Array | number[] | string)[]) => {
  const arrays = parts.map((p) =>
    typeof p === "string" ? enc.encode(p) : p instanceof Uint8Array ? p : Uint8Array.from(p),
  );
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of arrays) {
    out.set(a, at);
    at += a.length;
  }
  return out;
};
const be16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const be32 = (n: number) => [(n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];

const segment = (marker: number, data: Uint8Array) =>
  bytes([0xff, marker], be16(data.length + 2), data);

const XMP = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" photoshop:DateCreated="1928-06-14T00:00:00">
<dc:title><rdf:Alt><rdf:li xml:lang="x-default">Aerial view of an invented town</rdf:li></rdf:Alt></dc:title>
<dc:description><rdf:Alt><rdf:li xml:lang="x-default">The depot and the rail line, looking north.</rdf:li></rdf:Alt></dc:description>
<dc:subject><rdf:Bag><rdf:li>Railroads</rdf:li><rdf:li>Aerial photographs</rdf:li><rdf:li>railroads</rdf:li></rdf:Bag></dc:subject>
<dc:creator><rdf:Seq><rdf:li>An invented photographer</rdf:li></rdf:Seq></dc:creator>
</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

const iptcRecord = (dataset: number, text: string) => {
  const value = enc.encode(text);
  return bytes([0x1c, 2, dataset], be16(value.length), value);
};
const iptc = (...records: Uint8Array[]) => bytes(...records);
const photoshop = (block: Uint8Array) =>
  bytes(
    "Photoshop 3.0\u0000",
    "8BIM",
    be16(0x0404),
    [0, 0], // empty name, padded
    be32(block.length),
    block,
    block.length % 2 === 1 ? [0] : [],
  );

/** A little TIFF (big-endian) with ImageDescription and Artist in IFD0. */
function tiff(description: string, artist: string) {
  const d = enc.encode(`${description}\u0000`);
  const a = enc.encode(`${artist}\u0000`);
  const ifd = 8;
  const dataAt = ifd + 2 + 2 * 12 + 4;
  return bytes(
    "MM",
    be16(42),
    be32(ifd),
    be16(2),
    be16(270),
    be16(2),
    be32(d.length),
    be32(dataAt),
    be16(315),
    be16(2),
    be32(a.length),
    be32(dataAt + d.length),
    be32(0),
    d,
    a,
  );
}

const jpeg = (...segments: Uint8Array[]) =>
  bytes([0xff, 0xd8], ...segments, [0xff, 0xda, 0, 2], [0xff, 0xd9]);

describe("reading a photo's own details", () => {
  it("reads XMP from a JPEG, keywords once each", () => {
    const d = parsePhotoDetails(
      jpeg(segment(0xe1, bytes("http://ns.adobe.com/xap/1.0/\u0000", XMP))),
    );
    expect(d).toEqual({
      title: "Aerial view of an invented town",
      description: "The depot and the rail line, looking north.",
      date: "1928-06-14",
      keywords: ["Railroads", "Aerial photographs"],
      creators: ["An invented photographer"],
    });
  });

  it("reads IPTC from Photoshop's APP13, with its CCYYMMDD date", () => {
    const d = parsePhotoDetails(
      jpeg(
        segment(
          0xed,
          photoshop(
            iptc(
              iptcRecord(5, "Loading strawberries"),
              iptcRecord(120, "Crates on an invented platform."),
              iptcRecord(25, "Strawberries"),
              iptcRecord(25, "Depots"),
              iptcRecord(80, "An invented studio"),
              iptcRecord(55, "19250600"),
            ),
          ),
        ),
      ),
    );
    expect(d).toEqual({
      title: "Loading strawberries",
      description: "Crates on an invented platform.",
      date: "1925-06",
      keywords: ["Strawberries", "Depots"],
      creators: ["An invented studio"],
    });
  });

  it("takes XMP before IPTC before EXIF, and leaves out a camera's own boilerplate", () => {
    const d = parsePhotoDetails(
      jpeg(
        segment(0xe1, bytes("Exif\u0000\u0000", tiff("A caption from EXIF", "EXIF Artist"))),
        segment(0xed, photoshop(iptc(iptcRecord(120, "A caption from IPTC")))),
      ),
    );
    expect(d.description).toBe("A caption from IPTC");
    expect(d.creators).toEqual(["EXIF Artist"]);
    const camera = parsePhotoDetails(
      jpeg(segment(0xe1, bytes("Exif\u0000\u0000", tiff("OLYMPUS DIGITAL CAMERA", "")))),
    );
    expect(camera).toEqual(NO_DETAILS);
  });

  it("reads a TIFF's own tags, and a PNG's XMP", () => {
    expect(
      parsePhotoDetails(tiff("A scanned ledger page", "An invented scanner")).description,
    ).toBe("A scanned ledger page");
    const text = bytes("XML:com.adobe.xmp\u0000", [0, 0], "\u0000", "\u0000", XMP);
    const png = bytes(
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      be32(text.length),
      "iTXt",
      text,
      [0, 0, 0, 0],
      be32(0),
      "IEND",
      [0, 0, 0, 0],
    );
    expect(parsePhotoDetails(png).date).toBe("1928-06-14");
  });

  it("gives nothing, without an error, for other files, broken files and a DOCTYPE", () => {
    expect(parsePhotoDetails(enc.encode("plain text"))).toEqual(NO_DETAILS);
    expect(parsePhotoDetails(new Uint8Array(0))).toEqual(NO_DETAILS);
    // A segment claiming more bytes than the file has.
    expect(parsePhotoDetails(bytes([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff], "Exif"))).toEqual(
      NO_DETAILS,
    );
    // A TIFF whose IFD points past the end.
    expect(parsePhotoDetails(bytes("MM", be16(42), be32(9999)))).toEqual(NO_DETAILS);
    const entity = XMP.replace(
      '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
      '<!DOCTYPE x [<!ENTITY a "aaaa">]><x:xmpmeta xmlns:x="adobe:ns:meta/">',
    );
    expect(
      parsePhotoDetails(jpeg(segment(0xe1, bytes("http://ns.adobe.com/xap/1.0/\u0000", entity)))),
    ).toEqual(NO_DETAILS);
  });

  it("stays quick on a file full of empty segments", () => {
    const many = Array.from({ length: 5000 }, () => segment(0xe2, new Uint8Array(0)));
    const started = performance.now();
    parsePhotoDetails(jpeg(...many));
    expect(performance.now() - started).toBeLessThan(200);
  });

  it("reads only the start of a file through the browser", async () => {
    const file = new File(
      [jpeg(segment(0xed, photoshop(iptc(iptcRecord(5, "A title")))))],
      "x.jpg",
    );
    expect((await readPhotoDetails(file)).title).toBe("A title");
  });
});

describe("dates", () => {
  it("keeps only plain EDTF dates", () => {
    expect(edtfDate("1928")).toBe("1928");
    expect(edtfDate("1928-06-14T10:00:00Z")).toBe("1928-06-14");
    expect(edtfDate("1928-02-30")).toBe("1928-02");
    expect(edtfDate("1928-13")).toBe("1928");
    expect(edtfDate("about 1928")).toBeUndefined();
    expect(iptcDate("19280000")).toBe("1928");
    expect(iptcDate("1928")).toBeUndefined();
  });
});

describe("into a template's fields", () => {
  const field = (
    key: string,
    kind: string,
    element: string,
    repeatable = false,
    maxLength?: number,
  ) => ({
    key,
    kind,
    repeatable,
    ...(maxLength === undefined ? {} : { maxLength }),
    standards: [{ standard: "dcterms", element }],
  });
  const details = {
    description: "The depot and the rail line, looking north.",
    date: "1928-06-14",
    keywords: ["Railroads", "Aerial photographs"],
    creators: ["An invented photographer"],
  };

  it("fills each field mapped to its Dublin Core element", () => {
    expect(
      fieldsFromDetails(
        [
          field("description", "long_text", "description"),
          field("date", "date", "date"),
          field("creator", "text", "creator", true),
          field("subject", "text", "subject", true),
          field("shelf", "text", "identifier"),
        ],
        details,
      ),
    ).toEqual({
      description: "The depot and the rail line, looking north.",
      date: "1928-06-14",
      creator: ["An invented photographer"],
      subject: ["Railroads", "Aerial photographs"],
    });
  });

  it("joins a list into a single field, cuts to the field's length, and skips kinds that don't fit", () => {
    expect(
      fieldsFromDetails(
        [
          field("subject", "text", "subject", false, 12),
          field("date", "text", "date"),
          field("terms", "controlled_term", "subject"),
        ],
        details,
      ),
    ).toEqual({ subject: "Railroads; A" });
  });

  it("says in one line what the file holds", () => {
    expect(detailsText({ ...details, keywords: ["One"], creators: [] })).toBe(
      "From the file: date 1928-06-14 · caption “The depot and the rail line, looking north.” · keywords One.",
    );
    expect(detailsText(NO_DETAILS)).toBe("");
  });
});
