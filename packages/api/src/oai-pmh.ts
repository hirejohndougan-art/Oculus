/**
 * OAI-PMH 2.0 for a public host's published records (T-050c, D-105).
 *
 * `GET /oai` on a host `OCULUS_PUBLIC_SITES` maps to a site answers the six
 * verbs (Identify, ListMetadataFormats, ListSets, ListIdentifiers,
 * ListRecords, GetRecord) with `oai_dc` and, since S-491, `mods`. Its sets (S-281, D-336) are
 * the site's top-level archival units, `collection:<record ID>`; every
 * shown record's header names the set the background pass last placed it
 * in, once that collection is checked to be a set now, and a set's list
 * gives a deleted header to a record that stopped being shown while in it
 * (S-299, D-345; not one that only moved to another set, S-323, D-479). A
 * record type the site shows records of is a set too, `type:<key>`, named by
 * its label (S-298, D-478). On any other
 * host it is the unknown path's 404. It is mounted only when
 * `OCULUS_OAI_ADMIN_EMAIL` names the address Identify must give.
 *
 * Every record shown is read through the public reader (`readPublicRecord`,
 * D-080) with the template's stored mapping (D-096), as `GET /records/:id`
 * reads it (D-100): its `oai_dc` is core's `oaiDcXml`. A site's field
 * toggles don't apply (D-026, D-164): the feed follows the mapping. The lists come from
 * the staff connection (`listPublishedForOai`, as D-095 counts subjects), in
 * datestamp order, and every listed record is read again through the public
 * reader; one that doesn't come back (public output holds it back) is left
 * out, so neither its metadata nor its ID leaves.
 *
 * The replies are `text/xml`, which D-058 and S-025 refuse as active content:
 * they go out only through `oaiPmhReply` (file-replies.ts), whose document
 * is checked to be an OAI-PMH root with no processing instruction or
 * declaration, with nosniff and the sandboxing CSP. Every value written into
 * the XML is escaped here, and characters XML 1.0 can't hold are refused
 * (in arguments) or dropped (in stored names).
 *
 * Choices (D-105): identifiers `oai:<host>:<record ID>`, or for a site at a
 * path `oai:site-<site ID>.oculus.invalid:<record ID>` (D-1485); datestamps to the
 * second, stored (S-041, D-108); `deletedRecord` `transient`; a set per
 * top-level collection (S-281); GET only (rule 5 needs an `Origin`
 * on POST); sealed resumption tokens of 25 records; each client address
 * may make `DEFAULT_RATE_LIMITS.oai` requests a minute (429 with
 * `Retry-After`), and a request holds one of the public pool's slots for
 * its whole page, OAI-PMH at most `OAI_MAX_SLOTS` of them (503 `busy` with
 * `Retry-After` when none is free). A read past its time limit (each
 * public read's `statement_timeout`, the public pool's wait for a
 * connection; S-037; the staff connection's statements, S-043a) is the same
 * `503 busy`. A list page's reading time runs on the routes' `clock`.
 *
 * A record whose public read ran out of time is remembered as slow
 * (`SlowReads`, shared with `GET /records/:id`; S-043b) and read with the
 * larger `SLOW_READ_TIME_LIMIT_MS` (in `SLOW_READ_BUDGET_MS` all told) from
 * then on: a list page reads it only with that whole budget left (else it
 * is the next page's first read). One whose list reads run out of time even
 * then, `OAI_SKIP_AFTER_STRIKES` times at least `SLOW_READ_STRIKE_GAP_MS`
 * apart with no read answering in between, is left out of the list (as a held-back record is: no header, nothing of
 * it leaves) and logged for staff as `oai_record_skipped` with its ID, so
 * a harvest goes on past it instead of stopping there for good. GetRecord
 * never skips: it answers `503 busy`.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { isRecordId, isSiteId } from "@oculus/core";
import {
  isDatabaseTimeout,
  isOaiCollection,
  isOaiTypeKey,
  listOaiCollections,
  listOaiTypes,
  oaiTypeMembers,
  listPublishedForOai,
  oaiRepository,
  oaiStoredStamp,
  readPublicRecord,
  TimeLimitError,
  type Database,
  type OaiCandidate,
} from "@oculus/db";
import { Refusal } from "./errors.js";
import { oaiPmhReply, OAI_PMH_PROLOGUE } from "./file-replies.js";
import { PATH_SITE_HOST_SUFFIX } from "./path-sites.js";
import {
  checkTimeLimit,
  clientKey,
  originOf,
  publicPoolOptions,
  ownTimeout,
  ReadSlots,
  readLimit,
  slowKey,
  SlowReads,
} from "./public-api.js";
import type { PublicSite } from "./public-sites.js";
import { DEFAULT_RATE_LIMITS, SessionRateLimiter, type RateBucket } from "./rate-limit.js";
import type { OculusRequest, OculusReply, OculusRoute } from "./routes.js";
import type { ApiLogRecord } from "./staff-api.js";

/** The environment variable naming Identify's `adminEmail`. */
export const OAI_ADMIN_EMAIL_ENV = "OCULUS_OAI_ADMIN_EMAIL";

/** Sites on a web address of their own whose records keep the names they had at a path (D-1485). */
export const OAI_KEEP_NAMES_ENV = "OCULUS_OAI_KEEP_NAMES";

/** Records (or headers) on one page of a list. */
export const OAI_PAGE_SIZE = 25;
/** ListSets' list read's time limit when none is given (S-281). */
const OAI_LIST_SETS_READ_MS = 5_000;
/** Sets on one page of ListSets (S-281). */
export const OAI_SETS_PAGE = 25;
/** The most listed records one request reads, shown or held back. */
export const OAI_MAX_SCAN = 200;
/**
 * How long one list page may spend reading records (S-037). Past it the page
 * ends with what it has and a resumption token, so a slow database can't keep
 * a harvest in a slot for `OAI_MAX_SCAN` reads; at least one is always read.
 */
export const OAI_PAGE_TIME_LIMIT_MS = 15_000;
/** The longest one list read may take (the page's first; later ones get what is left). */
const LIST_READ_LIMIT_MS = 30_000;
/**
 * The real time a list request's reads may take in all (S-043b): the list
 * reads and the record reads (each record read's budget counts its wait
 * for a pooled connection, S-104; the wait itself is bounded by the pool's
 * `PUBLIC_POOL_WAIT_MS`, and the slots keep it near nothing), so a page ends (with a token, or `503 busy`
 * when nothing was read) inside the server's 30 s reply time
 * (`SERVER_TIMEOUTS.handler`), never cut off by it.
 */
export const OAI_REQUEST_BUDGET_MS = 25_000;

/**
 * A list leaves out a record whose list reads at the larger limit (S-043b)
 * ran out of time this many times, at least `SLOW_READ_STRIKE_GAP_MS` apart
 * and with none answering between, each time while another record of the
 * site read in time (S-105), so a database that is briefly slow, or slow
 * for every record, doesn't drop a record from a harvest.
 */
export const OAI_SKIP_AFTER_STRIKES = 2;
/** The most listed records tried as evidence that the database reads in time (S-105). */
export const OAI_PROBE_TRIES = 2;

/** The most of the public pool's slots OAI-PMH holds at once. */
export const OAI_MAX_SLOTS = 2;

/**
 * The options for OAI-PMH's own pool on the staff role (S-051): one
 * connection per OAI slot, a bounded wait for one (then `503 busy`, as the
 * public pool), and the client-side query limit, so a request holding an
 * OAI slot and a shared public slot never waits without end.
 */
