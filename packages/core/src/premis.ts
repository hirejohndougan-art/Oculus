/**
 * The preservation history as PREMIS 3.0 XML (T-144b3, D-545). PREMIS is
 * the Library of Congress's Data Dictionary for Preservation Metadata,
 * version 3.0 (schema `http://www.loc.gov/premis/v3`, the 2016-01-18
 * `premis-v3-0.xsd`). One `<premis version="3.0">` document holds the file
 * objects, their events and the agents those events link to, in the order
 * the schema asks (objects, then events, then agents). The tests check
 * every document this writer makes against that schema.
 *
 * Event types use the labels of the Library of Congress's PREMIS event type
 * vocabulary (id.loc.gov, "Event Type", checked 2026-12-14): `ingestion`,
 * `virus check`, `format identification`, `fixity check`, `replication`,
 * `migration`, `validation`, `deletion`, `creation`.
 *
 * Loaded on demand (`@oculus/core/premis`), never at start-up. The writer
 * takes only what its caller gives it: what may be shown (staff only, or
 * public in a bag) is the caller's choice.
 */

/** The event types Oculus records, as the LoC vocabulary labels them. */
export const PREMIS_EVENT_TYPES = [
  "ingestion",
  "virus check",
  "format identification",
  "fixity check",
  "replication",
  "migration",
  "validation",
  "deletion",
  "creation",
] as const;
export type PremisEventType = (typeof PREMIS_EVENT_TYPES)[number];

/** How an event ended: done and right, done and wrong, or couldn't be done. */
export const PREMIS_OUTCOMES = ["success", "failure", "error"] as const;
export type PremisOutcome = (typeof PREMIS_OUTCOMES)[number];

export type PremisAgentType = "software" | "person" | "organization";

/** One stored content: a PREMIS file object. */
export interface PremisFileObject {
  /** The content's SHA-256 (64 lowercase hex digits): its identifier and its fixity. */
  readonly sha256: string;
  readonly bytes: number;
  /** The file's name as uploaded. */
  readonly originalName?: string;
  /** Its format, when identified: PRONOM's PUID and name. */
  readonly format?: {
    readonly name: string;
    readonly version?: string | null;
    readonly puid?: string | null;
  };
  /** Its media type as Oculus sniffed it, used when no format was identified. */
  readonly mediaType?: string;
  /** Why the format is the media type, when no format is given (default: not identified yet). */
  readonly formatNote?: string;
}

/** A whole of several files (a bag, S-593): a PREMIS representation object. */
export interface PremisRepresentation {
  readonly id: string;
  /** What it holds, by name: how many records, files and bytes. */
  readonly properties: readonly { readonly name: string; readonly value: string }[];
}

export interface PremisAgent {
  /** Oculus's own identifier: `software:oculus`, `user:<uuid>`, `software:siegfried`… */
  readonly id: string;
  readonly name?: string;
  readonly type: PremisAgentType;
  readonly version?: string;
}

export interface PremisEvent {
  /** Unique within the document. */
  readonly id: string;
  readonly type: PremisEventType;
  /** When, as an ISO 8601 date and time. */
  readonly at: string;
  readonly outcome?: PremisOutcome;
  /** What was done, in a sentence (eventDetail). */
  readonly detail?: string;
  /** What was found (eventOutcomeDetailNote). */
  readonly outcomeNote?: string;
  /** The agents, by id, each with its role (LoC "implementer", "executing program"…). */
  readonly agents: readonly { readonly id: string; readonly role?: string }[];
  /** The contents, by SHA-256, each with its role ("source", "outcome"). */
  readonly objects: readonly { readonly sha256: string; readonly role?: string }[];
  /** The representations, by id. */
  readonly representations?: readonly string[];
}

export interface PremisDocument {
  readonly representations?: readonly PremisRepresentation[];
  readonly objects: readonly PremisFileObject[];
  readonly events: readonly PremisEvent[];
  readonly agents: readonly PremisAgent[];
}

/** The identifier types this writer gives, so a reader can tell them apart. */
export const PREMIS_IDENTIFIER_TYPES = Object.freeze({
  object: "SHA-256",
  representation: "Oculus bag",
  event: "Oculus event",
  agent: "Oculus agent",
});

const SHA256 = /^[0-9a-f]{64}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;
const PUID = /^(x-)?fmt\/[0-9]{1,5}$/;
/** True for a code point XML 1.0 can hold (C1 controls left out too). */
function xmlChar(code: number): boolean {
  if (code === 0x09 || code === 0x0a || code === 0x0d) return true;
  if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false;
  if (code >= 0xd800 && code <= 0xdfff) return false; // a lone surrogate
  return code !== 0xfffe && code !== 0xffff;
}

