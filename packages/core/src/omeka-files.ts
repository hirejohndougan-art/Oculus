/**
 * Bringing files over from Omeka S, files only (T-121, D-529): what a copied
 * Omeka media's new scan record is called and what it keeps of Omeka's
 * rights. Pure: the server reads Omeka and makes the records.
 *
 * **Rights** (Q-29 is John's to settle, so this is a setting): by default
 * (`note`) Omeka's rights words are kept as a rights note: the template's
 * `omeka_rights` text field if it has one, else a `Rights (from Omeka): …`
 * line in its staff-only notes field. Nothing is turned into a rights
 * statement, so a copied scan can't be published until someone chooses
 * one. With `statement`, an Omeka rights value that is already an accepted
 * rights address, or a text the setting maps to one, becomes the scan's
 * rights statement (`{ uri, note? }`, the words kept as its note); anything
 * else is still kept as a note.
 */
import type { JsonValue } from "./plain-data.js";
import { OMEKA_RIGHTS_NOTE_FIELD, OMEKA_STAFF_NOTES_FIELD } from "./omeka-mapping.js";
import type { OmekaMedia, OmekaResourceShape } from "./omeka-resources.js";
import { MAX_RIGHTS_NOTE_LENGTH, normalizeRightsUri } from "./rights.js";
import type { FieldTemplate } from "./templates.js";

export const OMEKA_FILE_RIGHTS_MODES = ["note", "statement"] as const;
export type OmekaFileRightsMode = (typeof OMEKA_FILE_RIGHTS_MODES)[number];

/** How a copied file's rights are kept. */
export interface OmekaFileRightsSetting {
  readonly mode: OmekaFileRightsMode;
  /** `statement` only: rights words (as Omeka has them) to statement addresses. */
  readonly statements?: Readonly<Record<string, string>>;
}

export const DEFAULT_OMEKA_FILE_RIGHTS: OmekaFileRightsSetting = Object.freeze({ mode: "note" });

/** The longest title a copied file's record gets. */
export const MAX_OMEKA_FILE_TITLE = 200;
/** The most statements a setting may map. */
const MAX_STATEMENTS = 100;

/** Reads a rights setting a request sent; undefined when it isn't one. */
export function readOmekaFileRights(input: unknown): OmekaFileRightsSetting | undefined {
  if (input === undefined) return DEFAULT_OMEKA_FILE_RIGHTS;
  if (typeof input !== "object" || input === null || Array.isArray(input)) return undefined;
  const mode = (input as { mode?: unknown }).mode;
  if (mode !== "note" && mode !== "statement") return undefined;
  const raw = (input as { statements?: unknown }).statements;
  if (raw === undefined) return Object.freeze({ mode });
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return undefined;
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > MAX_STATEMENTS) return undefined;
  const statements: Record<string, string> = {};
  for (const [words, uri] of entries) {
    if (words.length === 0 || words.length > 500 || typeof uri !== "string") return undefined;
    const checked = normalizeRightsUri(uri);
    if (!checked.ok) return undefined;
    statements[words] = checked.value.uri;
  }
  return Object.freeze({ mode, statements: Object.freeze(statements) });
}

const firstText = (r: OmekaResourceShape, term: string): string | undefined => {
  for (const v of r.values[term] ?? []) {
    if (!v.public) continue;
    if (v.kind === "literal" && v.text.trim() !== "") return v.text.trim();
    if (v.kind === "uri" && (v.label ?? "").trim() !== "") return (v.label ?? "").trim();
  }
  return undefined;
};

/** Line breaks of any kind. */
const BREAKS = new RegExp("[\\t\\n\\r\\u2028\\u2029]+", "gu");

/** One line, at most `MAX_OMEKA_FILE_TITLE` characters. */
function oneLine(text: string): string {
  const flat = text.replace(BREAKS, " ").trim();
  // By code point, so a character outside the BMP is never cut in two.
  return Array.from(flat).slice(0, MAX_OMEKA_FILE_TITLE).join("");
}

