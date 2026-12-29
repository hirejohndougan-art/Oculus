/**
 * PastPerfect 5 import (S-554, D-720): what a museum's PastPerfect tables
 * hold, read into the things Oculus keeps, before anything is saved.
 *
 * Pure: the tables come in as text cells (the API reads the exported CSV,
 * tab-delimited or Excel files and the data folder's .dbf tables) and a list
 * of things to make comes out. The API makes them through the service's
 * ordinary saves.
 *
 * **Which table is which** is told from its name (`OBJECTS.DBF`) or its
 * headings, never guessed past that: an unknown table is said to be unknown,
 * and the person can say what it is.
 *
 * **Nothing is lost.** Every column is either mapped, or its value is kept
 * word for word in the thing's staff notes under its PastPerfect heading.
 * A value that doesn't fit the field it belongs in (a date Oculus can't
 * read) goes to the notes too. The exceptions are said in the report:
 * PastPerfect's own empty values (a zero, a "no", a blank date), columns
 * that hold card, bank or social security numbers (never read), and money
 * without an amount to file it under (it isn't put where everyone who sees
 * the record could read it).
 *
 * Headings are matched on their letters and digits only, in any case, with
 * the short names of the data files and the words the exports use.
 */
import { edtfFromText } from "./edtf-text.js";
import { issue, type Validated } from "./issues.js";
import { matchesIdentifierPattern, parseIdentifierPattern } from "./identifier-pattern.js";
import type { IdentifierType } from "./identifiers.js";
import {
  SHEET_ROW_TARGETS,
  planSpreadsheetImport,
  type SheetTable,
  type SpreadsheetImportOptions,
  type SpreadsheetRowPlan,
} from "./spreadsheet-import.js";
import type { FieldDefinition, FieldTemplate } from "./templates.js";

/** What one import may hold. */
export const PASTPERFECT_LIMITS = Object.freeze({
  maxChars: 20_000_000,
  maxRows: 20_000,
  maxColumns: 400,
  maxCellChars: 60_000,
});

/** The kinds of table that are read, in the order they are shown. */
export const PASTPERFECT_KINDS = [
  "objects",
  "photos",
  "archives",
  "library",
  "contacts",
  "accessions",
  "custody",
  "dues",
  "donations",
  "pledges",
  "locations",
  "exhibits",
  "exhibit_items",
  "loans",
  "loan_items",
] as const;
export type PastPerfectKind = (typeof PASTPERFECT_KINDS)[number];

/** The four catalogs, whose rows become records. */
export const PASTPERFECT_CATALOGS = ["objects", "photos", "archives", "library"] as const;
export type PastPerfectCatalog = (typeof PASTPERFECT_CATALOGS)[number];

/** The ID number type an imported record's PastPerfect number is kept under. */
export const PASTPERFECT_NUMBER_TYPE = "pastperfect";

/** What a field that must be filled says when PastPerfect has nothing for it. */
export const NOT_RECORDED = "Not recorded in PastPerfect";

/** One table as read from its file. */
export interface PastPerfectTable {
  /** The file's name. */
  readonly name: string;
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
  /** Each row's number in the file (a .dbf's record number). */
  readonly rowNumbers: readonly number[];
}

const upper = (text: string): string => text.toUpperCase().replace(/[^A-Z0-9]/g, "");

const NAMES: readonly (readonly [RegExp, PastPerfectKind])[] = [
  [/^(EXHIBITITEMS?|EXHIBITOBJECTS?|EXHOBJ|EXHITEMS?)$/, "exhibit_items"],
  [/^(EXHIBITS?|EXHIBITIONS?)$/, "exhibits"],
  [/^(LOANITEMS?|LOANOBJECTS?|LOANITM|OUTLOANITEMS?)$/, "loan_items"],
  [/^(OUTGOINGLOANS?|LOANSOUT|OUTLOANS?|LOANS?)$/, "loans"],
  [/^(OBJECTS?|OBJECTCATALOG|OBJECTSCATALOG)$/, "objects"],
  [/^(PHOTOS?|PHOTOCATALOG|PHOTOSCATALOG)$/, "photos"],
  [/^(ARCHIVES?|ARCHIVECATALOG|ARCHIVESCATALOG)$/, "archives"],
  [/^(LIBRARY|LIBRARYCATALOG)$/, "library"],
  [/^(ACCESSIONS?|ACCESSIO|ACCESS|ACCESSN)$/, "accessions"],
  [/^(TEMPORARYCUSTODY|TEMPCUSTODY|TEMPCUST|CUSTODY|TEMPCUS)$/, "custody"],
  [/^(CONTACTS?|CONTACTLIST)$/, "contacts"],
  [/^(DUES|MEMBERSHIPS?|MEMBERDUES|DUESPAID)$/, "dues"],
  [
    /^(DONATIONS?|DONATION|GIFTS?|CONTRIBUTIONS?|INKIND|INKINDGIFTS?|INKINDDONATIONS?)$/,
    "donations",
  ],
  [/^(PLEDGES?)$/, "pledges"],
  [/^(LOCATIONHISTORY|LOCHIST|LOCATIONS?|LOCHISTORY)$/, "locations"],
];

/** Headings only one kind of table has together. */
const SIGNATURES: readonly (readonly [PastPerfectKind, readonly (readonly string[])[]])[] = [
  [
    "locations",
    [["OBJECTID"], ["LOCATION", "NEWLOC", "MOVEDTO"], ["LOCDATE", "MOVEDATE", "DATEMOVED"]],
  ],
  ["loan_items", [["LOANNO", "LOANID"], ["OBJECTID"], ["LOANITEMNO", "ITEMNO", "LOANCOND"]]],
  [
    "loans",
    [
      ["LOANNO", "LOANID"],
      ["BORROWER", "LOANTO", "LOANEDTO"],
    ],
  ],
  [
    "exhibits",
    [
      ["EXHIBITID", "EXHIBITNO"],
      ["EXHIBIT", "EXHTITLE", "TITLE"],
      ["EXHSTART", "STARTDATE", "OPENS"],
    ],
  ],
  ["library", [["OBJECTID"], ["CALLNO", "ISBN", "PUBLISHER", "PUBDATE"]]],
  ["archives", [["OBJECTID"], ["SCOPE", "ARRANGE", "ARRANGEMENT", "FINDINGAID"]]],
  ["photos", [["OBJECTID"], ["PHOTOGRAPHER", "PRINTSIZE", "NEGNO", "SPROCESS", "FRAMESIZE"]]],
  ["objects", [["OBJECTID"], ["OBJNAME", "OBJECTNAME"]]],
  ["custody", [["RECEIPTNO", "CUSTODYNO", "TCNO", "TEMPNO"]]],
  ["pledges", [["PLEDGED", "PLEDGEAMT", "PLEDGEDATE"]]],
  ["dues", [["DUESDATE", "DUESPAID", "DUESAMT"]]],
  [
    "donations",
    [
      ["DONATEDATE", "DONATIONDATE", "GIFTDATE"],
      ["AMOUNT", "DONATION", "GIFTAMT", "VALUE"],
    ],
  ],
  [
    "contacts",
    [
      ["LASTNAME", "LAST", "CONTACTID"],
      ["CITY", "ADDRESS", "ADDRESS1", "EMAIL"],
    ],
  ],
  [
    "accessions",
    [
      ["ACCESSNO", "ACCESSIONNO", "ACCESSIONNUMBER"],
      ["RECDATE", "RECFROM", "RECEIVEDFROM", "DONOR", "ACCDATE"],
    ],
  ],
];

/** Which PastPerfect table this is, by its name, else its headings; undefined when neither says. */
export function guessPastPerfectKind(
  fileName: string,
  header: readonly string[],
): PastPerfectKind | undefined {
  const name = upper((fileName.split(/[\\/]/).pop() ?? "").replace(/\.[^.]*$/, ""));
  const named = NAMES.find(([pattern]) => pattern.test(name))?.[1];
  if (named !== undefined) return named;
  const has = new Set(header.map(upper));
  return SIGNATURES.find(([, groups]) => groups.every((g) => g.some((h) => has.has(h))))?.[0];
}

export const isPastPerfectKind = (value: unknown): value is PastPerfectKind =>
  typeof value === "string" && (PASTPERFECT_KINDS as readonly string[]).includes(value);

