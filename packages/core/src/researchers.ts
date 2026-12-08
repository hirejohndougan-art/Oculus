/**
 * Reading-room researchers and their visits (roadmap T-198a, decision
 * D-344): the register of people who come in to use the collection, as the
 * October mockup's Researchers screen drew it.
 *
 * A researcher: `name`, how to reach them (`email`, `phone`), `affiliation`,
 * `topic`, whether and how they agreed to the reading-room rules
 * (`rulesAgreedOn`, `rulesAgreedBy`: signed on paper or ticked on screen),
 * whether staff checked an ID (`idChecked`, with `idCheckNote` such as
 * "driver's licence, Texas"), and a staff `note`. Each belongs to a site
 * (`siteId`: the reading room where they registered), which decides who may
 * see them. A visit: the researcher, the site and the day, with a note.
 *
 * **Never an ID number.** `idCheckNote` refuses more than three digits in
 * all (in any script, however they are split), and any word mixing letters
 * and digits that is five characters or longer; the database counts the
 * ASCII digits again. Write the kind of document, never its number.
 *
 * STAFF ONLY: private data about real people. Nothing here reaches public
 * output, OAI-PMH, exports or Claude; only people with the researcher
 * permissions on the researcher's site (and system managers) read it.
 *
 * Its own entry point (`@oculus/core/researchers`): only the on-demand
 * service module loads it, so one-request start-up loads nothing more
 * (D-273).
 */
import { randomUUID } from "node:crypto";
import { type Validated } from "./issues.js";
import { isOrganizationId, type OrganizationId } from "./organizations.js";
import { IssueList, type JsonValue } from "./plain-data.js";
import { isRecordId } from "./record-id.js";
import { guarded, isIsoDay, readTop, unknownKeys } from "./storage.js";

declare const researcherIdBrand: unique symbol;
export type ResearcherId = string & { readonly [researcherIdBrand]: true };
declare const visitIdBrand: unique symbol;
export type ResearcherVisitId = string & { readonly [visitIdBrand]: true };
declare const checkoutIdBrand: unique symbol;
export type CheckoutId = string & { readonly [checkoutIdBrand]: true };

export const MAX_RESEARCHER_LINE = 200;
export const MAX_RESEARCHER_TEXT = 2000;
/** The most researchers one list answers with. */
export const MAX_RESEARCHERS_LISTED = 500;
/** The most visits one researcher's page lists (the newest). */
export const MAX_VISITS_LISTED = 1000;

export const RULES_AGREED_BY = ["signed", "ticked"] as const;
export type RulesAgreedBy = (typeof RULES_AGREED_BY)[number];

export interface Researcher {
  readonly id: ResearcherId;
  readonly organizationId: OrganizationId;
  readonly siteId: string;
  readonly name: string;
  readonly email?: string;
  readonly phone?: string;
  readonly affiliation?: string;
  readonly topic?: string;
  readonly rulesAgreedOn?: string;
  readonly rulesAgreedBy?: RulesAgreedBy;
  readonly idChecked?: boolean;
  readonly idCheckNote?: string;
  readonly note?: string;
}

export interface ResearcherVisit {
  readonly id: ResearcherVisitId;
  readonly organizationId: OrganizationId;
  readonly researcherId: ResearcherId;
  readonly siteId: string;
  readonly on: string;
  readonly note?: string;
}

/** What a person may give for a researcher (the rest is the service's). */
export const RESEARCHER_INPUT_KEYS = [
  "siteId",
  "name",
  "email",
  "phone",
  "affiliation",
  "topic",
  "rulesAgreedOn",
  "rulesAgreedBy",
  "idChecked",
  "idCheckNote",
  "note",
] as const;

export const VISIT_INPUT_KEYS = ["siteId", "on", "note"] as const;

const RESEARCHER_KEYS = ["id", "organizationId", ...RESEARCHER_INPUT_KEYS] as const;
const VISIT_KEYS = ["id", "organizationId", "researcherId", ...VISIT_INPUT_KEYS] as const;

const LIMITS = {
  maxDepth: 1,
  maxValues: 40,
  maxStringLength: MAX_RESEARCHER_TEXT,
  maxKeyLength: 64,
  maxTotalChars: 8 * MAX_RESEARCHER_LINE + 2 * MAX_RESEARCHER_TEXT + 1_000,
} as const;

const ONE_LINE_BREAKS = /[\t\n\r\u2028\u2029]/;
const EMAIL =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const PHONE = /^\+?[0-9 ().-]{7,30}(?: ?(?:ext\.?|x) ?[0-9]{1,6})?$/i;

export function newResearcherId(): ResearcherId {
  return randomUUID() as ResearcherId;
}

export function newResearcherVisitId(): ResearcherVisitId {
  return randomUUID() as ResearcherVisitId;
}

