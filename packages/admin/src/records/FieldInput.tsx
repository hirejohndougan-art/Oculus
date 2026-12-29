/**
 * One template field in the record editor (D-073: one input per field kind):
 * text, long text and dates as text fields, pick lists as a select, and the
 * structured kinds (controlled term, identifier, link, rights, place, record
 * link) as a group of labelled parts. A repeatable field holds a list with
 * "Add another" and "Remove". The value the record inherits (D-013) shows
 * under the field while the record has none of its own; the server's
 * problems show beside the field.
 */
import { useRelationshipTypes } from "../settings/RelationshipTypes";
import { Suspense, type ReactNode } from "react";
import { Button, TextLink } from "../components/ui";
import { Choice, TextInput } from "./controls";
import {
  partsOf,
  MEASUREMENT_UNITS,
  PART_LABELS,
  emptyPart,
  recordPath,
  storedValueOf,
  valueText,
  type FieldDefinition,
  type FormValue,
  type InheritedValue,
  type PartValue,
} from "./model";
import { RIGHTS_HELP, offeredRights, rightsOptions } from "./rightsChoices";
import { ChosenRights, RightsGuide, useRightsChoices } from "./RightsGuide";
import { AuthorityLookup } from "./AuthorityLookup";
import { NextNumber, holdsItemNumber, useNextNumber, type Numbering } from "./NextNumber";

/** The Nomenclature picker (S-558b): its own chunk, fetched when an Object name field shows. */
const NomenclaturePicker = lazyPart(() =>
  import("./NomenclaturePicker").then((m) => ({ default: m.NomenclaturePicker })),
);

/**
 * Whether a field offers the Nomenclature picker (S-558b, D-588): a
 * controlled term that names Nomenclature among its vocabularies, or the
 * Spectrum template's Object name, which names none.
 */
export function offersNomenclature(field: FieldDefinition): boolean {
  if (field.kind !== "controlled_term") return false;
  if (field.vocabularies !== undefined) return field.vocabularies.includes("nomenclature");
  return field.key === "object_name";
}

const LC_SOURCES = ["lcsh", "lcnaf", "lcgft"] as const;

/** The look-up sources a field offers (T-138f2): LC files (and GNIS, S-250, where the field allows it) for terms, every source for links. */
function lookupSources(field: FieldDefinition): readonly string[] {
  if (field.kind === "link") return [...LC_SOURCES, "wikidata", "viaf", "gnis"];
  if (field.kind !== "controlled_term") return [];
  if (field.vocabularies === undefined) return LC_SOURCES;
  return field.vocabularies.filter(
    (v) => v === "gnis" || (LC_SOURCES as readonly string[]).includes(v),
  );
}
import styles from "./Records.module.css";
import { t } from "../i18n";
import { lazyPart } from "../lazyScreen";

const DATE_HELP = () => t("admin.records.field_input.an_edtf_date_1909_1909_04");

/** What to type for each of the new kinds (T-192b, D-335). */
const KIND_HELP: Readonly<Partial<Record<string, string>>> = {
  get number() {
    return t("admin.records.field_input.a_number_such_as_12_or");
  },
  get measurement() {
    return t("admin.records.field_input.one_to_three_sizes_in_one");
  },
  get money() {
    return t("admin.records.field_input.an_amount_with_at_most_two");
  },
  get duration() {
    return t("admin.records.field_input.hours_minutes_and_seconds_leave_out");
  },
  get coordinates() {
    return t("admin.records.field_input.in_decimal_degrees_such_as_29");
  },
  get email() {
    return t("admin.records.field_input.an_email_address");
  },
  get phone() {
    return t("admin.records.field_input.a_phone_number_with_its_country");
  },
};

/** A number field's allowed range, in words. */
function rangeHelp(field: FieldDefinition): string | undefined {
  if (field.kind !== "number") return undefined;
  if (field.min !== undefined && field.max !== undefined) {
    return t("admin.records.field_input.from_min_to_max", { min: field.min, max: field.max });
  }
  if (field.min !== undefined)
    return t("admin.records.field_input.at_least_min", { min: field.min });
  if (field.max !== undefined)
    return t("admin.records.field_input.at_most_max", { max: field.max });
  return undefined;
}