/** Columns never read, whatever they hold: card, bank and social security numbers, passwords. */
const NEVER =
  /^(SSN|SSNO|SOCSEC\w*|SOCIALSECURITY\w*|TAXID|(CREDIT)?CARD(NO|NUM|NUMBER|EXP|CODE)?|CC(NO|NUM|NUMBER|EXP|CVV|CODE)|CREDITCARD\w*|CVV\d?|BANKACCT\w*|BANKACCOUNT\w*|ACCTNO|ACCOUNTNO|ACCOUNTNUMBER|ROUTING\w*|PASSWORD|PASSWD|PWD)$/;
/** Columns about money: never put in notes everyone who sees the record reads. */
const MONEY =
  /^(CURVAL\w*|VALUE|VALUEMIN|VALUEMAX|VALUATION\w*|INSVALUE|INSPREMIUM|INSURANCE\w*|INSREP|INSPHONE|INSCOMP|INSDATE|POLICYNO|APPRAIS\w*|APPNOTES|VALNOTES|VALUENOTES|PRICE|COST|PURCHASEPRICE|PURCHPRICE|ACQVALUE|DISPVALUE)$/;
const GIVING =
  /^(TOTAL(GIVEN|GIFTS?|DONATED|DONATIONS?|PLEDGED|DUES)|LAST(GIFT|DONATION)(AMT|AMOUNT)|LASTAMT|YTD\w*|DUESAMT|BALANCE(DUE)?|PLEDGEBAL\w*)$/;
const isMoney = (heading: string): boolean =>
  MONEY.test(upper(heading)) || GIVING.test(upper(heading));

/** PastPerfect's way of saying nothing: a zero, a "no", a blank date. */
const NOTHING = /^(?:0+(?:\.0+)?|\.F\.|F|FALSE|\/\s*\/|\s*\/\s*\/\s*|-\s*-)$/i;
/** The same, where a letter F says something: a middle initial, shelf F (S-1820). */
const saysNothing = (text: string): boolean => NOTHING.test(text) && !/^F$/i.test(text);

/** One row's cells, noting which were used so the rest can be kept. */
class Row {
  readonly number: number;
  private readonly cells: Map<string, { readonly heading: string; readonly text: string }>;
  private readonly used = new Set<string>();
  /** Columns the person sent somewhere themselves: read nowhere else. */
  private readonly sent = new Set<string>();
  /** Cells kept for the notes though they are a letter F. */
  private readonly letters = new Set<string>();

  constructor(table: PastPerfectTable, index: number) {
    this.number = table.rowNumbers[index] ?? index + 2;
    this.cells = new Map();
    table.header.forEach((heading, i) => {
      const text = (table.rows[index]?.[i] ?? "").trim();
      if (text === "") return;
      // Two headings alike but for their marks ("Notes" and "Notes.") are two columns.
      const key = upper(heading);
      this.cells.set(this.cells.has(key) ? `${key} ${String(i)}` : key, { heading, text });
    });
  }

  /** The first of these columns that says something, used. */
  take(...keys: readonly string[]): string {
    return this.first(keys, (text) => NOTHING.test(text));
  }

  /** As `take`, for a name or a place, where a letter F says something. */
  takeWords(...keys: readonly string[]): string {
    return this.first(keys, saysNothing);
  }

  private first(keys: readonly string[], empty: (text: string) => boolean): string {
    for (const key of keys) {
      const cell = this.cell(key);
      if (cell === undefined || empty(cell.text)) continue;
      this.used.add(key);
      return cell.text;
    }
    return "";
  }

  /** A column's cell, unless the person sent the column somewhere themselves. */
  private cell(key: string): { readonly text: string } | undefined {
    return this.sent.has(key) ? undefined : this.cells.get(key);
  }

  /**
   * The cells of a column the person sent to a field, or to the notes
   * (`toNotes`): nothing else reads it. A number never read stays unread.
   */
  send(column: string, toNotes: boolean): string {
    const key = upper(column);
    const cell = this.cells.get(key);
    if (cell === undefined || NOTHING.test(cell.text) || NEVER.test(key)) return "";
    this.sent.add(key);
    if (toNotes) this.used.delete(key);
    else this.used.add(key);
    return cell.text;
  }

  /** Every one of these columns that says something, used. */
  takeAll(...keys: readonly string[]): readonly string[] {
    return keys.map((k) => this.take(k)).filter((t) => t !== "");
  }

  /** A day from these columns; one that can't be read is left for the notes. */
  day(...keys: readonly string[]): string | undefined {
    for (const key of keys) {
      const cell = this.cell(key);
      const day = cell === undefined ? undefined : pastPerfectDay(cell.text);
      if (day === undefined) continue;
      this.used.add(key);
      return day;
    }
    return undefined;
  }

  /** An amount above zero from these columns, `"1250.00"`. */
  amount(...keys: readonly string[]): string | undefined {
    for (const key of keys) {
      const amount = pastPerfectAmount(this.cell(key)?.text ?? "");
      if (amount === undefined) continue;
      this.used.add(key);
      return amount;
    }
    return undefined;
  }

  /** Says a used cell's words must be kept in the notes as well. */
  keep(key: string): void {
    if (!this.sent.has(key)) this.used.delete(key);
  }

  /** As `keep`, for a place, where a letter F says something. */
  keepWords(key: string): void {
    this.keep(key);
    this.letters.add(key);
  }

  /** The cells not used, but for the kinds left out, as `[heading, text]`. */
  rest(): readonly (readonly [string, string])[] {
    return [...this.cells]
      .filter(
        ([key, { heading, text }]) =>
          !this.used.has(key) &&
          !(this.letters.has(key) ? saysNothing(text) : NOTHING.test(text)) &&
          !NEVER.test(upper(heading)) &&
          !isMoney(heading),
      )
      .map(([, { heading, text }]) => [heading, text] as const);
  }

  /** The unused cells about money, as `[heading, text]`. */
  money(): readonly (readonly [string, string])[] {
    return [...this.cells]
      .filter(
        ([key, { heading, text }]) =>
          !this.used.has(key) && !NOTHING.test(text) && isMoney(heading),
      )
      .map(([, { heading, text }]) => [heading, text] as const);
  }

  /** The same cells, used. */
  takeMoney(): readonly (readonly [string, string])[] {
    const about = this.money();
    for (const [key, { heading }] of this.cells) if (isMoney(heading)) this.used.add(key);
    return about;
  }

  get empty(): boolean {
    return [...this.cells.values()].every(({ text }) => NOTHING.test(text));
  }
}

/** `HEADING: words` lines, as the notes keep them. */
export const keptLines = (rest: readonly (readonly [string, string])[]): string =>
  rest.map(([heading, text]) => `${heading}: ${text}`).join("\n");

/** The time of day that may follow a day. */
const TIME = String.raw`[T ]\s*\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:[AaPp]\.?[Mm]\.?)?\s*(?:Z|[+-]\d{2}:?\d{2})?`;
const ISO_DAY = new RegExp(`^(\\d{4})-(\\d{2})-(\\d{2})(?:${TIME})?$`);
const US_DAY = new RegExp(`^(\\d{1,2})[/-](\\d{1,2})[/-](\\d{4})(?:${TIME})?$`);

/**
 * A day as PastPerfect writes one: `1998-05-12`, or month first with a
 * four-digit year, a time after it left out. A two-digit year isn't guessed,
 * and a day with other words after it isn't read (undefined: its words are
 * kept in the notes, S-1820).
 */
export function pastPerfectDay(text: string): string | undefined {
  const t = text.trim();
  const iso = ISO_DAY.exec(t);
  const us = US_DAY.exec(t);
  const [y, m, d] =
    iso !== null
      ? [Number(iso[1]), Number(iso[2]), Number(iso[3])]
      : us !== null
        ? [Number(us[3]), Number(us[1]), Number(us[2])]
        : [0, 0, 0];
  if (y < 1000 || m < 1 || m > 12 || d < 1) return undefined;
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return undefined;
  return at.toISOString().slice(0, 10);
}

/** An amount of money above zero as decimal text with cents, or undefined. */
export function pastPerfectAmount(text: string): string | undefined {
  const plain = text.replace(/[$,\s]/g, "");
  if (!/^\d{1,9}(?:\.\d{1,4})?$/.test(plain)) return undefined;
  const cents = Math.round(Number(plain) * 100);
  return cents > 0 ? (cents / 100).toFixed(2) : undefined;
}

// ---------------------------------------------------------------------------
// What the tables hold