export function oaiPoolOptions(): {
  applicationName: string;
  max: number;
  connectionTimeoutMillis: number;
  queryTimeoutMillis: number;
} {
  return { ...publicPoolOptions(OAI_MAX_SLOTS), applicationName: "oculus-oai" };
}

const OAI_NS = "http://www.openarchives.org/OAI/2.0/";
const OAI_SCHEMA = "http://www.openarchives.org/OAI/2.0/OAI-PMH.xsd";
const OAI_DC_PREFIX = "oai_dc";
const OAI_DC_SCHEMA = "http://www.openarchives.org/OAI/2.0/oai_dc.xsd";
const OAI_DC_NAMESPACE = "http://www.openarchives.org/OAI/2.0/oai_dc/";
// MODS 3.8 (S-491), written from the same public Dublin Core as oai_dc and
// the record's own MODS download (core's mods.ts, loaded only when asked).
const MODS_PREFIX = "mods";
const MODS_SCHEMA = "http://www.loc.gov/standards/mods/v3/mods-3-8.xsd";
const MODS_NAMESPACE = "http://www.loc.gov/mods/v3";
/** The metadata formats offered (S-491): `oai_dc` and `mods`. */
type Format = typeof OAI_DC_PREFIX | typeof MODS_PREFIX;
function formatOf(prefix: string): Format | undefined {
  return prefix === OAI_DC_PREFIX || prefix === MODS_PREFIX ? prefix : undefined;
}

export interface OaiPmhOptions {
  /** The public reader's pool (D-080): every record shown is read through it. */
  readonly publicDb: Database;
  /** The staff connection: the lists and datestamps only (oai.ts). */
  readonly db: Database;
  readonly sites: readonly PublicSite[];
  /** Identify's `adminEmail` (`OCULUS_OAI_ADMIN_EMAIL`). */
  readonly adminEmail: string;
  /** Sites named by their ID on any address (`OCULUS_OAI_KEEP_NAMES`, D-1485). */
  readonly keepNames?: ReadonlySet<string>;
  /** What seals resumption tokens, 32 bytes, the same in every process (S-1460). */
  readonly tokenKey?: Uint8Array;
  readonly log?: (record: ApiLogRecord) => void;
  readonly rateLimits?: Partial<Record<RateBucket, number>>;
  readonly clock?: () => number;
  /** The public pool's slots, shared with `GET /records/:id`. */
  readonly slots?: ReadSlots;
  /**
   * Each read's statement time limit (S-037): every record read through the
   * public reader, and the staff connection's one-record reads and
   * Identify's (S-043a). Their defaults (5 s) when left out.
   */
  readonly timeLimitMs?: number;
  /** A list page's reading time (S-037); `OAI_PAGE_TIME_LIMIT_MS` when left out. */
  readonly pageTimeLimitMs?: number;
  /** Records known to be slow (S-043b), shared with `GET /records/:id`; one of its own when left out. */
  readonly slowReads?: SlowReads;
  /**
   * Keeps what is known of slow records between processes (S-1469): asked
   * for before each request, and given what changed after it. Never throws.
   */
  readonly keptSlow?: {
    load(site: PublicSite): Promise<void>;
    save(site: PublicSite): Promise<void>;
  };
  /** @internal A list request's whole reading time (tests); `OAI_REQUEST_BUDGET_MS` when left out. */
  readonly requestBudgetMs?: number;
}

/** An address fit for `adminEmail`, or undefined: plain, short, nothing XML must escape. */
export function oaiAdminEmail(value: string | undefined): string | undefined {
  if (value === undefined || value === "") return undefined;
  if (value.length > 254 || !/^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(value)) {
    throw new Error(
      `refusing to start: ${OAI_ADMIN_EMAIL_ENV} must be one plain email address (D-105).`,
    );
  }
  return value;
}