export function isResearcherId(value: unknown): value is ResearcherId {
  return isRecordId(value);
}

/** Whether text holds something that looks like an ID number (never kept, D-344). */
export function looksLikeIdNumber(text: string): boolean {
  // More than three digits anywhere, in any script and however they are
  // split ("123-45-678", "12 345 678", full-width or Arabic-Indic digits).
  if ((text.match(/\p{Nd}/gu) ?? []).length > 3) return true;
  // A word of five or more letters, digits and dashes that mixes letters and digits ("D1234-56", "X99Y77").
  return text
    .split(/[^A-Za-z0-9-]+/)
    .some((w) => w.length >= 5 && /[0-9]/.test(w) && /[A-Za-z]/.test(w));
}

function checkLine(
  value: JsonValue | undefined,
  key: string,
  what: string,
  issues: IssueList,
  max = MAX_RESEARCHER_LINE,
): void {
  if (value === undefined) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    issues.add([key], "invalid_text", `The ${what} is text; leave it out when there is none.`);
    return;
  }
  if (value !== value.trim()) {
    issues.add([key], "untrimmed", `The ${what} starts or ends with spaces.`);
  }
  if (value.length > max) {
    issues.add([key], "too_long", `The ${what} can be at most ${String(max)} characters.`);
  }
  if (max === MAX_RESEARCHER_LINE && ONE_LINE_BREAKS.test(value)) {
    issues.add([key], "line_break", `The ${what} is one line.`);
  }
}

/** Checks one researcher whole (D-344). */
export function validateResearcher(input: unknown): Validated<Researcher> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A researcher must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, RESEARCHER_KEYS, "a researcher", issues);
    if (!isResearcherId(d.id)) {
      issues.add(["id"], "invalid_id", "The researcher ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "organizationId is an organization ID.",
      );
    }
    if (!isRecordId(d.siteId)) {
      issues.add(["siteId"], "invalid_site", "siteId is the site whose reading room they use.");
    }
    if (d.name === undefined) issues.add(["name"], "required", "Give the researcher's name.");
    checkLine(d.name, "name", "name", issues);
    if (d.email !== undefined) {
      if (typeof d.email !== "string" || d.email.length > 254 || !EMAIL.test(d.email)) {
        issues.add(["email"], "invalid_email", "The email address isn't one.");
      }
    }
    if (d.phone !== undefined) {
      if (typeof d.phone !== "string" || d.phone.length > 40 || !PHONE.test(d.phone)) {
        issues.add(["phone"], "invalid_phone", "The phone number isn't one.");
      }
    }
    checkLine(d.affiliation, "affiliation", "affiliation", issues);
    checkLine(d.topic, "topic", "research topic", issues, MAX_RESEARCHER_TEXT);
    if (d.rulesAgreedOn !== undefined && !isIsoDay(d.rulesAgreedOn)) {
      issues.add(["rulesAgreedOn"], "invalid_date", "The day they agreed is written YYYY-MM-DD.");
    }
    if (d.rulesAgreedBy !== undefined) {
      if (!(RULES_AGREED_BY as readonly unknown[]).includes(d.rulesAgreedBy)) {
        issues.add(["rulesAgreedBy"], "invalid_choice", "rulesAgreedBy is signed or ticked.");
      } else if (d.rulesAgreedOn === undefined) {
        issues.add(["rulesAgreedOn"], "required", "Give the day they agreed to the rules.");
      }
    }
    if (d.idChecked !== undefined && typeof d.idChecked !== "boolean") {
      issues.add(["idChecked"], "invalid_yes_no", "idChecked is yes or no.");
    }
    checkLine(d.idCheckNote, "idCheckNote", "note on the ID checked", issues);
    if (typeof d.idCheckNote === "string") {
      if (looksLikeIdNumber(d.idCheckNote)) {
        issues.add(
          ["idCheckNote"],
          "id_number",
          "Write which kind of ID was checked, never its number.",
        );
      }
      if (d.idChecked !== true) {
        issues.add(["idCheckNote"], "not_allowed", "Only an ID that was checked has a note.");
      }
    }
    checkLine(d.note, "note", "note", issues, MAX_RESEARCHER_TEXT);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as Researcher };
  }, "The researcher could not be read as plain data.");
}