/** Where a row's facts go besides its record. */
export interface PastPerfectCondition {
  readonly condition: "good" | "fair" | "needs_conservation";
  readonly checkedOn?: string;
  readonly checkedBy: string;
  readonly note: string;
}

export interface PastPerfectValuation {
  readonly amount: string;
  readonly valuedOn?: string;
  readonly valuer: string;
  readonly note?: string;
}

/** One row of a catalog. */
export interface PastPerfectItem {
  /** `objects:12`: its table's kind and its row, the same whenever the file is read. */
  readonly key: string;
  readonly catalog: PastPerfectCatalog;
  readonly row: number;
  readonly number: string;
  /** PastPerfect's own number for the row, when the table has one; else its object ID. */
  readonly pastPerfectId: string;
  readonly title: string;
  /** What fills fields, by role (`CATALOG_ROLES`). */
  readonly roles: Readonly<Record<string, string>>;
  /** Cells the person mapped to a field themselves, by field key. */
  readonly chosen: Readonly<Record<string, string>>;
  readonly rest: readonly (readonly [string, string])[];
  /** Money with no amount to file it under. */
  readonly moneyLeft: readonly (readonly [string, string])[];
  readonly accessionNumber: string;
  /** The home location, outermost place first. */
  readonly home: readonly string[];
  readonly exhibits: readonly string[];
  readonly condition?: PastPerfectCondition;
  readonly valuation?: PastPerfectValuation;
}

export interface PastPerfectContact {
  readonly key: string;
  readonly row: number;
  readonly pastPerfectId: string;
  readonly name: string;
  /** True when the row names a body and no person. */
  readonly organization: boolean;
  readonly email: string;
  readonly phone: string;
  readonly address: string;
  readonly note: string;
  readonly moneyLeft: readonly (readonly [string, string])[];
  readonly membership?: PastPerfectMembership;
}

export interface PastPerfectMembership {
  readonly key: string;
  readonly row: number;
  readonly level: string;
  readonly joinedOn?: string;
  readonly renewedOn?: string;
  readonly expiresOn?: string;
  readonly note?: string;
}

/** A person named in a table: their contact's PastPerfect number, their name, or both. */
export interface PastPerfectParty {
  readonly contactId: string;
  readonly name: string;
}

export interface PastPerfectGift {
  readonly key: string;
  readonly row: number;
  readonly from: PastPerfectParty;
  readonly receivedOn?: string;
  readonly amount?: string;
  readonly method: "cash" | "cheque" | "card" | "bank_transfer" | "online" | "in_kind" | "other";
  readonly chequeNumber?: string;
  readonly fund: string;
  readonly campaign: string;
  readonly acknowledgedOn?: string;
  readonly note: string;
}

export interface PastPerfectPledge {
  readonly key: string;
  readonly row: number;
  readonly from: PastPerfectParty;
  readonly pledgedOn?: string;
  readonly amount?: string;
  readonly schedule: "once" | "monthly" | "quarterly" | "yearly";
  readonly installments: number;
  readonly firstDueOn?: string;
  readonly fund: string;
  readonly campaign: string;
  readonly fulfilled: boolean;
  readonly note: string;
}

export interface PastPerfectAccession {
  readonly key: string;
  readonly row: number;
  readonly number: string;
  readonly from: PastPerfectParty;
  readonly receivedOn?: string;
  readonly method:
    | "gift"
    | "purchase"
    | "bequest"
    | "transfer"
    | "field_collection"
    | "found_in_collection"
    | "other";
  readonly materials: string;
  readonly restrictions: string;
  readonly deedSignedOn?: string;
  readonly note: string;
  readonly moneyLeft: readonly (readonly [string, string])[];
}

export interface PastPerfectCustody {
  readonly key: string;
  readonly row: number;
  readonly number: string;
  readonly enteredOn?: string;
  readonly from: PastPerfectParty;
  readonly reason: "identification" | "offered_as_gift" | "offered_for_sale" | "loan_in" | "other";
  readonly description: string;
  readonly returnBy?: string;
  readonly returnedOn?: string;
  readonly note: string;
  readonly moneyLeft: readonly (readonly [string, string])[];
}

export interface PastPerfectMove {
  readonly key: string;
  readonly row: number;
  readonly number: string;
  readonly place: readonly string[];
  readonly movedOn?: string;
  readonly note: string;
}

export interface PastPerfectExhibit {
  readonly key: string;
  readonly row: number;
  readonly number: string;
  readonly title: string;
  readonly venue: string;
  readonly opensOn?: string;
  readonly closesOn?: string;
  readonly note: string;
}

export interface PastPerfectLoan {
  readonly key: string;
  readonly row: number;
  readonly number: string;
  readonly to: PastPerfectParty;
  readonly beginOn?: string;
  readonly endOn?: string;
  readonly purpose: string;
  readonly note: string;
}

/** Which objects an exhibit or a loan names. */
export interface PastPerfectLink {
  readonly row: number;
  readonly number: string;
  readonly of: string;
}

/** What a column became, for the report. */
export interface PastPerfectColumn {
  readonly kind: PastPerfectKind;
  readonly column: string;
  /** How many rows say something in it. */
  readonly rows: number;
  readonly goes: "used" | "notes" | "left" | "never";
}

export interface PastPerfectRead {
  readonly items: readonly PastPerfectItem[];
  readonly contacts: readonly PastPerfectContact[];
  readonly memberships: readonly (PastPerfectMembership & { readonly from: PastPerfectParty })[];
  readonly gifts: readonly PastPerfectGift[];
  readonly pledges: readonly PastPerfectPledge[];
  readonly accessions: readonly PastPerfectAccession[];
  readonly custody: readonly PastPerfectCustody[];
  readonly moves: readonly PastPerfectMove[];
  readonly exhibits: readonly PastPerfectExhibit[];
  readonly exhibitItems: readonly PastPerfectLink[];
  readonly loans: readonly PastPerfectLoan[];
  readonly loanItems: readonly PastPerfectLink[];
  readonly columns: readonly PastPerfectColumn[];
}

/** A role's PastPerfect columns, and the template fields that hold it, the first there is. */
interface Role {
  readonly role: string;
  readonly columns: readonly string[];
  readonly fields: readonly string[];
  /** Several names in one cell, a line or a semicolon between them. */
  readonly many?: true;
}

