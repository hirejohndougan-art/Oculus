/**
 * Partner collections (T-216, D-1470): what staff write down about a partner,
 * and reading the partner's OAI-PMH replies (`oai_dc`). Everything a partner
 * sends is someone else's text: it is cut to size, cleaned of anything that
 * can't be stored or would hide text, and only ever plain text or an ordinary
 * web address. Its own entry point (`@oculus/core/partner-collections`), so
 * start-up doesn't carry it.
 */
import { isPlainObject, issue, textProblem, withoutBadText, type Issue } from "./issues.js";
import type { Validated } from "./issues.js";
import { isRecordId } from "./record-id.js";
import { parseXml, type XmlElement } from "./xml-tree.js";

/** The most partners a site keeps. */
export const MAX_PARTNERS = 50;
/** The most records collected from one: a bigger partner needs another computer. */
export const MAX_PARTNER_RECORDS = 20_000;

export interface PartnerPermission {
  /** Who gave it, for the partner. */
  readonly by: string;
  /** The day it was given, YYYY-MM-DD. */
  readonly on: string;
  /** Which document it is, and where it is kept. */
  readonly document: string;
  /** The record in Oculus that holds a copy of it. */
  readonly recordId?: string;
}

export interface PartnerInput {
  readonly name: string;
  /** The partner's own website, where the area sends visitors. */
  readonly homeUrl: string;
  /** Where its records are asked for (OAI-PMH). */
  readonly baseUrl: string;
  /** One set of its records, when only that was allowed. */
  readonly set?: string;
  readonly about?: string;
  /** The words beside each of its records. */
  readonly credit: string;
  readonly permission?: PartnerPermission;
}

const KEYS = ["name", "homeUrl", "baseUrl", "set", "about", "credit", "permission"];
const PERMISSION_KEYS = ["by", "on", "document", "recordId"];
/** A set's name in OAI-PMH: words of these letters, joined by colons. */
const SET = /^[A-Za-z0-9\-_.!~*'()]+(?::[A-Za-z0-9\-_.!~*'()]+)*$/;

/** A web address of an ordinary kind: no sign-in in it, no port of its own, a name with a dot. */
function webAddress(text: string, secure: boolean): URL | undefined {
  if (text.length > 2000) return undefined;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && (secure || url.protocol !== "http:")) return undefined;
  if (url.username !== "" || url.password !== "" || !url.hostname.includes(".")) return undefined;
  if (secure && url.port !== "") return undefined;
  return url;
}

/** What staff give for a partner, checked. */
export function checkPartner(input: unknown): Validated<PartnerInput> {
  if (!isPlainObject(input)) {
    return { ok: false, issues: [issue([], "not_a_partner", "Give the partner's details.")] };
  }
  const issues: Issue[] = [];
  const extra = Object.keys(input).find((key) => !KEYS.includes(key));
  if (extra !== undefined) {
    issues.push(issue([extra], "unknown_property", `A partner has only ${KEYS.join(", ")}.`));
  }
  const line = (
    from: Readonly<Record<string, unknown>>,
    path: readonly string[],
    max: number,
    lines = false,
  ): string | undefined => {
    const value = from[path.at(-1) ?? ""];
    if (value === undefined || value === null || value === "") return undefined;
    if (typeof value !== "string") {
      issues.push(issue(path, "not_text", "This is text."));
      return undefined;
    }
    const text = value.trim();
    if (text === "") return undefined;
    const problem =
      textProblem(text) ?? (!lines && /[\r\n]/.test(text) ? "is one line" : undefined);
    if (problem !== undefined) issues.push(issue(path, "bad_text", `This text ${problem}.`));
    if (Array.from(text).length > max) {
      issues.push(issue(path, "too_long", `At most ${String(max)} characters.`));
    }
    return text;
  };
  const need = (value: string | undefined, path: readonly string[], say: string): string => {
    if (value === undefined && !issues.some((i) => i.path.join() === path.join())) {
      issues.push(issue(path, "required", say));
    }
    return value ?? "";
  };
  const name = need(line(input, ["name"], 200), ["name"], "Give the partner's name.");
  const credit = need(
    line(input, ["credit"], 500),
    ["credit"],
    "Say how the partner is credited beside its records.",
  );
  const homeUrl = need(line(input, ["homeUrl"], 2000), ["homeUrl"], "Give its website's address.");
  if (homeUrl !== "" && webAddress(homeUrl, false) === undefined) {
    issues.push(
      issue(["homeUrl"], "not_an_address", "Give a web address, such as https://example.org."),
    );
  }
  const baseUrl = need(
    line(input, ["baseUrl"], 2000),
    ["baseUrl"],
    "Give the address its records are collected from.",
  );
  if (baseUrl !== "") {
    const url = webAddress(baseUrl, true);
    if (url === undefined || url.search !== "" || url.hash !== "") {
      issues.push(
        issue(
          ["baseUrl"],
          "not_a_collecting_address",
          "Give the partner's OAI-PMH address: it starts with https:// and has nothing after a question mark.",
        ),
      );
    }
  }
  const set = line(input, ["set"], 500);
  if (set !== undefined && !SET.test(set)) {
    issues.push(issue(["set"], "not_a_set", "That isn't the name of an OAI-PMH set."));
  }
  const about = line(input, ["about"], 2000, true);
  const permission = checkPermission(input.permission, issues, line, need);
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: Object.freeze({
      name,
      homeUrl,
      baseUrl,
      ...(set === undefined ? {} : { set }),
      ...(about === undefined ? {} : { about }),
      credit,
      ...(permission === undefined ? {} : { permission }),
    }),
  };
}

