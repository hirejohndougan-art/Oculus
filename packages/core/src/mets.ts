/**
 * METS files for bags (S-593, D-773): the structure of a record's folder, and
 * of the whole bag, as METS 1.12 XML (Metadata Encoding and Transmission
 * Standard, Library of Congress; schema `http://www.loc.gov/METS/`). A METS
 * file here points to the files beside it by relative path and holds none of
 * their content: descriptive metadata (Dublin Core, a finding aid, Oculus's
 * own JSON), the preservation history (PREMIS), and the record's files with
 * their size and SHA-256. The tests check every document against the schema.
 *
 * It says only what its caller gives it: what may be shown (staff only, or
 * public in a bag) is the caller's choice. Pure; loaded on demand
 * (`@oculus/core/mets`), never at start-up.
 */

const SHA256 = /^[0-9a-f]{64}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** A file beside the METS file, by its path from there. */
export interface MetsFile {
  readonly path: string;
  readonly mediaType: string;
  readonly bytes: number;
  readonly sha256: string;
}

/** A metadata file, and what kind METS calls it. */
export interface MetsMetadata extends MetsFile {
  /** METS's own names (`DC`, `EAD`, `PREMIS`), or Oculus's for anything else. */
  readonly type: "DC" | "EAD" | "PREMIS" | { readonly other: string };
}

export interface RecordMets {
  /** The record's ID: the package's identifier. */
  readonly id: string;
  readonly title: string;
  /** What kind of record it is, in Oculus's words (`digital_asset`…). */
  readonly kind: string;
  readonly createdAt: string;
  readonly organization: string;
  readonly software: string;
  readonly descriptive: readonly MetsMetadata[];
  /** The preservation history, when the record has files. */
  readonly history?: MetsMetadata;
  readonly files: readonly MetsFile[];
}

/** Text for XML: what XML 1.0 can't hold dropped, markup escaped, one line, cut. */
function xml(value: string, max = 2000): string {
  let out = "";
  for (const ch of value) {
    const c = ch.codePointAt(0) ?? 0;
    if (c === 0x09 || c === 0x0a || c === 0x0d) out += " ";
    else if (c < 0x20 || (c >= 0x7f && c <= 0x9f) || (c >= 0xd800 && c <= 0xdfff)) continue;
    else if (c === 0xfffe || c === 0xffff) continue;
    else out += ch;
  }
  return Array.from(out.trim())
    .slice(0, max)
    .join("")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A path in the bag as a link: Oculus's own names are plain already, anything else is encoded. */
function href(path: string): string {
  return xml(path.split("/").map(encodeURIComponent).join("/"), 4000);
}

function checked(file: MetsFile): void {
  if (!SHA256.test(file.sha256)) throw new TypeError("A file's SHA-256 isn't one.");
  if (!Number.isSafeInteger(file.bytes) || file.bytes < 0) throw new TypeError("Bad file size.");
}

const OPEN = `<mets xmlns="http://www.loc.gov/METS/" xmlns:xlink="http://www.w3.org/1999/xlink"`;

function header(createdAt: string, organization: string, software: string): string[] {
  if (!DATE_TIME.test(createdAt)) throw new TypeError("Not a UTC date and time.");
  return [
    `  <metsHdr CREATEDATE="${createdAt}">`,
    `    <agent ROLE="CREATOR" TYPE="OTHER" OTHERTYPE="SOFTWARE"><name>${xml(software, 200)}</name></agent>`,
    `    <agent ROLE="CUSTODIAN" TYPE="ORGANIZATION"><name>${xml(organization, 500) || "Unnamed organization"}</name></agent>`,
    "  </metsHdr>",
  ];
}

function reference(file: MetsMetadata): string {
  checked(file);
  const type =
    typeof file.type === "string"
      ? `MDTYPE="${file.type}"`
      : `MDTYPE="OTHER" OTHERMDTYPE="${xml(file.type.other, 100)}"`;
  return `<mdRef LOCTYPE="URL" xlink:type="simple" xlink:href="${href(file.path)}" ${type} MIMETYPE="${xml(file.mediaType, 200)}" SIZE="${String(file.bytes)}" CHECKSUM="${file.sha256}" CHECKSUMTYPE="SHA-256"/>`;
}

/** One record's METS file, kept beside its other files. */
export function recordMets(record: RecordMets): string {
  const out = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `${OPEN} OBJID="${xml(record.id, 200)}" LABEL="${xml(record.title, 500)}" TYPE="${xml(record.kind, 100)}">`,
    ...header(record.createdAt, record.organization, record.software),
  ];
  const described = record.descriptive.map((file, i) => {
    const id = `dmd-${String(i + 1)}`;
    out.push(`  <dmdSec ID="${id}">${reference(file)}</dmdSec>`);
    return id;
  });
  if (record.history !== undefined) {
    out.push(
      `  <amdSec ID="amd-1"><digiprovMD ID="digiprov-1">${reference(record.history)}</digiprovMD></amdSec>`,
    );
  }
  const about = record.history === undefined ? "" : ' ADMID="digiprov-1"';
  if (record.files.length > 0) {
    out.push("  <fileSec>", '    <fileGrp USE="record files">');
    record.files.forEach((file, i) => {
      checked(file);
      out.push(
        `      <file ID="file-${String(i + 1)}" MIMETYPE="${xml(file.mediaType, 200)}" SIZE="${String(file.bytes)}" CHECKSUM="${file.sha256}" CHECKSUMTYPE="SHA-256"${about}><FLocat LOCTYPE="URL" xlink:type="simple" xlink:href="${href(file.path)}"/></file>`,
      );
    });
    out.push("    </fileGrp>", "  </fileSec>");
  }
  const dmd = described.length === 0 ? "" : ` DMDID="${described.join(" ")}"`;
  out.push(
    '  <structMap TYPE="logical">',
    `    <div TYPE="record" LABEL="${xml(record.title, 500)}"${dmd}${about}>`,
    ...record.files.map(
      (_file, i) =>
        `      <div TYPE="file" ORDER="${String(i + 1)}"><fptr FILEID="file-${String(i + 1)}"/></div>`,
    ),
    "    </div>",
    "  </structMap>",
    "</mets>",
    "",
  );
  return out.join("\n");
}

