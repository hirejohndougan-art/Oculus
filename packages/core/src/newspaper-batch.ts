/**
 * Reading newspaper batches (T-118b1, D-445): the Library of Congress's NDNP
 * batch format (a `batch.xml` listing issues, each issue a METS file with
 * MODS, its pages' files and their ALTO text) and the METS/ALTO that CCS's
 * newspaper software writes, read into plain data the importer (T-118b2)
 * turns into issue records (`newspaper-issue`, D-444), their page files in
 * order, and each page's text and word boxes (as T-157a keeps them).
 *
 * Nothing here touches files or the network: the caller reads each XML file
 * (from inside the batch's own folder only) and passes its text. Every
 * `href` a batch names is checked to be a plain relative path inside the
 * batch (no scheme, no absolute path, no `..`, no backslash), so the
 * importer can resolve it under the batch folder without escaping it.
 * Untrusted XML goes through `parseXml` (D-107: no DTD subsets, no unknown
 * entities, size and depth caps). Never throws: problems are returned.
 * Loaded with `import("@oculus/core/newspaper-batch")`, never at start-up.
 */
import { parseXml, type XmlElement } from "./xml-tree.js";

const METS = "http://www.loc.gov/METS/";
const MODS = "http://www.loc.gov/mods/v3";
const NDNP = "http://www.loc.gov/ndnp";
const XLINK = "http://www.w3.org/1999/xlink";

/** The most issues one batch lists, and the most pages one issue has. */
export const MAX_BATCH_ISSUES = 20_000;
export const MAX_ISSUE_PAGES = 500;
/** The most words one page keeps boxes for, and the characters they take (T-157a's limits). */
export const MAX_ALTO_WORDS = 20_000;
export const MAX_ALTO_WORDS_CHARS = 1_000_000;
/** The most characters of one page's text (the page text table's limit). */
export const MAX_ALTO_TEXT = 100_000;
/** The largest side of a page whose boxes are kept (the word table's limit). */
export const MAX_ALTO_SIDE = 100_000;
/** The longest href accepted. */
export const MAX_HREF_LENGTH = 1_000;

/** Something a batch file had that can't be used, with where. */
export interface BatchProblem {
  readonly code: string;
  readonly message: string;
}

// ---------------------------------------------------------------------------
// Small tree helpers.

function elements(node: XmlElement): XmlElement[] {
  return node.children.filter((c): c is XmlElement => typeof c !== "string");
}

function attr(node: XmlElement, name: string, ns = ""): string | undefined {
  return node.attributes.find((a) => a.name === name && a.ns === ns)?.value;
}

/** Every element below `node` (depth first, document order) named `name` in `ns`. */
function descendants(node: XmlElement, name: string, ns: string | undefined): XmlElement[] {
  const out: XmlElement[] = [];
  const walk = (n: XmlElement): void => {
    for (const child of elements(n)) {
      if (child.name === name && (ns === undefined || child.ns === ns)) out.push(child);
      walk(child);
    }
  };
  walk(node);
  return out;
}

