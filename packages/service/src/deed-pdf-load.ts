/**
 * The deed PDFs, loaded when one is made (S-188e, D-273). pdf-lib and its
 * font kit took about 250 ms to load, a quarter of every request's time in
 * one-request mode (SH-1), where each request starts Oculus afresh; only a
 * request that makes a deed needs them. These wrappers import the real
 * modules (deed-pdf.ts, signed-deed-pdf.ts) on first use and keep them.
 */
import type * as DeedPdfModule from "./deed-pdf.js";
import type { DeedPdf, DeedPdfOptions, DeedPdfValues } from "./deed-pdf.js";
import type { SignedDeedSource } from "./signed-deed-pdf.js";
import type { ReportPdf, ReportPdfInput } from "./report-pdf.js";
import type { FindingAidPdf, FindingAidPdfInput } from "./finding-aid-pdf.js";

/**
 * The files folder, where downloaded fonts for the printed forms are kept
 * (S-127d, D-840): set by the server once it knows its files folder, read
 * by the PDF modules when a form needs Chinese, Japanese or Korean letters.
 * Kept here, a module already loaded, so start-up loads nothing more.
 */
let printedFontsFiles: string | undefined;
export function setPrintedFontsFilesDir(dir: string | undefined): void {
  printedFontsFiles = dir;
}
export function printedFontsFilesDir(): string | undefined {
  return printedFontsFiles;
}

/** The longest merge value drawn (an organization's name or address, not a document). */
export const MAX_VALUE_LENGTH = 500;

/** A blank (or filled) deed of gift as a PDF: deed-pdf.ts's `blankDeedPdf`. */
export async function blankDeedPdf(
  ...args: Parameters<typeof DeedPdfModule.blankDeedPdf>
): ReturnType<typeof DeedPdfModule.blankDeedPdf> {
  const { blankDeedPdf: make } = await import("./deed-pdf.js");
  return make(...args);
}

/** A signed deed as a PDF: signed-deed-pdf.ts's `signedDeedPdf`. */
export async function signedDeedPdf(source: SignedDeedSource): Promise<DeedPdf> {
  const { signedDeedPdf: make } = await import("./signed-deed-pdf.js");
  return make(source);
}

export type { DeedPdf, DeedPdfOptions, DeedPdfValues, SignedDeedSource };

/** A report as a PDF: report-pdf.ts's `reportPdf` (T-143e), loaded on first use like the deeds. */
export async function reportPdf(input: ReportPdfInput): Promise<ReportPdf> {
  const { reportPdf: make } = await import("./report-pdf.js");
  return make(input);
}

/** A finding aid as a PDF: finding-aid-pdf.ts's `findingAidPdf` (T-152a), loaded on first use like the deeds. */
export async function findingAidPdf(input: FindingAidPdfInput): Promise<FindingAidPdf> {
  const { findingAidPdf: make } = await import("./finding-aid-pdf.js");
  return make(input);
}