/** Checks one visit whole (D-344). `today` is the organization's day, `YYYY-MM-DD`. */
export function validateResearcherVisit(input: unknown, today: string): Validated<ResearcherVisit> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A visit must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, VISIT_KEYS, "a visit", issues);
    if (!isRecordId(d.id)) {
      issues.add(["id"], "invalid_id", "The visit ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "organizationId is an organization ID.",
      );
    }
    if (!isResearcherId(d.researcherId)) {
      issues.add(["researcherId"], "invalid_id", "researcherId is the researcher who came.");
    }
    if (!isRecordId(d.siteId)) {
      issues.add(["siteId"], "invalid_site", "siteId is the site they came to.");
    }
    if (!isIsoDay(d.on)) {
      issues.add(["on"], "invalid_date", "The day of the visit is written YYYY-MM-DD.");
    } else if (isIsoDay(today) && d.on > today) {
      issues.add(["on"], "future_date", "A visit is recorded once it has happened.");
    }
    checkLine(d.note, "note", "note", issues, MAX_RESEARCHER_TEXT);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as ResearcherVisit };
  }, "The visit could not be read as plain data.");
}

// ---------------------------------------------------------------------------
// Requests and checkouts (T-198b, D-352)

/** Where a request stands; the database moves it on and stamps each time. */
export const CHECKOUT_STATUSES = ["requested", "out", "returned", "cancelled"] as const;
export type CheckoutStatus = (typeof CHECKOUT_STATUSES)[number];

/** The most checkouts one list gives. */
export const MAX_CHECKOUTS_LISTED = 1000;

export const CHECKOUT_INPUT_KEYS = ["recordId", "note"] as const;
const CHECKOUT_KEYS = [
  "id",
  "organizationId",
  "researcherId",
  "siteId",
  "requestedOn",
  ...CHECKOUT_INPUT_KEYS,
] as const;

/**
 * Something a researcher asked to see (T-198b, D-352): a box, folder or
 * item (`recordId`, a record of the catalog), asked for on `requestedOn` in
 * the reading room of `siteId` (the researcher's). Never changed once made:
 * what happens to it (checked out, returned, cancelled) is its status,
 * kept beside it. STAFF ONLY.
 */
export interface Checkout {
  readonly id: CheckoutId;
  readonly organizationId: OrganizationId;
  readonly researcherId: ResearcherId;
  readonly siteId: string;
  readonly recordId: string;
  readonly requestedOn: string;
  readonly note?: string;
}

export function newCheckoutId(): CheckoutId {
  return randomUUID() as CheckoutId;
}

/** Checks one request whole (D-352). `today` is the organization's day, `YYYY-MM-DD`. */
export function validateCheckout(input: unknown, today: string): Validated<Checkout> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A request must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, CHECKOUT_KEYS, "a request", issues);
    if (!isRecordId(d.id)) {
      issues.add(["id"], "invalid_id", "The request ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "organizationId is an organization ID.",
      );
    }
    if (!isResearcherId(d.researcherId)) {
      issues.add(["researcherId"], "invalid_id", "researcherId is the researcher who asked.");
    }
    if (!isRecordId(d.siteId)) {
      issues.add(["siteId"], "invalid_site", "siteId is the reading room's site.");
    }
    if (!isRecordId(d.recordId)) {
      issues.add(["recordId"], "invalid_record", "recordId is the box, folder or item asked for.");
    }
    if (!isIsoDay(d.requestedOn)) {
      issues.add(["requestedOn"], "invalid_date", "The day asked is written YYYY-MM-DD.");
    } else if (isIsoDay(today) && d.requestedOn > today) {
      issues.add(["requestedOn"], "future_date", "A request is recorded once it is made.");
    }
    checkLine(d.note, "note", "note", issues, MAX_RESEARCHER_TEXT);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as Checkout };
  }, "The request could not be read as plain data.");
}

// ---------------------------------------------------------------------------
// Copies made (T-198c, D-362)

declare const copyIdBrand: unique symbol;
export type CopyId = string & { readonly [copyIdBrand]: true };

/** How a copy was made. */
export const COPY_METHODS = ["photo", "scan", "photocopy", "other"] as const;
export type CopyMethod = (typeof COPY_METHODS)[number];
/** Who made it: the researcher with their own camera, or staff to order. */
export const COPY_MAKERS = ["researcher", "staff"] as const;
export type CopyMaker = (typeof COPY_MAKERS)[number];
/** What the copies are for, as the researcher said: what rights they need. */
export const COPY_USES = [
  "private_study",
  "publication",
  "exhibition",
  "broadcast",
  "other",
] as const;
export type CopyUse = (typeof COPY_USES)[number];

/** The most copies one entry counts. */
export const MAX_COPY_COUNT = 10_000;
/** The most copies one list gives. */
export const MAX_COPIES_LISTED = 1000;
const FEE_AMOUNT = /^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,2})?$/;
const CURRENCY = /^[A-Z]{3}$/;

export const COPY_INPUT_KEYS = [
  "recordId",
  "madeOn",
  "method",
  "madeBy",
  "count",
  "use",
  "feeAmount",
  "feeCurrency",
  "note",
] as const;
const COPY_KEYS = ["id", "organizationId", "researcherId", "siteId", ...COPY_INPUT_KEYS] as const;