/** The site IDs in `OCULUS_OAI_KEEP_NAMES`, separated by commas; none when it is unset. */
export function oaiKeepNames(value: string | undefined): ReadonlySet<string> {
  const ids = (value ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");
  for (const id of ids) {
    if (!isSiteId(id)) {
      throw new Error(
        `refusing to start: ${OAI_KEEP_NAMES_ENV} must be site IDs separated by commas (D-1485); refusing ${JSON.stringify(id)}`,
      );
    }
  }
  return new Set(ids);
}

// ---------------------------------------------------------------- XML

/** Characters XML 1.0 can hold (§2.2), lone surrogates excluded. */
const XML_CHAR = /^[\t\n\r -퟿-�\u{10000}-\u{10FFFF}]*$/u;
const NOT_XML_CHAR = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu;

function escape(text: string): string {
  return text
    .replace(NOT_XML_CHAR, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
    .replace(/\r/g, "&#13;");
}

/** An attribute value: also tabs and line ends, which parsers would turn into spaces. */
function attribute(text: string): string {
  return escape(text).replace(/\t/g, "&#9;").replace(/\n/g, "&#10;");
}

function element(name: string, text: string): string {
  return `<${name}>${escape(text)}</${name}>`;
}

/** A second-granularity UTC datestamp. */
function secondsOf(stamp: string): string {
  return `${stamp.slice(0, 19)}Z`;
}

type OaiError =
  | "badArgument"
  | "badResumptionToken"
  | "badVerb"
  | "cannotDisseminateFormat"
  | "idDoesNotExist"
  | "noRecordsMatch"
  | "noMetadataFormats"
  | "noSetHierarchy";

const ERROR_TEXT: Readonly<Record<OaiError, string>> = {
  badArgument: "The request has an argument that is missing, repeated, unknown or malformed.",
  badResumptionToken: "The resumption token is not valid.",
  badVerb: "The verb is missing, repeated or not an OAI-PMH verb.",
  cannotDisseminateFormat: "This repository offers oai_dc and mods only.",
  idDoesNotExist: "No public record has this identifier.",
  noRecordsMatch: "No public records match.",
  noMetadataFormats: "No metadata formats are available for this item.",
  noSetHierarchy: "This repository has no sets.",
};

function documentOf(
  responseDate: string,
  baseUrl: string,
  request: Readonly<Record<string, string>> | undefined,
  body: string,
): string {
  const attributes =
    request === undefined
      ? ""
      : Object.entries(request)
          .map(([name, value]) => ` ${name}="${attribute(value)}"`)
          .join("");
  return [
    `${OAI_PMH_PROLOGUE} xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="${OAI_NS} ${OAI_SCHEMA}">`,
    element("responseDate", responseDate),
    `<request${attributes}>${escape(baseUrl)}</request>`,
    body,
    "</OAI-PMH>",
    "",
  ].join("\n");
}

// ---------------------------------------------------------------- arguments

const VERBS: Readonly<Record<string, readonly string[]>> = {
  Identify: [],
  ListMetadataFormats: ["identifier"],
  ListSets: ["resumptionToken"],
  GetRecord: ["identifier", "metadataPrefix"],
  ListIdentifiers: ["metadataPrefix", "from", "until", "set", "resumptionToken"],
  ListRecords: ["metadataPrefix", "from", "until", "set", "resumptionToken"],
};

class OaiFailure extends Error {
  constructor(
    readonly code: OaiError,
    /** Whether the request element may echo the arguments (not for badVerb or badArgument). */
    readonly echo: boolean,
  ) {
    super(code);
  }
}

const fail = (code: OaiError, echo = true): never => {
  throw new OaiFailure(code, echo);
};

/** The longest argument value read; anything longer is a bad argument. */
const MAX_ARGUMENT = 512;

/** The request's arguments, each once, as plain strings; or the OAI-PMH error. */
function argumentsOf(query: OculusRequest["query"]): {
  verb: string;
  args: Record<string, string>;
} {
  const verb = query.verb;
  if (typeof verb !== "string" || !Object.hasOwn(VERBS, verb)) return fail("badVerb", false);
  const allowed = VERBS[verb] ?? [];
  const args: Record<string, string> = {};
  for (const [name, value] of Object.entries(query)) {
    if (name === "verb") continue;
    if (!allowed.includes(name)) return fail("badArgument", false);
    if (
      typeof value !== "string" ||
      value === "" ||
      value.length > MAX_ARGUMENT ||
      !XML_CHAR.test(value)
    ) {
      return fail("badArgument", false);
    }
    args[name] = value;
  }
  return { verb, args };
}

/** `from` and `until` as instants: from inclusive, `before` exclusive. */
interface Window {
  readonly from?: string;
  readonly before?: string;
}

/** The last instant a stamp can name (9999-12-31T23:59:59.999Z). */
const LATEST = Date.parse("9999-12-31T23:59:59.999Z");
/** The first instant PostgreSQL can hold in these terms (0001-01-01). */
const EARLIEST = Date.parse("0001-01-01T00:00:00.000Z");

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const SECOND = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/;

function instantOf(value: string): { at: number; day: boolean } | undefined {
  const day = DAY.test(value);
  if (!day && !SECOND.test(value)) return undefined;
  const at = Date.parse(day ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(at)) return undefined;
  // A date that rolls over (2026-02-30) isn't one.
  const back = new Date(at).toISOString();
  if ((day ? back.slice(0, 10) : `${back.slice(0, 19)}Z`) !== value) return undefined;
  return { at, day };
}

function windowOf(from: string | undefined, until: string | undefined): Window {
  const f = from === undefined ? undefined : instantOf(from);
  const u = until === undefined ? undefined : instantOf(until);
  if ((from !== undefined && f === undefined) || (until !== undefined && u === undefined)) {
    return fail("badArgument");
  }
  if (f !== undefined && u !== undefined && f.day !== u.day) return fail("badArgument");
  if (f !== undefined && u !== undefined && f.at > u.at) return fail("badArgument");
  // Before year 1 (PostgreSQL has no year 0): `from` is no bound, and an
  // `until` there leaves nothing.
  if (u !== undefined && u.at < EARLIEST) return fail("noRecordsMatch");
  const start = f === undefined || f.at < EARLIEST ? undefined : f.at;
  const end = u === undefined ? undefined : u.at + (u.day ? 86_400_000 : 1000);
  // Past year 9999 (until=9999-12-31) there is no bound to give.
  const before = end === undefined || end > LATEST ? undefined : end;
  return {
    ...(start === undefined ? {} : { from: new Date(start).toISOString() }),
    ...(before === undefined ? {} : { before: new Date(before).toISOString() }),
  };
}

// ---------------------------------------------------------------- tokens

interface Cursor {
  readonly window: Window;
  readonly after: OaiCandidate;
  /** The collection a set's list is of (S-281). */
  readonly collection?: string;
  /** The record type a type set's list is of (S-298). */
  readonly recordType?: string;
  /** The metadata format the list was asked in (S-491). */
  readonly format: Format;
}

/** A set's spec for a record type (S-298, D-478): `type:<record type key>`. */
function typeSpecFor(key: string): string {
  return `type:${key}`;
}

/** The record type a set spec names, or undefined (not one of ours). */
function typeOf(spec: string): string | undefined {
  if (!spec.startsWith("type:")) return undefined;
  const key = spec.slice("type:".length);
  return isOaiTypeKey(key) ? key : undefined;
}

/** A set's spec for a collection (S-281, D-336): `collection:<record ID>`. */
function setSpecFor(id: string): string {
  return `collection:${id}`;
}

/** The collection a set spec names, or undefined (not one of ours). */
function collectionOf(spec: string): string | undefined {
  if (!spec.startsWith("collection:")) return undefined;
  const id = spec.slice("collection:".length);
  return isRecordId(id) ? id : undefined;
}

const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * Tokens are sealed (AES-256-GCM), since the last record a page scanned may
 * be one public output holds back: its ID and datestamp must not leave
 * (D-105). The key is the server's own (`tokenKey`, S-1460), so a token opens
 * in the next process too: in one-request mode every page of a harvest is
 * answered by another. Without one, a key made with the routes, and a token
 * from before a restart is `badResumptionToken`.
 */
class TokenSeal {
  private readonly key: Uint8Array;

  constructor(key: Uint8Array = randomBytes(32)) {
    if (key.length !== 32) throw new RangeError("a token key is 32 bytes");
    this.key = key;
  }

  seal(cursor: Cursor, site: string): string {
    return this.sealParts(
      [
        "list",
        cursor.window.from ?? "",
        cursor.window.before ?? "",
        cursor.after.stamp,
        cursor.after.id,
        cursor.collection ?? "",
        cursor.recordType ?? "",
        cursor.format,
      ],
      site,
    );
  }

  /** ListSets' place (S-281): the last collection a page read. */
  sealSets(after: string, site: string): string {
    return this.sealParts(["sets", after], site);
  }

  openSets(token: string, site: string): string {
    const plain = this.openParts(token, site);
    const [kind, after] = plain;
    if (plain.length !== 2 || kind !== "sets" || after === undefined) {
      return fail("badResumptionToken");
    }
    // A collection's record ID (the collections come first), or `type:<key>`
    // (S-298): the last type a page named, empty before the first.
    if (
      !isRecordId(after) &&
      !(after.startsWith("type:") && (after === "type:" || typeOf(after) !== undefined))
    ) {
      return fail("badResumptionToken");
    }
    return after;
  }

  private sealParts(plain: readonly string[], site: string): string {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, nonce);
    // Tied to the site: another site's token is refused.
    cipher.setAAD(Buffer.from(site, "utf8"));
    const body = Buffer.concat([cipher.update(JSON.stringify(plain), "utf8"), cipher.final()]);
    return Buffer.concat([nonce, body, cipher.getAuthTag()]).toString("base64url");
  }

  private openParts(token: string, site: string): string[] {
    if (!/^[A-Za-z0-9_-]{40,400}$/.test(token)) return fail("badResumptionToken");
    const bytes = Buffer.from(token, "base64url");
    if (bytes.toString("base64url") !== token || bytes.length < 29) {
      return fail("badResumptionToken");
    }
    let plain: unknown;
    try {
      const decipher = createDecipheriv("aes-256-gcm", this.key, bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(bytes.length - 16));
      decipher.setAAD(Buffer.from(site, "utf8"));
      const text = Buffer.concat([
        decipher.update(bytes.subarray(12, bytes.length - 16)),
        decipher.final(),
      ]).toString("utf8");
      plain = JSON.parse(text);
    } catch {
      return fail("badResumptionToken");
    }
    if (!Array.isArray(plain) || !plain.every((p) => typeof p === "string")) {
      return fail("badResumptionToken");
    }
    return plain;
  }

  open(token: string, site: string): Cursor {
    const plain = this.openParts(token, site);
    if (plain.length !== 8 || plain[0] !== "list") return fail("badResumptionToken");
    const [, from, before, stamp, id, collection, recordType, prefix] = plain as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    const format = formatOf(prefix);
    if (format === undefined) return fail("badResumptionToken");
    const stampOk = (value: string): boolean =>
      STAMP.test(value) &&
      !Number.isNaN(Date.parse(value)) &&
      new Date(value).toISOString() === value;
    if (
      (from !== "" && !stampOk(from)) ||
      (before !== "" && !stampOk(before)) ||
      !stampOk(stamp) ||
      !isRecordId(id) ||
      (collection !== "" && !isRecordId(collection)) ||
      (recordType !== "" && (!isOaiTypeKey(recordType) || collection !== ""))
    ) {
      return fail("badResumptionToken");
    }
    return {
      window: { ...(from === "" ? {} : { from }), ...(before === "" ? {} : { before }) },
      after: { stamp, id },
      ...(collection === "" ? {} : { collection }),
      ...(recordType === "" ? {} : { recordType }),
      format,
    };
  }
}

// ---------------------------------------------------------------- routes

/**
 * What a site's record names have between `oai:` and the record ID: its own
 * host (D-105). A site at a path has no host of its own, only a stand-in made
 * from its path name, which can change, so its ID is used instead (D-1485):
 * a harvester keeps these names for good. Each part starts with a letter, as
 * the oai-identifier form needs, and `.invalid` is nobody's domain (RFC 6761).
 */
function namespaceOf(site: PublicSite, host: string, keep: ReadonlySet<string>): string {
  return host.endsWith(PATH_SITE_HOST_SUFFIX) || keep.has(site.siteId)
    ? `site-${site.siteId}.oculus.invalid`
    : host;
}

/** A record's identifier in this site's namespace. */
function identifierFor(namespace: string, id: string): string {
  return `oai:${namespace}:${id}`;
}

/** The record ID an identifier in this site's namespace names, or undefined. */
function recordIdOf(namespace: string, identifier: string): string | undefined {
  const prefix = `oai:${namespace}:`;
  if (!identifier.startsWith(prefix)) return undefined;
  const id = identifier.slice(prefix.length);
  return isRecordId(id) ? id : undefined;
}

const NOT_FOUND = (): Refusal => new Refusal(404, "not_found");

/** The OAI-PMH route, for `buildServer({ routes })` beside the public record reads. */
export function oaiPmhRoutes(options: OaiPmhOptions): OculusRoute[] {
  const byOrigin = new Map(options.sites.map((site) => [site.origin, site]));
  const limiter = new SessionRateLimiter(
    { ...DEFAULT_RATE_LIMITS, ...options.rateLimits },
    options.clock,
  );
  const log = options.log ?? (() => undefined);
  const keepNames = options.keepNames ?? new Set<string>();
  const clock = options.clock ?? Date.now;
  const slots = options.slots ?? new ReadSlots(4);
  // OAI-PMH may hold at most two of the shared slots, so harvests (each
  // up to OAI_MAX_SCAN reads) never leave `GET /records/:id` without one.
  checkTimeLimit(options.timeLimitMs);
  const pageTimeLimitMs = options.pageTimeLimitMs ?? OAI_PAGE_TIME_LIMIT_MS;
  if (!Number.isInteger(pageTimeLimitMs) || pageTimeLimitMs < 1 || pageTimeLimitMs > 120_000) {
    throw new RangeError("pageTimeLimitMs must be a whole number from 1 to 120000");
  }
  const requestBudgetMs = options.requestBudgetMs ?? OAI_REQUEST_BUDGET_MS;
  if (
    !Number.isInteger(requestBudgetMs) ||
    requestBudgetMs < 1 ||
    requestBudgetMs > OAI_REQUEST_BUDGET_MS
  ) {
    throw new RangeError(
      `requestBudgetMs must be a whole number from 1 to ${String(OAI_REQUEST_BUDGET_MS)}`,
    );
  }
  const oaiSlots = new ReadSlots(Math.max(1, Math.min(OAI_MAX_SLOTS, slots.size - 1)));
  const tokens = new TokenSeal(options.tokenKey);
  const adminEmail = oaiAdminEmail(options.adminEmail);
  if (adminEmail === undefined) throw new Error("oaiPmhRoutes needs an admin email");
  const email: string = adminEmail;

  const slowReads =
    options.slowReads ?? new SlowReads(options.clock === undefined ? {} : { clock: options.clock });
  /** The whole time a record known to be slow may take to read (S-043b). */
  const slowBudgetMs = readLimit(options.timeLimitMs, slowReads).budgetMs;
  /** A read within this was quick again: no longer known slow (S-043b). */
  const normalLimitMs = readLimit(options.timeLimitMs, undefined).timeLimitMs;

  /**
   * The public output of a record public on the site, or undefined. A
   * record known to be slow is read with the larger limit (S-043b); a read
   * that runs out of time is remembered (`SlowReads`) and thrown on.
   */
  async function publicRecord(site: PublicSite, id: string, capMs?: number, listed = false) {
    if (!isRecordId(id)) return undefined;
    const key = slowKey(site, id);
    const slow = slowReads.isSlow(key);
    const limit = readLimit(options.timeLimitMs, slow ? slowReads : undefined, slowReads);
    // Never past what is left of the request (S-043b); nothing left is busy,
    // and not the record's doing, so it isn't remembered.
    const budgetMs = Math.min(limit.budgetMs, Math.floor(capMs ?? limit.budgetMs));
    if (budgetMs < 1) throw new TimeLimitError(undefined, { own: false });
    const started = Date.now();
    let result: Awaited<ReturnType<typeof readPublicRecord>>;
    try {
      result = await readPublicRecord(options.publicDb, site.organizationId, site.siteId, id, {
        baseUrl: `${site.origin}/records/`,
        // D-026: a feed for the whole organization follows the Dublin Core
        // mapping, not a site's field toggles (T-082b).
        siteFieldToggles: false,
        timeLimitMs: limit.timeLimitMs,
        budgetMs,
        idleLimitMs: limit.idleLimitMs,
        // S-105: running out of a budget the request cut short isn't the record's slowness.
        budgetCut: budgetMs < limit.budgetMs,
      });
    } catch (thrown) {
      // `listed`: an ID a list named is a real record's (S-105).
      if (ownTimeout(thrown)) slowReads.timedOut(key, listed);
      throw thrown;
    }
    slowReads.answered(key, Date.now() - started <= normalLimitMs, result.ok);
    return result.ok ? result.value : undefined;
  }

  /**
   * Whether a record's timeout at the larger limit may count as a strike
   * (S-105): not while another record of the site fails to read in time
   * right now, which says the whole database is slow, not the record.
   * Tries the listed records after it (not ones known slow, at most
   * `OAI_PROBE_TRIES`), then the site's last record that read quickly; each
   * at the normal limit, inside what is left of the request, and none of it
   * remembered against them. True as soon as one that is shown reads in
   * time; false when one runs out of time or fails, or no time is left to
   * try. With no shown record to compare with (the list's last record and
   * nothing read quickly yet), true: the strike counts as it did before
   * S-105, or a harvest would wait at such a record for good.
   */
  async function othersReadInTime(
    site: PublicSite,
    key: string,
    after: readonly OaiCandidate[],
    requestEnd: number,
  ): Promise<boolean> {
    const tries: Parameters<typeof readPublicRecord>[3][] = [];
    for (const candidate of after) {
      if (tries.length >= OAI_PROBE_TRIES) break;
      if (candidate.deleted === true || !isRecordId(candidate.id)) continue;
      if (slowReads.isSlow(slowKey(site, candidate.id))) continue;
      tries.push(candidate.id);
    }
    const quick = slowReads.quickOne(key);
    if (quick !== undefined && isRecordId(quick) && !tries.includes(quick)) tries.push(quick);
    const limit = readLimit(options.timeLimitMs, undefined, slowReads);
    for (const id of tries) {
      const budgetMs = Math.min(limit.budgetMs, Math.floor(requestEnd - Date.now()));
      if (budgetMs < 1) return false;
      try {
        const read = await readPublicRecord(
          options.publicDb,
          site.organizationId,
          site.siteId,
          id,
          {
            baseUrl: `${site.origin}/records/`,
            timeLimitMs: limit.timeLimitMs,
            budgetMs,
            idleLimitMs: limit.idleLimitMs,
            budgetCut: budgetMs < limit.budgetMs,
          },
        );
        // Only a record that is shown says the database reads records in time.
        if (read.ok) return true;
      } catch (thrown) {
        // A probe that fails otherwise is no evidence either, and never
        // replaces the request's own answer (busy): logged, by class only.
        if (!isDatabaseTimeout(thrown)) {
          log({
            event: "service_error",
            operation: "oaiPmhProbe",
            name: thrown instanceof Error ? thrown.constructor.name.slice(0, 40) : "unknown",
          });
        }
        return false;
      }
    }
    return true;
  }

  function header(
    namespace: string,
    id: string,
    stamp: string,
    deleted = false,
    collection?: string,
    recordType?: string,
  ): string {
    const set =
      (collection === undefined ? "" : element("setSpec", setSpecFor(collection))) +
      (recordType === undefined ? "" : element("setSpec", typeSpecFor(recordType)));
    return `<header${deleted ? ' status="deleted"' : ""}>${element("identifier", identifierFor(namespace, id))}${element("datestamp", secondsOf(stamp))}${set}</header>`;
  }

  /** The staff reads' time limit (S-043a), as the public reads'. */
  const staffRead = options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs };

  /** A record the pass has marked as no longer shown on the site, or undefined (S-041). */
  async function tombstone(site: PublicSite, id: string): Promise<string | undefined> {
    const stored = await oaiStoredStamp(
      options.db,
      site.organizationId,
      site.siteId,
      id,
      staffRead,
    );
    return stored?.deleted === true ? stored.stamp : undefined;
  }

  function metadata(oaiDcXml: string): string {
    // Core's document without its XML declaration; its root is oai_dc:dc.
    const body = oaiDcXml.replace(/^<\?xml version="1\.0" encoding="UTF-8"\?>\n/, "");
    if (!body.startsWith("<oai_dc:dc ") || body.includes("<?") || body.includes("<!")) {
      throw new Error("core's oai_dc record is not as expected");
    }
    return `<metadata>\n${body.trimEnd()}\n</metadata>`;
  }

  /**
   * A record's metadata in the format asked for (S-491): oai_dc as core
   * writes it, or MODS 3.8 written from the same public Dublin Core, with the
   * record's public address. `undefined` when core can't write it as MODS
   * (a record without a title, or over MODS's size limit).
   */
  async function metadataIn(
    format: Format,
    output: { readonly id: string; readonly oaiDcXml: string; readonly dublinCore: unknown },
  ): Promise<string | undefined> {
    if (format === OAI_DC_PREFIX) return metadata(output.oaiDcXml);
    const mods = await import("@oculus/core/mods");
    const made = mods.modsFromDublinCore(
      output.dublinCore as Parameters<typeof mods.modsFromDublinCore>[0],
      {
        url: output.id,
      },
    );
    if (!made.ok) return undefined;
    const body = made.value.replace(/^<\?xml version="1\.0" encoding="UTF-8"\?>\n/, "");
    if (!body.startsWith("<mods ") || body.includes("<?") || body.includes("<!")) {
      throw new Error("core's MODS record is not as expected");
    }
    return `<metadata>\n${body.trimEnd()}\n</metadata>`;
  }

  async function identify(site: PublicSite, baseUrl: string): Promise<string> {
    const repository = await oaiRepository(options.db, site.organizationId, site.siteId, staffRead);
    if (repository === undefined) throw new Error("the public site is gone");
    return [
      "<Identify>",
      element("repositoryName", repository.name),
      element("baseURL", baseUrl),
      element("protocolVersion", "2.0"),
      element("adminEmail", email),
      element("earliestDatestamp", secondsOf(repository.earliest)),
      element("deletedRecord", "transient"),
      element("granularity", "YYYY-MM-DDThh:mm:ssZ"),
      "</Identify>",
    ].join("\n");
  }

  function formats(): string {
    return [
      "<ListMetadataFormats>",
      "<metadataFormat>",
      element("metadataPrefix", OAI_DC_PREFIX),
      element("schema", OAI_DC_SCHEMA),
      element("metadataNamespace", OAI_DC_NAMESPACE),
      "</metadataFormat>",
      "<metadataFormat>",
      element("metadataPrefix", MODS_PREFIX),
      element("schema", MODS_SCHEMA),
      element("metadataNamespace", MODS_NAMESPACE),
      "</metadataFormat>",
      "</ListMetadataFormats>",
    ].join("\n");
  }

  /**
   * Whether `collection` is a set on the site now (S-299, D-345): an
   * archival unit the site shows whose parent it doesn't show, as the pass
   * last stored, and whose public output reads now (as a set's own list
   * checks it, D-336), so a header never names a collection held back since
   * the pass. Asked once per collection per page (`known`), a read that
   * ran out of time included. A read that runs out of time, or no time
   * left, says no: the header then names no set, which OAI-PMH allows,
   * rather than the page failing.
   */
  async function setNow(
    site: PublicSite,
    collection: string,
    known: Map<string, boolean>,
    capMs?: number,
  ): Promise<boolean> {
    const seen = known.get(collection);
    if (seen !== undefined) return seen;
    if (capMs !== undefined && capMs < 1) return false;
    let answer: boolean;
    try {
      answer =
        (await isOaiCollection(
          options.db,
          site.organizationId,
          site.siteId,
          collection,
          staffRead,
        )) && (await publicRecord(site, collection, capMs)) !== undefined;
    } catch (thrown) {
      if (!isDatabaseTimeout(thrown)) throw thrown;
      // Not asked again on this page: one slow collection can't eat the page.
      answer = false;
    }
    known.set(collection, answer);
    return answer;
  }

  async function getRecord(site: PublicSite, namespace: string, args: Record<string, string>) {
    const { identifier, metadataPrefix } = args;
    if (identifier === undefined || metadataPrefix === undefined) return fail("badArgument", false);
    const id = recordIdOf(namespace, identifier);
    if (id === undefined) return fail("idDoesNotExist");
    const output = await publicRecord(site, id);
    // A record the site has shown has a stored datestamp (S-041); one it
    // never showed has none and is unknown, never "deleted".
    const stored = await oaiStoredStamp(
      options.db,
      site.organizationId,
      site.siteId,
      id,
      staffRead,
    );
    if (output === undefined) {
      // Not shown now: a deleted header once the pass has marked it (with a
      // datestamp of its own); until then, or for a record the site never
      // showed, unknown (as the lists skip it).
      if (stored?.deleted !== true) return fail("idDoesNotExist");
      if (formatOf(metadataPrefix) === undefined) return fail("cannotDisseminateFormat");
      return [
        "<GetRecord>",
        "<record>",
        header(namespace, id, stored.stamp, true),
        "</record>",
        "</GetRecord>",
      ].join("\n");
    }
    const format = formatOf(metadataPrefix);
    if (format === undefined) return fail("cannotDisseminateFormat");
    const body = await metadataIn(format, output);
    if (body === undefined) return fail("cannotDisseminateFormat");
    // Before the site's first background pass there is no stored datestamp:
    // the site's lower bound stands in, never a time computed from record
    // versions, which would tell a harvester when staff saved (S-046).
    let stamp = stored?.stamp;
    if (stamp === undefined) {
      const repository = await oaiRepository(
        options.db,
        site.organizationId,
        site.siteId,
        staffRead,
      );
      stamp = repository?.earliest;
    }
    if (stamp === undefined) return fail("idDoesNotExist");
    // Its set (S-299, D-345), named only while that collection is a set now.
    const set =
      stored?.collection !== undefined && (await setNow(site, stored.collection, new Map()))
        ? stored.collection
        : undefined;
    return [
      "<GetRecord>",
      "<record>",
      header(namespace, id, stamp, false, set, stored?.recordType),
      body,
      "</record>",
      "</GetRecord>",
    ].join("\n");
  }

  /**
   * Whether the site shows a record of this type that public output reads
   * (S-298): the first few stored members, each read through the public
   * reader.
   */
  async function typeShown(site: PublicSite, key: string, requestEnd: number): Promise<boolean> {
    const members = await oaiTypeMembers(options.db, site.organizationId, site.siteId, key, {
      limit: OAI_PROBE_TRIES,
      ...staffRead,
    });
    for (const id of members) {
      const capMs = requestEnd - Date.now();
      if (capMs < 1) return false;
      // A read that runs out of time is the request's 503 busy, as a collection's check is.
      if ((await publicRecord(site, id, capMs, true)) !== undefined) return true;
    }
    return false;
  }

  async function list(
    site: PublicSite,
    namespace: string,
    verb: "ListIdentifiers" | "ListRecords",
    args: Record<string, string>,
  ): Promise<string> {
    let cursor: {
      window: Window;
      after?: OaiCandidate;
      collection?: string;
      recordType?: string;
      format: Format;
    };
    const token = args.resumptionToken;
    if (token !== undefined) {
      // resumptionToken is exclusive (OAI-PMH §3.5).
      if (Object.keys(args).length !== 1) return fail("badArgument", false);
      cursor = tokens.open(token, `${site.organizationId}:${site.siteId}`);
    } else {
      if (args.metadataPrefix === undefined) return fail("badArgument", false);
      const format = formatOf(args.metadataPrefix);
      if (format === undefined) return fail("cannotDisseminateFormat");
      const window = windowOf(args.from, args.until);
      let collection: string | undefined;
      let recordType: string | undefined;
      if (args.set !== undefined) {
        // A set is a collection the site shows now (S-281): shown when the
        // pass last ran, and read again through the public reader, so a set
        // of a collection public output holds back lists nothing (as an
        // unknown set), and says nothing of where its records sit.
        // Or a record type the site shows records of (S-298, D-478).
        recordType = typeOf(args.set);
        collection = recordType === undefined ? collectionOf(args.set) : undefined;
        if (collection === undefined && recordType === undefined) return fail("noRecordsMatch");
      }
      cursor = {
        window,
        ...(collection === undefined ? {} : { collection }),
        ...(recordType === undefined ? {} : { recordType }),
        format,
      };
    }
    const collection = cursor.collection;
    const listType = cursor.recordType;
    // In real time, as the server's reply time is (S-043b).
    const requestEnd = Date.now() + requestBudgetMs;
    if (collection !== undefined) {
      // Checked on every page, resumed ones too (review of S-281): a
      // collection public output has held back since the list began lists
      // nothing more, and its ID never leaves in a header's setSpec.
      const shownSet =
        (await isOaiCollection(
          options.db,
          site.organizationId,
          site.siteId,
          collection,
          staffRead,
        )) && (await publicRecord(site, collection, requestEnd - Date.now())) !== undefined;
      if (!shownSet) {
        if (token === undefined) return fail("noRecordsMatch");
        return [`<${verb}>`, "<resumptionToken/>", `</${verb}>`].join("\n");
      }
    }
    if (listType !== undefined) {
      // Checked on every page, as a collection is: a type none of whose
      // records public output shows now lists nothing, and is no set.
      if (!(await typeShown(site, listType, requestEnd))) {
        if (token === undefined) return fail("noRecordsMatch");
        return [`<${verb}>`, "<resumptionToken/>", `</${verb}>`].join("\n");
      }
    }
    const shown: string[] = [];
    // The sets this page has checked (S-299): each collection asked once.
    const sets = new Map<string, boolean>();
    let after = cursor.after;
    let scanned = 0;
    let exhausted = false;
    let outOfTime = false;
    // On the routes' clock (S-043a), as the brake and responseDate are.
    const deadline = clock() + pageTimeLimitMs;
    while (shown.length < OAI_PAGE_SIZE && scanned < OAI_MAX_SCAN && !exhausted && !outOfTime) {
      const want = Math.min(OAI_PAGE_SIZE - shown.length + 5, OAI_MAX_SCAN - scanned);
      // The page's time bounds each list read too (S-051): checked before the
      // call, and the call gets only what is left (the first, the full limit).
      const left = deadline - clock();
      // (A break leaves `exhausted` false, so the page ends with a token.)
      if (scanned > 0 && left < 1) break;
      // What is left of the request once a slow record's whole budget is
      // kept for the reads after it. None left (S-104): the page ends here
      // with a token, not after a list read sent with a 1 ms limit.
      const listLeft = Math.floor(requestEnd - Date.now() - slowBudgetMs);
      if (scanned > 0 && listLeft < 1) break;
      let candidates: OaiCandidate[];
      try {
        candidates = await listPublishedForOai(options.db, site.organizationId, site.siteId, {
          ...cursor.window,
          ...(after === undefined ? {} : { after }),
          ...(collection === undefined ? {} : { collection }),
          ...(listType === undefined ? {} : { recordType: listType }),
          limit: want,
          timeLimitMs: Math.max(
            1,
            Math.min(
              scanned === 0 ? LIST_READ_LIMIT_MS : Math.min(LIST_READ_LIMIT_MS, left),
              listLeft,
            ),
          ),
        });
      } catch (thrown) {
        // Past the page's first, a list read that runs out of time ends the
        // page here; the token resumes after the last record shown.
        if (scanned === 0 || !isDatabaseTimeout(thrown)) throw thrown;
        break;
      }
      if (candidates.length < want) exhausted = true;
      for (const candidate of candidates) {
        if (shown.length >= OAI_PAGE_SIZE) {
          exhausted = false;
          break;
        }
        if (scanned > 0 && clock() >= deadline) {
          // Out of time (S-037): this candidate and the rest come on the next page.
          exhausted = false;
          outOfTime = true;
          break;
        }
        if (candidate.deleted === true) {
          // Stopped being shown (S-041): a deleted header, in both lists
          // (OAI-PMH §2.5.1); nothing to read.
          scanned += 1;
          after = candidate;
          const gone = header(namespace, candidate.id, candidate.stamp, true, collection, listType);
          shown.push(verb === "ListIdentifiers" ? gone : `<record>\n${gone}\n</record>`);
          continue;
        }
        const key = slowKey(site, candidate.id);
        const wasSlow = slowReads.isSlow(key);
        // What is left of the request: a read gets at most that (S-043b).
        const capMs = requestEnd - Date.now();
        if (scanned > 0 && (capMs < 1 || (wasSlow && capMs < slowBudgetMs))) {
          exhausted = false;
          outOfTime = true;
          break;
        }
        if (scanned > 0 && wasSlow && deadline - clock() < slowBudgetMs) {
          // Known to be slow (S-043b): read only with its whole larger limit
          // left, so the page's first read next time if not.
          exhausted = false;
          outOfTime = true;
          break;
        }
        let output: Awaited<ReturnType<typeof publicRecord>>;
        try {
          output = await publicRecord(site, candidate.id, capMs, true);
        } catch (thrown) {
          if (!isDatabaseTimeout(thrown)) throw thrown;
          // A strike only for the record's own slowness: a statement or gap
          // past the larger limit, never the pool's wait for a connection,
          // and (S-105) only when another record of the site reads in time
          // right now, so a database slow for everything strikes nothing.
          if (wasSlow && capMs >= slowBudgetMs && ownTimeout(thrown)) {
            if (
              slowReads.strikeDue(key) &&
              (await othersReadInTime(
                site,
                key,
                candidates.slice(candidates.indexOf(candidate) + 1),
                requestEnd,
              ))
            ) {
              slowReads.strike(key);
            }
            if (slowReads.strikes(key) >= OAI_SKIP_AFTER_STRIKES) {
              // Too slow even at the larger limit, again (S-043b): left out,
              // as a held-back record is, and logged for staff; the token
              // moves past it so the harvest goes on. Remembered (S-105):
              // once it reads again it gets a new datestamp.
              slowReads.skipped(key);
              log({
                event: "oai_record_skipped",
                operation: "oaiPmh",
                name: "slow_record",
                code: candidate.id,
              });
              scanned += 1;
              after = candidate;
              continue;
            }
          }
          // A read past the page's first that ran out of time (S-037): the
          // page ends before this candidate, which is read first next time,
          // so one slow read is retried instead of failing the page. The
          // page's first read timing out is the request's 503 busy.
          if (scanned === 0) throw thrown;
          exhausted = false;
          outOfTime = true;
          break;
        }
        // Only now: `after` (the token's place) moves past this candidate.
        scanned += 1;
        after = candidate;
        // Shown when the pass last ran, not now: skipped until the next pass
        // marks it deleted with a datestamp of its own. A deleted header here,
        // at the old datestamp, would make a harvester drop a record that
        // comes back before that pass for good (review of S-047). Only records
        // the site has shown have rows (S-041), so a run of skipped ones tells
        // nothing about records that were never public.
        if (output === undefined) continue;
        // In a set's list, that set; in the whole list, the set the pass
        // placed it in, once checked to be a set now (S-299, D-345).
        const spec =
          collection ??
          (candidate.collection !== undefined &&
          (await setNow(site, candidate.collection, sets, requestEnd - Date.now()))
            ? candidate.collection
            : undefined);
        // The type's set is named too, in the whole list and in its own
        // (a shown record's type has a record public output shows: this one).
        const head = header(
          namespace,
          candidate.id,
          candidate.stamp,
          false,
          listType === undefined ? spec : undefined,
          listType ?? (collection === undefined ? candidate.recordType : undefined),
        );
        if (verb === "ListIdentifiers") {
          shown.push(head);
          continue;
        }
        // A record core can't write as MODS (S-491) is left out of a MODS list.
        const body = await metadataIn(cursor.format, output);
        if (body !== undefined) shown.push(`<record>\n${head}\n${body}\n</record>`);
      }
    }
    // A fresh list with nothing to show is noRecordsMatch; a resumed one
    // whose rest is all held back just ends (§3.5), with the empty token below.
    if (shown.length === 0 && exhausted && token === undefined) return fail("noRecordsMatch");
    let resumption = "";
    if (!exhausted && after !== undefined) {
      resumption = element(
        "resumptionToken",
        tokens.seal(
          {
            window: cursor.window,
            after,
            ...(collection === undefined ? {} : { collection }),
            ...(listType === undefined ? {} : { recordType: listType }),
            format: cursor.format,
          },
          `${site.organizationId}:${site.siteId}`,
        ),
      );
    } else if (token !== undefined) {
      // The last page of a list that was resumed ends with an empty token.
      resumption = "<resumptionToken/>";
    }
    return [`<${verb}>`, ...shown, ...(resumption === "" ? [] : [resumption]), `</${verb}>`].join(
      "\n",
    );
  }

  /**
   * ListSets (S-281, D-336): the site's top-level collections, `OAI_SETS_PAGE`
   * a page by ID, each read through the public reader first and named by
   * its public title; one public output holds back is left out, ID and all.
   * A site with none answers `noSetHierarchy`.
   */
  async function listSets(site: PublicSite, args: Record<string, string>): Promise<string> {
    const token = args.resumptionToken;
    const seal = `${site.organizationId}:${site.siteId}`;
    const opened = token === undefined ? undefined : tokens.openSets(token, seal);
    // The collections come first, then the record types (S-298): a token's
    // `type:<key>` says the collections are done.
    const inTypes = opened?.startsWith("type:") === true;
    let after = inTypes ? undefined : opened;
    const sets: string[] = [];
    let exhausted = inTypes;
    const deadline = clock() + pageTimeLimitMs;
    const requestEnd = Date.now() + requestBudgetMs;
    let read = 0;
    while (sets.length < OAI_SETS_PAGE && read < OAI_MAX_SCAN && !exhausted) {
      if (read > 0 && (clock() >= deadline || requestEnd - Date.now() < 1)) break;
      const want = Math.min(OAI_SETS_PAGE - sets.length + 5, OAI_MAX_SCAN - read, 100);
      // What is left of the page and the request bounds the list read too.
      const leftMs = Math.floor(
        Math.min(
          staffRead.timeLimitMs ?? OAI_LIST_SETS_READ_MS,
          read === 0 ? OAI_LIST_SETS_READ_MS : deadline - clock(),
          requestEnd - Date.now(),
        ),
      );
      if (leftMs < 1) break;
      let ids: string[];
      try {
        ids = await listOaiCollections(options.db, site.organizationId, site.siteId, {
          ...(after === undefined ? {} : { after }),
          limit: want,
          timeLimitMs: leftMs,
        });
      } catch (thrown) {
        // Past the page's first read, running out of time ends the page with a token.
        if (read === 0 || !isDatabaseTimeout(thrown)) throw thrown;
        break;
      }
      if (ids.length < want) exhausted = true;
      for (const id of ids) {
        if (sets.length >= OAI_SETS_PAGE) {
          exhausted = false;
          break;
        }
        const capMs = requestEnd - Date.now();
        if (read > 0 && (capMs < 1 || clock() >= deadline)) {
          exhausted = false;
          break;
        }
        const wasSlow = slowReads.isSlow(slowKey(site, id));
        let output: Awaited<ReturnType<typeof publicRecord>>;
        try {
          output = await publicRecord(site, id, capMs, true);
        } catch (thrown) {
          if (!isDatabaseTimeout(thrown)) throw thrown;
          const key = slowKey(site, id);
          if (wasSlow && capMs >= slowBudgetMs && ownTimeout(thrown)) {
            // A strike as in the lists (S-043b, S-105): only while another
            // record of the site reads in time, so a database slow for
            // everything drops no set.
            if (slowReads.strikeDue(key) && (await othersReadInTime(site, key, [], requestEnd))) {
              slowReads.strike(key);
            }
          }
          if (slowReads.strikes(key) >= OAI_SKIP_AFTER_STRIKES) {
            // Too slow even at the larger limit, again (review of S-281):
            // left out of this listing, as a held-back collection is, and
            // logged for staff, so one collection can't stop ListSets for
            // good. Leaving a set out says nothing of it.
            slowReads.skipped(key);
            log({
              event: "oai_record_skipped",
              operation: "oaiPmhListSets",
              name: "slow_record",
              code: id,
            });
            read += 1;
            after = id;
            continue;
          }
          // The page's first read running out of time is busy; a later one
          // ends the page before it, to be read first next time.
          if (read === 0) throw thrown;
          exhausted = false;
          break;
        }
        read += 1;
        after = id;
        if (output === undefined) continue;
        const title = output.dublinCore.title?.[0] ?? "Untitled collection";
        sets.push(`<set>${element("setSpec", setSpecFor(id))}${element("setName", title)}</set>`);
      }
    }
    // The record types (S-298, D-478): `type:<key>`, named by the type's label,
    // only types a record of which public output shows now.
    let moreTypes = false;
    let lastType = inTypes ? opened.slice("type:".length) : "";
    if (exhausted) {
      let typeAfter: string | undefined = lastType === "" ? undefined : lastType;
      let typesDone = false;
      while (!typesDone && !moreTypes && read < OAI_MAX_SCAN) {
        if (read > 0 && (clock() >= deadline || requestEnd - Date.now() < 1)) {
          moreTypes = true;
          break;
        }
        const leftMs = Math.floor(
          Math.min(
            staffRead.timeLimitMs ?? OAI_LIST_SETS_READ_MS,
            read === 0 ? OAI_LIST_SETS_READ_MS : deadline - clock(),
            requestEnd - Date.now(),
          ),
        );
        if (leftMs < 1) {
          moreTypes = true;
          break;
        }
        let types: { key: string; label: string }[];
        try {
          types = await listOaiTypes(options.db, site.organizationId, site.siteId, {
            ...(typeAfter === undefined ? {} : { after: typeAfter }),
            limit: 10,
            timeLimitMs: leftMs,
          });
        } catch (thrown) {
          if (read === 0 && sets.length === 0) throw thrown;
          if (!isDatabaseTimeout(thrown)) throw thrown;
          moreTypes = true;
          break;
        }
        if (types.length < 10) typesDone = true;
        for (const type of types) {
          if (read > 0 && (clock() >= deadline || requestEnd - Date.now() < 1)) {
            moreTypes = true;
            break;
          }
          read += 1;
          let shownType: boolean;
          try {
            shownType = await typeShown(site, type.key, requestEnd);
          } catch (thrown) {
            if (!isDatabaseTimeout(thrown)) throw thrown;
            // The first read of the page running out of time is busy; a later
            // one ends the page before this type, which is read first next time.
            if (sets.length === 0 && read === 1) throw thrown;
            moreTypes = true;
            break;
          }
          typeAfter = type.key;
          if (!shownType) {
            // A type the site doesn't show still moves the page on, so a run of
            // them never seals the same token twice (M3's review of S-298).
            lastType = type.key;
            continue;
          }
          if (sets.length >= OAI_SETS_PAGE) {
            moreTypes = true;
            break;
          }
          sets.push(
            `<set>${element("setSpec", typeSpecFor(type.key))}${element("setName", type.label)}</set>`,
          );
          lastType = type.key;
        }
      }
      // Stopped at the page's read limit with types still unread: a token, so
      // the rest are listed on the next page (M3's review of S-298).
      if (!typesDone && !moreTypes) moreTypes = true;
    }
    if (sets.length === 0 && exhausted && !moreTypes && token === undefined) {
      return fail("noSetHierarchy");
    }
    let resumption = "";
    if (!exhausted && after !== undefined) {
      resumption = element("resumptionToken", tokens.sealSets(after, seal));
    } else if (moreTypes) {
      resumption = element("resumptionToken", tokens.sealSets(`type:${lastType}`, seal));
    } else if (token !== undefined) {
      resumption = "<resumptionToken/>";
    }
    return ["<ListSets>", ...sets, ...(resumption === "" ? [] : [resumption]), "</ListSets>"].join(
      "\n",
    );
  }

  async function answer(
    site: PublicSite,
    namespace: string,
    verb: string,
    args: Record<string, string>,
    baseUrl: string,
  ): Promise<string> {
    switch (verb) {
      case "Identify":
        return identify(site, baseUrl);
      case "ListMetadataFormats": {
        const identifier = args.identifier;
        if (identifier !== undefined) {
          const id = recordIdOf(namespace, identifier);
          if (
            id === undefined ||
            ((await publicRecord(site, id)) === undefined &&
              (await tombstone(site, id)) === undefined)
          ) {
            return fail("idDoesNotExist");
          }
        }
        return formats();
      }
      case "ListSets":
        return listSets(site, args);
      case "GetRecord":
        return getRecord(site, namespace, args);
      case "ListIdentifiers":
      case "ListRecords":
        return list(site, namespace, verb, args);
      default:
        return fail("badVerb", false);
    }
  }

  return [
    {
      method: "GET",
      path: "/oai",
      handler: async (request: OculusRequest, reply: OculusReply) => {
        const origin = originOf(request);
        const site = origin === undefined ? undefined : byOrigin.get(origin);
        if (site === undefined || origin === undefined) throw NOT_FOUND();
        // Worked out before any slot is taken, so nothing between taking and
        // the `finally` below can throw.
        const namespace = namespaceOf(site, new URL(origin).hostname, keepNames);
        const baseUrl = `${origin}/oai`;
        const responseDate = `${new Date(clock()).toISOString().slice(0, 19)}Z`;
        if (!limiter.take(clientKey(request.ip), "oai")) {
          reply.status(429).header("retry-after", "60");
          return { error: "rate_limited" };
        }
        // A busy refusal has already spent this request's rate token, as a
        // harvester retrying after Retry-After should.
        if (!oaiSlots.take()) {
          reply.status(503).header("retry-after", "5");
          return { error: "busy" };
        }
        if (!slots.take()) {
          oaiSlots.give();
          reply.status(503).header("retry-after", "5");
          return { error: "busy" };
        }
        let echoed: Record<string, string> | undefined;
        let body: string;
        try {
          const { verb, args } = argumentsOf(request.query);
          echoed = { verb, ...args };
          await options.keptSlow?.load(site);
          body = await answer(site, namespace, verb, args, baseUrl);
        } catch (thrown) {
          if (isDatabaseTimeout(thrown)) {
            // A time limit ran out (S-037): busy, as when no slot is free.
            log({ event: "service_error", operation: "oaiPmh", name: "timeout" });
            reply.status(503).header("retry-after", "5");
            return { error: "busy" };
          }
          if (!(thrown instanceof OaiFailure)) {
            log({
              event: "service_error",
              operation: "oaiPmh",
              name: thrown instanceof Error ? thrown.constructor.name.slice(0, 40) : "unknown",
            });
            throw new Refusal(503, "unavailable");
          }
          if (!thrown.echo) echoed = undefined;
          body = `<error code="${thrown.code}">${escape(ERROR_TEXT[thrown.code])}</error>`;
        } finally {
          await options.keptSlow?.save(site);
          slots.give();
          oaiSlots.give();
        }
        return oaiPmhReply(documentOf(responseDate, baseUrl, echoed, body));
      },
    },
  ];
}