function text(node: XmlElement): string {
  return node.children
    .map((c) => (typeof c === "string" ? c : text(c)))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

/** Text as a page or field keeps it: composed, no control characters, at most `max` characters. */
function plain(value: string, max: number): string {
  return (
    value
      .normalize("NFC")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
      .slice(0, max)
      .replace(/[\ud800-\udbff]$/, "")
  );
}

/**
 * A relative path inside the batch, as an href names it ("./0001.tif" and
 * CCS's "file://./0001.tif" are "0001.tif"), or undefined for one that could leave the batch folder or
 * isn't a plain path: a scheme, an absolute path, `..`, a backslash, a
 * control character, an empty segment, or a query or fragment.
 */
export function batchPath(href: string | undefined): string | undefined {
  if (href === undefined || href.length === 0 || href.length > MAX_HREF_LENGTH) return undefined;
  // CCS's software writes a path in the batch as "file://./images/0001.tif".
  if (/^file:\/\/\.\//i.test(href)) return batchPath(href.slice("file://".length));
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\?#%]/.test(href)) return undefined;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("/")) return undefined;
  const parts = href.split("/").filter((p, i) => !(p === "." && i === 0));
  const kept: string[] = [];
  for (const part of parts) {
    if (part === "." || part === "" || part === "..") return undefined;
    kept.push(part);
  }
  return kept.length === 0 ? undefined : kept.join("/");
}

/** The batch path of `href` taken relative to the folder of `base` (both batch paths). */
export function batchPathFrom(base: string, href: string | undefined): string | undefined {
  const own = batchPath(href);
  if (own === undefined) return undefined;
  const folder = base.includes("/") ? base.slice(0, base.lastIndexOf("/")) : "";
  return folder === "" ? own : batchPath(`${folder}/${own}`);
}

/** A real calendar day as YYYY-MM-DD (years 1 to 9999), or undefined. */
export function issueDate(value: string | undefined): string | undefined {
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(value?.trim() ?? "");
  if (m === null) return undefined;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (year < 1 || month < 1 || month > 12 || day < 1) return undefined;
  const date = new Date(Date.UTC(2000, month - 1, day));
  date.setUTCFullYear(year);
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? `${m[1] ?? ""}-${m[2] ?? ""}-${m[3] ?? ""}`
    : undefined;
}

// ---------------------------------------------------------------------------
// batch.xml (NDNP).

/** One issue a batch lists. */
export interface BatchIssue {
  readonly lccn: string;
  readonly date: string;
  /** The edition's order that day, from 1. */
  readonly edition: number;
  /** The issue's METS file, a path inside the batch. */
  readonly mets: string;
}

export interface ReadBatch {
  readonly name: string | undefined;
  readonly issues: readonly BatchIssue[];
  readonly problems: readonly BatchProblem[];
}

const LCCN = /^[a-z]{0,3}[0-9]{8,10}$/;

/**
 * An NDNP `batch.xml`: its name and the issues it lists (`<issue lccn
 * issueDate editionOrder>path</issue>`), each with a date that is a real day,
 * an LCCN of the usual shape and a path inside the batch. An issue that
 * fails any of these is left out with a problem. `batchFile` is the batch
 * file's own path in the batch (paths are relative to its folder).
 */
export function readNdnpBatch(xml: string | Uint8Array, batchFile = "batch.xml"): ReadBatch {
  const parsed = parseXml(xml);
  if (!parsed.ok) {
    return { name: undefined, issues: [], problems: parsed.issues.map(problemOf) };
  }
  const root = parsed.value;
  if (root.name !== "batch" || (root.ns !== NDNP && root.ns !== "")) {
    return {
      name: undefined,
      issues: [],
      problems: [{ code: "not_a_batch", message: "This isn't an NDNP batch file." }],
    };
  }
  const problems: BatchProblem[] = [];
  const issues: BatchIssue[] = [];
  for (const node of elements(root).filter((e) => e.name === "issue")) {
    if (issues.length >= MAX_BATCH_ISSUES) {
      problems.push({
        code: "too_many_issues",
        message: `Only the first ${String(MAX_BATCH_ISSUES)} issues are read.`,
      });
      break;
    }
    const lccn = attr(node, "lccn")?.trim() ?? "";
    const date = issueDate(attr(node, "issueDate"));
    const editionText = attr(node, "editionOrder")?.trim() ?? "1";
    const edition = /^[0-9]{1,2}$/.test(editionText) ? Number(editionText) : 0;
    const mets = batchPathFrom(batchFile, text(node));
    const where = `line ${String(node.line)}`;
    if (!LCCN.test(lccn))
      problems.push({ code: "bad_lccn", message: `An issue at ${where} has no usable LCCN.` });
    else if (date === undefined)
      problems.push({ code: "bad_date", message: `An issue at ${where} has no real date.` });
    else if (edition < 1)
      problems.push({
        code: "bad_edition",
        message: `An issue at ${where} has no usable edition order.`,
      });
    else if (mets === undefined)
      problems.push({
        code: "bad_path",
        message: `An issue at ${where} names a file outside the batch.`,
      });
    else issues.push(Object.freeze({ lccn, date, edition, mets }));
  }
  return { name: attr(root, "name"), issues, problems };
}

function problemOf(i: { code: string; message: string }): BatchProblem {
  return { code: i.code, message: i.message };
}

// ---------------------------------------------------------------------------
// An issue's METS (NDNP and CCS).

/** One page of an issue, in order, with the files the batch gives for it (paths in the batch). */
export interface IssuePage {
  /** Its place in the issue, from 1. */
  readonly sequence: number;
  /** The number printed on it, when the METS gives one. */
  readonly number?: string;
  /** The master image (TIFF), the service image (JPEG 2000), a PDF, and its ALTO text. */
  readonly master?: string;
  readonly service?: string;
  readonly pdf?: string;
  readonly alto?: string;
}

/** An issue as its METS describes it: the fields of a `newspaper-issue` record, and its pages. */
export interface ReadIssue {
  readonly lccn?: string;
  /** `issue_date`. */
  readonly date?: string;
  readonly volume?: string;
  readonly issueNumber?: string;
  /** The edition's caption ("Main", "Evening"), and its order that day. */
  readonly edition?: string;
  readonly editionOrder?: number;
  /** The issue's own label (a title for its record), when the METS has one. */
  readonly label?: string;
  readonly pages: readonly IssuePage[];
  readonly problems: readonly BatchProblem[];
}

type Role = "master" | "service" | "pdf" | "alto";

/** What a METS file is for, by its USE (NDNP) or its group's, else its type or name. */
function roleOf(file: XmlElement, group: string | undefined, href: string): Role | undefined {
  const use = `${attr(file, "USE") ?? ""} ${group ?? ""}`.toLowerCase();
  const type = (attr(file, "MIMETYPE") ?? "").toLowerCase();
  const name = href.toLowerCase();
  // A small copy for lists is never the page's picture.
  if (use.includes("thumb")) return undefined;
  if (/\bocr\b|alto/.test(use) || type.includes("xml") || name.endsWith(".xml")) return "alto";
  if (type === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (/\bservice\b/.test(use) || type === "image/jp2" || name.endsWith(".jp2")) return "service";
  if (/\bmaster\b|image|\bimg\b/.test(use) || type.startsWith("image/") || /\.tiff?$/.test(name)) {
    return "master";
  }
  return undefined;
}

/** The first MODS element named `name` below `node` (any MODS namespace prefix). */
function mods(node: XmlElement, name: string): XmlElement | undefined {
  return descendants(node, name, MODS)[0];
}

/** A MODS `part/detail` of `type`: its number, else its caption. */
function detail(node: XmlElement, type: string): { number?: string; caption?: string } {
  const found = descendants(node, "detail", MODS).find(
    (d) => (attr(d, "type") ?? "").toLowerCase() === type,
  );
  if (found === undefined) return {};
  const number = mods(found, "number");
  const caption = mods(found, "caption");
  const n = number === undefined ? "" : plain(text(number), 200);
  const c = caption === undefined ? "" : plain(text(caption), 200);
  return { ...(n === "" ? {} : { number: n }), ...(c === "" ? {} : { caption: c }) };
}

/**
 * An issue's METS file: its date, volume, number and edition from its MODS
 * (the issue's own descriptive section, as NDNP's `issueModsBib`, else the
 * first MODS in the file), and its pages in order from the physical
 * structure map (`div`s whose TYPE ends in "page", by ORDER then document
 * order), each with its files by role. `metsFile` is the METS file's own
 * path in the batch: every file's path is taken relative to its folder, and
 * one that would leave the batch is left out with a problem.
 */
export function readIssueMets(xml: string | Uint8Array, metsFile: string): ReadIssue {
  const parsed = parseXml(xml);
  if (!parsed.ok) return { pages: [], problems: parsed.issues.map(problemOf) };
  const root = parsed.value;
  if (root.name !== "mets" || root.ns !== METS) {
    return { pages: [], problems: [{ code: "not_mets", message: "This isn't a METS file." }] };
  }
  const problems: BatchProblem[] = [];
  // The issue's descriptive section: the one the issue's div names, else the first with MODS.
  const divs = descendants(root, "div", METS);
  const issueDiv = divs.find((d) => /issue$/i.test(attr(d, "TYPE") ?? ""));
  const dmdId = issueDiv === undefined ? undefined : attr(issueDiv, "DMDID")?.split(/\s+/)[0];
  const sections = descendants(root, "dmdSec", METS);
  const section =
    sections.find((s) => dmdId !== undefined && attr(s, "ID") === dmdId) ??
    sections.find((s) => mods(s, "dateIssued") !== undefined);
  const dateNode = section === undefined ? undefined : mods(section, "dateIssued");
  const date = dateNode === undefined ? undefined : issueDate(text(dateNode));
  if (date === undefined)
    problems.push({ code: "bad_date", message: "The issue has no real date." });
  const lccnNode =
    section === undefined
      ? undefined
      : descendants(section, "identifier", MODS).find(
          (i) => (attr(i, "type") ?? "").toLowerCase() === "lccn",
        );
  const lccn = lccnNode === undefined ? "" : text(lccnNode);
  const volume = section === undefined ? {} : detail(section, "volume");
  const issue = section === undefined ? {} : detail(section, "issue");
  const edition = section === undefined ? {} : detail(section, "edition");
  const editionOrder =
    edition.number !== undefined && /^[0-9]{1,2}$/.test(edition.number)
      ? Number(edition.number)
      : undefined;
  const label = plain(attr(root, "LABEL")?.replace(/\s+/g, " ").trim() ?? "", 500);

  // The files by ID, with their paths in the batch and roles.
  const files = new Map<string, { role: Role; path: string }>();
  for (const group of descendants(root, "fileGrp", METS)) {
    for (const file of elements(group).filter((e) => e.name === "file" && e.ns === METS)) {
      const id = attr(file, "ID");
      const loc = elements(file).find((e) => e.name === "FLocat" && e.ns === METS);
      if (id === undefined || loc === undefined) continue;
      const href = attr(loc, "href", XLINK);
      const path = batchPathFrom(metsFile, href);
      if (path === undefined) {
        problems.push({ code: "bad_path", message: `File ${id} is outside the batch or unnamed.` });
        continue;
      }
      const role = roleOf(file, attr(group, "USE") ?? attr(group, "ID"), path);
      if (role !== undefined) files.set(id, { role, path });
    }
  }

  const pageDivs = divs
    .map((d, n) => ({ d, n, order: Number(attr(d, "ORDER") ?? "NaN") }))
    .filter(({ d }) => /page$/i.test(attr(d, "TYPE") ?? ""))
    .sort((a, b) => {
      const ao = Number.isFinite(a.order) ? a.order : Infinity;
      const bo = Number.isFinite(b.order) ? b.order : Infinity;
      return ao === bo ? a.n - b.n : ao - bo;
    });
  if (pageDivs.length > MAX_ISSUE_PAGES) {
    problems.push({
      code: "too_many_pages",
      message: `Only the first ${String(MAX_ISSUE_PAGES)} pages are read.`,
    });
  }
  const pages: IssuePage[] = [];
  for (const { d } of pageDivs.slice(0, MAX_ISSUE_PAGES)) {
    const own: Partial<Record<Role, string>> = {};
    for (const fptr of descendants(d, "fptr", METS)) {
      const found = files.get(attr(fptr, "FILEID") ?? "");
      if (found !== undefined && own[found.role] === undefined) own[found.role] = found.path;
    }
    // The page's own MODS: its printed number.
    const pageDmd = attr(d, "DMDID")?.split(/\s+/)[0];
    const pageSection = sections.find((s) => pageDmd !== undefined && attr(s, "ID") === pageDmd);
    const number = pageSection === undefined ? {} : detail(pageSection, "page number");
    if (own.master === undefined && own.service === undefined && own.pdf === undefined) {
      problems.push({
        code: "page_without_image",
        message: `Page ${String(pages.length + 1)} has no image or PDF; it is left out.`,
      });
      continue;
    }
    pages.push(
      Object.freeze({
        sequence: pages.length + 1,
        ...(number.number === undefined ? {} : { number: number.number }),
        ...own,
      }),
    );
  }
  if (pages.length === 0) problems.push({ code: "no_pages", message: "The issue has no pages." });
  return {
    ...(LCCN.test(lccn) ? { lccn } : {}),
    ...(date === undefined ? {} : { date }),
    ...(volume.number === undefined ? {} : { volume: volume.number }),
    ...(issue.number === undefined ? {} : { issueNumber: issue.number }),
    ...(edition.caption === undefined ? {} : { edition: edition.caption }),
    ...(editionOrder === undefined ? {} : { editionOrder }),
    ...(label === "" ? {} : { label }),
    pages,
    problems,
  };
}

// ---------------------------------------------------------------------------
// ALTO.

/** A page's text from its ALTO: as a page keeps it, and its word boxes as T-157a keeps them. */
export interface ReadAlto {
  /** Lines of a block on their own lines, blocks apart by an empty line. */
  readonly text: string;
  /**
   * The page's size and a box per word (`<left> <top> <width> <height>
   * <word>` lines, in the ALTO's own units, as the page's size is), or
   * undefined when the page has no size or no word with a box inside it.
   */
  readonly words?: { readonly width: number; readonly height: number; readonly boxes: string };
  readonly problems: readonly BatchProblem[];
}

function number(node: XmlElement, name: string): number | undefined {
  const raw = attr(node, name);
  if (raw === undefined || !/^[0-9]+(\.[0-9]+)?$/.test(raw.trim())) return undefined;
  const n = Math.round(Number(raw));
  return Number.isSafeInteger(n) ? n : undefined;
}

/**
 * A page's ALTO (versions 1 to 4; any namespace, as CCS's and NDNP's
 * differ): its text block by block in document order (composed blocks
 * included), a line's words joined by a space, a hyphen at a line's end kept;
 * and each word's box inside the page's size (`Page` WIDTH and HEIGHT), at
 * most `MAX_ALTO_WORDS` of them.
 */
export function readAlto(xml: string | Uint8Array): ReadAlto {
  const parsed = parseXml(xml);
  if (!parsed.ok) return { text: "", problems: parsed.issues.map(problemOf) };
  const root = parsed.value;
  if (root.name !== "alto") {
    return { text: "", problems: [{ code: "not_alto", message: "This isn't an ALTO file." }] };
  }
  const ns = root.ns;
  const page = descendants(root, "Page", ns)[0];
  const width = page === undefined ? undefined : number(page, "WIDTH");
  const height = page === undefined ? undefined : number(page, "HEIGHT");
  const sized =
    width !== undefined &&
    height !== undefined &&
    width >= 1 &&
    height >= 1 &&
    width <= MAX_ALTO_SIDE &&
    height <= MAX_ALTO_SIDE;
  const blocks: string[] = [];
  const boxes: string[] = [];
  let chars = 0;
  for (const block of descendants(root, "TextBlock", ns)) {
    const lines: string[] = [];
    for (const line of descendants(block, "TextLine", ns)) {
      const words: string[] = [];
      for (const part of elements(line)) {
        if (part.ns !== ns) continue;
        if (part.name === "HYP") {
          words.push(`${words.pop() ?? ""}${attr(part, "CONTENT") ?? "-"}`);
          continue;
        }
        if (part.name !== "String") continue;
        const content = plain(attr(part, "CONTENT") ?? "", 200)
          .replace(/\s+/g, " ")
          .trim();
        if (content === "") continue;
        words.push(content);
        // A box's word has no space in it (T-157a's lines are space-separated).
        const word = content.replace(/ /g, "");
        if (!sized || boxes.length >= MAX_ALTO_WORDS) continue;
        const [left, top, w, h] = ["HPOS", "VPOS", "WIDTH", "HEIGHT"].map((n) => number(part, n));
        if (left === undefined || top === undefined || w === undefined || h === undefined) continue;
        if (w < 1 || h < 1 || left + w > width || top + h > height) continue;
        const entry = `${String(left)} ${String(top)} ${String(w)} ${String(h)} ${word}`;
        if (chars + entry.length + 1 > MAX_ALTO_WORDS_CHARS) continue;
        boxes.push(entry);
        chars += entry.length + 1;
      }
      if (words.length > 0) lines.push(words.join(" "));
    }
    if (lines.length > 0) blocks.push(lines.join("\n"));
  }
  const problems: BatchProblem[] = [];
  if (!sized)
    problems.push({
      code: "no_page_size",
      message: "The page has no usable size, so no word boxes are kept.",
    });
  return {
    text: plain(blocks.join("\n\n"), MAX_ALTO_TEXT),
    ...(sized && boxes.length > 0
      ? {
          words: Object.freeze({ width, height, boxes: boxes.join("\n") }),
        }
      : {}),
    problems,
  };
}