export const CATALOG_ROLES: readonly Role[] = Object.freeze([
  {
    role: "object_name",
    columns: ["OBJNAME", "OBJECTNAME"],
    fields: ["object_name", "object_names", "resource_type"],
  },
  { role: "category", columns: ["CAT", "CATEGORY"], fields: ["object_category"] },
  { role: "class", columns: ["CLASSES", "CLASS", "CLASSIFICATION"], fields: ["object_class"] },
  { role: "sub_class", columns: ["SUBCLASS", "SUBCLASSES"], fields: ["object_sub_class"] },
  {
    role: "description",
    columns: ["DESCRIP", "DESCRIPTION", "SCOPE", "SCOPECONTENT", "SCOPEANDCONTENT", "SUMMARY"],
    fields: [
      "brief_description",
      "scope_and_content",
      "description",
      "summary",
      "physical_description",
    ],
  },
  {
    role: "date",
    columns: ["DATE", "DATEMADE", "OBJDATE", "PUBDATE", "DATEPUBLISHED"],
    fields: ["production_date", "date_created", "publication_date", "date", "dates"],
  },
  {
    role: "makers",
    columns: ["ARTIST", "MAKER", "CREATOR", "PHOTOGRAPHER", "AUTHOR", "AUTHORS"],
    fields: ["makers", "creators", "authors", "creator", "maker"],
    many: true,
  },
  {
    role: "materials",
    columns: ["MATERIAL", "MATERIALS", "MEDIUM"],
    fields: ["materials", "material", "medium"],
    many: true,
  },
  { role: "technique", columns: ["TECHNIQUE", "SPROCESS"], fields: ["techniques"], many: true },
  {
    role: "made",
    columns: ["MADE", "PLACEMADE", "ORIGIN", "PLACE", "PUBPLACE", "PUBLISHED"],
    fields: ["production_place", "publication_place", "places", "place"],
  },
  {
    role: "count",
    columns: ["ITEMCOUNT", "QUANTITY", "QTY", "COUNT"],
    fields: ["number_of_objects"],
  },
  { role: "inscription", columns: ["INSCRTEXT", "INSCRIPTION"], fields: ["inscriptions"] },
  {
    role: "provenance",
    columns: ["PROVENANCE"],
    fields: ["object_history", "custodial_history", "provenance"],
  },
  {
    role: "subjects",
    columns: ["SUBJECTS", "SUBJECT", "LCSUBJECTS"],
    fields: ["subjects", "subject"],
    many: true,
  },
  { role: "credit", columns: ["CREDIT", "CREDITLINE"], fields: ["credit_line"] },
  { role: "acquired_how", columns: ["RECAS", "RECEIVEDAS"], fields: ["acquisition_method"] },
  {
    role: "acquired_from",
    columns: ["RECFROM", "RECEIVEDFROM", "SOURCE", "DONOR"],
    fields: ["acquisition_source"],
  },
  { role: "acquired_on", columns: ["RECDATE", "DATERECEIVED"], fields: ["acquisition_date"] },
  {
    role: "extent",
    columns: ["EXTENT", "LINEARFEET", "FRAMESIZE", "PRINTSIZE", "IMAGESIZE"],
    fields: ["extent", "dimensions"],
  },
  { role: "arrangement", columns: ["ARRANGE", "ARRANGEMENT"], fields: ["arrangement"] },
  {
    role: "admin_history",
    columns: ["ADMINHIST", "ADMINHISTORY", "BIOGHIST", "BIOGRAPHY", "HISTORY"],
    fields: ["admin_bio_history"],
  },
  {
    role: "access",
    columns: ["ACCESS", "ACCESSCOND", "ACCESSRESTRICTIONS"],
    fields: ["access_conditions"],
  },
  {
    role: "reproduction",
    columns: ["REPRODUCTION", "REPROCOND"],
    fields: ["reproduction_and_use"],
  },
  {
    role: "language",
    columns: ["LANGUAGE", "LANGUAGES"],
    fields: ["languages", "language"],
    many: true,
  },
  { role: "publisher", columns: ["PUBLISHER"], fields: ["publisher"] },
  { role: "edition", columns: ["EDITION"], fields: ["edition"] },
  { role: "pages", columns: ["PAGES", "PHYSDESC", "PAGINATION"], fields: ["pages"] },
  { role: "series", columns: ["SERIES"], fields: ["series"], many: true },
  { role: "isbn", columns: ["ISBN"], fields: ["isbn"], many: true },
  { role: "call_number", columns: ["CALLNO", "CALLNUMBER"], fields: ["local_call_number"] },
  { role: "copy", columns: ["COPYNO", "COPYNUMBER"], fields: ["copy_number"] },
]);

const SIZES: readonly (readonly [string, readonly string[]])[] = [
  ["Height", ["HEIGHT", "HEIGHTIN", "HEIGHTCM"]],
  ["Width", ["WIDTH", "WIDTHIN", "WIDTHCM"]],
  ["Depth", ["DEPTH", "DEPTHIN", "DEPTHCM"]],
  ["Length", ["LENGTH", "LENGTHIN", "LENGTHCM"]],
  ["Diameter", ["DIAMETER", "DIAMETERIN", "DIAMETERCM"]],
  ["Weight", ["WEIGHT", "WEIGHTLB", "WEIGHTIN"]],
];
const HOME_PARTS = [
  "BUILDING",
  "ROOM",
  "WALL",
  "CABINET",
  "SHELF",
  "DRAWER",
  "CONTAINER",
  "BOXNO",
  "FOLDER",
];
const HOME_FIELDS = ["LOCFIELD1", "LOCFIELD2", "LOCFIELD3", "LOCFIELD4", "LOCFIELD5", "LOCFIELD6"];

/** A home location's places: `Annex: Room 2: Shelf A` or `Annex/Room 2`. */
const placesIn = (text: string): readonly string[] =>
  text
    .split(/\s*[:\\/>\n]\s*/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p !== "");

function conditionOf(words: string): PastPerfectCondition["condition"] | undefined {
  const w = words.toLowerCase();
  if (/poor|bad|damag|unstable|critical|deterior|needs|broken/.test(w)) return "needs_conservation";
  if (/fair|average|worn/.test(w)) return "fair";
  if (/excellent|good|new|mint|stable/.test(w)) return "good";
  return undefined;
}

const line = (text: string): string => text.replace(/\s+/g, " ").trim();
/** The first words of a long text, for a title. */
function titleFrom(text: string): string {
  const one = line(text);
  return one.length <= 120 ? one : `${one.slice(0, 117).replace(/\s+\S*$/, "")}...`;
}

function readItem(
  row: Row,
  catalog: PastPerfectCatalog,
  overrides: Readonly<Record<string, string>>,
): PastPerfectItem {
  const number = line(row.take("OBJECTID", "OBJECTNO", "CATALOGNO", "CATNO"));
  const pastPerfectId = line(row.take("PPID", "RECORDID", "RECID"));
  const chosen: Record<string, string> = {};
  for (const [column, field] of Object.entries(overrides)) {
    const text = row.send(column, field === "");
    if (text !== "" && field !== "") chosen[field] = text;
  }
  const roles: Record<string, string> = {};
  for (const { role, columns } of CATALOG_ROLES) {
    const text = row.take(...columns);
    if (text !== "") roles[role] = text;
  }
  // The older of a pair of names stays a name of its own, never lost.
  const givenTitle = row.take("TITLE");
  const early = row.take("EARLYDATE");
  const late = row.take("LATEDATE");
  if (roles.date === undefined && early !== "") {
    roles.date = late === "" || late === early ? early : `${early}/${late}`;
  }
  // The years behind a date in words are kept beside it.
  if (roles.date !== undefined) {
    row.keep("EARLYDATE");
    row.keep("LATEDATE");
  }
  const sizes = SIZES.map(([name, keys]) => {
    const size = row.take(...keys);
    return size === "" ? "" : `${name} ${size}`;
  }).filter((s) => s !== "");
  if (sizes.length > 0) {
    const unit = line(row.take("DIMUNIT", "UNIT", "UNITS"));
    roles.dimensions = `${sizes.join(", ")}${unit === "" ? "" : ` (${unit})`}`;
  }
  const files = row.takeAll(
    "IMAGEFILE",
    "IMAGE",
    "IMAGEFILE2",
    "IMAGEFILE3",
    "MULTIMEDIA",
    "FILENAME",
  );
  if (files.length > 0) roles.files = files.join("|");
  const homeText = row.take("HOMELOC", "HOMELOCATION", "LOCATION");
  const parts = HOME_FIELDS.map((k) => row.takeWords(k)).filter((t) => t !== "");
  const named = HOME_PARTS.map((k): string => {
    const text = line(row.takeWords(k));
    const word =
      k === "BOXNO" || k === "CONTAINER" ? "Box" : k.charAt(0) + k.slice(1).toLowerCase();
    return text === "" || /\s|[A-Za-z]{3}/.test(text) ? text : `${word} ${text}`;
  }).filter((t) => t !== "");
  const home = homeText !== "" ? placesIn(homeText) : parts.length > 0 ? parts.map(line) : named;
  if (homeText !== "")
    [...HOME_FIELDS, ...HOME_PARTS].forEach((k) => {
      row.keepWords(k);
    });
  if (home.length > 0) roles.home = homeText === "" ? home.join(": ") : line(homeText);

  const words = row.take("CONDITION");
  let condition: PastPerfectCondition | undefined;
  const state = conditionOf(words);
  if (state !== undefined) {
    const details = [
      `PastPerfect condition: ${words}`,
      ...row.takeAll("CONDNOTES", "CONDITIONNOTES"),
    ];
    const checkedOn = row.day("CONDDATE", "CONDITIONDATE");
    condition = {
      condition: state,
      ...(checkedOn === undefined ? {} : { checkedOn }),
      checkedBy: line(row.take("CONDEXAM", "EXAMINER", "CONDBY")),
      note: details.join("\n"),
    };
  } else if (words !== "") row.keep("CONDITION");

  const amount = row.amount(
    "CURVALMAX",
    "CURVAL",
    "VALUE",
    "CURRENTVALUE",
    "INSVALUE",
    "CURVALMIN",
  );
  let valuation: PastPerfectValuation | undefined;
  if (amount !== undefined) {
    const valuedOn = row.day("VALUEDATE", "VALUATIONDATE", "APPRAISALDATE", "APPDATE");
    const valuer = line(row.take("APPRAISER", "APPRAISOR", "APPRAISEDBY"));
    const about = row.takeMoney();
    valuation = {
      amount,
      ...(valuedOn === undefined ? {} : { valuedOn }),
      valuer,
      ...(about.length === 0 ? {} : { note: keptLines(about) }),
    };
  }
  const accessionNumber = line(row.take("ACCESSNO", "ACCESSIONNO", "ACCESSIONNUMBER"));
  const exhibits = row.takeAll("EXHIBITID", "EXHIBITNO").map(line);
  const title = titleFrom(
    givenTitle !== ""
      ? givenTitle
      : (roles.object_name ?? roles.description ?? (number === "" ? "" : `Untitled (${number})`)),
  );
  // A title too long for one is kept whole.
  if (givenTitle !== "" && title !== line(givenTitle)) row.keep("TITLE");
  const moneyLeft = row.money();
  return {
    key: `${catalog}:${String(row.number)}`,
    catalog,
    row: row.number,
    number,
    pastPerfectId: pastPerfectId === "" ? number : pastPerfectId,
    title,
    roles,
    chosen,
    rest: row.rest(),
    moneyLeft,
    accessionNumber,
    home,
    exhibits,
    ...(condition === undefined ? {} : { condition }),
    ...(valuation === undefined ? {} : { valuation }),
  };
}