/** The copied file's record title: the media's title, its file's name, or its number. */
export function omekaFileTitle(media: OmekaMedia): string {
  const title =
    media.title ??
    firstText(media, "dcterms:title") ??
    (media.ingester === "upload" ? media.source : undefined) ??
    media.filename;
  const line = title === undefined ? "" : oneLine(title);
  return line === "" ? `Omeka media ${String(media.id)}` : line;
}

/** Whether a media has an original Oculus can copy (an uploaded or fetched file). */
export function omekaFileCopyable(media: OmekaMedia): boolean {
  return (
    media.originalUrl !== undefined && (media.ingester === "upload" || media.ingester === "url")
  );
}

/** The public rights values of the media, else of its item. */
function rightsValues(
  media: OmekaMedia,
  item: OmekaResourceShape | undefined,
): { words: string[]; uris: string[] } {
  const read = (r: OmekaResourceShape) => {
    const words: string[] = [];
    const uris: string[] = [];
    for (const v of r.values["dcterms:rights"] ?? []) {
      if (!v.public) continue;
      if (v.kind === "literal" && v.text.trim() !== "") words.push(v.text.trim());
      if (v.kind === "uri") {
        uris.push(v.uri);
        if ((v.label ?? "").trim() !== "") words.push((v.label ?? "").trim());
      }
    }
    return { words, uris };
  };
  const own = read(media);
  return own.words.length + own.uris.length > 0 || item === undefined ? own : read(item);
}

export interface OmekaFileRights {
  /** Fields to give the new record. */
  readonly fields: Readonly<Record<string, JsonValue>>;
  /** How Omeka's rights were kept: as the statement, a note, or not at all (none, or no field). */
  readonly kept: "statement" | "note" | "none";
}

/** What the copied file's record keeps of Omeka's rights (see the module header). */
export function omekaFileRights(
  media: OmekaMedia,
  item: OmekaResourceShape | undefined,
  template: FieldTemplate,
  setting: OmekaFileRightsSetting = DEFAULT_OMEKA_FILE_RIGHTS,
): OmekaFileRights {
  const { words, uris } = rightsValues(media, item);
  const cap = (t: string): string => Array.from(t).slice(0, MAX_RIGHTS_NOTE_LENGTH).join("");
  const text = cap([...words, ...uris.filter((u) => !words.includes(u))].join("; "));
  if (text === "") return { fields: {}, kept: "none" };
  const has = (key: string, kinds: readonly string[]) =>
    template.fields.find((f) => f.key === key && kinds.includes(f.kind));
  if (setting.mode === "statement" && has("rights", ["rights"]) !== undefined) {
    for (const uri of uris) {
      const checked = normalizeRightsUri(uri);
      if (checked.ok) {
        const note = cap(words.join("; "));
        return {
          fields: {
            rights: note === "" ? { uri: checked.value.uri } : { uri: checked.value.uri, note },
          },
          kept: "statement",
        };
      }
    }
    const wanted = new Map(
      Object.entries(setting.statements ?? {}).map(
        ([w, u]) => [w.trim().toLowerCase(), u] as const,
      ),
    );
    for (const w of words) {
      const uri = wanted.get(w.toLowerCase());
      if (uri !== undefined)
        return { fields: { rights: { uri, note: cap(w) } }, kept: "statement" };
    }
  }
  const noteField = has(OMEKA_RIGHTS_NOTE_FIELD, ["text", "long_text"]);
  if (noteField !== undefined) {
    return { fields: { [noteField.key]: noteField.repeatable ? [text] : text }, kept: "note" };
  }
  const staff = template.fields.find(
    (f) =>
      f.key === OMEKA_STAFF_NOTES_FIELD &&
      f.visibility === "staff" &&
      !f.repeatable &&
      (f.kind === "long_text" || f.kind === "text"),
  );
  if (staff !== undefined) {
    return { fields: { [staff.key]: `Rights (from Omeka): ${text}` }, kept: "note" };
  }
  return { fields: {}, kept: "none" };
}
