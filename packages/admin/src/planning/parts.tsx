/**
 * Pieces the planning screens share (S-633): a form from a list of its
 * fields, the server's words for a refusal, and what a list shows before it
 * has its rows. Every value is rendered as text by React.
 */
import { useState, type ReactNode } from "react";
import { ApiError, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { Choice, TextInput, type ChoiceOption } from "../records/controls";
import type { Values } from "./model";

/** Every query of these screens, so a save reads them all again. */
export const PLANNING_KEY = ["planning"] as const;

/** The server's own words for a refusal; a stale change in the screen's words. */
export function problemOf(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 412) return t("planning.stale");
    const issues = error.body.issues;
    if (Array.isArray(issues)) {
      const words = issues
        .map((i) =>
          typeof i === "object" && i !== null ? (i as { message?: unknown }).message : null,
        )
        .filter((m): m is string => typeof m === "string");
      if (words.length > 0) return [...new Set(words)].join(" ");
    }
  }
  return problemText(error);
}

/** One of a form's fields: a line, a text, or a choice when it has `options`. */
export interface FormField {
  readonly key: string;
  readonly label: string;
  readonly help?: string;
  readonly max?: number;
  readonly multiline?: boolean;
  readonly required?: boolean;
  readonly options?: readonly ChoiceOption[];
  /** Left out while this says so. */
  readonly hidden?: (values: Values) => boolean;
}

/** One way of sending a form: the first is its main button. */
export interface FormAction {
  readonly label: string;
  readonly send: (values: Values) => Promise<unknown>;
}

export function PlanningForm(props: {
  readonly title: string;
  readonly fields: readonly FormField[];
  readonly start: Values;
  readonly actions: readonly FormAction[];
  readonly onDone: () => void;
  readonly onCancel?: () => void;
  readonly children?: ReactNode;
}) {
  const [values, setValues] = useState(props.start);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const missing = props.fields.some(
    (f) => f.required === true && (values[f.key] ?? "").trim() === "",
  );
  async function run(action: FormAction) {
    setBusy(true);
    setProblem(undefined);
    try {
      await action.send(values);
      props.onDone();
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{props.title}</legend>
      {props.children}
      {props.fields.map((f) => {
        if (f.hidden?.(values) === true) return null;
        const set = (value: string) => {
          setValues((v) => ({ ...v, [f.key]: value }));
        };
        return f.options === undefined ? (
          <TextInput
            key={f.key}
            day={f.max === 10}
            label={f.label}
            help={f.help}
            value={values[f.key] ?? ""}
            onChange={set}
            maxLength={f.max}
            multiline={f.multiline ?? false}
            isRequired={f.required ?? false}
          />
        ) : (
          <Choice
            key={f.key}
            label={f.label}
            help={f.help}
            value={values[f.key] ?? ""}
            options={f.options}
            onChange={set}
          />
        );
      })}
      <div aria-live="polite">
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
      </div>
      <div className={styles.actions}>
        {props.actions.map((a, i) => (
          <Button
            key={a.label}
            variant={i === 0 ? "dark" : "secondary"}
            isDisabled={busy || missing}
            onPress={() => void run(a)}
          >
            {a.label}
          </Button>
        ))}
        {props.onCancel === undefined ? null : (
          <Button variant="secondary" onPress={props.onCancel}>
            {t("common.cancel")}
          </Button>
        )}
      </div>
    </fieldset>
  );
}

/** What a screen shows while it has no data: loading, "not yours to see", or the problem. */
export function Waiting(props: { readonly error: unknown }) {
  if (props.error === null) return <p role="status">{t("common.loading")}</p>;
  return props.error instanceof ApiError && props.error.status === 404 ? (
    <Note tone="blue">{t("planning.not_here")}</Note>
  ) : (
    <Note tone="amber" alert>
      {problemText(props.error)}
    </Note>
  );
}