/** Whether a name reads as a body's rather than a person's. */
export const looksLikeBody = (name: string): boolean =>
  /\b(inc|llc|society|museum|library|church|school|company|co|corp|club|association|foundation|county|city|university|college|bank|committee|department|district|archives?|center|trust)\b/i.test(
    name,
  );

const CONTACT_ID = ["CONTACTID", "CONTACTNO", "CONTACTNUM", "PERSONID", "PPCONTACT"] as const;

/** Who a row names: by contact number, by name, or neither. */
function partyOf(row: Row, ...names: readonly string[]): PastPerfectParty {
  const contactId = line(row.take(...CONTACT_ID, "DONORID", "MEMBERID"));
  const whole = line(row.take(...names, "CONTACT", "NAME", "FULLNAME"));
  if (whole !== "") return { contactId, name: whole };
  return { contactId, name: personName(row) };
}

function personName(row: Row): string {
  const name = line(
    [
      row.takeWords("FIRSTNAME", "FIRST", "FNAME"),
      row.takeWords("MIDDLENAME", "MIDDLE", "MI"),
      row.takeWords("LASTNAME", "LAST", "LNAME"),
      row.take("SUFFIX"),
    ].join(" "),
  );
  return name === ""
    ? line(row.take("ORGANIZATION", "COMPANY", "ORG", "BUSINESS", "BUSNAME"))
    : name;
}

function membershipOf(row: Row, key: string): PastPerfectMembership | undefined {
  const level = line(
    row.take(
      "MEMTYPE",
      "MEMBERTYPE",
      "MEMLEVEL",
      "MEMBERSHIPTYPE",
      "MEMBERCAT",
      "MEMCAT",
      "MEMBERLEVEL",
      "MEMBERSHIPLEVEL",
    ),
  );
  if (level === "") return undefined;
  const joinedOn = row.day("JOINDATE", "JOINED", "DATEJOINED", "MEMSINCE", "MEMBERSINCE");
  const renewedOn = row.day("RENEWDATE", "RENEWED", "LASTRENEWED", "DUESDATE", "DATEPAID", "DATE");
  const expiresOn = row.day(
    "EXPDATE",
    "EXPIRES",
    "EXPIRATION",
    "MEMEXPIRE",
    "EXPIREDATE",
    "RENEWALDATE",
  );
  return {
    key,
    row: row.number,
    level,
    ...(joinedOn === undefined ? {} : { joinedOn }),
    ...(renewedOn === undefined ? {} : { renewedOn }),
    ...(expiresOn === undefined ? {} : { expiresOn }),
  };
}

function readContact(row: Row): PastPerfectContact {
  const key = `contacts:${String(row.number)}`;
  const pastPerfectId = line(row.take(...CONTACT_ID));
  const person = line(
    [row.takeWords("FIRSTNAME", "FIRST", "FNAME"), row.takeWords("LASTNAME", "LAST", "LNAME")].join(
      " ",
    ),
  );
  const name = personName(row) || line(row.take("NAME", "FULLNAME", "CONTACT"));
  const email = line(row.take("EMAIL", "EMAIL1", "EMAILADDRESS"));
  const phones = row
    .takeAll(
      "PHONE",
      "PHONE1",
      "HOMEPHONE",
      "PHONEHOME",
      "CELL",
      "CELLPHONE",
      "MOBILE",
      "WORKPHONE",
      "PHONEWORK",
      "PHONE2",
    )
    .map(line);
  const cityLine = [
    line(row.take("CITY")),
    line(
      [row.take("STATE", "PROVINCE"), row.take("ZIP", "ZIPCODE", "POSTALCODE", "POSTCODE")].join(
        " ",
      ),
    ),
  ]
    .filter((t) => t !== "")
    .join(", ");
  const address = [
    ...row
      .takeAll("ADDRESS", "ADDRESS1", "ADDR1", "STREET", "ADDRESS2", "ADDR2", "ADDRESS3")
      .map(line),
    cityLine,
    line(row.take("COUNTRY")),
  ]
    .filter((t) => t !== "")
    .join("\n");
  const membership = membershipOf(row, `member:${key}`);
  return {
    key,
    row: row.number,
    pastPerfectId,
    name,
    organization: person === "" && looksLikeBody(name),
    email,
    phone: phones.join(", "),
    address,
    note: keptLines(row.rest()),
    moneyLeft: row.money(),
    ...(membership === undefined ? {} : { membership }),
  };
}

/** Words that say how a gift was paid and nothing more. */
const PLAIN_PAYMENT =
  /^(?:cash|che(?:ck|que)|ck|(?:credit |debit )?card|visa|master ?card|amex|american express|discover|(?:wire|bank)(?: transfer)?|transfer|ach|eft|online|web|paypal|in.?kind(?: gift)?)$/i;
/** A run of digits long enough to be a card's or an account's number. */
const LONG_NUMBER = /(?:\d[ -]?){12}/;

function methodOf(words: string, inKind: boolean): PastPerfectGift["method"] {
  const w = words.toLowerCase();
  if (inKind || /in.?kind/.test(w)) return "in_kind";
  if (/che(ck|que)|^ck/.test(w)) return "cheque";
  if (w.includes("cash")) return "cash";
  if (/card|visa|master|amex|discover/.test(w)) return "card";
  if (/wire|transfer|ach|eft/.test(w)) return "bank_transfer";
  if (/online|web|paypal/.test(w)) return "online";
  return "other";
}

function readGift(row: Row, kind: "dues" | "donations", inKindTable: boolean): PastPerfectGift {
  const from = partyOf(row, "DONOR", "RECFROM");
  const receivedOn = row.day(
    "DONATEDATE",
    "DONATIONDATE",
    "GIFTDATE",
    "DUESDATE",
    "DATEPAID",
    "RECDATE",
    "DATE",
  );
  const amount = row.amount(
    "AMOUNT",
    "DONATION",
    "GIFTAMT",
    "DUESAMT",
    "DUESPAID",
    "AMTPAID",
    "VALUE",
  );
  const how = row.take("PAYMETHOD", "METHOD", "PAYTYPE", "PAIDBY", "HOWPAID", "TYPE", "GIFTTYPE");
  const cheque = line(row.take("CHECKNO", "CHECKNUM", "CHECKNUMBER", "CHEQUENO"));
  const chequeFits = /^[A-Za-z0-9-]{1,20}$/.test(cheque) && !/\d{12}/.test(cheque);
  const method = cheque !== "" && how === "" ? "cheque" : methodOf(how, inKindTable);
  const acknowledgedOn = row.day("ACKDATE", "THANKDATE", "ACKNOWLEDGED", "DATEACK");
  const fund = line(row.take("FUND", "FUNDNAME")) || (kind === "dues" ? "Membership dues" : "");
  const campaign = line(row.take("CAMPAIGN", "APPEAL"));
  const rest = [
    ...(how !== "" && !PLAIN_PAYMENT.test(line(how)) && !LONG_NUMBER.test(how)
      ? [["Paid by", how] as const]
      : []),
    ...(cheque !== "" && !(chequeFits && method === "cheque") && !/\d{12}/.test(cheque)
      ? [["Check number", cheque] as const]
      : []),
    ...row.rest(),
  ];
  return {
    key: `${inKindTable ? "in_kind" : kind}:${String(row.number)}`,
    row: row.number,
    from,
    ...(receivedOn === undefined ? {} : { receivedOn }),
    ...(amount === undefined ? {} : { amount }),
    method,
    ...(chequeFits && method === "cheque" ? { chequeNumber: cheque } : {}),
    fund,
    campaign,
    ...(acknowledgedOn === undefined ? {} : { acknowledgedOn }),
    note: keptLines(rest),
  };
}

