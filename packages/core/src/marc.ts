/**
 * MARC 21 (T-135a, T-135b; D-291, D-325), its own entry point
 * (`@oculus/core/marc`): loaded with `import()` only by the requests that
 * use it, so one-request mode doesn't load it at start-up (S-188b's budget).
 */
export {
  LANGUAGE_CODES,
  MARC_FORMATS,
  MARCXML_NAMESPACE,
  MAX_MARC_RECORD_BYTES,
  languageCode,
  marcFromFindingAid,
  marcText,
  writeMarc,
  writeMarc21,
  writeMarcXml,
} from "./marc-export.js";
export type {
  MarcAudience,
  MarcControlField,
  MarcDataField,
  MarcExport,
  MarcExportOptions,
  MarcFormat,
  MarcRecord,
  MarcSubfield,
} from "./marc-export.js";
export {
  MAX_MARC_FIELDS,
  MAX_MARC_FILE_BYTES,
  MAX_MARC_RECORDS,
  findingAidFromMarc,
  marcToEad,
  readMarcRecord,
  readMarcRecords,
} from "./marc-read.js";
export type { MarcRead } from "./marc-read.js";
// Copy cataloguing and MARC import of books (T-149, D-472).
export { bookFromMarc, planBookImport } from "./library-books.js";
export type { BookFromMarc, BookImportRow } from "./library-books.js";
// The Library of Congress as a book look-up (S-484, D-714).
export {
  LOC_BOOK_HOST,
  locBookResults,
  locBookUrl,
  locBookWithIsbn,
  locBooks,
} from "./library-congress.js";
export type { WholeBookResult } from "./library-congress.js";
