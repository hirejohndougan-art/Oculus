/**
 * MODS for staff (S-491b): the other half of T-160a's MODS.
 *
 * - `staffDublinCore`: a record the person may view as Dublin Core values,
 *   for `modsFromDublinCore` to write as a staff download. Read from the
 *   template's Dublin Core mapping and from each field that cites a
 *   `dcterms` element itself, staff fields included (the download is for
 *   staff, as the staff EAC-CPF export is).
 * - `readMods` and `modsToDraft`: a MODS 3.x file read safely (`parseXml`:
 *   no DTDs, no entities, bounded) into a draft record's title and fields,
 *   by the MODS elements the template's own fields cite (`standards` with
 *   standard `mods`, as the `mods-item` template's do). What the template
 *   has no field for is said in `notices`, never dropped quietly; a value
 *   the field refuses is left out, with a notice.
 *
 * Pure: no reading, no clock. Part of the `@oculus/core/mods` entry point,
 * so the one-request start-up and the admin never load it.
 */
import type { DublinCoreValues } from "./public-output.js";
import { isDublinCoreTerm, type DublinCoreEntry, type DublinCoreTerm } from "./dublin-core.js";
import { isEdtf } from "./edtf.js";
import { issue, type Validated } from "./issues.js";
import { withoutBadText } from "./plain-data.js";
import { newRecordId } from "./record-id.js";
import { MAX_TITLE_LENGTH, validateRecord, type FieldValue, type RecordKind } from "./records.js";
import { reportCellText } from "./report.js";
import {
  MAX_LONG_TEXT_LENGTH,
  MAX_SHORT_TEXT_LENGTH,
  MAX_TEXT_LENGTH,
  checkRecordAgainstTemplate,
  type FieldDefinition,
  type FieldTemplate,
} from "./templates.js";
import { parseXml, type XmlElement } from "./xml-tree.js";

const MODS_NS = "http://www.loc.gov/mods/v3";

/** The largest MODS file read: one description is small. */
export const MAX_MODS_BYTES = 5 * 1024 * 1024;
/** At most this many notices. */
export const MAX_MODS_NOTICES = 200;
/** At most this many values kept for one element. */
const MAX_VALUES = 500;
/** The longest text kept from one element, in characters. */
const MAX_ELEMENT_TEXT = 100_000;

// ---------------------------------------------------------------------------
// A record as Dublin Core, for the staff download.

/** What `staffDublinCore` reads of a record. */
export interface RecordForMods {
  readonly title: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

/**
 * The record's Dublin Core values: its title, each mapped field's values,
 * and each field citing a `dcterms` element that the mapping doesn't
 * already map. Every value as text a person reads (a term's label, a
 * link's label, a measurement in words). Never throws.
 */
export function staffDublinCore(
  record: RecordForMods,
  template: FieldTemplate,
  entries: readonly DublinCoreEntry[] = [],
): DublinCoreValues {
  const out = new Map<DublinCoreTerm, string[]>();
  const add = (term: DublinCoreTerm, values: readonly string[]) => {
    if (values.length === 0) return;
    const list = out.get(term);
    if (list === undefined) out.set(term, [...values]);
    else list.push(...values);
  };
  add(
    "title",
    [record.title.trim()].filter((t) => t !== ""),
  );
  const byKey = new Map(template.fields.map((f) => [f.key, f] as const));
  const textsOf = (field: FieldDefinition): string[] => {
    const value = Object.hasOwn(record.fields, field.key) ? record.fields[field.key] : undefined;
    if (value === undefined || value === null) return [];
    const values = Array.isArray(value) ? (value as unknown[]) : [value];
    const cellField = {
      key: field.key,
      label: field.label,
      kind: field.kind,
      ...(field.options === undefined ? {} : { options: field.options }),
    };
    return values
      .map((v) => {
        try {
          return reportCellText(cellField, v);
        } catch {
          return "";
        }
      })
      .filter((t) => t !== "")
      .slice(0, MAX_VALUES);
  };
  const done = new Set<string>();
  for (const entry of entries) {
    const field = byKey.get(entry.field);
    if (field === undefined || !isDublinCoreTerm(entry.term) || entry.term === "title") continue;
    done.add(field.key);
    add(entry.term, textsOf(field));
  }
  for (const field of template.fields) {
    if (done.has(field.key)) continue;
    const cited = field.standards?.find((s) => s.standard === "dcterms")?.element;
    if (cited === undefined || !isDublinCoreTerm(cited) || cited === "title") continue;
    add(cited, textsOf(field));
  }
  return Object.freeze(Object.fromEntries(out));
}

// ---------------------------------------------------------------------------
// Reading a MODS file.

export interface ModsNotice {
  readonly code: string;
  readonly message: string;
}

/** A MODS file read: its title and each element's values by path. */
export interface ModsRead {
  /** The first `titleInfo` without a type: non-sort words, title, subtitle, part number and name. */
  readonly title?: string;
  /**
   * Values by element path from `mods`, as templates cite them: a child
   * (`abstract`, `name`), a child with its type (`relatedItem type="host"`)
   * and a grandchild (`originInfo/dateIssued`, `subject/topic`).
   */
  readonly values: ReadonlyMap<string, readonly string[]>;
  /** `physicalDescription/internetMediaType`'s first value, when it is a media type. */
  readonly mediaType?: string;
  readonly notices: readonly ModsNotice[];
}

function kids(e: XmlElement): XmlElement[] {
  return e.children.filter((c): c is XmlElement => typeof c !== "string");
}

function rawText(e: XmlElement): string {
  return e.children.map((c) => (typeof c === "string" ? c : ` ${rawText(c)} `)).join("");
}

function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  return text
    .slice(0, max)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trim();
}