/** Words that say how often a pledge is paid and nothing more. */
const PLAIN_PERIOD =
  /^(?:once|one.?time|single|month(?:ly)?|quarter(?:ly)?|year(?:ly)?|annual(?:ly)?)$/i;

function readPledge(row: Row): PastPerfectPledge {
  const from = partyOf(row, "DONOR");
  const pledgedOn = row.day("PLEDGEDATE", "PLEDGED", "DATE");
  const amount = row.amount("PLEDGEAMT", "AMOUNT", "TOTAL", "PLEDGE");
  const period = line(row.take("PERIOD", "SCHEDULE", "FREQUENCY"));
  const often = period.toLowerCase();
  const payments = line(row.take("PAYMENTS", "INSTALLMENTS", "NUMPAYMENTS"));
  const n = Number(payments);
  // Twice a year, or every other month, is none of the schedules there are.
  const schedule = /semi|half|twice|\bbi-?(?:month|annual|year|week)|every (?:\d|two|other)/.test(
    often,
  )
    ? ("once" as const)
    : often.includes("month")
      ? ("monthly" as const)
      : often.includes("quarter")
        ? ("quarterly" as const)
        : /year|annual/.test(often)
          ? ("yearly" as const)
          : ("once" as const);
  const installments = schedule !== "once" && Number.isInteger(n) && n >= 1 && n <= 120 ? n : 1;
  const firstDueOn = row.day("FIRSTDUE", "DUEDATE", "STARTDATE") ?? pledgedOn;
  const paid = row.take("PAID", "PAIDINFULL", "FULFILLED", "STATUS");
  const fulfilled = /^(t|\.t\.|y|yes|true|paid|paid in full|fulfilled|complete[d]?)$/i.test(paid);
  if (paid !== "" && !fulfilled)
    ["PAID", "PAIDINFULL", "FULFILLED", "STATUS"].forEach((k) => {
      row.keep(k);
    });
  // What the schedule saved doesn't say of when it was to be paid (S-1820).
  const said: (readonly [string, string])[] = [];
  const same = installments > 1 || schedule === "once";
  if (period !== "" && !(same && PLAIN_PERIOD.test(period))) said.push(["Schedule", period]);
  if (payments !== "" && installments !== n) said.push(["Payments", payments]);
  return {
    key: `pledges:${String(row.number)}`,
    row: row.number,
    from,
    ...(pledgedOn === undefined ? {} : { pledgedOn }),
    ...(amount === undefined ? {} : { amount }),
    schedule: installments === 1 ? "once" : schedule,
    installments,
    ...(firstDueOn === undefined ? {} : { firstDueOn }),
    fund: line(row.take("FUND", "FUNDNAME")),
    campaign: line(row.take("CAMPAIGN", "APPEAL")),
    fulfilled,
    note: keptLines([...said, ...row.rest()]),
  };
}

/** Words that say how something came in and nothing more. */
const PLAIN_RECEIPT =
  /^(?:gift|donat(?:ion|ed)|purchased?|bequest|transfer(?:red)?|found in (?:the )?collection|field collection)$/i;

function acquiredAs(words: string): PastPerfectAccession["method"] {
  const w = words.toLowerCase();
  if (/purchas|bought/.test(w)) return "purchase";
  if (/bequest|bequeath|estate/.test(w)) return "bequest";
  if (/transfer|exchange/.test(w)) return "transfer";
  if (w.includes("found")) return "found_in_collection";
  if (/field|excavat/.test(w)) return "field_collection";
  if (/gift|donat/.test(w)) return "gift";
  if (/\bwill\b/.test(w)) return "bequest";
  return "other";
}

function readAccession(row: Row): PastPerfectAccession {
  const number = line(row.take("ACCESSNO", "ACCESSIONNO", "ACCESSIONNUMBER"));
  const from = partyOf(row, "RECFROM", "RECEIVEDFROM", "DONOR", "SOURCE");
  const receivedOn = row.day("RECDATE", "DATERECEIVED", "ACCDATE", "ACCESSDATE", "DATE");
  const how = row.take("RECAS", "RECEIVEDAS", "METHOD", "ACQMETHOD");
  const deedSignedOn = row.day("DEEDSIGNED", "DEEDDATE", "DATESIGNED", "SIGNEDDATE", "DEEDRETURN");
  const materials = row.take("DESCRIP", "DESCRIPTION", "ACCDESCRIP", "ITEMS");
  const restrictions = row.take("RESTRICT", "RESTRICTIONS", "CONDITIONS");
  const method = acquiredAs(how);
  const moneyLeft = row.money();
  return {
    key: `accessions:${String(row.number)}`,
    row: row.number,
    number,
    from,
    ...(receivedOn === undefined ? {} : { receivedOn }),
    method,
    materials,
    restrictions,
    ...(deedSignedOn === undefined ? {} : { deedSignedOn }),
    note: keptLines([
      ...(how !== "" && !PLAIN_RECEIPT.test(line(how)) ? [["Received as", how] as const] : []),
      ...row.rest(),
    ]),
    moneyLeft,
  };
}

function readCustody(row: Row): PastPerfectCustody {
  const number = line(row.take("RECEIPTNO", "CUSTODYNO", "TCNO", "TEMPNO", "RECEIPT"));
  const from = partyOf(row, "RECFROM", "RECEIVEDFROM", "OWNER", "DEPOSITOR");
  const enteredOn = row.day("RECDATE", "DATERECEIVED", "RECEIPTDATE", "DATEIN", "DATE");
  const why = row.take("REASON", "PURPOSE", "TEMPRSN");
  const w = why.toLowerCase();
  const reason = /identif|research|examin/.test(w)
    ? ("identification" as const)
    : /gift|donat/.test(w)
      ? ("offered_as_gift" as const)
      : /purchas|sale/.test(w)
        ? ("offered_for_sale" as const)
        : w.includes("loan")
          ? ("loan_in" as const)
          : ("other" as const);
  const description = row.take("DESCRIP", "DESCRIPTION", "OBJECTS", "ITEMS");
  const returnBy = row.day("RETURNBY", "DUEDATE", "UNTIL", "TEMPUNTIL");
  const returnedOn = row.day("RETDATE", "RETURNED", "DATERETURNED", "DATEOUT");
  const moneyLeft = row.money();
  return {
    key: `custody:${String(row.number)}`,
    row: row.number,
    number,
    ...(enteredOn === undefined ? {} : { enteredOn }),
    from,
    reason,
    description,
    ...(returnBy === undefined ? {} : { returnBy }),
    ...(returnedOn === undefined ? {} : { returnedOn }),
    note: keptLines([...(why === "" ? [] : [["Reason", why] as const]), ...row.rest()]),
    moneyLeft,
  };
}

function days<A extends string, B extends string>(
  a: A,
  first: string | undefined,
  b: B,
  second: string | undefined,
): Readonly<Partial<Record<A | B, string>>> {
  return {
    ...(first === undefined ? {} : { [a]: first }),
    ...(second === undefined ? {} : { [b]: second }),
  } as Readonly<Partial<Record<A | B, string>>>;
}

/** The gifts that aren't money have a table of their own. */
export const isInKindTable = (fileName: string): boolean => /in.?kind/i.test(fileName);