/** The string with every character XML 1.0 can't hold dropped. */
function xmlOnly(value: string): string {
  let out = "";
  for (const ch of value) {
    if (xmlChar(ch.codePointAt(0) ?? 0)) out += ch;
  }
  return out;
}

/** A string as XML text: characters XML can't hold dropped, markup escaped, trimmed and capped. */
function text(value: string, max = 2000): string {
  let clean = xmlOnly(value).trim();
  // Never end on half a surrogate pair after the cap.
  if (clean.length > max) clean = xmlOnly(clean.slice(0, max));
  return clean.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function element(name: string, value: string, max?: number): string {
  return `<${name}>${text(value, max)}</${name}>`;
}

function present(value: string | null | undefined): value is string {
  return typeof value === "string" && xmlOnly(value).trim() !== "";
}

/**
 * Writes the document. Throws a TypeError for input no caller should give
 * (a SHA-256 that isn't one, an unknown event type, a date that isn't ISO
 * 8601, an event linking an agent or object the document doesn't hold), so
 * a bad document is never written.
 */
export function writePremis(document: PremisDocument): string {
  const representations = document.representations ?? [];
  if (document.objects.length + representations.length === 0)
    throw new TypeError("A PREMIS document holds an object.");
  const objectIds = new Set<string>();
  for (const o of document.objects) {
    if (!SHA256.test(o.sha256)) throw new TypeError("An object's SHA-256 isn't one.");
    if (!Number.isSafeInteger(o.bytes) || o.bytes < 0) throw new TypeError("Bad object size.");
    if (objectIds.has(o.sha256)) throw new TypeError("An object is listed twice.");
    objectIds.add(o.sha256);
  }
  const wholeIds = new Set<string>();
  for (const r of representations) {
    if (!present(r.id)) throw new TypeError("A representation has no identifier.");
    if (wholeIds.has(r.id)) throw new TypeError("A representation is listed twice.");
    wholeIds.add(r.id);
  }
  const agentIds = new Set<string>();
  for (const a of document.agents) {
    if (!present(a.id)) throw new TypeError("An agent has no identifier.");
    if (agentIds.has(a.id)) throw new TypeError("An agent is listed twice.");
    agentIds.add(a.id);
  }
  const eventIds = new Set<string>();
  for (const e of document.events) {
    if (!present(e.id) || eventIds.has(e.id))
      throw new TypeError("Event identifiers must be unique.");
    eventIds.add(e.id);
    if (!(PREMIS_EVENT_TYPES as readonly string[]).includes(e.type)) {
      throw new TypeError("Unknown event type.");
    }
    if (!DATE_TIME.test(e.at) || Number.isNaN(Date.parse(e.at))) {
      throw new TypeError("An event's time isn't an ISO 8601 date and time.");
    }
    if (e.outcome !== undefined && !(PREMIS_OUTCOMES as readonly string[]).includes(e.outcome)) {
      throw new TypeError("Unknown event outcome.");
    }
    for (const a of e.agents) {
      if (!agentIds.has(a.id)) throw new TypeError("An event links an agent the document lacks.");
    }
    for (const o of e.objects) {
      if (!objectIds.has(o.sha256)) {
        throw new TypeError("An event links an object the document lacks.");
      }
    }
    for (const id of e.representations ?? []) {
      if (!wholeIds.has(id)) {
        throw new TypeError("An event links a representation the document lacks.");
      }
    }
  }

  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<premis xmlns="http://www.loc.gov/premis/v3" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="3.0">',
  ];
  for (const r of representations) out.push(representationXml(r));
  for (const o of document.objects) out.push(objectXml(o));
  for (const e of document.events) out.push(eventXml(e));
  for (const a of document.agents) out.push(agentXml(a));
  out.push("</premis>", "");
  return out.join("\n");
}

function representationXml(r: PremisRepresentation): string {
  return [
    '  <object xsi:type="representation">',
    `    <objectIdentifier>${element("objectIdentifierType", PREMIS_IDENTIFIER_TYPES.representation)}${element("objectIdentifierValue", r.id, 200)}</objectIdentifier>`,
    ...r.properties.map(
      (p) =>
        `    <significantProperties>${element("significantPropertiesType", p.name, 100)}${element("significantPropertiesValue", p.value, 500)}</significantProperties>`,
    ),
    "  </object>",
  ].join("\n");
}

