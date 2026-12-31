/**
 * Collection assessments in the admin (T-134, D-405): a record's
 * assessments on its page (the current one first, then its history) with
 * "Add an assessment" for people who may edit it, and the site's
 * assessment report (filters, counts and totals, a CSV download) on the
 * Reports screen.
 *
 * Assessments are never changed: a newer one becomes the current one. The
 * valuation is shown only when the server sends it (people who may edit the
 * target, Q-16); otherwise a line says one is recorded.
 *
 * Staff-only. The panel is shown only when the server answers (it decides
 * who may read). Every value is rendered as text by React, never as HTML.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api, apiFile } from "../api";
import { Button, Note } from "../components/ui";
import { eventsKey, localToday } from "../events/RecordEvents";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { errorText } from "../storage/Storage";

const CONDITIONS = ["good", "fair", "needs_conservation"] as const;
const HOUSING = ["rehouse", "mould", "pests", "fragile"] as const;
const PROCESSING = ["unprocessed", "partly", "processed"] as const;
const VALUES = ["low", "medium", "high"] as const;
const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
/** Core's limits (assessments.ts). */
const MAX_LINE = 200;
const MAX_NOTE = 2_000;

export interface Assessment {
  readonly id: string;
  readonly recordId?: string;
  readonly containerId?: string;
  readonly on: string;
  readonly by: string;
  readonly condition?: string;
  readonly conditionNote?: string;
  readonly housing?: readonly string[];
  readonly processing?: string;
  readonly processedPercent?: number;
  readonly researchValue?: string;
  readonly priority?: string;
  readonly linearFeet?: number;
  readonly items?: number;
  readonly valuation?: {
    readonly amount: string;
    readonly currency: string;
    readonly note?: string;
  };
  readonly note?: string;
}

export interface AssessmentView {
  readonly assessment: Assessment;
  readonly valuationHidden: boolean;
  readonly recordedBy: string;
  readonly recordedAt: string;
}

/** A record's or a container's assessments path. */
export function assessmentsPath(target: { recordId: string } | { containerId: string }): string {
  return "recordId" in target
    ? `/api/records/${encodeURIComponent(target.recordId)}/assessments`
    : `/api/storage/locations/${encodeURIComponent(target.containerId)}/assessments`;
}

export const assessmentsKey = (path: string) => ["assessments", path] as const;

const conditionName = (c: string) => t(`assessment.condition.${c}`);
const housingName = (h: string) => t(`assessment.housing.${h}`);
const processingName = (p: string) => t(`assessment.processing.${p}`);
const levelName = (l: string) => t(`assessment.level.${l}`);

export interface AssessmentForm {
  readonly on: string;
  readonly by: string;
  readonly condition: string;
  readonly conditionNote: string;
  readonly housing: readonly string[];
  readonly processing: string;
  readonly processedPercent: string;
  readonly researchValue: string;
  readonly priority: string;
  readonly linearFeet: string;
  readonly items: string;
  readonly amount: string;
  readonly currency: string;
  readonly valuationNote: string;
  readonly note: string;
}

/**
 * What is sent for the form: trimmed, empty boxes left out, the percentage
 * only when partly processed, the valuation only with an amount. Numbers
 * that don't read as numbers are sent as typed, for the server to refuse
 * with its own words.
 */
export function assessmentBody(form: AssessmentForm): Record<string, unknown> {
  const body: Record<string, unknown> = { on: form.on.trim(), by: form.by.trim() };
  const put = (key: string, value: string) => {
    const v = value.trim();
    if (v !== "") body[key] = v;
  };
  const num = (key: string, value: string) => {
    const v = value.trim();
    if (v === "") return;
    const n = Number(v);
    body[key] = Number.isFinite(n) ? n : v;
  };
  put("condition", form.condition);
  put("conditionNote", form.conditionNote);
  if (form.housing.length > 0) body.housing = [...form.housing];
  put("processing", form.processing);
  if (form.processing === "partly") num("processedPercent", form.processedPercent);
  put("researchValue", form.researchValue);
  put("priority", form.priority);
  num("linearFeet", form.linearFeet);
  num("items", form.items);
  if (form.amount.trim() !== "") {
    const valuation: Record<string, string> = {
      amount: form.amount.trim(),
      currency: form.currency.trim().toUpperCase(),
    };
    if (form.valuationNote.trim() !== "") valuation.note = form.valuationNote.trim();
    body.valuation = valuation;
  }
  put("note", form.note);
  return body;
}

const EMPTY: Omit<AssessmentForm, "on"> = {
  by: "",
  condition: "",
  conditionNote: "",
  housing: [],
  processing: "",
  processedPercent: "",
  researchValue: "",
  priority: "",
  linearFeet: "",
  items: "",
  amount: "",
  currency: "USD",
  valuationNote: "",
  note: "",
};

