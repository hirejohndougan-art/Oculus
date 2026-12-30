/**
 * Which fields a site's public pages leave out (T-082, D-026, D-164): for
 * each record template of the organization, the keys of the public fields
 * that site hides. Pure: the service stores it (a draft, then live, D-149)
 * and the public output leaves those fields out on that site (T-082b).
 *
 * The document is `{ hidden: { <template key>: [<field key>, …] } }`.
 *
 * - **The toggle only narrows** (D-026). Hiding is the only thing it can
 *   say: there is no "shown" list, so no setting here can make a staff
 *   field public. Naming a staff field is refused when saved
 *   (`staff_field`: it is never on a public page, so there is nothing to
 *   hide), as is naming a template or field the organization doesn't have
 *   (`unknown_template`, `unknown_field`).
 * - **Rights always show.** The `rights` field can't be hidden
 *   (`rights_always_shown`): an object, archival unit or digital asset is
 *   published only with its rights statement (D-016, `rights_not_mapped`),
 *   so hiding it would take the record off the site rather than the field.
 * - **Canonical.** Each list is sorted and holds each key once (a repeat is
 *   refused, `duplicate_field`); a template with nothing hidden is left
 *   out. Unknown keys anywhere are refused.
 * - **Limits.** At most `MAX_FIELD_DISPLAY_TEMPLATES` templates and
 *   `MAX_HIDDEN_FIELDS` field keys in all; the plain-data reader's limits
 *   come first.
 *
 * `fieldDisplayIssues` is the strict check a save makes against the
 * organization's templates as they are now. `applicableFieldDisplay` is
 * the lenient one publishing and reading use: a template changed since the
 * draft was saved (a field removed or made staff) drops the names that no
 * longer apply instead of blocking the publish, since hiding them would
 * change nothing; `rights` is dropped the same way.
 */
import { isPlainObject, issue, type Issue, type Validated } from "./issues.js";
import { IssueList, readPlainData } from "./plain-data.js";
import { isTemplateKey } from "./records.js";
import { RIGHTS_FIELD_KEY } from "./rights.js";
import { isFieldKey, type FieldTemplate } from "./templates.js";

/** The most templates a site's document may name. */
export const MAX_FIELD_DISPLAY_TEMPLATES = 200;
/** The most field keys it may hide, over all templates. */
export const MAX_HIDDEN_FIELDS = 2000;

export interface SiteFieldDisplay {
  /** Template key → the sorted keys of the public fields the site hides. */
  readonly hidden: Readonly<Record<string, readonly string[]>>;
}

/** A site that hides nothing. */
export const EMPTY_FIELD_DISPLAY: SiteFieldDisplay = Object.freeze({
  hidden: Object.freeze({}),
});

const LIMITS = {
  maxDepth: 3,
  // A template counts twice: its key and its list (S-1922).
  maxValues: MAX_HIDDEN_FIELDS + 2 * MAX_FIELD_DISPLAY_TEMPLATES + 10,
  maxStringLength: 64,
  maxKeyLength: 64,
  maxTotalChars: (MAX_HIDDEN_FIELDS + MAX_FIELD_DISPLAY_TEMPLATES) * 70,
};

function frozen(hidden: Record<string, string[]>): SiteFieldDisplay {
  const out: Record<string, readonly string[]> = {};
  for (const key of Object.keys(hidden).sort()) {
    const list = hidden[key] ?? [];
    if (list.length > 0) out[key] = Object.freeze([...list].sort());
  }
  return Object.freeze({ hidden: Object.freeze(out) });
}

/**
 * Checks a site's field display document (untrusted) for its shape only and
 * returns a frozen, canonical copy, or every problem. Never throws.
 */
export function validateSiteFieldDisplay(input: unknown): Validated<SiteFieldDisplay> {
  try {
    const readIssues = new IssueList(20);
    const data = readPlainData(input, [], LIMITS, readIssues);
    if (data === undefined) return { ok: false, issues: readIssues.items };
    if (!isPlainObject(data)) {
      return {
        ok: false,
        issues: [issue([], "not_an_object", "A site's field display is { hidden }.")],
      };
    }
    const issues: Issue[] = [];
    for (const key of Object.keys(data)) {
      if (key !== "hidden") {
        issues.push(issue([key], "unknown_key", `"${key}" isn't part of a site's field display.`));
      }
    }
    const given = data.hidden ?? {};
    if (!isPlainObject(given)) {
      issues.push(
        issue(["hidden"], "not_an_object", "hidden is { <template key>: [<field key>, …] }."),
      );
      return { ok: false, issues };
    }
    const templates = Object.keys(given);
    if (templates.length > MAX_FIELD_DISPLAY_TEMPLATES) {
      return {
        ok: false,
        issues: [
          issue(
            ["hidden"],
            "too_many",
            `At most ${String(MAX_FIELD_DISPLAY_TEMPLATES)} templates can have hidden fields.`,
          ),
        ],
      };
    }
    const out: Record<string, string[]> = {};
    let total = 0;
    for (const template of templates) {
      const path = ["hidden", template];
      if (!isTemplateKey(template)) {
        issues.push(issue(path, "invalid_template", "That isn't a template key."));
        continue;
      }
      const list = given[template];
      if (!Array.isArray(list)) {
        issues.push(issue(path, "not_a_list", "Each template's hidden fields are a list of keys."));
        continue;
      }
      total += list.length;
      const seen = new Set<string>();
      list.forEach((field: unknown, index) => {
        if (!isFieldKey(field)) {
          issues.push(issue([...path, index], "invalid_field", "That isn't a field key."));
          return;
        }
        if (seen.has(field)) {
          issues.push(issue([...path, index], "duplicate_field", "Each field is named once."));
          return;
        }
        seen.add(field);
      });
      out[template] = [...seen];
    }
    if (total > MAX_HIDDEN_FIELDS) {
      return {
        ok: false,
        issues: [
          issue(
            ["hidden"],
            "too_many",
            `At most ${String(MAX_HIDDEN_FIELDS)} fields in all can be hidden.`,
          ),
        ],
      };
    }
    if (issues.length > 0) return { ok: false, issues };
    return { ok: true, value: frozen(out) };
  } catch {
    return {
      ok: false,
      issues: [issue([], "invalid", "The site's field display can't be read.")],
    };
  }
}

