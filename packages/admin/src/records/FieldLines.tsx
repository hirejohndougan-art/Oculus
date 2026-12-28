/**
 * A record's details as lines (T-204c, John's mockup of 2026-12-24): each
 * field that has something is one line, label and value, with a button that
 * opens the field in place; the empty ones wait as small "Add" buttons under
 * them. A person who would rather see the whole form at once opens every
 * field, and this browser remembers it.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { Button, TextLink } from "../components/ui";
import { t } from "../i18n";
import { isRecordId, recordPath, storedValueOf, valueText } from "./model";
import type { FieldDefinition, FormValue, PartValue } from "./model";
import { rightsOptions } from "./rightsChoices";
import styles from "./Records.module.css";

const EVERY_FIELD_KEY = "oculus.record.fields";
/** For this page's life when the browser keeps nothing (a private window). */
let kept = false;

/** Whether this browser shows every field open: a convenience, never a right. */
export function readEveryFieldOpen(): boolean {
  try {
    return globalThis.localStorage.getItem(EVERY_FIELD_KEY) === "open";
  } catch {
    return kept;
  }
}

export function keepEveryFieldOpen(open: boolean): void {
  kept = open;
  try {
    globalThis.localStorage.setItem(EVERY_FIELD_KEY, open ? "open" : "lines");
  } catch {
    // Storage refused: what this page remembers.
  }
}

/** The kinds known by a name: their addresses and codes are for the opened field. */
const NAMED: ReadonlySet<string> = new Set(["controlled_term", "link", "place", "record_link"]);

/** One value of a field, in words. */
function oneText(field: FieldDefinition, one: unknown): string {
  if (typeof one === "string") {
    if (field.kind === "list") return field.options?.find((o) => o.value === one)?.label ?? one;
    return one;
  }
  if (typeof one === "boolean")
    return one ? t("admin.records.field_input.yes") : t("admin.records.field_input.no");
  if (field.kind === "rights" && typeof one === "object" && one !== null) {
    const { uri, ...rest } = one as { uri?: string };
    const name = rightsOptions(uri ?? "").find((o) => o.id === uri)?.label;
    return valueText({ ...(name === undefined ? { uri } : { label: name }), ...rest });
  }
  if (NAMED.has(field.kind) && typeof one === "object" && one !== null) {
    const { label, url, uri, recordId } = one as Record<string, string | undefined>;
    return label ?? url ?? uri ?? recordId ?? "";
  }
  return valueText(one);
}

/** What a field holds, in words for its line; nothing when it is empty. */
export function lineText(field: FieldDefinition, value: FormValue | undefined): string {
  return storedText(field, storedValueOf(field, value));
}

/** The same of a value as the server keeps it (a card's facts, S-2870). */
export function storedText(field: FieldDefinition, stored: unknown): string {
  if (stored === undefined || stored === null) return "";
  return Array.isArray(stored)
    ? stored.map((one) => oneText(field, one)).join("; ")
    : oneText(field, stored);
}

/**
 * A repeatable field's values as tags (subjects, places, related items): one
 * that names a record opens it, and each can be taken off, unsaved until Save.
 */