function Check(props: {
  readonly label: string;
  readonly isSelected: boolean;
  readonly onChange: (v: boolean) => void;
}) {
  return (
    <CheckboxField isSelected={props.isSelected} onChange={props.onChange}>
      <CheckboxButton>
        <span aria-hidden="true">{props.isSelected ? "☑ " : "☐ "}</span>
        {props.label}
      </CheckboxButton>
    </CheckboxField>
  );
}

function choices(ids: readonly string[], name: (id: string) => string, none: string) {
  return [{ id: "", label: none }, ...ids.map((id) => ({ id, label: name(id) }))];
}

function AddAssessment(props: {
  readonly path: string;
  readonly recordId?: string | undefined;
  readonly onDone: (saved: boolean) => void;
}) {
  const queries = useQueryClient();
  const [form, setForm] = useState<AssessmentForm>({ ...EMPTY, on: localToday() });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<AssessmentForm>) => {
    setForm({ ...form, ...patch });
  };

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await api(props.path, { method: "POST", body: { assessment: assessmentBody(form) } });
      await queries.invalidateQueries({ queryKey: assessmentsKey(props.path) });
      // An assessment of a record adds an "appraised" event to it.
      if (props.recordId !== undefined) {
        await queries.invalidateQueries({ queryKey: eventsKey(props.recordId) });
      }
      props.onDone(true);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const ready =
    form.on.trim() !== "" &&
    form.by.trim() !== "" &&
    (form.processing !== "partly" || form.processedPercent.trim() !== "");
  const none = t("assessment.none_chosen");

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("assessment.add")}</legend>
      <TextInput
        day
        label={t("assessment.on")}
        value={form.on}
        onChange={(on) => {
          set({ on });
        }}
        maxLength={10}
        help={t("assessment.on_help")}
        isRequired
      />
      <TextInput
        label={t("assessment.by")}
        value={form.by}
        onChange={(by) => {
          set({ by });
        }}
        maxLength={MAX_LINE}
        isRequired
      />
      <Choice
        label={t("assessment.condition")}
        value={form.condition}
        options={choices(CONDITIONS, conditionName, none)}
        onChange={(condition) => {
          set({ condition });
        }}
      />
      <TextInput
        label={t("assessment.condition_note")}
        value={form.conditionNote}
        onChange={(conditionNote) => {
          set({ conditionNote });
        }}
        maxLength={MAX_NOTE}
        multiline
      />
      <div role="group" aria-label={t("assessment.housing")}>
        <p className={styles.meta}>{t("assessment.housing")}</p>
        {HOUSING.map((h) => (
          <Check
            key={h}
            label={housingName(h)}
            isSelected={form.housing.includes(h)}
            onChange={(on) => {
              set({
                housing: on ? [...form.housing, h] : form.housing.filter((x) => x !== h),
              });
            }}
          />
        ))}
      </div>
      <Choice
        label={t("assessment.processing")}
        value={form.processing}
        options={choices(PROCESSING, processingName, none)}
        onChange={(processing) => {
          set({ processing });
        }}
      />
      {form.processing === "partly" ? (
        <TextInput
          label={t("assessment.percent")}
          value={form.processedPercent}
          onChange={(processedPercent) => {
            set({ processedPercent });
          }}
          maxLength={2}
          isRequired
        />
      ) : null}
      <Choice
        label={t("assessment.research_value")}
        value={form.researchValue}
        options={choices(VALUES, levelName, none)}
        onChange={(researchValue) => {
          set({ researchValue });
        }}
      />
      <Choice
        label={t("assessment.priority")}
        value={form.priority}
        options={choices(PRIORITIES, levelName, none)}
        onChange={(priority) => {
          set({ priority });
        }}
      />
      <TextInput
        label={t("assessment.linear_feet")}
        value={form.linearFeet}
        onChange={(linearFeet) => {
          set({ linearFeet });
        }}
        maxLength={12}
      />
      <TextInput
        label={t("assessment.items")}
        value={form.items}
        onChange={(items) => {
          set({ items });
        }}
        maxLength={12}
      />
      <TextInput
        label={t("assessment.amount")}
        value={form.amount}
        onChange={(amount) => {
          set({ amount });
        }}
        maxLength={16}
        help={t("assessment.amount_help")}
      />
      {form.amount.trim() === "" ? null : (
        <>
          <TextInput
            label={t("assessment.currency")}
            value={form.currency}
            onChange={(currency) => {
              set({ currency });
            }}
            maxLength={3}
          />
          <TextInput
            label={t("assessment.valuation_note")}
            value={form.valuationNote}
            onChange={(valuationNote) => {
              set({ valuationNote });
            }}
            maxLength={MAX_NOTE}
            multiline
          />
        </>
      )}
      <TextInput
        label={t("assessment.note")}
        value={form.note}
        onChange={(note) => {
          set({ note });
        }}
        maxLength={MAX_NOTE}
        multiline
      />
      <div className={styles.actions}>
        <Button variant="primary" onPress={() => void save()} isDisabled={busy || !ready}>
          {t("assessment.save")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            props.onDone(false);
          }}
          isDisabled={busy}
        >
          {t("common.cancel")}
        </Button>
      </div>
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </fieldset>
  );
}