/** What the bag's own METS file says before its records. */
export function bagMetsStart(bag: {
  readonly name: string;
  readonly description: string;
  readonly createdAt: string;
  readonly organization: string;
  readonly software: string;
  readonly history: MetsMetadata;
}): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `${OPEN} OBJID="${xml(bag.name, 200)}" LABEL="${xml(bag.description, 500)}" TYPE="bag">`,
    ...header(bag.createdAt, bag.organization, bag.software),
    `  <amdSec ID="amd-1"><digiprovMD ID="digiprov-1">${reference(bag.history)}</digiprovMD></amdSec>`,
    '  <structMap TYPE="logical">',
    '    <div TYPE="bag" ADMID="digiprov-1">',
    "",
  ].join("\n");
}

/** One record of the bag, by the METS file in its folder. */
export function bagMetsRecord(path: string, id: string): string {
  return `      <div TYPE="record" LABEL="${xml(id, 200)}"><mptr LOCTYPE="URL" xlink:type="simple" xlink:href="${href(path)}"/></div>\n`;
}

export const BAG_METS_END = "    </div>\n  </structMap>\n</mets>\n";

/** The files a METS document points to, by path from it, with the checksum it gives; read by a bag's check. */
export function metsLinks(document: {
  readonly name: string;
  readonly attributes: readonly { readonly name: string; readonly value: string }[];
  readonly children: readonly unknown[];
}): { readonly path: string; readonly sha256: string | null }[] {
  const out: { path: string; sha256: string | null }[] = [];
  const visit = (e: typeof document, sum: string | null): void => {
    const value = (name: string) => e.attributes.find((a) => a.name === name)?.value;
    const own =
      value("CHECKSUMTYPE") === "SHA-256" ? (value("CHECKSUM") ?? null)?.toLowerCase() : undefined;
    const carried = own ?? sum;
    if (["mdRef", "FLocat", "mptr"].includes(e.name)) {
      const link = value("href");
      // Only a path from here: a web address points outside the bag.
      if (link !== undefined && !/^[a-z][a-z0-9+.-]*:/i.test(link)) {
        let path = link;
        try {
          path = decodeURIComponent(link);
        } catch {
          // As it is written.
        }
        out.push({ path, sha256: carried ?? null });
      }
    }
    for (const child of e.children) {
      if (typeof child === "object" && child !== null)
        visit(child as typeof document, carried ?? null);
    }
  };
  visit(document, null);
  return out;
}
