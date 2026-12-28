/**
 * Importing a newspaper batch (T-118b2, D-614), from a folder on the server,
 * through the ordinary service operations as the person who started it, so
 * every permission, quota, size limit, checksum and the virus scan queue
 * apply and the change log names them. Loaded only with its routes.
 *
 * - **Which issues.** An NDNP batch's `batch.xml` (or the first
 *   `batch*.xml` at the folder's top) lists them (`readNdnpBatch`); without
 *   one (CCS's output), every METS file in the folder's first four levels
 *   (`*mets*.xml`) is an issue. Each issue's METS gives its date, LCCN,
 *   volume, number, edition and pages (`readIssueMets`).
 * - **The title** is found by its LCCN among the working site's
 *   `newspaper-title` units (`findNewspaperTitles`), or made there as a
 *   draft from the batch (the LCCN, and the name from the issue's METS
 *   label); two titles with one LCCN are a mix-up, reported, and its issues
 *   left. The two templates are made from their presets first when the
 *   organization has neither (`createTemplateFromPreset`).
 * - **Each issue** is a draft `newspaper-issue` unit filed under its title
 *   (date, volume, number, edition), with one scan (a digital asset that
 *   represents it) holding its pages as files in order: each page's master
 *   image, else its service image, else its PDF, through the normal upload;
 *   each page's ALTO saved as that file's page text, marked read by machine
 *   (engine "ALTO") with its word boxes (`saveImportedPageText`), so OCR
 *   doesn't read it over. Nothing is published.
 * - **Again.** An issue already under its title (same date and edition) is
 *   passed over, unless its scan has only the first of its pages (an import
 *   stopped part way): then the rest are added. Run again, a batch only
 *   adds what is missing.
 * - **Files stay in the batch folder.** Every path the batch names is
 *   checked by the reader (`batchPath`) and again here after links are
 *   followed (`insideFolder`); files are read with size limits.
 */
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir, realpath, stat } from "node:fs/promises";
import { basename, join, sep } from "node:path";
import type { RecordId } from "@oculus/core";
import {
  MAX_BATCH_ISSUES,
  batchPath,
  readAlto,
  readIssueMets,
  readNdnpBatch,
  type IssuePage,
  type ReadIssue,
} from "@oculus/core/newspaper-batch";
import type { FileStore, RecordService, ServiceContext } from "@oculus/service";

/** The note each of the import's saves leaves in the change log. */
export const NEWSPAPER_IMPORT_REASON = "Imported from a newspaper batch (T-118b2)";
/** The templates the import files titles and issues with (T-118a's presets). */
export const TITLE_TEMPLATE = "newspaper-title";
export const ISSUE_TEMPLATE = "newspaper-issue";
/** The template an issue's scan (its pages) is made with: the starter's, for any kind. */
export const SCAN_TEMPLATE = "item";
/** The largest batch list, METS or ALTO file read whole. */
export const MAX_BATCH_XML_BYTES = 16 * 1024 * 1024;
export const MAX_METS_BYTES = 16 * 1024 * 1024;
export const MAX_ALTO_BYTES = 8 * 1024 * 1024;
/** How deep a batch without `batch.xml` is searched for METS files. */
export const MAX_METS_DEPTH = 4;
/** The most problems a report lists one by one (all are counted). */
export const MAX_REPORTED_PROBLEMS = 2_000;

/** The service operations the import is made of (the whole service fits). */
export type NewspaperImportService = Pick<
  RecordService,
  | "readTemplate"
  | "createTemplateFromPreset"
  | "findNewspaperTitles"
  | "newspaperIssuesOf"
  | "createRecord"
  | "readRecord"
  | "listScansOf"
  | "listFiles"
  | "mayAttachFile"
  | "attachFile"
  | "saveImportedPageText"
>;