/** One assessment's details, as lines of text. */
function Details(props: { readonly view: AssessmentView; readonly userId?: string | undefined }) {
  const a = props.view.assessment;
  const facts: string[] = [];
  if (a.condition !== undefined) {
    facts.push(`${t("assessment.condition")}: ${conditionName(a.condition)}`);
  }
  if (a.housing !== undefined) {
    facts.push(t("assessment.housing_list", { needs: a.housing.map(housingName).join(", ") }));
  }
  if (a.processing !== undefined) {
    facts.push(
      a.processing === "partly" && a.processedPercent !== undefined
        ? t("assessment.processing_partly", { percent: a.processedPercent })
        : processingName(a.processing),
    );
  }
  if (a.researchValue !== undefined) {
    facts.push(`${t("assessment.research_value")}: ${levelName(a.researchValue)}`);
  }
  if (a.priority !== undefined) {
    facts.push(`${t("assessment.priority")}: ${levelName(a.priority)}`);
  }
  if (a.linearFeet !== undefined) {
    facts.push(`${t("assessment.linear_feet")}: ${String(a.linearFeet)}`);
  }
  if (a.items !== undefined) facts.push(`${t("assessment.items")}: ${String(a.items)}`);
  if (a.valuation !== undefined) {
    facts.push(
      `${t("assessment.valuation")}: ${a.valuation.amount} ${a.valuation.currency}${
        a.valuation.note === undefined ? "" : ` (${a.valuation.note})`
      }`,
    );
  }
  const when = localDayOf(props.view.recordedAt);
  const mine = props.userId !== undefined && props.view.recordedBy === props.userId;
  return (
    <>
      <strong>{t("assessment.summary", { on: a.on, by: a.by })}</strong>
      {facts.length === 0 ? null : <div>{facts.join(" · ")}</div>}
      {a.conditionNote === undefined ? null : <div>{a.conditionNote}</div>}
      {props.view.valuationHidden ? (
        <div className={styles.meta}>{t("assessment.valuation_hidden")}</div>
      ) : null}
      {a.note === undefined ? null : <div>{a.note}</div>}
      <div className={styles.meta}>
        {mine ? t("assessment.by_you", { when }) : t("assessment.recorded", { when })}
      </div>
    </>
  );
}

/** A record's or a container's assessments, with "Add an assessment" for editors. */
export function TargetAssessments(props: {
  readonly target: { recordId: string } | { containerId: string };
  readonly canAdd: boolean;
  readonly userId?: string | undefined;
}) {
  const path = assessmentsPath(props.target);
  const list = useQuery({
    queryKey: assessmentsKey(path),
    queryFn: () =>
      api<{ assessments: readonly AssessmentView[] }>(path).then((reply) => reply.assessments),
    retry: false,
  });
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  if (list.data === undefined) return null;
  const views = list.data;
  const titleId = `assessments-${"recordId" in props.target ? props.target.recordId : props.target.containerId}`;
  return (
    <RecordPanel
      titleId={titleId}
      title={t("assessment.title")}
      status={t("records.panel.count", { count: views.length })}
    >
      <p className={styles.meta}>{t("assessment.lead")}</p>
      {views.length === 0 ? (
        <p className={styles.meta}>{t("assessment.none")}</p>
      ) : (
        <ul aria-label={t("assessment.title")}>
          {views.map((v, i) => (
            <li key={v.assessment.id}>
              {i === 0 ? <span className={styles.meta}>{t("assessment.current")} </span> : null}
              <Details view={v} userId={props.userId} />
            </li>
          ))}
        </ul>
      )}
      {added ? <p role="status">{t("assessment.added")}</p> : null}
      {!props.canAdd ? null : adding ? (
        <AddAssessment
          path={path}
          recordId={"recordId" in props.target ? props.target.recordId : undefined}
          onDone={(saved) => {
            setAdding(false);
            setAdded(saved);
          }}
        />
      ) : (
        <Button
          variant="secondary"
          onPress={() => {
            setAdded(false);
            setAdding(true);
          }}
        >
          {t("assessment.add")}
        </Button>
      )}
    </RecordPanel>
  );
}