export interface FieldInputProps {
  readonly field: FieldDefinition;
  readonly value: FormValue;
  readonly onChange: (value: FormValue) => void;
  readonly onBlur: () => void;
  readonly errors: readonly string[] | undefined;
  readonly inherited: InheritedValue | undefined;
  readonly siteId: string;
  readonly isReadOnly: boolean;
  /**
   * The field is a wizard step's only question (S-543): the step's title and
   * help already say what the field's label and help would, so the label is
   * kept for screen readers only and the template's help isn't repeated.
   */
  readonly stepTitled?: boolean;
  /**
   * Sets other fields of the record (S-558b: the Nomenclature category,
   * class and sub-class); the editor keeps only those its template has.
   */
  readonly onFill?: (fields: Readonly<Record<string, string>>) => void;
  /** Whether an item's own number fills itself in (S-3090); left out, only its button does. */
  readonly numbering?: Numbering | undefined;
}

function labelOf(field: FieldDefinition, stepTitled = false) {
  if (stepTitled) return <span className="visually-hidden">{field.label}</span>;
  return (
    <>
      {field.label}
      {field.required ? ` ${t("admin.records.field_input.required")}` : null}
      {field.visibility === "staff" ? (
        <span className={styles.tag}>{t("admin.records.field_input.staff_only")}</span>
      ) : null}
    </>
  );
}

function helpOf(field: FieldDefinition, stepTitled = false): string | undefined {
  const parts: string[] = [];
  if (field.help !== undefined && !stepTitled) parts.push(field.help);
  if (field.kind === "date") parts.push(DATE_HELP());
  const kindHelp = KIND_HELP[field.kind];
  if (kindHelp !== undefined) parts.push(kindHelp);
  const range = rangeHelp(field);
  if (range !== undefined) parts.push(range);
  if (field.visibility === "staff")
    parts.push(t("admin.records.field_input.never_shown_on_public_sites"));
  return parts.length === 0 ? undefined : parts.join(" ");
}

/**
 * The rights pick list (T-112): the choices the site offers (all but the
 * ones its managers hid), the record's own value always kept, what the
 * chosen one means, and "What do these mean?" for all of them.
 */
function RightsPicker(props: {
  readonly siteId: string;
  readonly value: string;
  readonly isReadOnly: boolean;
  readonly isRequired: boolean;
  readonly onChange: (value: string) => void;
}) {
  const choices = useRightsChoices(props.siteId);
  const hidden = choices.data?.hidden ?? [];
  return (
    <div>
      <Choice
        label={t("admin.records.field_input.rights_statement_or_license")}
        value={props.value}
        help={RIGHTS_HELP()}
        isDisabled={props.isReadOnly}
        isRequired={props.isRequired}
        onChange={props.onChange}
        options={rightsOptions(props.value, hidden)}
      />
      <ChosenRights uri={props.value} />
      <RightsGuide choices={offeredRights(hidden)} />
    </div>
  );
}

/** The choices, and the stored value too when it is no longer one of them (S-1687): kept in sight until it is changed. */
function withStored(
  value: string,
  options: readonly { readonly id: string; readonly label: string }[],
) {
  return value === "" || options.some((o) => o.id === value)
    ? options
    : [...options, { id: value, label: value }];
}

/** The box for an item's own number, with the next one filled in (S-3090). */
function NumberInput(props: {
  readonly field: FieldDefinition;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onBlur: () => void;
  readonly label: ReactNode;
  readonly help: string | undefined;
  readonly errors: readonly string[] | undefined;
  readonly siteId: string;
  readonly numbering: Numbering;
}) {
  const next = useNextNumber(props);
  return (
    <>
      <TextInput
        label={props.label}
        value={props.value}
        onChange={props.onChange}
        onBlur={() => {
          next.left();
          props.onBlur();
        }}
        help={props.help}
        errors={props.errors}
        isRequired={props.field.required}
        maxLength={props.field.maxLength}
      />
      <NextNumber next={next} value={props.value} />
    </>
  );
}