export function FieldTags(props: {
  readonly field: FieldDefinition;
  readonly value: FormValue | undefined;
  readonly siteId: string;
  /** Nothing for someone who may only read. */
  readonly onChange?: ((value: FormValue) => void) | undefined;
}) {
  const { field, onChange } = props;
  const values = (Array.isArray(props.value) ? props.value : []) as readonly PartValue[];
  return (
    <ul className={styles.tags}>
      {values.map((value, index) => {
        const stored = storedValueOf({ ...field, repeatable: false }, value);
        if (stored === undefined) return null;
        const text = oneText(field, stored);
        const linked =
          typeof value === "string"
            ? undefined
            : recordPath(props.siteId, (value.recordId ?? "").trim());
        return (
          <li key={`${String(index)}-${text}`} className={styles.fieldTag}>
            {linked === undefined ? text : <TextLink href={linked}>{text}</TextLink>}
            {onChange === undefined ? null : (
              <button
                type="button"
                className={styles.fieldTagOff}
                aria-label={t("records.lines.take_off", { value: text, field: field.label })}
                onClick={() => {
                  onChange(values.filter((_, i) => i !== index));
                }}
              >
                <span aria-hidden="true">×</span>
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Longer than this, a line shows its start, and all of it when asked. */
const LONG = 420;

/** Once, when asked: the focus goes to the button inside. */
function useFocusBack(wanted: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(wanted);
  useEffect(() => {
    if (first.current) ref.current?.querySelector<HTMLElement>(":scope > button")?.focus();
  }, []);
  return ref;
}

/** One field that isn't being changed: its name, what it holds, and Change. */
export function FieldLine(props: {
  readonly label: string;
  readonly children: ReactNode;
  readonly staffOnly?: boolean;
  /** Nothing for someone who may only read. */
  readonly onOpen?: (() => void) | undefined;
  /** Its field was just closed: the focus comes back to its button. */
  readonly focus?: boolean;
}) {
  const id = useId();
  const ref = useFocusBack(props.focus === true);
  const [whole, setWhole] = useState(false);
  const long = typeof props.children === "string" && props.children.length > LONG;
  return (
    <div ref={ref} className={styles.fieldLine} role="group" aria-labelledby={id}>
      <span id={id} className={styles.fieldLineName}>
        {props.label}
        {props.staffOnly === true ? (
          <span className={styles.tag}>{t("admin.records.field_input.staff_only")}</span>
        ) : null}
      </span>
      <div className={styles.fieldLineValue}>
        {long && !whole ? `${props.children.slice(0, LONG).trimEnd()}…` : props.children}
        {long ? (
          <Button
            variant="link"
            onPress={() => {
              setWhole((w) => !w);
            }}
          >
            {whole ? t("records.lines.show_less") : t("records.lines.show_all")}
          </Button>
        ) : null}
      </div>
      {props.onOpen === undefined ? null : (
        <Button
          variant="link"
          aria-label={t("records.lines.change_field", { field: props.label })}
          onPress={props.onOpen}
        >
          {t("records.lines.change")}
        </Button>
      )}
    </div>
  );
}

/** A field opened from its line or its Add button: the focus goes into it. */
export function OpenedField(props: {
  readonly label: string;
  readonly focus: boolean;
  readonly children: ReactNode;
  /** Back to a line with what was typed, or with what it held before. */
  readonly onDone: () => void;
  readonly onCancel: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const focus = useRef(props.focus);
  useEffect(() => {
    if (!focus.current) return;
    ref.current
      ?.querySelector<HTMLElement>("input:not([type=hidden]), textarea, select, button")
      ?.focus();
  }, []);
  return (
    <div className={styles.openedField}>
      <div ref={ref}>{props.children}</div>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          aria-label={t("records.lines.done_with", { field: props.label })}
          onPress={props.onDone}
        >
          {t("records.lines.done")}
        </Button>
        <Button
          variant="link"
          aria-label={t("records.lines.cancel_field", { field: props.label })}
          onPress={props.onCancel}
        >
          {t("common.cancel")}
        </Button>
      </div>
    </div>
  );
}

export interface EmptyField {
  readonly key: string;
  readonly label: string;
}

/** The fields with nothing in them, each a button that opens it. */
export function EmptyFields(props: {
  readonly fields: readonly EmptyField[];
  readonly onOpen: (key: string) => void;
}) {
  if (props.fields.length === 0) return null;
  return (
    <div className={styles.emptyFields} role="group" aria-label={t("records.lines.empty")}>
      <span className={styles.fieldLineName}>{t("records.lines.empty")}</span>
      <div className={styles.emptyFieldButtons}>
        {props.fields.map((field) => (
          <Button
            key={field.key}
            variant="secondary"
            aria-label={t("records.lines.add_field", { field: field.label })}
            onPress={() => {
              props.onOpen(field.key);
            }}
          >
            <span aria-hidden="true">+ </span>
            {field.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** The title of another record this one names. */
export function useRecordTitle(siteId: string, id: string) {
  return useQuery({
    queryKey: ["record-title", siteId, id],
    queryFn: () =>
      api<{ record: { title: string } }>(`/api/records/${encodeURIComponent(id)}`, {
        site: siteId,
      }).then((reply) => reply.record.title),
    enabled: isRecordId(id),
    retry: false,
  });
}

/** Another record a field names, by its title, linked; its ID when it can't be read. */
export function NamedRecord(props: { readonly siteId: string; readonly recordId: string }) {
  const id = props.recordId.trim();
  const found = useRecordTitle(props.siteId, id);
  if (!isRecordId(id)) return <>{id}</>;
  return <TextLink href={`/sites/${props.siteId}/records/${id}`}>{found.data ?? id}</TextLink>;
}