function line(text: string): string {
  return cut(withoutBadText(text).replace(/\s+/g, " ").trim(), MAX_ELEMENT_TEXT);
}

function attr(e: XmlElement, name: string): string | undefined {
  return e.attributes.find((a) => a.name === name && a.ns === "")?.value;
}

/** An element's text as one value: a name's parts, a related item's title, or all its text. */
function elementText(e: XmlElement): string {
  if (e.name === "name") {
    const parts = kids(e)
      .filter((k) => k.name === "namePart")
      .map((k) => line(rawText(k)))
      .filter((t) => t !== "");
    if (parts.length > 0) return parts.join(", ");
  }
  if (e.name === "relatedItem") {
    const title = kids(e)
      .filter((k) => k.name === "titleInfo")
      .flatMap((t) => kids(t).filter((k) => k.name === "title"))[0];
    if (title !== undefined) return line(rawText(title));
  }
  return line(rawText(e));
}

function titleOf(e: XmlElement): string {
  const part = (name: string) =>
    kids(e)
      .filter((k) => k.name === name)
      .map((k) => line(rawText(k)))
      .filter((t) => t !== "")
      .join(" ");
  const title = [part("nonSort"), part("title")].filter((t) => t !== "").join(" ");
  const sub = part("subTitle");
  const main = sub === "" ? title : `${title}: ${sub}`;
  // Which part of a larger work it is: without it two volumes have one title.
  const which = [part("partNumber"), part("partName")].filter((t) => t !== "").join(", ");
  return which === "" || main === "" ? main + which : `${main}. ${which}`;
}

const MEDIA_TYPE = /^[a-z]+\/[a-z0-9][a-z0-9.+-]*$/;

/**
 * A MODS file (a `mods` record, or the first of a `modsCollection`, said in
 * a notice when there are more) read into its title and values. Refused when
 * it isn't well-formed safe XML, isn't MODS, or is over `MAX_MODS_BYTES`.
 * Never throws.
 */