/** One value: a text input, a pick list, or a group of parts. */
function OneValue(props: {
  readonly field: FieldDefinition;
  readonly value: PartValue;
  readonly onChange: (value: PartValue) => void;
  readonly onBlur: () => void;
  readonly label: ReactNode;
  readonly help: string | undefined;
  readonly errors: readonly string[] | undefined;
  readonly isReadOnly: boolean;
  readonly siteId: string;
  readonly onFill?: ((fields: Readonly<Record<string, string>>) => void) | undefined;
  readonly numbering?: Numbering | undefined;
}) {
  const { field } = props;
  const parts = partsOf(field);
  if (parts === undefined || typeof props.value === "string") {
    const text = typeof props.value === "string" ? props.value : "";
    if (field.kind === "yes_no") {
      return (
        <Choice
          label={props.label}
          value={text}
          help={props.help}
          errors={props.errors}
          isDisabled={props.isReadOnly}
          isRequired={field.required}
          onChange={(v) => {
            props.onChange(v);
            props.onBlur();
          }}
          options={withStored(text, [
            { id: "", label: t("admin.records.field_input.not_said") },
            { id: "yes", label: t("admin.records.field_input.yes") },
            { id: "no", label: t("admin.records.field_input.no") },
          ])}
        />
      );
    }
    if (field.kind === "list") {
      return (
        <Choice
          label={props.label}
          value={text}
          help={props.help}
          errors={props.errors}
          isDisabled={props.isReadOnly}
          isRequired={field.required}
          onChange={(v) => {
            props.onChange(v);
            props.onBlur();
          }}
          options={withStored(text, [
            { id: "", label: t("admin.records.field_input.none") },
            ...(field.options ?? []).map((o) => ({ id: o.value, label: o.label })),
          ])}
        />
      );
    }
    if (props.numbering !== undefined && !props.isReadOnly && holdsItemNumber(field)) {
      return (
        <NumberInput
          field={field}
          value={text}
          onChange={props.onChange}
          onBlur={props.onBlur}
          label={props.label}
          help={props.help}
          errors={props.errors}
          siteId={props.siteId}
          numbering={props.numbering}
        />
      );
    }
    return (
      <TextInput
        label={props.label}
        value={text}
        onChange={props.onChange}
        onBlur={props.onBlur}
        help={props.help}
        errors={props.errors}
        multiline={field.kind === "long_text"}
        isRequired={field.required}
        isReadOnly={props.isReadOnly}
        maxLength={field.maxLength}
      />
    );
  }
  const value = props.value;
  const set = (part: string, v: string) => {
    props.onChange({ ...value, [part]: v });
  };
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{props.label}</legend>
      {props.help === undefined ? null : <p className={styles.meta}>{props.help}</p>}
      <div className={styles.parts}>
        {parts.map((part) => {
          const choices =
            part === "type" && field.identifierTypes !== undefined
              ? field.identifierTypes
              : part === "vocabulary" && field.vocabularies !== undefined
                ? field.vocabularies
                : undefined;
          if (field.kind === "rights" && part === "uri") {
            // The site's offered statements and licenses, so nobody has to look up a URI.
            return (
              <RightsPicker
                key={part}
                siteId={props.siteId}
                value={value[part] ?? ""}
                isReadOnly={props.isReadOnly}
                isRequired={field.required}
                onChange={(v) => {
                  set(part, v);
                  props.onBlur();
                }}
              />
            );
          }
          // A group's parts (T-155d): each by its own label and kind.
          const sub =
            field.kind === "group" ? field.subfields?.find((x) => x.key === part) : undefined;
          if (sub !== undefined) {
            const subLabel =
              sub.required === true
                ? t("admin.records.field_input.sub_required", { sub: sub.label })
                : sub.label;
            if (sub.kind === "list") {
              return (
                <Choice
                  key={part}
                  label={subLabel}
                  value={value[part] ?? ""}
                  isDisabled={props.isReadOnly}
                  onChange={(v) => {
                    set(part, v);
                    props.onBlur();
                  }}
                  options={withStored(value[part] ?? "", [
                    { id: "", label: t("admin.records.field_input.none") },
                    ...(sub.options ?? []).map((o) => ({ id: o.value, label: o.label })),
                  ])}
                />
              );
            }
            return (
              <TextInput
                key={part}
                label={subLabel}
                value={value[part] ?? ""}
                onChange={(v) => {
                  set(part, v);
                }}
                onBlur={props.onBlur}
                multiline={sub.kind === "long_text"}
                maxLength={sub.maxLength}
                isReadOnly={props.isReadOnly}
                {...(sub.kind === "date"
                  ? { help: t("admin.records.field_input.a_date_such_as_1921_or") }
                  : {})}
              />
            );
          }
          if (field.kind === "measurement" && part === "unit") {
            const unit = value[part] ?? "";
            return (
              <Choice
                key={part}
                label={PART_LABELS[part] ?? part}
                value={unit}
                isDisabled={props.isReadOnly}
                onChange={(v) => {
                  set(part, v);
                  props.onBlur();
                }}
                options={withStored(unit, [
                  { id: "", label: t("admin.records.field_input.choose_a_unit") },
                  ...MEASUREMENT_UNITS,
                ])}
              />
            );
          }
          if (field.kind === "record_link" && part === "relation") {
            // The organization's relationship types by name (T-155b3a), not a key to remember.
            return (
              <RelationPicker
                key={part}
                value={value[part] ?? ""}
                isReadOnly={props.isReadOnly}
                onChange={(v) => {
                  set(part, v);
                  props.onBlur();
                }}
              />
            );
          }
          if (choices !== undefined) {
            return (
              <Choice
                key={part}
                label={PART_LABELS[part] ?? part}
                value={value[part] ?? ""}
                isDisabled={props.isReadOnly}
                onChange={(v) => {
                  set(part, v);
                  props.onBlur();
                }}
                options={withStored(value[part] ?? "", [
                  {
                    id: "",
                    label:
                      part === "vocabulary"
                        ? t("admin.records.field_input.local_term")
                        : t("admin.records.field_input.none"),
                  },
                  ...choices.map((c) => ({ id: c, label: c })),
                ])}
              />
            );
          }
          return (
            <TextInput
              key={part}
              label={PART_LABELS[part] ?? part}
              value={value[part] ?? ""}
              onChange={(v) => {
                set(part, v);
              }}
              onBlur={props.onBlur}
              isReadOnly={props.isReadOnly}
            />
          );
        })}
      </div>
      {lookupSources(field).length === 0 ? null : (
        <AuthorityLookup
          fieldLabel={field.label}
          sources={lookupSources(field)}
          words={value.label ?? ""}
          isReadOnly={props.isReadOnly}
          onPick={(pick) => {
            if (field.kind === "link") {
              props.onChange({
                ...value,
                url: pick.uri,
                label: (value.label ?? "") === "" ? pick.label : (value.label ?? ""),
              });
            } else {
              const vocabularyFits =
                field.vocabularies === undefined || field.vocabularies.includes(pick.source);
              props.onChange({
                ...value,
                label: pick.label,
                uri: pick.uri,
                ...(vocabularyFits ? { vocabulary: pick.source } : {}),
              });
            }
            props.onBlur();
          }}
        />
      )}
      {offersNomenclature(field) ? (
        <Suspense fallback={null}>
          <NomenclaturePicker
            fieldLabel={field.label}
            words={value.label ?? ""}
            isReadOnly={props.isReadOnly}
            onPick={(pick) => {
              const vocabularyFits =
                field.vocabularies === undefined || field.vocabularies.includes("nomenclature");
              props.onChange({
                ...value,
                label: pick.label,
                uri: pick.uri,
                ...(vocabularyFits ? { vocabulary: "nomenclature" } : {}),
              });
              props.onFill?.({
                object_category: pick.category ?? "",
                object_class: pick.className ?? "",
                object_sub_class: pick.subClass ?? "",
              });
              props.onBlur();
            }}
          />
        </Suspense>
      ) : null}
      {/* The record linked to, such as a creator on the Authorities list (T-138a). */}
      {parts.includes("recordId") &&
      recordPath(props.siteId, (value.recordId ?? "").trim()) !== undefined ? (
        <p className={styles.meta}>
          <TextLink href={recordPath(props.siteId, (value.recordId ?? "").trim()) ?? ""}>
            {t("admin.records.field_input.open_the_linked_record")}
          </TextLink>
        </p>
      ) : null}
      {props.errors === undefined || props.errors.length === 0 ? null : (
        <p className={styles.issues} role="alert">
          {props.errors.join(" ")}
        </p>
      )}
    </fieldset>
  );
}