export interface NewspaperImportOptions {
  readonly service: NewspaperImportService;
  /** The person who started it, working in the site the titles are in. */
  readonly context: ServiceContext & { readonly siteId: NonNullable<ServiceContext["siteId"]> };
  readonly files: Pick<FileStore, "receive" | "discard">;
  /** The batch's folder (already checked to be inside the workspace). */
  readonly batchDir: string;
  /** The page text's languages, as Tesseract names them ("eng"). */
  readonly languages: string;
  readonly signal?: AbortSignal;
  readonly onProgress?: (done: number, total: number, so: NewspaperImportSoFar) => void;
  /** Where an earlier part of the same import stopped (S-1468): it goes on from there. */
  readonly from?: NewspaperImportSoFar | undefined;
  /** After each page and issue saved. */
  readonly advanced?: () => void;
}

/** An import's count and problems, and the issue it is at. */
export interface NewspaperImportSoFar extends Omit<
  NewspaperImportResult,
  "stopped" | "prepareFailed" | "at"
> {
  /** How many of the batch's issues are behind it. */
  readonly at: number;
  /** The issue it is at was begun, and counted. */
  readonly begun: boolean;
}

/** One thing the import couldn't do, with where. */
export interface NewspaperImportProblem {
  readonly code: string;
  /** The file it was about, a path in the batch. */
  readonly file?: string;
  /** The issue it was about: its LCCN and date. */
  readonly issue?: string;
  readonly page?: number;
}

export interface NewspaperImportResult {
  readonly issuesFound: number;
  readonly titlesMade: number;
  readonly issuesMade: number;
  readonly issuesResumed: number;
  readonly issuesPassedOver: number;
  readonly issuesFailed: number;
  readonly pagesAdded: number;
  readonly pagesWithText: number;
  readonly problems: readonly NewspaperImportProblem[];
  readonly problemCounts: Readonly<Record<string, number>>;
  readonly stopped: boolean;
  /** Where it stopped, for a part after this one. */
  readonly at?: NewspaperImportSoFar;
  /** Why nothing was imported, when the import couldn't start. */
  readonly prepareFailed?: string;
}

/** An issue the batch has: where its METS is, and what the batch list said of it. */
interface FoundIssue {
  readonly mets: string;
  readonly lccn?: string;
  readonly date?: string;
}

const code = (r: { readonly issues: readonly { readonly code: string }[] }): string =>
  r.issues[0]?.code ?? "refused";

/** Whether `path` (followed through links) is `folder` or inside it. */
export async function insideFolder(folder: string, path: string): Promise<string | undefined> {
  try {
    const [root, real] = await Promise.all([realpath(folder), realpath(path)]);
    return real === root || real.startsWith(root.endsWith(sep) ? root : root + sep)
      ? real
      : undefined;
  } catch {
    return undefined;
  }
}

/** A batch file's bytes: undefined when it leaves the folder, isn't a file, is too large or can't be read. */
async function readBatchFile(
  batchDir: string,
  rel: string,
  maxBytes: number,
): Promise<Uint8Array | "too_large" | undefined> {
  const real = await insideFolder(batchDir, join(batchDir, ...rel.split("/")));
  if (real === undefined) return undefined;
  try {
    const info = await stat(real);
    if (!info.isFile()) return undefined;
    if (info.size > maxBytes) return "too_large";
    return await readFile(real);
  } catch {
    return undefined;
  }
}

/** The METS files of a batch without a batch list, in path order, at most `MAX_BATCH_ISSUES`. */
async function metsFiles(batchDir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (rel: string, depth: number): Promise<void> => {
    if (depth > MAX_METS_DEPTH || out.length > MAX_BATCH_ISSUES) return;
    let entries: string[];
    try {
      entries = (await readdir(rel === "" ? batchDir : join(batchDir, rel))).sort();
    } catch {
      return;
    }
    for (const name of entries) {
      if (out.length > MAX_BATCH_ISSUES) return;
      const child = rel === "" ? name : `${rel}/${name}`;
      if (batchPath(child) !== child) continue;
      // Links aren't followed while looking: a batch is its own folder.
      const info = await lstat(join(batchDir, child)).catch(() => undefined);
      if (info === undefined) continue;
      if (info.isDirectory()) await walk(child, depth + 1);
      else if (info.isFile() && /mets[^/]*\.xml$/i.test(name)) out.push(child);
    }
  };
  await walk("", 0);
  return out;
}