/** Everything the tables hold. `overrides` are the person's own choices, by catalog: column to field key (or "" for the notes). */
export function readPastPerfect(
  tables: readonly { readonly kind: PastPerfectKind; readonly table: PastPerfectTable }[],
  overrides: Readonly<Partial<Record<PastPerfectCatalog, Readonly<Record<string, string>>>>> = {},
): PastPerfectRead {
  const items: PastPerfectItem[] = [];
  const contacts: PastPerfectContact[] = [];
  const memberships: (PastPerfectMembership & { from: PastPerfectParty })[] = [];
  const gifts: PastPerfectGift[] = [];
  const pledges: PastPerfectPledge[] = [];
  const accessions: PastPerfectAccession[] = [];
  const custody: PastPerfectCustody[] = [];
  const moves: PastPerfectMove[] = [];
  const exhibits: PastPerfectExhibit[] = [];
  const exhibitItems: PastPerfectLink[] = [];
  const loans: PastPerfectLoan[] = [];
  const loanItems: PastPerfectLink[] = [];
  const columns: PastPerfectColumn[] = [];
  for (const { kind, table } of tables) {
    const inKind = isInKindTable(table.name);
    const kept = new Set<string>();
    const left = new Set<string>();
    table.rows.forEach((_, index) => {
      const row = new Row(table, index);
      if (row.empty) return;
      const at = String(row.number);
      switch (kind) {
        case "objects":
        case "photos":
        case "archives":
        case "library":
          items.push(readItem(row, kind, overrides[kind] ?? {}));
          break;
        case "contacts":
          contacts.push(readContact(row));
          break;
        case "dues": {
          // A dues payment is a year of membership and the money for it.
          const member = membershipOf(row, `member:dues:${at}`);
          const gift = readGift(row, "dues", false);
          if (member !== undefined) memberships.push({ ...member, from: gift.from });
          gifts.push(gift);
          break;
        }
        case "donations":
          gifts.push(readGift(row, "donations", inKind));
          break;
        case "pledges":
          pledges.push(readPledge(row));
          break;
        case "accessions":
          accessions.push(readAccession(row));
          break;
        case "custody":
          custody.push(readCustody(row));
          break;
        case "locations": {
          const movedOn = row.day("LOCDATE", "MOVEDATE", "DATEMOVED", "DATE");
          moves.push({
            key: `locations:${at}`,
            row: row.number,
            number: line(row.take("OBJECTID", "OBJECTNO")),
            place: placesIn(row.take("LOCATION", "NEWLOC", "MOVEDTO", "HOMELOC")),
            ...(movedOn === undefined ? {} : { movedOn }),
            note: keptLines(row.rest()),
          });
          break;
        }
        case "exhibits": {
          const number = line(row.take("EXHIBITNO", "EXHIBITID", "EXHNO"));
          exhibits.push({
            key: `exhibits:${at}`,
            row: row.number,
            number,
            title: line(row.take("EXHTITLE", "EXHIBIT", "TITLE", "NAME")),
            venue: line(row.take("VENUE", "LOCATION", "GALLERY", "PLACE")),
            ...days(
              "opensOn",
              row.day("EXHSTART", "STARTDATE", "OPENS", "OPENDATE"),
              "closesOn",
              row.day("EXHEND", "ENDDATE", "CLOSES", "CLOSEDATE"),
            ),
            note: keptLines(row.rest()),
          });
          break;
        }
        case "loans": {
          const back = row.day("RETDATE", "RETURNED", "DATERETURNED");
          loans.push({
            key: `loans:${at}`,
            row: row.number,
            number: line(row.take("LOANNO", "LOANID")),
            to: partyOf(row, "BORROWER", "LOANTO", "LOANEDTO"),
            ...days(
              "beginOn",
              row.day("LOANDATE", "STARTDATE", "DATEOUT", "DATE"),
              "endOn",
              row.day("LOANDUE", "DUEDATE", "ENDDATE", "DATEDUE"),
            ),
            purpose: line(row.take("PURPOSE", "REASON")),
            note: keptLines([
              ...(back === undefined ? [] : [["Returned", back] as const]),
              ...row.rest(),
            ]),
          });
          break;
        }
        case "exhibit_items":
          exhibitItems.push({
            row: row.number,
            number: line(row.take("OBJECTID", "OBJECTNO")),
            of: line(row.take("EXHIBITNO", "EXHIBITID", "EXHNO")),
          });
          break;
        case "loan_items":
          loanItems.push({
            row: row.number,
            number: line(row.take("OBJECTID", "OBJECTNO")),
            of: line(row.take("LOANNO", "LOANID")),
          });
          break;
      }
      row.rest().forEach(([heading]) => kept.add(heading));
      row.money().forEach(([heading]) => left.add(heading));
    });
    table.header.forEach((heading, i) => {
      const rows = table.rows.filter((r) => {
        const text = (r[i] ?? "").trim();
        return text !== "" && !NOTHING.test(text);
      }).length;
      if (rows === 0) return;
      // An exhibit's or a loan's list says only which objects it names.
      const listed = kind === "exhibit_items" || kind === "loan_items";
      const goes = NEVER.test(upper(heading))
        ? ("never" as const)
        : left.has(heading) || (listed && kept.has(heading))
          ? ("left" as const)
          : kept.has(heading)
            ? ("notes" as const)
            : ("used" as const);
      columns.push({ kind, column: heading, rows, goes });
    });
  }
  return {
    items,
    contacts,
    memberships,
    gifts,
    pledges,
    accessions,
    custody,
    moves,
    exhibits,
    exhibitItems,
    loans,
    loanItems,
    columns,
  };
}

// ---------------------------------------------------------------------------
// A catalog's rows as records

const NOTES_FIELDS = [
  "comments",
  "staff_notes",
  "notes",
  "digitization_notes",
  "maintenance_notes",
  "internal_notes",
] as const;

/** The template's staff-only long text the notes go in, or undefined. */
export function staffNotesField(template: FieldTemplate): FieldDefinition | undefined {
  const holds = (f: FieldDefinition): boolean =>
    f.kind === "long_text" && f.visibility === "staff" && !f.repeatable;
  return (
    NOTES_FIELDS.map((key) => template.fields.find((f) => f.key === key && holds(f))).find(
      (f) => f !== undefined,
    ) ?? template.fields.find((f) => holds(f) && f.key !== "valuation")
  );
}

const LIST_WORDS: Readonly<Record<string, (words: string) => string>> = {
  acquisition_method: (words) => {
    const method = acquiredAs(words);
    return method === "other" ? words : method;
  },
  resource_type: () => "StillImage",
};

export interface PastPerfectItemOptions extends Omit<SpreadsheetImportOptions, "mapping"> {
  /** What Oculus is told the repository is called, for a template that asks. */
  readonly repository: string;
}

const NUMBER_FIELDS = [
  "object_number",
  "identifier",
  "reference_code",
  "accession_number",
  "catalog_number",
];

/** Which of the organization's kinds of ID number a number is: the first whose format it fits, else one with none. */
export function numberTypeFor(
  value: string,
  types: readonly IdentifierType[],
  allowed?: readonly string[],
): string | undefined {
  const own = types.filter(
    (t) =>
      t.key !== PASTPERFECT_NUMBER_TYPE &&
      (allowed === undefined || allowed.length === 0 || allowed.includes(t.key)),
  );
  const fits = own.find((t) => {
    if (t.pattern === undefined) return false;
    const parsed = parseIdentifierPattern(t.pattern);
    return parsed.ok && matchesIdentifierPattern(parsed.value, value);
  });
  return (fits ?? own.find((t) => t.pattern === undefined))?.key;
}

const HEAD = "PastPerfect";

/**
 * A catalog's rows as T-116 plans a spreadsheet's: each row's values under
 * its template's fields, a value a field can't hold moved to the notes, and
 * a field that must be filled given `NOT_RECORDED` when PastPerfect had
 * nothing. What can't be made still says why, row by row.
 */
