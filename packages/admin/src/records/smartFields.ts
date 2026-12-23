/**
 * Smart forms in the record editor (T-194b, D-612): which fields a record's
 * values hide, and what a calculated field holds. The same rules as core's
 * `hiddenFields` and `calculatedValue` (templates.ts), written again here so
 * the admin's bundle doesn't take core's template module; smartFields.test.ts
 * checks both give the same answers. The server fills calculated fields and
 * enforces every rule on save whatever the editor sends.
 */
import { t } from "../i18n";
import { languageName } from "../languageNames";
import type { FieldDefinition, FieldTemplate } from "./model";

type Values = Readonly<Record<string, unknown>>;
type Rule = NonNullable<FieldDefinition["showWhen"]>;

function filled(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.some((v) => filled(v));
  return true;
}

function items(value: unknown): readonly unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? (value as readonly unknown[]) : [value];
}

function passes(rule: Rule, value: unknown): boolean {
  switch (rule.test) {
    case "filled":
      return filled(value);
    case "empty":
      return !filled(value);
    case "equals":
      return items(value).some((v) => v === rule.value);
    case "not_equals":
      return !items(value).some((v) => v === rule.value);
    case "one_of": {
      const wanted = new Set(rule.values ?? []);
      return items(value).some((v) => typeof v === "string" && wanted.has(v));
    }
    default:
      return false;
  }
}

/** The keys of the fields these values hide; a hidden field counts as empty for any rule reading it. */
export function hiddenKeys(
  template: FieldTemplate | undefined,
  values: Values,
): ReadonlySet<string> {
  const hidden = new Set<string>();
  if (template === undefined) return hidden;
  const byKey = new Map(template.fields.map((f) => [f.key, f]));
  const memo = new Map<string, boolean>();
  const isHidden = (key: string, depth: number): boolean => {
    const known = memo.get(key);
    if (known !== undefined) return known;
    const field = byKey.get(key);
    const rule = field?.showWhen;
    let result = false;
    // A translation is hidden with its original (S-468).
    const original = field?.translationOf?.field;
    if (original !== undefined && depth <= byKey.size) {
      result = byKey.has(original) && isHidden(original, depth + 1);
    } else if (rule !== undefined && depth <= byKey.size) {
      const sourceHidden = isHidden(rule.field, depth + 1);
      result = !passes(rule, sourceHidden ? undefined : values[rule.field]);
    }
    memo.set(key, result);
    return result;
  };
  for (const f of template.fields) if (isHidden(f.key, 0)) hidden.add(f.key);
  return hidden;
}

const DAY_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function dayNumber(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const m = DAY_DATE.exec(value);
  if (m === null) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    return undefined;
  }
  return t / 86_400_000;
}