/**
 * Photos, scans or photocopies of a record a researcher took or ordered
 * (T-198c, D-362), noted against the record for rights and fees: how
 * (`method`), by whom (`madeBy`), how many (`count`), on which day
 * (`madeOn`), what for (`use`), the fee charged (`feeAmount` in
 * `feeCurrency`, both or neither) and a note. Never changed once made; a
 * wrong one is removed and noted again. STAFF ONLY.
 */
export interface ReadingRoomCopy {
  readonly id: CopyId;
  readonly organizationId: OrganizationId;
  readonly researcherId: ResearcherId;
  readonly siteId: string;
  readonly recordId: string;
  readonly madeOn: string;
  readonly method: CopyMethod;
  readonly madeBy: CopyMaker;
  readonly count: number;
  readonly use?: CopyUse;
  /** A decimal such as `12.50`, in `feeCurrency`. */
  readonly feeAmount?: string;
  /** An ISO 4217 code such as `USD`. */
  readonly feeCurrency?: string;
  readonly note?: string;
}

export function newCopyId(): CopyId {
  return randomUUID() as CopyId;
}

/** Checks one copies entry whole (D-362). `today` is the organization's day, `YYYY-MM-DD`. */
export function validateCopy(input: unknown, today: string): Validated<ReadingRoomCopy> {
  return guarded(() => {
    const issues = new IssueList();
    const view = readTop(input, "A copies entry must be a plain object.", LIMITS, issues);
    if (view === undefined) return { ok: false, issues: issues.items };
    const d = view.data;
    unknownKeys(d, COPY_KEYS, "a copies entry", issues);
    if (!isRecordId(d.id)) {
      issues.add(["id"], "invalid_id", "The entry's ID must be a lowercase version 4 UUID.");
    }
    if (!isOrganizationId(d.organizationId)) {
      issues.add(
        ["organizationId"],
        "invalid_organization",
        "organizationId is an organization ID.",
      );
    }
    if (!isResearcherId(d.researcherId)) {
      issues.add(
        ["researcherId"],
        "invalid_id",
        "researcherId is the researcher who has the copies.",
      );
    }
    if (!isRecordId(d.siteId)) {
      issues.add(["siteId"], "invalid_site", "siteId is the reading room's site.");
    }
    if (!isRecordId(d.recordId)) {
      issues.add(["recordId"], "invalid_record", "recordId is the record copied.");
    }
    if (!isIsoDay(d.madeOn)) {
      issues.add(["madeOn"], "invalid_date", "The day the copies were made is written YYYY-MM-DD.");
    } else if (isIsoDay(today) && d.madeOn > today) {
      issues.add(["madeOn"], "future_date", "Copies are noted once they are made.");
    }
    if (!(COPY_METHODS as readonly unknown[]).includes(d.method)) {
      issues.add(["method"], "invalid_method", `method is one of ${COPY_METHODS.join(", ")}.`);
    }
    if (!(COPY_MAKERS as readonly unknown[]).includes(d.madeBy)) {
      issues.add(["madeBy"], "invalid_maker", `madeBy is one of ${COPY_MAKERS.join(", ")}.`);
    }
    if (
      typeof d.count !== "number" ||
      !Number.isInteger(d.count) ||
      d.count < 1 ||
      d.count > MAX_COPY_COUNT
    ) {
      issues.add(
        ["count"],
        "invalid_count",
        `count is a whole number from 1 to ${String(MAX_COPY_COUNT)}.`,
      );
    }
    if (d.use !== undefined && !(COPY_USES as readonly unknown[]).includes(d.use)) {
      issues.add(["use"], "invalid_use", `use is one of ${COPY_USES.join(", ")}.`);
    }
    if ((d.feeAmount === undefined) !== (d.feeCurrency === undefined)) {
      issues.add(
        ["feeAmount"],
        "fee_incomplete",
        "A fee is its amount and its currency, or neither.",
      );
    } else if (d.feeAmount !== undefined) {
      if (typeof d.feeAmount !== "string" || !FEE_AMOUNT.test(d.feeAmount)) {
        issues.add(["feeAmount"], "invalid_fee", "The fee is an amount such as 12.50.");
      }
      if (typeof d.feeCurrency !== "string" || !CURRENCY.test(d.feeCurrency)) {
        issues.add(["feeCurrency"], "invalid_currency", "The currency is a code such as USD.");
      }
    }
    checkLine(d.note, "note", "note", issues, MAX_RESEARCHER_TEXT);
    if (issues.count > 0) return { ok: false, issues: issues.items };
    return { ok: true, value: Object.freeze(view.copy) as unknown as ReadingRoomCopy };
  }, "The copies entry could not be read as plain data.");
}