/** The batch list's file: `batch.xml`, else the first `batch*.xml` at the top. */
async function batchListFile(batchDir: string): Promise<string | undefined> {
  let names: string[];
  try {
    names = (await readdir(batchDir)).sort();
  } catch {
    return undefined;
  }
  if (names.includes("batch.xml")) return "batch.xml";
  return names.find((n) => /^batch[^/]*\.xml$/i.test(n) && batchPath(n) === n);
}

/** Where a title or issue name is written in a METS label: "Name (Place), 1890-01-01, ed. 1". */
export function titleNameFromLabel(label: string | undefined, lccn: string): string {
  const cleaned = (label ?? "")
    .replace(/,\s*\d{4}-\d{2}-\d{2}.*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  const name = cleaned === "" ? `Newspaper ${lccn}` : cleaned;
  return name.length > 500 ? `${name.slice(0, 499).trimEnd()}…` : name;
}

/** An issue's edition as its record keeps it: the caption, else "Edition n" past the first. */
export function editionOf(issue: Pick<ReadIssue, "edition" | "editionOrder">): string {
  if (issue.edition !== undefined && issue.edition.trim() !== "") return issue.edition.trim();
  const order = issue.editionOrder ?? 1;
  return order > 1 ? `Edition ${String(order)}` : "";
}

/** How the import compares issues: the date and the edition, case and spaces ignored. */
export function issueKey(date: string, edition: string): string {
  return `${date}|${edition.toLowerCase().replace(/\s+/g, " ").trim()}`;
}

/** The fields of an issue's record from its METS. */
export function issueFields(issue: ReadIssue, date: string): Record<string, string> {
  const fields: Record<string, string> = { issue_date: date };
  if (issue.volume !== undefined) fields.volume = issue.volume;
  if (issue.issueNumber !== undefined) fields.issue_number = issue.issueNumber;
  const edition = editionOf(issue);
  if (edition !== "") fields.edition = edition;
  return fields;
}

/** The file a page is added as: its master image, else its service image, else its PDF. */
export function pageFile(page: IssuePage): string | undefined {
  return page.master ?? page.service ?? page.pdf;
}

/** Runs the import (see the module header). Never throws for what the batch holds. */
export async function runNewspaperImport(
  options: NewspaperImportOptions,
): Promise<NewspaperImportResult> {
  const { service, context, files, batchDir, signal } = options;
  const problems: NewspaperImportProblem[] = [...(options.from?.problems ?? [])];
  const counts: Record<string, number> = { ...options.from?.problemCounts };
  const problem = (p: NewspaperImportProblem): void => {
    counts[p.code] = (counts[p.code] ?? 0) + 1;
    if (problems.length < MAX_REPORTED_PROBLEMS) problems.push(Object.freeze(p));
  };
  /** Whether a stop was asked for (read afresh each time: it changes while the import runs). */
  const stopped = (): boolean => signal?.aborted === true;
  const { from } = options;
  const tally = {
    issuesFound: 0,
    titlesMade: from?.titlesMade ?? 0,
    issuesMade: from?.issuesMade ?? 0,
    issuesResumed: from?.issuesResumed ?? 0,
    issuesPassedOver: from?.issuesPassedOver ?? 0,
    issuesFailed: from?.issuesFailed ?? 0,
    pagesAdded: from?.pagesAdded ?? 0,
    pagesWithText: from?.pagesWithText ?? 0,
  };
  /** Issues behind it, and whether the one it is at was counted as made or resumed. */
  let done = 0;
  let begun = from?.begun ?? false;
  const soFar = (): NewspaperImportSoFar => ({
    ...tally,
    problems: [...problems],
    problemCounts: { ...counts },
    at: done,
    begun,
  });
  const result = (stopped: boolean, prepareFailed?: string): NewspaperImportResult =>
    Object.freeze({
      ...tally,
      problems: Object.freeze(problems),
      problemCounts: Object.freeze({ ...counts }),
      stopped,
      ...(stopped ? { at: soFar() } : {}),
      ...(prepareFailed === undefined ? {} : { prepareFailed }),
    });

  // The templates, from their presets when the organization has neither.
  for (const key of [TITLE_TEMPLATE, ISSUE_TEMPLATE]) {
    const read = await service.readTemplate(context, key);
    if (read.ok) continue;
    if (code(read) !== "unknown_template") return result(false, code(read));
    const made = await service.createTemplateFromPreset(context, { preset: key, key });
    // A site manager may not add templates: a system manager adds these two first.
    if (!made.ok) {
      return result(false, code(made) === "not_permitted" ? "templates_missing" : code(made));
    }
  }
  const scanTemplate = await service.readTemplate(context, SCAN_TEMPLATE);
  if (!scanTemplate.ok || !scanTemplate.value.template.appliesTo.includes("digital_asset")) {
    return result(false, "no_scan_template");
  }

  // Which issues.
  const found: FoundIssue[] = [];
  const list = await batchListFile(batchDir);
  if (list !== undefined) {
    const bytes = await readBatchFile(batchDir, list, MAX_BATCH_XML_BYTES);
    if (bytes === undefined || bytes === "too_large") {
      return result(false, bytes === "too_large" ? "batch_too_large" : "unreadable_batch");
    }
    const batch = readNdnpBatch(bytes, list);
    // Said by the first part already.
    if (from === undefined) for (const p of batch.problems) problem({ code: p.code, file: list });
    for (const i of batch.issues) found.push({ mets: i.mets, lccn: i.lccn, date: i.date });
  } else {
    const all = await metsFiles(batchDir);
    // As a batch list longer than this is read: the first ones, and a problem.
    if (all.length > MAX_BATCH_ISSUES && from === undefined) problem({ code: "too_many_issues" });
    for (const mets of all.slice(0, MAX_BATCH_ISSUES)) found.push({ mets });
  }
  if (found.length === 0) return result(false, "no_issues");
  tally.issuesFound = found.length;

  // Titles by LCCN: the record, or why its issues are left.
  const titles = new Map<
    string,
    { id: RecordId; issues: Map<string, RecordId> } | { failed: string }
  >();
  const titleFor = async (
    lccn: string,
    label: string | undefined,
  ): Promise<{ id: RecordId; issues: Map<string, RecordId> } | { failed: string }> => {
    const known = titles.get(lccn);
    if (known !== undefined) return known;
    let answer: { id: RecordId; issues: Map<string, RecordId> } | { failed: string };
    const look = await service.findNewspaperTitles(context, context.siteId, lccn);
    if (!look.ok) answer = { failed: code(look) };
    else if (look.value.length > 1) answer = { failed: "title_ambiguous" };
    else if (look.value[0] !== undefined) {
      const id = look.value[0];
      const filed = await service.newspaperIssuesOf(context, id);
      if (!filed.ok) answer = { failed: code(filed) };
      else if (filed.value.more) answer = { failed: "title_too_large" };
      else {
        const issues = new Map<string, RecordId>();
        for (const i of filed.value.issues) issues.set(issueKey(i.date, i.edition), i.recordId);
        answer = { id, issues };
      }
    } else {
      const made = await service.createRecord(
        context,
        {
          kind: "archival_unit",
          title: titleNameFromLabel(label, lccn),
          templateKey: TITLE_TEMPLATE,
          level: "collection",
          fields: { lccn },
        },
        { reason: NEWSPAPER_IMPORT_REASON },
      );
      if (!made.ok) answer = { failed: code(made) };
      else {
        tally.titlesMade += 1;
        answer = { id: made.value.record.id, issues: new Map() };
      }
    }
    titles.set(lccn, answer);
    return answer;
  };

  /** Adds pages `from` on to the issue's scan; false when a page failed or it was stopped. */
  const addPages = async (
    scanId: RecordId,
    pages: readonly IssuePage[],
    from: number,
    where: string,
  ): Promise<boolean> => {
    for (const page of pages.slice(from)) {
      if (signal?.aborted === true) return false;
      const rel = pageFile(page);
      if (rel === undefined) {
        problem({ code: "page_without_image", issue: where, page: page.sequence });
        return false;
      }
      const real = await insideFolder(batchDir, join(batchDir, ...rel.split("/")));
      const info = real === undefined ? undefined : await stat(real).catch(() => undefined);
      if (real === undefined || info === undefined || !info.isFile() || info.size < 1) {
        problem({ code: "missing_file", file: rel, issue: where, page: page.sequence });
        return false;
      }
      const read = await service.readRecord(context, scanId);
      if (!read.ok) {
        problem({ code: code(read), issue: where, page: page.sequence });
        return false;
      }
      const version = read.value.version;
      const may = await service.mayAttachFile(context, scanId, {
        expectedVersion: version,
        declaredBytes: info.size,
      });
      if (!may.ok) {
        problem({ code: code(may), file: rel, issue: where, page: page.sequence });
        return false;
      }
      let received: Awaited<ReturnType<FileStore["receive"]>>;
      const original = createReadStream(real);
      try {
        received = await files.receive(
          context.organizationId,
          original as AsyncIterable<Uint8Array>,
          {
            usedBytes: may.value.usedBytes,
            maxBytes: may.value.maxFileBytes,
            declaredBytes: info.size,
            ...(signal === undefined ? {} : { signal }),
          },
        );
      } catch {
        // A stop asked for while the file was read isn't a problem with the file.
        if (!stopped()) {
          problem({ code: "file_unreadable", file: rel, issue: where, page: page.sequence });
        }
        return false;
      } finally {
        // One refused before it was read (a full disk) stays open otherwise.
        original.destroy();
      }
      if (!received.ok) {
        if (stopped()) return false;
        problem({ code: received.code, file: rel, issue: where, page: page.sequence });
        return false;
      }
      const attached = await service.attachFile(context, scanId, received.file, {
        expectedVersion: version,
        name: basename(rel),
      });
      if (!attached.ok) {
        problem({ code: code(attached), file: rel, issue: where, page: page.sequence });
        return false;
      }
      tally.pagesAdded += 1;
      options.advanced?.();
      if (page.alto !== undefined) await addText(scanId, attached.value.file.id, page, where);
    }
    return true;
  };

  /** Saves a page's ALTO as its file's text; a problem is reported, never fatal. */
  const addText = async (
    scanId: RecordId,
    fileId: string,
    page: IssuePage,
    where: string,
  ): Promise<void> => {
    const rel = page.alto ?? "";
    const bytes = await readBatchFile(batchDir, rel, MAX_ALTO_BYTES);
    if (bytes === undefined || bytes === "too_large") {
      problem({
        code: bytes === "too_large" ? "alto_too_large" : "missing_file",
        file: rel,
        issue: where,
        page: page.sequence,
      });
      return;
    }
    const alto = readAlto(bytes);
    for (const p of alto.problems) {
      problem({ code: p.code, file: rel, issue: where, page: page.sequence });
    }
    if (alto.text.trim() === "") return;
    const saved = await service.saveImportedPageText(context, scanId, fileId, 1, {
      text: alto.text,
      languages: options.languages,
      engine: "ALTO",
      ...(alto.words === undefined ? {} : { words: alto.words }),
    });
    if (saved.ok) tally.pagesWithText += 1;
    else problem({ code: code(saved), file: rel, issue: where, page: page.sequence });
  };

  // The issues, one after another.
  done = Math.min(from?.at ?? 0, found.length);
  options.onProgress?.(done, found.length, soFar());
  for (const [i, entry] of found.entries()) {
    if (i < done) continue;
    if (signal?.aborted === true) return result(true);
    /** An earlier part began this issue and counted it: it isn't counted again. */
    const again = i === from?.at && from.begun;
    begun = again;
    const resumed = (): void => {
      if (!again) tally.issuesResumed += 1;
      begun = true;
    };
    const step = async (): Promise<void> => {
      const metsBytes = await readBatchFile(batchDir, entry.mets, MAX_METS_BYTES);
      if (metsBytes === undefined || metsBytes === "too_large") {
        problem({
          code: metsBytes === "too_large" ? "mets_too_large" : "missing_file",
          file: entry.mets,
        });
        tally.issuesFailed += 1;
        return;
      }
      const issue = readIssueMets(metsBytes, entry.mets);
      for (const p of issue.problems) problem({ code: p.code, file: entry.mets });
      const lccn = entry.lccn ?? issue.lccn;
      const date = entry.date ?? issue.date;
      if (lccn === undefined || date === undefined) {
        problem({ code: lccn === undefined ? "no_lccn" : "no_date", file: entry.mets });
        tally.issuesFailed += 1;
        return;
      }
      const where = `${lccn} ${date}`;
      if (issue.pages.length === 0) {
        problem({ code: "no_pages", file: entry.mets, issue: where });
        tally.issuesFailed += 1;
        return;
      }
      const title = await titleFor(lccn, issue.label);
      if ("failed" in title) {
        problem({ code: title.failed, file: entry.mets, issue: where });
        tally.issuesFailed += 1;
        return;
      }
      /** An issue not finished: a failure, unless the import was asked to stop. */
      const failed = (): void => {
        if (!stopped()) tally.issuesFailed += 1;
      };
      /** Makes the issue's scan (its pages) and adds every page. */
      const scanAndPages = async (issueId: RecordId, issueTitle: string): Promise<void> => {
        const first = pageFile(issue.pages[0] ?? { sequence: 1 }) ?? "";
        const scan = await service.createRecord(
          context,
          {
            kind: "digital_asset",
            title: `${issueTitle} (pages)`.slice(0, 1000),
            templateKey: SCAN_TEMPLATE,
            represents: issueId,
            mediaType: /\.pdf$/i.test(first)
              ? "application/pdf"
              : /\.jp2$/i.test(first)
                ? "image/jp2"
                : "image/tiff",
          },
          { reason: NEWSPAPER_IMPORT_REASON },
        );
        if (!scan.ok) {
          problem({ code: code(scan), file: entry.mets, issue: where });
          tally.issuesFailed += 1;
          return;
        }
        if (!(await addPages(scan.value.record.id, issue.pages, 0, where))) failed();
      };
      const key = issueKey(date, editionOf(issue));
      const names = issue.pages.map((p) => basename(pageFile(p) ?? ""));
      const already = title.issues.get(key);
      if (already !== undefined) {
        // Filed before: passed over, unless its scan stopped part way through these pages.
        const scans = await service.listScansOf(context, already);
        if (scans.ok && scans.value.scans.length === 0) {
          // Made before its scan was (a stop or a refusal between the two): finished now.
          const read = await service.readRecord(context, already);
          if (!read.ok) {
            problem({ code: code(read), file: entry.mets, issue: where });
            tally.issuesFailed += 1;
            return;
          }
          resumed();
          await scanAndPages(already, read.value.record.title);
          return;
        }
        const scan = scans.ok && scans.value.scans.length === 1 ? scans.value.scans[0] : undefined;
        const listed = scan === undefined ? undefined : await service.listFiles(context, scan.id);
        const have = listed?.ok === true ? listed.value.map((f) => f.name) : undefined;
        if (
          scan === undefined ||
          have === undefined ||
          have.length >= names.length ||
          have.some((n, i) => n !== names[i])
        ) {
          if (!again) tally.issuesPassedOver += 1;
          return;
        }
        resumed();
        if (!(await addPages(scan.id, issue.pages, have.length, where))) failed();
        return;
      }
      const label = issue.label?.trim();
      const made = await service.createRecord(
        context,
        {
          kind: "archival_unit",
          title: label !== undefined && label !== "" ? label.slice(0, 1000) : where,
          templateKey: ISSUE_TEMPLATE,
          level: "file",
          parentId: title.id,
          fields: issueFields(issue, date),
        },
        { reason: NEWSPAPER_IMPORT_REASON },
      );
      if (!made.ok) {
        problem({ code: code(made), file: entry.mets, issue: where });
        tally.issuesFailed += 1;
        return;
      }
      const issueId = made.value.record.id;
      title.issues.set(key, issueId);
      tally.issuesMade += 1;
      begun = true;
      options.advanced?.();
      await scanAndPages(issueId, made.value.record.title);
    };
    try {
      await step();
    } catch {
      problem({ code: "internal_error", file: entry.mets });
      tally.issuesFailed += 1;
    }
    // Stopped in the middle of it: the next part finishes it.
    if (stopped() && begun) return result(true);
    done += 1;
    begun = false;
    options.onProgress?.(done, found.length, soFar());
  }
  return result(signal?.aborted === true);
}