function part(value: unknown, field: FieldDefinition | undefined): string {
  if (value === undefined || value === null || field === undefined) return "";
  if (field.kind === "list" && typeof value === "string") {
    return (field.options ?? []).find((o) => o.value === value)?.label ?? value;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" ? value.trim() : "";
}

/** What a calculated field holds for these values, or `undefined` when there is nothing to work out. */
export function calculated(
  field: FieldDefinition,
  template: FieldTemplate,
  values: Values,
  hidden: ReadonlySet<string> = hiddenKeys(template, values),
): unknown {
  const calc = field.calculate;
  if (calc === undefined) return undefined;
  const read = (key: string): unknown => (hidden.has(key) ? undefined : values[key]);
  switch (calc.kind) {
    case "sum": {
      let total = 0;
      let any = false;
      for (const key of calc.fields) {
        for (const v of items(read(key))) {
          if (typeof v === "number" && Number.isFinite(v)) {
            total += v;
            any = true;
          }
        }
      }
      if (!any) return undefined;
      const rounded = Math.round(total * 1e6) / 1e6;
      return Number.isFinite(rounded) && Math.abs(rounded) <= 1e12 ? rounded : undefined;
    }
    case "years_between":
    case "days_between": {
      const [fromKey, toKey] = calc.fields;
      if (fromKey === undefined || toKey === undefined) return undefined;
      const from = read(fromKey);
      const to = read(toKey);
      const a = dayNumber(from);
      const b = dayNumber(to);
      if (a === undefined || b === undefined || b < a) return undefined;
      if (calc.kind === "days_between") return b - a;
      const fm = DAY_DATE.exec(from as string);
      const tm = DAY_DATE.exec(to as string);
      if (fm === null || tm === null) return undefined;
      let years = Number(tm[1]) - Number(fm[1]);
      if (`${tm[2] ?? ""}${tm[3] ?? ""}` < `${fm[2] ?? ""}${fm[3] ?? ""}`) years -= 1;
      return years;
    }
    case "join": {
      const byKey = new Map(template.fields.map((f) => [f.key, f]));
      const parts = calc.fields
        .map((key) => part(read(key), byKey.get(key)))
        .filter((p) => p !== "");
      return parts.length === 0 ? undefined : parts.join(calc.separator ?? " ");
    }
    default:
      return undefined;
  }
}

/**
 * The record as the editor sends it (T-194b): a hidden field keeps what it
 * had (the server refuses any other value), and a calculated field what it
 * works out (the server fills it again either way).
 */
export function smartRecord(
  record: Record<string, unknown>,
  template: FieldTemplate | undefined,
  stored: Values | undefined,
): Record<string, unknown> {
  if (template === undefined) return record;
  if (!template.fields.some((f) => f.showWhen !== undefined || f.calculate !== undefined)) {
    return record;
  }
  const fields = { ...(record.fields as Values) } as Record<string, unknown>;
  const hidden = hiddenKeys(template, fields);
  for (const f of template.fields) {
    if (hidden.has(f.key)) {
      const before = stored?.[f.key];
      if (before === undefined) Reflect.deleteProperty(fields, f.key);
      else fields[f.key] = before;
    } else if (f.calculate !== undefined) {
      const value = calculated(f, template, fields, hidden);
      if (value === undefined) Reflect.deleteProperty(fields, f.key);
      else fields[f.key] = value;
    }
  }
  return { ...record, fields };
}

/** The show-when rule that shows or hides a field: a translation's is its original's (S-468). */
export function ruleOf(
  field: FieldDefinition,
  template: FieldTemplate | undefined,
): Rule | undefined {
  const of = field.translationOf?.field;
  return of === undefined ? field.showWhen : template?.fields.find((f) => f.key === of)?.showWhen;
}

/** A field as the form shows it: a translation's help says what it translates, into what (S-468). */
export function translatedField(
  field: FieldDefinition,
  template: FieldTemplate | undefined,
): FieldDefinition {
  const of = field.translationOf;
  if (of === undefined) return field;
  const original = template?.fields.find((f) => f.key === of.field)?.label;
  const language = languageName(of.language);
  const what =
    original === undefined
      ? t("admin.records.translated_field.title_in", { language })
      : t("admin.records.translated_field.field_in", { field: original, language });
  return { ...field, help: field.help === undefined ? what : `${what} ${field.help}` };
}

/** Words for why a field is hidden, from its rule and the other field's label. */
export function ruleText(
  rule: Rule,
  template: FieldTemplate,
): {
  readonly key: string;
  readonly params: Readonly<Record<string, string>>;
} {
  const source = template.fields.find((f) => f.key === rule.field);
  const label = source?.label ?? rule.field;
  const shownValue = (v: unknown): string => {
    if (source?.kind === "list" && typeof v === "string") {
      return source.options?.find((o) => o.value === v)?.label ?? v;
    }
    return typeof v === "boolean" ? t(v ? "smart.yes" : "smart.no") : String(v);
  };
  switch (rule.test) {
    case "filled":
      return { key: "smart.hidden.filled", params: { field: label } };
    case "empty":
      return { key: "smart.hidden.empty", params: { field: label } };
    case "equals":
      return {
        key: "smart.hidden.equals",
        params: { field: label, value: shownValue(rule.value) },
      };
    case "not_equals":
      return {
        key: "smart.hidden.not_equals",
        params: { field: label, value: shownValue(rule.value) },
      };
    default:
      return {
        key: "smart.hidden.one_of",
        params: { field: label, values: (rule.values ?? []).map(shownValue).join(", ") },
      };
  }
}