/** Why `field` of `template` can't be hidden, or undefined when it can. */
function whyNot(
  template: FieldTemplate | undefined,
  field: string,
): "unknown_template" | "unknown_field" | "staff_field" | "rights_always_shown" | undefined {
  if (template === undefined) return "unknown_template";
  const definition = template.fields.find((f) => f.key === field);
  if (definition === undefined) return "unknown_field";
  if (definition.visibility !== "public") return "staff_field";
  if (field === RIGHTS_FIELD_KEY) return "rights_always_shown";
  return undefined;
}

const MESSAGES = {
  unknown_template: "There is no such template here.",
  unknown_field: "The template has no such field.",
  staff_field:
    "That field is staff-only, so it is never on a public page. Making a field public is a template change.",
  rights_always_shown: "The rights statement always shows: a record can't be published without it.",
} as const;

/**
 * The strict check a save makes (D-026): every template named is one of
 * `templates` (the organization's, as they are now) and every field one of
 * its public fields other than `rights`. A template that isn't the
 * organization's answers exactly as a missing one.
 */
export function fieldDisplayIssues(
  display: SiteFieldDisplay,
  templates: readonly FieldTemplate[],
): readonly Issue[] {
  const byKey = new Map(templates.map((t) => [t.key, t]));
  const issues: Issue[] = [];
  for (const [key, fields] of Object.entries(display.hidden)) {
    const template = byKey.get(key);
    if (template === undefined) {
      issues.push(issue(["hidden", key], "unknown_template", MESSAGES.unknown_template));
      continue;
    }
    fields.forEach((field, index) => {
      const why = whyNot(template, field);
      if (why !== undefined) issues.push(issue(["hidden", key, index], why, MESSAGES[why]));
    });
  }
  return Object.freeze(issues);
}

/**
 * The lenient reading publishing uses: only the names that still apply to
 * `templates` (a template or field gone, a field made staff, and `rights`
 * dropped), so a template changed after the draft was saved never blocks a
 * publish and never hides anything it shouldn't.
 */
export function applicableFieldDisplay(
  display: SiteFieldDisplay,
  templates: readonly FieldTemplate[],
): SiteFieldDisplay {
  const byKey = new Map(templates.map((t) => [t.key, t]));
  const out: Record<string, string[]> = {};
  for (const [key, fields] of Object.entries(display.hidden)) {
    const template = byKey.get(key);
    const kept = fields.filter((field) => whyNot(template, field) === undefined);
    if (kept.length > 0) out[key] = kept;
  }
  return frozen(out);
}

/** The field keys the site hides for records of `templateKey` (none when it hides none). */
export function hiddenFieldsFor(display: SiteFieldDisplay, templateKey: string): readonly string[] {
  return Object.hasOwn(display.hidden, templateKey) ? (display.hidden[templateKey] ?? []) : [];
}

/**
 * A Dublin Core mapping with the entries for `hidden` fields taken out
 * (T-082b, D-026: hidden means not sent), so `publicOutput` never reads
 * them. Only narrows: entries are removed, never added or changed, and an
 * entry for `rights` always stays (it can't be hidden, D-164). The mapping
 * is untrusted (`publicOutput` checks it whole afterwards): anything that
 * isn't a plain object with an `entries` list is returned as it is, for
 * that check to refuse; with nothing hidden it is returned as it is.
 */
export function withoutHiddenFields(mapping: unknown, hidden: readonly string[]): unknown {
  if (hidden.length === 0 || !isPlainObject(mapping)) return mapping;
  if (!Object.hasOwn(mapping, "entries")) return mapping;
  const entries: unknown = mapping.entries;
  if (!Array.isArray(entries)) return mapping;
  const leave = new Set(hidden.filter((key) => key !== RIGHTS_FIELD_KEY));
  return {
    ...mapping,
    entries: entries.filter(
      (entry: unknown) =>
        !(
          isPlainObject(entry) &&
          Object.hasOwn(entry, "field") &&
          typeof entry.field === "string" &&
          leave.has(entry.field)
        ),
    ),
  };
}