interface ReportReply {
  readonly rows: readonly {
    readonly target: string;
    readonly targetId: string;
    readonly title: string;
    readonly assessment: Assessment;
  }[];
  readonly totals: {
    readonly assessed: number;
    readonly linearFeet: number;
    readonly items: number;
    readonly valuation?: Readonly<Record<string, string>>;
  };
  readonly withValuation: boolean;
  readonly more: boolean;
}

/** The site's assessment report, on the Reports screen. */
export function AssessmentReport(props: { readonly siteId: string; readonly siteName: string }) {
  const [condition, setCondition] = useState("");
  const [priority, setPriority] = useState("");
  const [processing, setProcessing] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const query = new URLSearchParams();
  if (condition !== "") query.set("condition", condition);
  if (priority !== "") query.set("priority", priority);
  if (processing !== "") query.set("processing", processing);
  const qs = query.toString();
  const report = useQuery({
    queryKey: ["assessment-report", props.siteId, qs],
    queryFn: () =>
      api<ReportReply>(`/api/assessments/report${qs === "" ? "" : `?${qs}`}`, {
        site: props.siteId,
      }),
    retry: false,
  });
  // Nothing for people who may not read the site's whole catalog.
  if (
    report.error instanceof ApiError &&
    (report.error.status === 403 || report.error.status === 404)
  ) {
    return null;
  }
  const any = t("assessment.any");

  async function download() {
    setProblem(null);
    try {
      const blob = await apiFile(`/api/assessments/report?${qs === "" ? "" : `${qs}&`}format=csv`, {
        type: "text/csv",
        site: props.siteId,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "assessments.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setProblem(errorText(error));
    }
  }

  const data = report.data;
  return (
    <section className={styles.panel} aria-labelledby="assessment-report-title">
      <h2 id="assessment-report-title" className={styles.sectionTitle}>
        {t("assessment.report_title")}
      </h2>
      <p className={styles.meta}>{t("assessment.report_lead", { site: props.siteName })}</p>
      <Choice
        label={t("assessment.condition")}
        value={condition}
        options={choices(CONDITIONS, conditionName, any)}
        onChange={setCondition}
      />
      <Choice
        label={t("assessment.priority")}
        value={priority}
        options={choices(PRIORITIES, levelName, any)}
        onChange={setPriority}
      />
      <Choice
        label={t("assessment.processing")}
        value={processing}
        options={choices(PROCESSING, processingName, any)}
        onChange={setProcessing}
      />
      {data === undefined ? (
        report.error === null ? (
          <p className={styles.meta}>{t("common.loading")}</p>
        ) : (
          // A missed answer leaves the choices above, to be tried again (S-1989).
          <Note tone="amber" alert>
            {errorText(report.error)}
          </Note>
        )
      ) : (
        <>
          <p role="status">
            {t("assessment.report_count", { count: data.totals.assessed })}{" "}
            {data.totals.assessed === 0
              ? null
              : t("assessment.report_totals", {
                  feet: data.totals.linearFeet,
                  items: data.totals.items,
                })}
          </p>
          {data.totals.valuation === undefined
            ? null
            : Object.entries(data.totals.valuation).map(([currency, amount]) => (
                <p key={currency}>{t("assessment.report_value", { amount, currency })}</p>
              ))}
          {data.more ? <Note tone="amber">{t("assessment.report_more")}</Note> : null}
          {data.rows.length === 0 ? null : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">{t("assessment.report_title_column")}</th>
                    <th scope="col">{t("assessment.on")}</th>
                    <th scope="col">{t("assessment.condition")}</th>
                    <th scope="col">{t("assessment.processing")}</th>
                    <th scope="col">{t("assessment.priority")}</th>
                    <th scope="col">{t("assessment.linear_feet")}</th>
                    <th scope="col">{t("assessment.items")}</th>
                    {data.withValuation ? <th scope="col">{t("assessment.valuation")}</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((row) => {
                    const a = row.assessment;
                    return (
                      <tr key={row.targetId}>
                        <td>{row.title}</td>
                        <td>{a.on}</td>
                        <td>{a.condition === undefined ? "" : conditionName(a.condition)}</td>
                        <td>{a.processing === undefined ? "" : processingName(a.processing)}</td>
                        <td>{a.priority === undefined ? "" : levelName(a.priority)}</td>
                        <td>{a.linearFeet === undefined ? "" : String(a.linearFeet)}</td>
                        <td>{a.items === undefined ? "" : String(a.items)}</td>
                        {data.withValuation ? (
                          <td>
                            {a.valuation === undefined
                              ? ""
                              : `${a.valuation.amount} ${a.valuation.currency}`}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Button variant="secondary" onPress={() => void download()}>
            {t("assessment.report_download")}
          </Button>
        </>
      )}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </section>
  );
}