/** A single field's value (a list's first entry, should a stored value be a list). */
function firstValue(value: FormValue, field: FieldDefinition): PartValue {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    const list = value as readonly PartValue[];
    return list[0] ?? emptyPart(field);
  }
  return value as PartValue;
}

export function FieldInput(props: FieldInputProps) {
  const { field } = props;
  const help = helpOf(field, props.stepTitled);
  const own = storedValueOf(field, props.value);
  const inherited =
    own === undefined && props.inherited !== undefined ? (
      <p className={styles.inherited}>
        {t("admin.records.field_input.inherited_from")}{" "}
        {recordPath(props.siteId, props.inherited.from) === undefined ? (
          t("admin.records.field_input.a_unit_above")
        ) : (
          <TextLink href={recordPath(props.siteId, props.inherited.from) ?? ""}>
            {t("admin.records.field_input.the_unit_above")}
          </TextLink>
        )}
        {": "}
        {t("admin.records.field_input.inherited_a_value_here_replaces_it", {
          inherited: valueText(props.inherited.value),
        })}
      </p>
    ) : null;
  const wide =
    field.kind === "long_text" || field.repeatable || partsOf(field) !== undefined
      ? styles.wide
      : "";

  if (!field.repeatable) {
    return (
      <div className={wide}>
        <OneValue
          field={field}
          value={firstValue(props.value, field)}
          onChange={props.onChange}
          onBlur={props.onBlur}
          label={labelOf(field, props.stepTitled)}
          help={help}
          errors={props.errors}
          isReadOnly={props.isReadOnly}
          siteId={props.siteId}
          onFill={props.onFill}
          numbering={props.numbering ?? "offer"}
        />
        {inherited}
      </div>
    );
  }

  const list: readonly PartValue[] = Array.isArray(props.value)
    ? props.value
    : [props.value as PartValue];
  return (
    <fieldset className={`${styles.fieldset} ${wide}`}>
      <legend className={styles.legend}>{labelOf(field, props.stepTitled)}</legend>
      {help === undefined ? null : <p className={styles.meta}>{help}</p>}
      {list.map((entry, index) => (
        <div className={styles.entry} key={index}>
          <OneValue
            field={field}
            value={entry}
            onChange={(v) => {
              props.onChange(list.map((e, i) => (i === index ? v : e)));
            }}
            onBlur={props.onBlur}
            label={t("admin.records.field_input.field_index_of_list_number", {
              field: field.label,
              index: index + 1,
              list: list.length,
            })}
            help={undefined}
            errors={undefined}
            isReadOnly={props.isReadOnly}
            siteId={props.siteId}
            onFill={props.onFill}
            // One number to a record: a second box is for another kind of number.
            numbering={index === 0 ? (props.numbering ?? "offer") : undefined}
          />
          {props.isReadOnly || list.length <= 1 ? null : (
            <div>
              <Button
                variant="link"
                onPress={() => {
                  props.onChange(list.filter((_, i) => i !== index));
                  props.onBlur();
                }}
              >
                {t("admin.records.field_input.remove_field_index", {
                  field: field.label,
                  index: index + 1,
                })}
              </Button>
            </div>
          )}
        </div>
      ))}
      {props.isReadOnly ? null : (
        <div>
          <Button
            variant="secondary"
            onPress={() => {
              props.onChange([...list, emptyPart(field)]);
            }}
          >
            {t("admin.records.field_input.add_another_field", { field: field.label })}
          </Button>
        </div>
      )}
      {props.errors === undefined || props.errors.length === 0 ? null : (
        <p className={styles.issues} role="alert">
          {props.errors.join(" ")}
        </p>
      )}
      {inherited}
    </fieldset>
  );
}

/** A record link's relationship type, picked from the organization's types (T-155b3a, D-318). */
function RelationPicker(props: {
  readonly value: string;
  readonly isReadOnly: boolean;
  readonly onChange: (value: string) => void;
}) {
  const types = useRelationshipTypes();
  const list = types.data ?? [];
  if (list.length === 0 && props.value === "") return null;
  return (
    <Choice
      label={t("admin.records.field_input.relationship")}
      value={props.value}
      isDisabled={props.isReadOnly}
      onChange={props.onChange}
      help={t("admin.records.field_input.how_this_record_relates_to")}
      options={withStored(props.value, [
        { id: "", label: t("admin.records.field_input.none") },
        ...list.map((t) => ({ id: t.type.key, label: `${t.type.label} (${t.type.key})` })),
      ])}
    />
  );
}