function objectXml(o: PremisFileObject): string {
  const parts: string[] = ['  <object xsi:type="file">'];
  parts.push(
    `    <objectIdentifier>${element("objectIdentifierType", PREMIS_IDENTIFIER_TYPES.object)}${element("objectIdentifierValue", o.sha256)}</objectIdentifier>`,
  );
  parts.push("    <objectCharacteristics>");
  parts.push(`      ${element("compositionLevel", "0")}`);
  parts.push(
    `      <fixity>${element("messageDigestAlgorithm", "SHA-256")}${element("messageDigest", o.sha256)}${element("messageDigestOriginator", "Oculus")}</fixity>`,
  );
  parts.push(`      ${element("size", String(o.bytes))}`);
  parts.push(`      ${formatXml(o)}`);
  parts.push("    </objectCharacteristics>");
  if (present(o.originalName)) parts.push(`    ${element("originalName", o.originalName, 255)}`);
  parts.push("  </object>");
  return parts.join("\n");
}

function formatXml(o: PremisFileObject): string {
  const f = o.format;
  const name = present(f?.name) ? f.name : present(o.mediaType) ? o.mediaType : "unknown";
  let designation = `<formatDesignation>${element("formatName", name, 200)}`;
  if (present(f?.version)) designation += element("formatVersion", f.version, 60);
  designation += "</formatDesignation>";
  let registry = "";
  if (present(f?.puid) && PUID.test(f.puid)) {
    registry = `<formatRegistry>${element("formatRegistryName", "PRONOM")}${element("formatRegistryKey", f.puid)}${element("formatRegistryRole", "specification")}</formatRegistry>`;
  }
  const note =
    f === undefined
      ? element(
          "formatNote",
          present(o.formatNote) ? o.formatNote : "Not identified yet; the sniffed media type.",
        )
      : "";
  return `<format>${designation}${registry}${note}</format>`;
}

function eventXml(e: PremisEvent): string {
  const parts: string[] = ["  <event>"];
  parts.push(
    `    <eventIdentifier>${element("eventIdentifierType", PREMIS_IDENTIFIER_TYPES.event)}${element("eventIdentifierValue", e.id, 200)}</eventIdentifier>`,
  );
  parts.push(`    ${element("eventType", e.type)}`);
  parts.push(`    ${element("eventDateTime", e.at)}`);
  if (present(e.detail)) {
    parts.push(
      `    <eventDetailInformation>${element("eventDetail", e.detail)}</eventDetailInformation>`,
    );
  }
  if (e.outcome !== undefined) {
    let info = `<eventOutcomeInformation>${element("eventOutcome", e.outcome)}`;
    if (present(e.outcomeNote)) {
      info += `<eventOutcomeDetail>${element("eventOutcomeDetailNote", e.outcomeNote)}</eventOutcomeDetail>`;
    }
    parts.push(`    ${info}</eventOutcomeInformation>`);
  } else if (present(e.outcomeNote)) {
    parts.push(
      `    <eventOutcomeInformation><eventOutcomeDetail>${element("eventOutcomeDetailNote", e.outcomeNote)}</eventOutcomeDetail></eventOutcomeInformation>`,
    );
  }
  for (const a of e.agents) {
    let link = `<linkingAgentIdentifier>${element("linkingAgentIdentifierType", PREMIS_IDENTIFIER_TYPES.agent)}${element("linkingAgentIdentifierValue", a.id, 200)}`;
    if (present(a.role)) link += element("linkingAgentRole", a.role, 100);
    parts.push(`    ${link}</linkingAgentIdentifier>`);
  }
  for (const o of e.objects) {
    let link = `<linkingObjectIdentifier>${element("linkingObjectIdentifierType", PREMIS_IDENTIFIER_TYPES.object)}${element("linkingObjectIdentifierValue", o.sha256)}`;
    if (present(o.role)) link += element("linkingObjectRole", o.role, 100);
    parts.push(`    ${link}</linkingObjectIdentifier>`);
  }
  for (const id of e.representations ?? []) {
    parts.push(
      `    <linkingObjectIdentifier>${element("linkingObjectIdentifierType", PREMIS_IDENTIFIER_TYPES.representation)}${element("linkingObjectIdentifierValue", id, 200)}</linkingObjectIdentifier>`,
    );
  }
  parts.push("  </event>");
  return parts.join("\n");
}

function agentXml(a: PremisAgent): string {
  const parts: string[] = ["  <agent>"];
  parts.push(
    `    <agentIdentifier>${element("agentIdentifierType", PREMIS_IDENTIFIER_TYPES.agent)}${element("agentIdentifierValue", a.id, 200)}</agentIdentifier>`,
  );
  if (present(a.name)) parts.push(`    ${element("agentName", a.name, 200)}`);
  parts.push(`    ${element("agentType", a.type)}`);
  if (present(a.version)) parts.push(`    ${element("agentVersion", a.version, 100)}`);
  parts.push("  </agent>");
  return parts.join("\n");
}