function checkPermission(
  given: unknown,
  issues: Issue[],
  line: (
    from: Readonly<Record<string, unknown>>,
    path: readonly string[],
    max: number,
  ) => string | undefined,
  need: (value: string | undefined, path: readonly string[], say: string) => string,
): PartnerPermission | undefined {
  if (given === undefined || given === null) return undefined;
  if (!isPlainObject(given) || Object.keys(given).some((key) => !PERMISSION_KEYS.includes(key))) {
    issues.push(
      issue(["permission"], "not_a_permission", "A permission says by, on, document and recordId."),
    );
    return undefined;
  }
  const at = (key: string) => ["permission", key];
  const by = need(line(given, at("by"), 200), at("by"), "Say who gave the permission.");
  const on = need(line(given, at("on"), 10), at("on"), "Give the day it was given.");
  if (on !== "" && !isDay(on)) {
    issues.push(issue(at("on"), "not_a_day", "Give a day, as YYYY-MM-DD."));
  }
  const document = need(
    line(given, at("document"), 500),
    at("document"),
    "Say which document it is and where it is kept.",
  );
  const recordId = line(given, at("recordId"), 100);
  if (recordId !== undefined && !isRecordId(recordId)) {
    issues.push(issue(at("recordId"), "not_a_record", "That isn't a record's ID."));
  }
  return { by, on, document, ...(recordId === undefined ? {} : { recordId }) };
}

function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const day = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(text);
}

// ---------------------------------------------------------------- the replies

const OAI = "http://www.openarchives.org/OAI/2.0/";
const DC = "http://purl.org/dc/elements/1.1/";

/** What the area shows of a record besides its title, each in the source's words. */
export interface PartnerRecordDetails {
  readonly creators?: readonly string[];
  readonly dates?: readonly string[];
  readonly types?: readonly string[];
  readonly subjects?: readonly string[];
  readonly description?: string;
  readonly rights?: readonly string[];
}

export interface PartnerRecord {
  /** The source's own identifier (`oai:example.org:123`). */
  readonly sourceId: string;
  readonly title: string;
  /** Its page at the source, when the record names one. */
  readonly url?: string;
  readonly details: PartnerRecordDetails;
  /** The words it is found by. */
  readonly words: string;
}

export type OaiReply =
  | {
      readonly kind: "records";
      readonly records: readonly PartnerRecord[];
      /** The identifiers of records the source says are gone. */
      readonly deleted: readonly string[];
      /** Where the next page is, when there is one. */
      readonly token?: string;
      /** How many the whole list has, when the source says. */
      readonly size?: number;
      /** The source's own clock when it answered. */
      readonly at?: string;
    }
  | {
      readonly kind: "identify";
      /** Whether the source keeps word of every record it removes. */
      readonly remembersDeleted: boolean;
      /** Whether its dates go to the second. */
      readonly seconds: boolean;
    }
  | { readonly kind: "error"; readonly code: string }
  /** Not an OAI-PMH reply at all. */
  | { readonly kind: "other" };

const elements = (of: XmlElement): XmlElement[] =>
  of.children.filter((c): c is XmlElement => typeof c !== "string");
const named = (of: XmlElement, name: string, ns = OAI): XmlElement[] =>
  elements(of).filter((e) => e.name === name && e.ns === ns);

/** An element's own text, on one line, with nothing that can't be stored or that hides text. */
function textOf(of: XmlElement | undefined, max: number): string {
  if (of === undefined) return "";
  let text = "";
  const visit = (at: XmlElement): void => {
    for (const child of at.children) {
      if (text.length > max * 4) return;
      if (typeof child === "string") text += child;
      else visit(child);
    }
  };
  visit(of);
  const clean = withoutBadText(text).replace(/\s+/g, " ").trim();
  const letters = Array.from(clean);
  return letters.length > max ? `${letters.slice(0, max - 1).join("")}…` : clean;
}

/** An address or token, whole or not at all: a shortened one would lead elsewhere. */
function wholeText(of: XmlElement | undefined, max: number): string | undefined {
  const text =
    of?.children.every((c) => typeof c === "string") === true ? of.children.join("").trim() : "";
  return text === "" || text.length > max || textProblem(text) !== undefined ? undefined : text;
}

const listed = (from: XmlElement, name: string, most: number, max: number): string[] => {
  const out: string[] = [];
  for (const e of named(from, name, DC)) {
    const text = textOf(e, max);
    if (text !== "" && !out.includes(text)) out.push(text);
    if (out.length === most) break;
  }
  return out;
};

