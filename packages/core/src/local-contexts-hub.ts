/**
 * A Local Contexts Hub project's Labels and Notices, read into a record's
 * list (T-173c, D-601). Pure: the server asks the Hub (api
 * `local-contexts-api.ts`) and this turns its reply into the
 * `{ code, community, text, language, projectId }` entries a record's list
 * takes (`@oculus/core/cultural-labels`), which staff look over and save.
 *
 * The Hub's reply is untrusted. Only these fields are read (S-612: the names
 * are the ones Local Contexts' own API guide lists, read 2026-12-23, first;
 * the older spelling its wiki shows is still taken): the project's
 * `unique_id` and `title`; its Labels in `tk_labels` and `bc_labels` (older:
 * `tklabels`, `bclabels`), each with `label_type`, `name`, `community` (a
 * name, or `{ name }`), `label_text` (older: `default_text`) and
 * `language_tag`; its Notices in `notice`, each with `notice_type` or
 * `name`. A Label is matched to Oculus's code by its type, else by its name
 * ("TK Seasonal", with or without its short form in brackets): a community
 * may give a Label a name of its own. Anything not matched is named back so
 * staff can add it by hand; nothing else from the reply (icons, addresses,
 * people) is kept.
 */
import { CULTURAL_LABEL_KINDS, MAX_LABEL_TEXT, MAX_RECORD_LABELS } from "./cultural-labels.js";
import type { CulturalLabelInput } from "./cultural-labels.js";

/** The Hub's hosts: its live service and its sandbox for trying it. */
export const HUB_HOSTS = Object.freeze({
  live: "localcontextshub.org",
  sandbox: "sandbox.localcontextshub.org",
});
export type HubHost = keyof typeof HUB_HOSTS;

/** The most a Hub reply may be, in bytes. */
export const MAX_HUB_REPLY_BYTES = 512 * 1024;

/** A Hub project ID: a UUID as the Hub writes them (lowercase), or the same with capitals. */
const PROJECT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** The project ID, lowercased, when it is one; undefined otherwise. */
export function hubProjectId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const id = value.trim();
  return PROJECT_ID.test(id) ? id.toLowerCase() : undefined;
}

/**
 * The header a Hub API key goes in. The guide says v2 needs a key but not
 * where it goes; `npm run hub:check` tries it with a person's own key (S-612).
 */
export const HUB_KEY_HEADER = "x-api-key";

/**
 * The Hub address for one project (v2 of its API, the default since
 * 2025-02-10). The path is the one GBIF's guide for Local Contexts projects
 * gives; Local Contexts' own guide names the root only (S-612).
 */
export function hubProjectUrl(projectId: string, host: HubHost = "live"): URL {
  const id = hubProjectId(projectId);
  if (id === undefined) throw new TypeError("not a Hub project ID");
  return new URL(`https://${HUB_HOSTS[host]}/api/v2/projects/${id}/`);
}

export interface HubProjectLabels {
  readonly projectId: string;
  /** The project's title on the Hub, one line, at most 300 characters; empty when it has none. */
  readonly title: string;
  /** Ready for the record's list, in the Hub's order: Notices, TK Labels, then BC Labels. */
  readonly labels: readonly CulturalLabelInput[];
  /** Names the Hub gave that aren't Oculus's Labels or Notices (at most 20, each one line). */
  readonly unmatched: readonly string[];
}

const NOTICE_TYPES: ReadonlyMap<string, string> = new Map([
  ["traditional_knowledge", "notice_tk"],
  ["tk", "notice_tk"],
  ["biocultural", "notice_bc"],
  ["bc", "notice_bc"],
  ["attribution_incomplete", "notice_attribution_incomplete"],
  ["open_to_collaborate", "notice_open_to_collaboration"],
  ["open_to_collaboration", "notice_open_to_collaboration"],
]);

/** A name compared without case, brackets, punctuation or extra spaces. */
function plain(name: string): string {
  return name
    .replace(/\([^)]*\)/gu, " ")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const BY_NAME: ReadonlyMap<string, string> = new Map(
  CULTURAL_LABEL_KINDS.flatMap((k) => {
    const names = [[plain(k.name), k.code] as const];
    if (k.family === "notice") {
      // "Traditional Knowledge Notice" is also "Traditional Knowledge" on the Hub.
      names.push([plain(k.name.replace(/ Notice$/u, "")), k.code] as const);
    }
    return names;
  }),
);
// The Hub's own Notice names.
const NOTICE_NAMES: ReadonlyMap<string, string> = new Map([
  ["tk notice", "notice_tk"],
  ["bc notice", "notice_bc"],
  ["open to collaborate", "notice_open_to_collaboration"],
  ["open to collaboration notice", "notice_open_to_collaboration"],
]);

/** `label_type` without its family and with one spelling of "community", so types and codes compare. */
function plainType(type: string): string {
  return plain(type.replace(/_/gu, " "))
    .replace(/^(?:tk|bc) /u, "")
    .replace(/\bcommunity\b/gu, "communities");
}