export function planPastPerfectItems(
  items: readonly PastPerfectItem[],
  options: PastPerfectItemOptions,
): Validated<{
  readonly rows: readonly SpreadsheetRowPlan[];
  /** Fields filled with `NOT_RECORDED`, and in how many rows. */
  readonly filled: Readonly<Record<string, number>>;
}> {
  const { template, repository, ...planOptions } = options;
  const notes = staffNotesField(template);
  if (notes === undefined) {
    return {
      ok: false,
      issues: [
        issue(
          ["template"],
          "no_staff_notes",
          `"${template.label}" has no staff-only long text field to keep what doesn't fit. Choose another template, or add one to it.`,
        ),
      ],
    };
  }
  const fieldFor = (keys: readonly string[]): FieldDefinition | undefined =>
    keys.map((k) => template.fields.find((f) => f.key === k)).find((f) => f !== undefined);
  const types = options.numberTypes ?? [];
  const numberField = template.fields.find(
    (f) => f.kind === "identifier" && NUMBER_FIELDS.includes(f.key),
  );
  // A public field shows only numbers of a kind marked public (D-022).
  const shownTypes =
    numberField?.visibility === "public" ? types.filter((t) => t.public === true) : types;
  const unfit = items.find(
    (i) =>
      numberField?.required === true &&
      i.number !== "" &&
      numberTypeFor(i.number, shownTypes, numberField.identifierTypes) === undefined,
  );
  if (numberField !== undefined && unfit !== undefined) {
    return {
      ok: false,
      issues: [
        issue(
          ["template"],
          "no_number_type",
          `"${numberField.label}" must hold a number such as "${unfit.number}", and no kind of ID number here fits it${numberField.visibility === "public" ? " and may be shown to the public" : ""}. Add one in Settings, Definitions, then check again.`,
        ),
      ],
    };
  }
  const values = new Map<string, Map<string, string>>();
  const kept = new Map<string, string[]>();
  for (const item of items) {
    const cells = new Map<string, string>([["title", item.title]]);
    const keep = [...(item.rest.length === 0 ? [] : [keptLines(item.rest)])];
    const type = numberTypeFor(item.number, shownTypes, numberField?.identifierTypes);
    if (item.number !== "") {
      if (type === undefined) keep.unshift(`Object ID: ${item.number}`);
      else cells.set(numberField?.key ?? SHEET_ROW_TARGETS.number, `${type}: ${item.number}`);
    }
    const put = (field: FieldDefinition | undefined, name: string, text: string): void => {
      if (field === undefined || cells.has(field.key) || field.key === notes.key) {
        keep.push(`${name}: ${text}`);
        return;
      }
      if (field.kind === "date") {
        const read = edtfFromText(text, { numericOrder: "month-day-year" });
        if (!read.ok) {
          keep.push(`${name}: ${text}`);
          return;
        }
        cells.set(field.key, read.value.edtf);
        if (read.value.edtf !== text) keep.push(`${name} in ${HEAD}: ${text}`);
        return;
      }
      const words = field.kind === "list" ? (LIST_WORDS[field.key]?.(text) ?? text) : text;
      if (words !== text) keep.push(`${name}: ${text}`);
      cells.set(field.key, words);
    };
    for (const { role, fields, many } of CATALOG_ROLES) {
      const text = item.roles[role];
      if (text === undefined) continue;
      const field = fieldFor(fields);
      const parts =
        many === true && field?.repeatable === true
          ? text
              .split(/\s*[;\n]\s*/)
              .filter((p) => p.trim() !== "")
              .join("|")
          : text;
      put(field, ROLE_NAMES[role] ?? role, parts);
    }
    const { dimensions, home, files } = item.roles;
    if (dimensions !== undefined) put(fieldFor(["dimensions", "extent"]), "Size", dimensions);
    if (home !== undefined) {
      put(
        fieldFor(["current_location", "storage_location", "shelf_location"]),
        "Home location",
        home,
      );
    }
    if (files !== undefined && options.kind !== "event") cells.set(SHEET_ROW_TARGETS.files, files);
    if (item.accessionNumber !== "") keep.push(`Accession number: ${item.accessionNumber}`);
    for (const [key, text] of Object.entries(item.chosen)) {
      const field = template.fields.find((f) => f.key === key);
      const before = cells.get(key);
      if (
        field !== undefined &&
        before !== undefined &&
        (field.repeatable || field.kind === "long_text")
      ) {
        cells.set(key, field.repeatable ? `${before}|${text}` : `${before}\n${text}`);
      } else put(field, key, text);
    }
    values.set(item.key, cells);
    kept.set(item.key, keep);
  }
  const filled: Record<string, number> = {};
  const needed = template.fields.filter((f) => f.required && f.kind !== "identifier");
  const fill = (field: FieldDefinition, item: PastPerfectItem): string | undefined => {
    switch (field.kind) {
      case "text":
      case "long_text":
        if (field.key === "repository") return repository;
        // What it is says more than that nothing was written.
        if (field.key === "brief_description" || field.key === "scope_and_content")
          return item.title;
        return NOT_RECORDED;
      case "controlled_term":
        return field.key === "object_name" ? item.title : NOT_RECORDED;
      case "date":
        return "XXXX";
      default:
        return undefined;
    }
  };
  for (const item of items) {
    const cells = values.get(item.key);
    for (const field of needed) {
      if (cells === undefined || cells.has(field.key) || field.key === notes.key) continue;
      const text = fill(field, item);
      if (text === undefined) continue;
      cells.set(field.key, text);
      if (field.key !== "repository") filled[field.label] = (filled[field.label] ?? 0) + 1;
    }
  }

  const targets = [
    "title",
    SHEET_ROW_TARGETS.number,
    ...template.fields.map((f) => f.key),
    ...(options.kind === "event" ? [] : [SHEET_ROW_TARGETS.files]),
  ];
  const mapping = Object.fromEntries(targets.map((t) => [t, t]));
  const plan = () => {
    const table: SheetTable = {
      header: targets,
      rows: items.map((item) => {
        const cells = values.get(item.key);
        const keep = (kept.get(item.key) ?? []).join("\n");
        return targets.map((t) => (t === notes.key ? keep : (cells?.get(t) ?? "")));
      }),
      rowNumbers: items.map((i) => i.row),
      formulaLike: [],
    };
    return planSpreadsheetImport(table, { ...planOptions, template, mapping });
  };
  let planned = plan();
  // A value its field can't hold goes to the notes, and the row is tried again.
  for (let again = 0; again < 3 && planned.ok; again++) {
    const moved: string[] = [];
    planned.value.rows.forEach((row, i) => {
      const item = items[i];
      const cells = item === undefined ? undefined : values.get(item.key);
      if (item === undefined || cells === undefined || row.status === "create") return;
      for (const { about } of row.details) {
        const text = cells.get(about);
        const field = template.fields.find((f) => f.key === about);
        if (text === undefined || field === undefined || field.key === numberField?.key) continue;
        kept.get(item.key)?.push(`${field.label}: ${text.split("|").join("; ")}`);
        cells.delete(about);
        const instead = field.required ? fill(field, item) : undefined;
        if (instead !== undefined && instead !== text) {
          cells.set(about, instead);
          filled[field.label] = (filled[field.label] ?? 0) + 1;
        }
        moved.push(item.key);
      }
    });
    if (moved.length === 0) break;
    planned = plan();
  }
  if (!planned.ok) return planned;
  return { ok: true, value: { rows: planned.value.rows, filled } };
}

const ROLE_NAMES: Readonly<Record<string, string>> = {
  object_name: "Object name",
  category: "Category",
  class: "Class",
  sub_class: "Sub-class",
  description: "Description",
  date: "Date",
  makers: "Made by",
  materials: "Material",
  technique: "Technique",
  made: "Made in",
  count: "Count",
  inscription: "Inscription",
  provenance: "Provenance",
  subjects: "Subjects",
  credit: "Credit line",
  acquired_how: "Received as",
  acquired_from: "Received from",
  acquired_on: "Date received",
  extent: "Extent",
  arrangement: "Arrangement",
  admin_history: "History",
  access: "Access",
  reproduction: "Reproduction",
  language: "Language",
  publisher: "Publisher",
  edition: "Edition",
  pages: "Pages",
  series: "Series",
  isbn: "ISBN",
  call_number: "Call number",
  copy: "Copy",
};

/** Contacts that look like the same person twice: the same name, or the same email. */
export function sameContacts(
  contacts: readonly PastPerfectContact[],
): readonly { readonly rows: readonly number[]; readonly by: "name" | "email" }[] {
  const groups: { rows: number[]; by: "name" | "email" }[] = [];
  const told = new Set<string>();
  for (const by of ["name", "email"] as const) {
    const seen = new Map<string, number[]>();
    for (const c of contacts) {
      const key = nameKey(c[by]);
      if (key === "") continue;
      const rows = seen.get(key);
      if (rows === undefined) seen.set(key, [c.row]);
      else rows.push(c.row);
    }
    for (const rows of seen.values()) {
      if (rows.length < 2) continue;
      const same = rows.join();
      if (told.has(same)) continue;
      told.add(same);
      groups.push({ rows, by });
    }
  }
  return groups;
}

/** A name or an email for comparing: case, spaces and full stops aside. */
export const nameKey = (text: string): string =>
  text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[.,]+(?=\s|$)/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** `LANTERN, Kerosene` as a fund's or a level's key: `lantern_kerosene`. */
export function keyFrom(label: string): string {
  const key = label
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .slice(0, 40)
    .replace(/_+$/, "");
  return key === "" ? "pastperfect" : key;
}