/** The site part of a name: `digital.example.org` and `www.example.org` are both `example.org`. */
const siteOf = (host: string): string => host.toLowerCase().split(".").slice(-2).join(".");

function recordOf(from: XmlElement, sourceId: string, homes: readonly string[]): PartnerRecord {
  const dc = named(from, "metadata").flatMap((m) =>
    elements(m).filter(
      (e) => e.name === "dc" && e.ns.startsWith("http://www.openarchives.org/OAI/"),
    ),
  )[0];
  const empty = { sourceId, title: sourceId.slice(0, 500), details: {}, words: "" };
  if (dc === undefined) return empty;
  const [title, ...otherTitles] = listed(dc, "title", 5, 500);
  const creators = listed(dc, "creator", 10, 300);
  const dates = listed(dc, "date", 3, 100);
  const types = listed(dc, "type", 5, 100);
  const subjects = listed(dc, "subject", 20, 200);
  const rights = listed(dc, "rights", 5, 1000);
  const description = listed(dc, "description", 1, 2000)[0];
  // Its own page: an address of the partner's before any other, such as a handle's.
  const addresses = named(dc, "identifier", DC).flatMap((e) => {
    const url = webAddress(wholeText(e, 2000) ?? "", false);
    return url === undefined ? [] : [url];
  });
  const url = addresses.find((a) => homes.includes(siteOf(a.hostname))) ?? addresses[0];
  return {
    sourceId,
    title: title ?? empty.title,
    ...(url === undefined || url.href.length > 2000 ? {} : { url: url.href }),
    details: {
      ...(creators.length === 0 ? {} : { creators }),
      ...(dates.length === 0 ? {} : { dates }),
      ...(types.length === 0 ? {} : { types }),
      ...(subjects.length === 0 ? {} : { subjects }),
      ...(description === undefined ? {} : { description }),
      ...(rights.length === 0 ? {} : { rights }),
    },
    words: plainWords(
      [title, ...otherTitles, ...creators, ...dates, ...subjects, ...types, description]
        .filter((t) => t !== undefined)
        .join(" "),
    ).join(" "),
  };
}

/** Text as the words it is found by: lower case, without accents or punctuation. */
export function plainWords(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w !== "" && w.length <= 100);
}

/** The most words of a visitor's search that count. */
const MAX_ASKED_WORDS = 10;

/** A visitor's search as a query every word of which must start a word of the record, or none. */
export function wordsQuery(text: string): string | undefined {
  const words = plainWords(text).slice(0, MAX_ASKED_WORDS);
  return words.length === 0 ? undefined : words.map((w) => `'${w}':*`).join(" & ");
}

/**
 * One OAI-PMH reply, read. `homes` are the partner's own addresses: a record's
 * link to one of their sites is taken before any other.
 */
export function readOaiReply(body: string | Uint8Array, homes: readonly string[] = []): OaiReply {
  const parsed = parseXml(body);
  if (!parsed.ok || parsed.value.name !== "OAI-PMH" || parsed.value.ns !== OAI) {
    return { kind: "other" };
  }
  const root = parsed.value;
  const at = wholeText(named(root, "responseDate")[0], 40);
  const error = named(root, "error")[0];
  if (error !== undefined) {
    const code = error.attributes.find((a) => a.name === "code")?.value ?? "";
    return { kind: "error", code: /^[A-Za-z]{1,40}$/.test(code) ? code : "unknown" };
  }
  const identify = named(root, "Identify")[0];
  if (identify !== undefined) {
    return {
      kind: "identify",
      remembersDeleted: textOf(named(identify, "deletedRecord")[0], 40) === "persistent",
      seconds: textOf(named(identify, "granularity")[0], 40).includes("T"),
    };
  }
  const list = named(root, "ListRecords")[0];
  if (list === undefined) return { kind: "other" };
  const sites = homes.flatMap((home) => {
    const url = webAddress(home, false);
    return url === undefined ? [] : [siteOf(url.hostname)];
  });
  const records: PartnerRecord[] = [];
  const deleted: string[] = [];
  for (const record of named(list, "record")) {
    const header = named(record, "header")[0];
    const sourceId = wholeText(header && named(header, "identifier")[0], 1000);
    if (header === undefined || sourceId === undefined) continue;
    if (header.attributes.some((a) => a.name === "status" && a.value === "deleted")) {
      deleted.push(sourceId);
    } else {
      records.push(recordOf(record, sourceId, sites));
    }
  }
  const next = named(list, "resumptionToken")[0];
  const token = wholeText(next, 4000);
  // A next page that can't be asked for is no end: taken for one, everything after it would seem gone.
  if (token === undefined && textOf(next, 40) !== "") return { kind: "other" };
  const size = Number(next?.attributes.find((a) => a.name === "completeListSize")?.value ?? NaN);
  return {
    kind: "records",
    records,
    deleted,
    ...(token === undefined ? {} : { token }),
    ...(Number.isSafeInteger(size) && size >= 0 ? { size } : {}),
    ...(at === undefined || !/^\d{4}-\d{2}-\d{2}T[\d:]+Z$/.test(at) ? {} : { at }),
  };
}