export function readMods(input: string | Uint8Array): Validated<ModsRead> {
  try {
    const size = typeof input === "string" ? Buffer.byteLength(input, "utf8") : input.byteLength;
    if (size > MAX_MODS_BYTES) {
      return { ok: false, issues: [issue([], "too_large", "A MODS file is at most 5 MB.")] };
    }
    const parsed = parseXml(input);
    if (!parsed.ok) return parsed;
    const notices: ModsNotice[] = [];
    const notice = (code: string, message: string) => {
      if (notices.length < MAX_MODS_NOTICES) notices.push(Object.freeze({ code, message }));
    };
    let root = parsed.value;
    if (root.ns === MODS_NS && root.name === "modsCollection") {
      const records = kids(root).filter((k) => k.ns === MODS_NS && k.name === "mods");
      const first = records[0];
      if (first === undefined) {
        return {
          ok: false,
          issues: [issue([], "empty_collection", "This MODS collection holds no records.")],
        };
      }
      if (records.length > 1) {
        notice(
          "more_records",
          `The file holds ${String(records.length)} MODS records; only the first is imported.`,
        );
      }
      root = first;
    }
    if (root.ns !== MODS_NS || root.name !== "mods") {
      return {
        ok: false,
        issues: [
          issue(
            [],
            "not_mods",
            "This isn't a MODS file (its root element or namespace is another).",
          ),
        ],
      };
    }
    const values = new Map<string, string[]>();
    const put = (path: string, text: string) => {
      if (text === "") return;
      const list = values.get(path);
      if (list === undefined) values.set(path, [text]);
      else if (list.length < MAX_VALUES) list.push(text);
    };
    let title: string | undefined;
    for (const child of kids(root)) {
      if (child.ns !== MODS_NS) continue;
      const type = attr(child, "type");
      if (child.name === "titleInfo" && type === undefined && title === undefined) {
        const t = titleOf(child);
        if (t !== "") {
          title = t;
          continue;
        }
      }
      const text = elementText(child);
      put(child.name, text);
      if (type !== undefined) put(`${child.name} type="${type}"`, text);
      for (const grandchild of kids(child)) {
        if (grandchild.ns !== MODS_NS) continue;
        put(`${child.name}/${grandchild.name}`, elementText(grandchild));
      }
    }
    const media = values.get("physicalDescription/internetMediaType")?.[0]?.toLowerCase();
    return {
      ok: true,
      value: Object.freeze({
        ...(title === undefined ? {} : { title: cut(title, MAX_TITLE_LENGTH) }),
        values,
        ...(media !== undefined && MEDIA_TYPE.test(media) ? { mediaType: media } : {}),
        notices,
      }),
    };
  } catch {
    return { ok: false, issues: [issue([], "unreadable", "The file could not be read as MODS.")] };
  }
}

// ---------------------------------------------------------------------------
// A read file as a draft record.

/** The kinds a MODS file is imported as (an agent is EAC-CPF's, T-136b). */
export const MODS_IMPORT_KINDS: readonly RecordKind[] = [
  "digital_asset",
  "object",
  "archival_unit",
  "place",
  "event",
];

/** A draft record from a MODS file: what `createRecord` takes, and what was left out. */
export interface ModsDraft {
  readonly kind: RecordKind;
  readonly title: string;
  readonly fields: Readonly<Record<string, FieldValue>>;
  /** A digital asset's media type: the file's, or `application/octet-stream`. */
  readonly mediaType?: string;
  /** An archival unit's level: `item`, a MODS record describing one thing. */
  readonly level?: "item";
  readonly notices: readonly ModsNotice[];
}

/** The field kinds filled from a file's text. */
const FILLED_KINDS: ReadonlySet<string> = new Set([
  "text",
  "long_text",
  "controlled_term",
  "place",
  "link",
  "date",
  "list",
]);

/** Paths that are read but never need a field: the title, and the description's own control data. */
const NOT_FOR_FIELDS = new Set(["titleInfo", "recordInfo"]);

/**
 * The draft for the template and kind: each field citing a MODS element
 * gets that element's values, made into the field's kind (text, long text,
 * a term's label, a place's name, a link, an EDTF date, a list choice).
 * An element feeds only the first field citing it. Never throws.
 */