/** Oculus's code by family and Label type ("tk seasonal"), from the codes themselves. */
const BY_TYPE: ReadonlyMap<string, string> = new Map(
  CULTURAL_LABEL_KINDS.filter((k) => k.family !== "notice").map((k) => [
    `${k.family} ${plainType(k.code)}`,
    k.code,
  ]),
);
/** Shorter forms a type may take, which can only mean one Label. */
const TYPE_ALIASES: ReadonlyMap<string, string> = new Map([
  ["commercialization", "open to commercialization"],
  ["commercial", "open to commercialization"],
  ["collaboration", "open to collaboration"],
  ["research", "research use"],
]);

function labelByType(family: "tk" | "bc", type: string): string | undefined {
  const plainOne = plainType(type);
  return BY_TYPE.get(`${family} ${TYPE_ALIASES.get(plainOne) ?? plainOne}`);
}

/** Text on one line, control characters gone, at most `max` characters. */
function oneLine(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f\s]+/gu, " ").trim();
  return Array.from(text).slice(0, max).join("").trim();
}

/** Wording: newlines kept, other control characters gone, at most MAX_LABEL_TEXT characters. */
function wording(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value
    .normalize("NFC")
    .replace(/\r\n?/gu, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu, "")
    .trim();
  return Array.from(text).slice(0, MAX_LABEL_TEXT).join("").trim();
}

const LANGUAGE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8}){0,4}$/u;

function field(obj: Readonly<Record<string, unknown>>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (Object.hasOwn(obj, key)) return obj[key];
  }
  return undefined;
}

function list(obj: Readonly<Record<string, unknown>>, ...keys: string[]): readonly unknown[] {
  const value = field(obj, ...keys);
  return Array.isArray(value) ? value.slice(0, 100) : [];
}

const isObject = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The Labels and Notices of the Hub's reply for `projectId`, or undefined
 * when the reply isn't that project (another ID, or not a project at all).
 */
export function labelsFromHubProject(
  reply: unknown,
  projectId: string,
): HubProjectLabels | undefined {
  const id = hubProjectId(projectId);
  if (id === undefined || !isObject(reply)) return undefined;
  if (hubProjectId(field(reply, "unique_id", "project_id", "id")) !== id) return undefined;
  const labels: CulturalLabelInput[] = [];
  const unmatched: string[] = [];
  const seen = new Set<string>();
  const add = (code: string | undefined, name: string, raw: Readonly<Record<string, unknown>>) => {
    if (code === undefined) {
      if (name !== "" && unmatched.length < MAX_RECORD_LABELS && !unmatched.includes(name)) {
        unmatched.push(name);
      }
      return;
    }
    const kind = CULTURAL_LABEL_KINDS.find((k) => k.code === code);
    if (kind === undefined) return;
    const who = field(raw, "community");
    let community = oneLine(isObject(who) ? field(who, "name") : who, 200);
    // A Label names its community; the project's title stands in when the Hub gives none.
    if (community === "" && kind.family !== "notice") community = oneLine(reply.title, 200);
    if (community === "" && kind.family !== "notice") {
      if (unmatched.length < MAX_RECORD_LABELS) unmatched.push(name);
      return;
    }
    const text = wording(field(raw, "label_text", "default_text"));
    const tag = field(raw, "language_tag");
    const language = text !== "" && typeof tag === "string" && LANGUAGE_TAG.test(tag) ? tag : null;
    const key = `${code}\u0000${community.toLowerCase()}`;
    if (seen.has(key) || labels.length >= MAX_RECORD_LABELS) return;
    seen.add(key);
    labels.push(Object.freeze({ code, community, text, language, projectId: id }));
  };
  for (const raw of list(reply, "notice", "notices")) {
    if (!isObject(raw)) continue;
    const name = oneLine(field(raw, "name"), 200);
    const type = oneLine(field(raw, "notice_type"), 60).toLowerCase();
    add(NOTICE_TYPES.get(type) ?? NOTICE_NAMES.get(plain(name)) ?? noticeByName(name), name, raw);
  }
  for (const [family, keys] of [
    ["tk", ["tk_labels", "tklabels"]],
    ["bc", ["bc_labels", "bclabels"]],
  ] as const) {
    for (const raw of list(reply, ...keys)) {
      if (!isObject(raw)) continue;
      const name = oneLine(field(raw, "name"), 200);
      const type = oneLine(field(raw, "label_type"), 60);
      const code = labelByType(family, type) ?? BY_NAME.get(plain(name));
      add(code?.startsWith(`${family}_`) === true ? code : undefined, name, raw);
    }
  }
  return Object.freeze({
    projectId: id,
    title: oneLine(reply.title, 300),
    labels: Object.freeze(labels),
    unmatched: Object.freeze(unmatched),
  });
}

function noticeByName(name: string): string | undefined {
  const code = BY_NAME.get(plain(name));
  return code?.startsWith("notice_") === true ? code : undefined;
}