export function modsToDraft(read: ModsRead, template: FieldTemplate, kind: RecordKind): ModsDraft {
  const fields: Record<string, FieldValue> = {};
  const notices: ModsNotice[] = [...read.notices];
  const notice = (code: string, message: string) => {
    if (notices.length < MAX_MODS_NOTICES) notices.push(Object.freeze({ code, message }));
  };
  const used = new Set<string>();
  for (const field of template.fields) {
    const path = field.standards?.find((s) => s.standard === "mods")?.element;
    if (path === undefined || used.has(path)) continue;
    const texts = read.values.get(path);
    if (texts === undefined || texts.length === 0) continue;
    used.add(path);
    if (!FILLED_KINDS.has(field.kind)) {
      notice(
        "not_imported",
        `${field.label}: "${cut(texts.join("; "), 300)}" (${path}) is entered by hand.`,
      );
      continue;
    }
    const made: FieldValue[] = [];
    for (const text of texts) {
      switch (field.kind) {
        case "text":
          made.push(cut(text, field.maxLength ?? MAX_TEXT_LENGTH));
          break;
        case "long_text":
          made.push(cut(text, field.maxLength ?? MAX_LONG_TEXT_LENGTH));
          break;
        case "controlled_term":
        case "place":
          made.push({ label: cut(text, MAX_SHORT_TEXT_LENGTH) });
          break;
        case "link":
          made.push({ url: text });
          break;
        case "date":
          if (isEdtf(text)) made.push(text);
          else notice("date_not_edtf", `"${cut(text, 100)}" (${path}) isn't an EDTF date.`);
          break;
        case "list": {
          const lower = text.toLowerCase();
          const option = field.options?.find(
            (o) => o.value.toLowerCase() === lower || o.label.toLowerCase() === lower,
          );
          if (option !== undefined) made.push(option.value);
          else
            notice("no_choice", `"${cut(text, 100)}" (${path}) isn't a choice of ${field.label}.`);
          break;
        }
      }
    }
    if (made.length === 0) continue;
    if (field.repeatable) {
      fields[field.key] = made;
    } else if (field.kind === "long_text" && made.every((m) => typeof m === "string")) {
      fields[field.key] = cut(made.join("\n\n"), field.maxLength ?? MAX_LONG_TEXT_LENGTH);
    } else {
      fields[field.key] = made[0] ?? null;
      if (made.length > 1) {
        notice("more_values", `${field.label} holds one value; the file's first is imported.`);
      }
    }
  }
  const topOf = (path: string) => path.split(/[/ ]/)[0] ?? path;
  const whole = (path: string) => !path.includes("/");
  for (const [path, texts] of read.values) {
    if (used.has(path) || NOT_FOR_FIELDS.has(topOf(path))) continue;
    // An element imported whole holds its parts; one imported by a part is said by its other parts.
    const handled = [...used].some((u) => topOf(u) === topOf(path) && (whole(u) || whole(path)));
    if (handled) continue;
    const top = topOf(path);
    if (whole(path) && [...read.values.keys()].some((k) => k.startsWith(`${top}/`))) continue;
    notice(
      "no_field",
      `${path}: "${cut(texts.join("; "), 300)}" (the template has no field for it).`,
    );
  }
  const title = read.title ?? "";
  const extras = {
    ...(kind === "digital_asset"
      ? { mediaType: read.mediaType ?? "application/octet-stream" }
      : {}),
    ...(kind === "archival_unit" ? { level: "item" as const } : {}),
  };
  // Every value is checked as the service will check the draft: one the
  // template refuses is left out, with a notice, never saved half-right.
  const probe = validateRecord({
    kind,
    id: newRecordId(),
    title: title === "" ? "Untitled" : title,
    organizationId: template.organizationId,
    templateKey: template.key,
    createdAt: "2000-01-01T00:00:00.000Z",
    updatedAt: "2000-01-01T00:00:00.000Z",
    fields,
    ...extras,
  });
  const refused = new Set<string>();
  if (!probe.ok) {
    for (const i of probe.issues) if (i.path[0] === "fields") refused.add(String(i.path[1]));
  } else {
    for (const i of checkRecordAgainstTemplate(probe.value, template)) {
      if (i.path[0] === "fields" && typeof i.path[1] === "string" && i.code !== "required") {
        refused.add(i.path[1]);
      }
    }
  }
  for (const key of refused) {
    if (!Object.hasOwn(fields, key)) continue;
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- keys from the template's own field list
    delete fields[key];
    notice(
      "value_refused",
      `The file's value for "${key}" doesn't fit the template's field, so it isn't imported.`,
    );
  }
  return Object.freeze({
    kind,
    title,
    fields: Object.freeze(fields),
    ...extras,
    notices: Object.freeze(notices),
  });
}
