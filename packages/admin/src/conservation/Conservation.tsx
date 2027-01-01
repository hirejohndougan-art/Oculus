/**
 * Conservation, valuations and insurance on a record's page (T-170d1;
 * D-466, D-467, D-468, D-469): its conservation treatments (propose,
 * approve, record the work, complete, cancel, each save's history), its
 * valuations, and the insurance policies naming it.
 *
 * The server decides who may read what: a panel is shown only when its
 * read answers (valuations and policies only to people with the Finances
 * permission there; a treatment's cost only to them too). Approving needs
 * the permission to publish the record, and an approval is always in the
 * name of the person saving it. Every value is rendered as text by React,
 * never as HTML. STAFF ONLY.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { localToday } from "../events/RecordEvents";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { Choice, ConfirmPanel, TextInput } from "../records/controls";
import { errorText } from "../storage/Storage";

/** Core's limits (treatments.ts). */
const MAX_LINE = 200;
const MAX_NOTE = 2_000;

export const VALUATION_PURPOSES = [
  "insurance",
  "loan",
  "acquisition",
  "donation",
  "sale",
  "deaccession",
  "other",
] as const;

export interface Money {
  readonly amount: string;
  readonly currency: string;
}

export interface Treatment {
  readonly id: string;
  readonly recordId: string;
  readonly status: "proposed" | "approved" | "completed" | "cancelled";
  readonly proposedOn: string;
  readonly proposedBy: string;
  readonly proposal: string;
  readonly approval?: { readonly by: string; readonly on: string; readonly note?: string };
  readonly conservator?: string;
  readonly startedOn?: string;
  readonly completedOn?: string;
  readonly materials?: string;
  readonly methods?: string;
  readonly beforePhotos?: readonly string[];
  readonly afterPhotos?: readonly string[];
  readonly cost?: Money;
  readonly recommendations?: string;
  /** The day to look at it again (S-634). */
  readonly recallOn?: string;
  readonly note?: string;
}

export interface TreatmentView {
  readonly treatment: Treatment;
  readonly version: number;
  readonly costHidden: boolean;
  readonly savedBy: string;
  readonly savedAt: string;
}

interface ValuationView {
  readonly valuation: {
    readonly id: string;
    readonly valuedOn: string;
    readonly valuer: string;
    readonly amount: string;
    readonly currency: string;
    readonly purpose: string;
    readonly revalueOn?: string;
    readonly note?: string;
  };
  readonly recordedAt: string;
}

interface PolicyView {
  readonly policy: {
    readonly id: string;
    readonly kind: string;
    readonly insurer: string;
    readonly policyNumber: string;
    readonly beginsOn: string;
    readonly endsOn: string;
    readonly cover?: Money;
    readonly recordIds: readonly string[];
    readonly loanIds?: readonly string[];
    readonly note?: string;
  };
  readonly version: number;
}

const enc = encodeURIComponent;
export const treatmentsKey = (recordId: string) => ["treatments", recordId] as const;
const valuationsKey = (recordId: string) => ["valuations", recordId] as const;
const policiesKey = (recordId: string) => ["policies", recordId] as const;

/** The work's details as a form holds them: text boxes, empty when not given. */
export interface WorkForm {
  readonly conservator: string;
  readonly startedOn: string;
  readonly completedOn: string;
  readonly materials: string;
  readonly methods: string;
  readonly recommendations: string;
  readonly recallOn: string;
  readonly amount: string;
  readonly currency: string;
  readonly note: string;
  /** Digital asset records: photographs before and after (T-170d3). */
  readonly beforePhotos: readonly string[];
  readonly afterPhotos: readonly string[];
}

export function workForm(tr: Treatment): WorkForm {
  return {
    conservator: tr.conservator ?? "",
    startedOn: tr.startedOn ?? "",
    completedOn: tr.completedOn ?? "",
    materials: tr.materials ?? "",
    methods: tr.methods ?? "",
    recommendations: tr.recommendations ?? "",
    recallOn: tr.recallOn ?? "",
    amount: tr.cost?.amount ?? "",
    currency: tr.cost?.currency ?? "USD",
    note: tr.note ?? "",
    beforePhotos: tr.beforePhotos ?? [],
    afterPhotos: tr.afterPhotos ?? [],
  };
}

/**
 * The treatment to send for the next save: what is stored (less what the
 * service sets: its ID, organization and proposer), with the form's work
 * details over it (trimmed; an emptied box removes the value) and the new
 * status. The cost is sent only when the person may see it (`withCost`):
 * otherwise the stored one is kept by the server.
 */
export function nextTreatment(
  before: Treatment,
  form: WorkForm,
  status: Treatment["status"],
  extra: { readonly approval?: Treatment["approval"]; readonly withCost: boolean },
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    recordId: before.recordId,
    status,
    proposedOn: before.proposedOn,
    proposal: before.proposal,
  };
  const approval = extra.approval ?? before.approval;
  if (approval !== undefined) out.approval = approval;
  // The photographs chosen on the form (T-170d3); none chosen, none sent.
  if (form.beforePhotos.length > 0) out.beforePhotos = [...form.beforePhotos];
  if (form.afterPhotos.length > 0) out.afterPhotos = [...form.afterPhotos];
  const put = (
    key:
      | "conservator"
      | "startedOn"
      | "completedOn"
      | "materials"
      | "methods"
      | "recommendations"
      | "recallOn"
      | "note",
  ) => {
    const v = form[key].trim();
    if (v !== "") out[key] = v;
  };
  put("conservator");
  put("startedOn");
  put("completedOn");
  put("materials");
  put("methods");
  put("recommendations");
  put("recallOn");
  put("note");
  if (extra.withCost && form.amount.trim() !== "") {
    out.cost = { amount: form.amount.trim(), currency: form.currency.trim().toUpperCase() };
  }
  return out;
}

function line(label: string, value: string | undefined): string | null {
  return value === undefined || value === "" ? null : `${label}: ${value}`;
}

/** One treatment as lines of text. */
function TreatmentDetails(props: { readonly view: TreatmentView }) {
  const tr = props.view.treatment;
  const facts = [
    line(t("conservation.treatment.conservator"), tr.conservator),
    line(t("conservation.treatment.started"), tr.startedOn),
    line(t("conservation.treatment.completed"), tr.completedOn),
    line(t("conservation.treatment.materials"), tr.materials),
    line(t("conservation.treatment.methods"), tr.methods),
    line(t("conservation.treatment.recommendations"), tr.recommendations),
    line(t("conservation.treatment.recall"), tr.recallOn),
    tr.cost === undefined
      ? null
      : line(t("conservation.treatment.cost"), `${tr.cost.amount} ${tr.cost.currency}`),
    line(t("conservation.treatment.note"), tr.note),
  ].filter((x): x is string => x !== null);
  const photos = (tr.beforePhotos?.length ?? 0) + (tr.afterPhotos?.length ?? 0);
  return (
    <>
      <strong>
        {t("conservation.treatment.summary", {
          status: t(`conservation.status.${tr.status}`),
          on: tr.proposedOn,
        })}
      </strong>
      <div>{tr.proposal}</div>
      {tr.approval === undefined ? null : (
        <div className={styles.meta}>
          {t("conservation.treatment.approved_on", { on: tr.approval.on })}
          {tr.approval.note === undefined ? "" : ` (${tr.approval.note})`}
        </div>
      )}
      {facts.map((f) => (
        <div key={f}>{f}</div>
      ))}
      {photos === 0 ? null : (
        <div className={styles.meta}>{t("conservation.treatment.photos", { count: photos })}</div>
      )}
      {props.view.costHidden ? (
        <div className={styles.meta}>{t("conservation.treatment.cost_hidden")}</div>
      ) : null}
    </>
  );
}

interface Scan {
  readonly id: string;
  readonly title: string;
  readonly mediaType?: string;
}

/** The record's pictures to choose before and after photographs from (T-170d3). */
function PhotoChoice(props: {
  readonly recordId: string;
  readonly siteId: string;
  readonly form: WorkForm;
  readonly set: (patch: Partial<WorkForm>) => void;
}) {
  const scans = useQuery({
    queryKey: ["record", props.recordId, "scans"],
    queryFn: () =>
      api<{ scans: readonly Scan[] }>(`/api/records/${enc(props.recordId)}/scans`, {
        site: props.siteId,
      }),
    retry: false,
  });
  const pictures = (scans.data?.scans ?? []).filter(
    (s) => s.mediaType === undefined || s.mediaType.startsWith("image/"),
  );
  if (pictures.length === 0) {
    return <p className={styles.meta}>{t("conservation.photos.none")}</p>;
  }
  const side = (key: "beforePhotos" | "afterPhotos", label: string) => (
    <div role="group" aria-label={label}>
      <p className={styles.meta}>{label}</p>
      {pictures.map((p) => {
        const on = props.form[key].includes(p.id);
        return (
          <CheckboxField
            key={p.id}
            isSelected={on}
            onChange={(v) => {
              props.set({
                [key]: v ? [...props.form[key], p.id] : props.form[key].filter((x) => x !== p.id),
              });
            }}
          >
            <CheckboxButton>
              <span aria-hidden="true">{on ? "☑ " : "☐ "}</span>
              {p.title}
            </CheckboxButton>
          </CheckboxField>
        );
      })}
    </div>
  );
  return (
    <>
      {side("beforePhotos", t("conservation.photos.before"))}
      {side("afterPhotos", t("conservation.photos.after"))}
    </>
  );
}

function WorkFields(props: {
  readonly form: WorkForm;
  readonly set: (patch: Partial<WorkForm>) => void;
  readonly withCost: boolean;
  readonly recordId: string;
  readonly siteId: string | undefined;
}) {
  const { form, set } = props;
  const text = (
    key:
      | "conservator"
      | "startedOn"
      | "completedOn"
      | "materials"
      | "methods"
      | "recommendations"
      | "recallOn"
      | "amount"
      | "currency"
      | "note",
    label: string,
    max: number,
    multiline = false,
  ) => (
    <TextInput
      day={max === 10}
      label={label}
      value={form[key]}
      onChange={(v) => {
        set({ [key]: v });
      }}
      maxLength={max}
      multiline={multiline}
    />
  );
  return (
    <>
      {text("conservator", t("conservation.treatment.conservator"), MAX_LINE)}
      {text("startedOn", t("conservation.treatment.started"), 10)}
      {text("completedOn", t("conservation.treatment.completed"), 10)}
      {text("materials", t("conservation.treatment.materials"), MAX_NOTE, true)}
      {text("methods", t("conservation.treatment.methods"), MAX_NOTE, true)}
      {text("recommendations", t("conservation.treatment.recommendations"), MAX_NOTE, true)}
      {text("recallOn", t("conservation.treatment.recall_on"), 10)}
      {props.withCost ? (
        <>
          {text("amount", t("conservation.treatment.cost"), 16)}
          {form.amount.trim() === "" ? null : text("currency", t("conservation.currency"), 3)}
        </>
      ) : null}
      {text("note", t("conservation.treatment.note"), MAX_NOTE, true)}
      {props.siteId === undefined ? null : (
        <PhotoChoice recordId={props.recordId} siteId={props.siteId} form={form} set={set} />
      )}
    </>
  );
}

function TreatmentHistory(props: { readonly treatmentId: string; readonly version: number }) {
  const history = useQuery({
    // By version, so a save while it is open is added to it (S-1989).
    queryKey: ["treatment-history", props.treatmentId, props.version],
    queryFn: () =>
      api<{ versions: readonly TreatmentView[] }>(
        `/api/treatments/${enc(props.treatmentId)}/history`,
      ).then((r) => r.versions),
    retry: false,
  });
  if (history.data === undefined) {
    return history.error === null ? null : (
      <Note tone="amber" alert>
        {errorText(history.error)}
      </Note>
    );
  }
  return (
    <ol aria-label={t("conservation.treatment.history")}>
      {history.data.map((v) => (
        <li key={v.version}>
          {t("conservation.treatment.version", {
            version: v.version,
            status: t(`conservation.status.${v.treatment.status}`),
            when: localDayOf(v.savedAt),
          })}
        </li>
      ))}
    </ol>
  );
}

/** The actions on one open treatment. */
function TreatmentActions(props: {
  readonly view: TreatmentView;
  readonly canEdit: boolean;
  readonly canPublish: boolean;
  readonly userId: string | undefined;
  readonly siteId: string | undefined;
}) {
  const queries = useQueryClient();
  const tr = props.view.treatment;
  const withCost = !props.view.costHidden;
  // What the form was opened on: read again meanwhile, a newer version is
  // someone else's change, never to be saved over (S-1980).
  const [work, setWork] = useState<{ readonly view: TreatmentView; readonly form: WorkForm }>();
  const [cancelling, setCancelling] = useState(false);
  const [history, setHistory] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const finished = tr.status === "completed" || tr.status === "cancelled";

  async function save(status: Treatment["status"], approve = false) {
    setBusy(true);
    setProblem(null);
    const { view, form } = work ?? { view: props.view, form: workForm(tr) };
    try {
      const body = nextTreatment(view.treatment, form, status, {
        withCost,
        ...(approve && props.userId !== undefined
          ? { approval: { by: props.userId, on: localToday() } }
          : {}),
      });
      await api(`/api/treatments/${enc(tr.id)}`, {
        method: "PUT",
        body: { treatment: body, expectedVersion: view.version },
      });
      await queries.invalidateQueries({ queryKey: treatmentsKey(tr.recordId) });
      setWork(undefined);
      setCancelling(false);
    } catch (error) {
      setCancelling(false);
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {finished || !props.canEdit ? null : (
        <div className={styles.actions}>
          {tr.status === "proposed" &&
          props.canPublish &&
          props.userId !== undefined &&
          props.userId !== tr.proposedBy ? (
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => void save("approved", true)}
            >
              {t("conservation.treatment.approve")}
            </Button>
          ) : null}
          {tr.status === "approved" ? (
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() => {
                setWork(work === undefined ? { view: props.view, form: workForm(tr) } : undefined);
              }}
            >
              {t("conservation.treatment.record_work")}
            </Button>
          ) : null}
          <Button
            variant="link"
            isDisabled={busy}
            onPress={() => {
              setCancelling(true);
            }}
          >
            {t("conservation.treatment.cancel")}
          </Button>
        </div>
      )}
      {/* A cancelled treatment never changes again, so one press isn't enough (S-1989). */}
      <ConfirmPanel
        isOpen={cancelling}
        title={t("conservation.treatment.cancel_sure")}
        confirmLabel={t("conservation.treatment.cancel")}
        cancelLabel={t("conservation.treatment.keep")}
        danger
        busy={busy}
        onConfirm={() => void save("cancelled")}
        onCancel={() => {
          setCancelling(false);
        }}
      >
        <p>{t("conservation.treatment.cancel_text")}</p>
      </ConfirmPanel>
      {/* Two people (S-634): whoever proposed it asks someone else. */}
      {tr.status === "proposed" && props.canPublish && props.userId === tr.proposedBy ? (
        <p className={styles.meta}>{t("conservation.treatment.someone_else")}</p>
      ) : null}
      {work !== undefined ? (
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>{t("conservation.treatment.record_work")}</legend>
          <WorkFields
            form={work.form}
            withCost={withCost}
            recordId={tr.recordId}
            siteId={props.siteId}
            set={(patch) => {
              setWork({ ...work, form: { ...work.form, ...patch } });
            }}
          />
          <div className={styles.actions}>
            <Button variant="secondary" isDisabled={busy} onPress={() => void save("approved")}>
              {t("conservation.treatment.save_work")}
            </Button>
            <Button
              variant="primary"
              isDisabled={busy || work.form.completedOn.trim() === ""}
              onPress={() => void save("completed")}
            >
              {t("conservation.treatment.complete")}
            </Button>
          </div>
        </fieldset>
      ) : null}
      <Button
        variant="link"
        onPress={() => {
          setHistory(!history);
        }}
      >
        {history ? t("conservation.treatment.hide_history") : t("conservation.treatment.history")}
      </Button>
      {history ? <TreatmentHistory treatmentId={tr.id} version={props.view.version} /> : null}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </div>
  );
}

function ProposeTreatment(props: { readonly recordId: string; readonly onDone: () => void }) {
  const queries = useQueryClient();
  const [proposal, setProposal] = useState("");
  const [proposedOn, setProposedOn] = useState(localToday());
  const [conservator, setConservator] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/api/records/${enc(props.recordId)}/treatments`, {
        method: "POST",
        body: {
          treatment: {
            status: "proposed",
            proposedOn: proposedOn.trim(),
            proposal: proposal.trim(),
            ...(conservator.trim() === "" ? {} : { conservator: conservator.trim() }),
          },
        },
      });
      await queries.invalidateQueries({ queryKey: treatmentsKey(props.recordId) });
      props.onDone();
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("conservation.treatment.propose")}</legend>
      <TextInput
        label={t("conservation.treatment.proposal")}
        value={proposal}
        onChange={setProposal}
        maxLength={MAX_NOTE}
        multiline
        isRequired
      />
      <TextInput
        day
        label={t("conservation.treatment.proposed_on")}
        value={proposedOn}
        onChange={setProposedOn}
        maxLength={10}
        isRequired
      />
      <TextInput
        label={t("conservation.treatment.conservator")}
        value={conservator}
        onChange={setConservator}
        maxLength={MAX_LINE}
      />
      <div className={styles.actions}>
        <Button
          variant="primary"
          isDisabled={busy || proposal.trim() === "" || proposedOn.trim() === ""}
          onPress={() => void save()}
        >
          {t("conservation.treatment.propose")}
        </Button>
        <Button variant="secondary" isDisabled={busy} onPress={props.onDone}>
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

/** A record's conservation treatments. */
export function RecordTreatments(props: {
  readonly recordId: string;
  readonly canEdit: boolean;
  readonly canPublish: boolean;
  readonly userId?: string | undefined;
  /** The working site, for the record's pictures (T-170d3). */
  readonly siteId?: string | undefined;
}) {
  const list = useQuery({
    queryKey: treatmentsKey(props.recordId),
    queryFn: () =>
      api<{ treatments: readonly TreatmentView[] }>(
        `/api/records/${enc(props.recordId)}/treatments`,
      ).then((r) => r.treatments),
    retry: false,
  });
  const [proposing, setProposing] = useState(false);
  if (list.data === undefined) return null;
  const titleId = `treatments-${props.recordId}`;
  return (
    <RecordPanel
      titleId={titleId}
      title={t("conservation.treatments.title")}
      status={t("records.panel.count", { count: list.data.length })}
    >
      {list.data.length === 0 ? (
        <p className={styles.meta}>{t("conservation.treatments.none")}</p>
      ) : (
        <ul aria-label={t("conservation.treatments.title")}>
          {list.data.map((v) => (
            <li key={v.treatment.id}>
              <TreatmentDetails view={v} />
              <TreatmentActions
                view={v}
                canEdit={props.canEdit}
                canPublish={props.canPublish}
                userId={props.userId}
                siteId={props.siteId}
              />
            </li>
          ))}
        </ul>
      )}
      {!props.canEdit ? null : proposing ? (
        <ProposeTreatment
          recordId={props.recordId}
          onDone={() => {
            setProposing(false);
          }}
        />
      ) : (
        <Button
          variant="secondary"
          onPress={() => {
            setProposing(true);
          }}
        >
          {t("conservation.treatment.propose")}
        </Button>
      )}
    </RecordPanel>
  );
}

function AddValuation(props: { readonly recordId: string; readonly onDone: () => void }) {
  const queries = useQueryClient();
  const [form, setForm] = useState({
    valuedOn: localToday(),
    valuer: "",
    amount: "",
    currency: "USD",
    purpose: "insurance",
    revalueOn: "",
    note: "",
  });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => {
    setForm({ ...form, ...patch });
  };

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/api/records/${enc(props.recordId)}/valuations`, {
        method: "POST",
        body: {
          valuation: {
            valuedOn: form.valuedOn.trim(),
            valuer: form.valuer.trim(),
            amount: form.amount.trim(),
            currency: form.currency.trim().toUpperCase(),
            purpose: form.purpose,
            ...(form.revalueOn.trim() === "" ? {} : { revalueOn: form.revalueOn.trim() }),
            ...(form.note.trim() === "" ? {} : { note: form.note.trim() }),
          },
        },
      });
      await queries.invalidateQueries({ queryKey: valuationsKey(props.recordId) });
      props.onDone();
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const ready =
    form.valuedOn.trim() !== "" && form.valuer.trim() !== "" && form.amount.trim() !== "";
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("conservation.valuation.add")}</legend>
      <TextInput
        day
        label={t("conservation.valuation.on")}
        value={form.valuedOn}
        onChange={(valuedOn) => {
          set({ valuedOn });
        }}
        maxLength={10}
        isRequired
      />
      <TextInput
        label={t("conservation.valuation.valuer")}
        value={form.valuer}
        onChange={(valuer) => {
          set({ valuer });
        }}
        maxLength={MAX_LINE}
        isRequired
      />
      <TextInput
        label={t("conservation.valuation.amount")}
        value={form.amount}
        onChange={(amount) => {
          set({ amount });
        }}
        maxLength={16}
        isRequired
      />
      <TextInput
        label={t("conservation.currency")}
        value={form.currency}
        onChange={(currency) => {
          set({ currency });
        }}
        maxLength={3}
      />
      <Choice
        label={t("conservation.valuation.purpose")}
        value={form.purpose}
        options={VALUATION_PURPOSES.map((p) => ({
          id: p,
          label: t(`conservation.purpose.${p}`),
        }))}
        onChange={(purpose) => {
          set({ purpose });
        }}
      />
      <TextInput
        day
        label={t("conservation.valuation.revalue_on")}
        value={form.revalueOn}
        onChange={(revalueOn) => {
          set({ revalueOn });
        }}
        maxLength={10}
      />
      <TextInput
        label={t("conservation.valuation.note")}
        value={form.note}
        onChange={(note) => {
          set({ note });
        }}
        maxLength={MAX_NOTE}
        multiline
      />
      <div className={styles.actions}>
        <Button variant="primary" isDisabled={busy || !ready} onPress={() => void save()}>
          {t("conservation.valuation.add")}
        </Button>
        <Button variant="secondary" isDisabled={busy} onPress={props.onDone}>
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

/** A record's valuations (the current first), for people with Finances there. */
export function RecordValuations(props: { readonly recordId: string; readonly canEdit: boolean }) {
  const list = useQuery({
    queryKey: valuationsKey(props.recordId),
    queryFn: () =>
      api<{ valuations: readonly ValuationView[] }>(
        `/api/records/${enc(props.recordId)}/valuations`,
      ).then((r) => r.valuations),
    retry: false,
  });
  const [adding, setAdding] = useState(false);
  if (list.data === undefined) return null;
  const titleId = `valuations-${props.recordId}`;
  return (
    <RecordPanel
      titleId={titleId}
      title={t("conservation.valuations.title")}
      status={
        list.data[0] === undefined
          ? t("records.panel.none")
          : `${list.data[0].valuation.amount} ${list.data[0].valuation.currency}, ${list.data[0].valuation.valuedOn}`
      }
    >
      {list.data.length === 0 ? (
        <p className={styles.meta}>{t("conservation.valuations.none")}</p>
      ) : (
        <ul aria-label={t("conservation.valuations.title")}>
          {list.data.map((v, i) => (
            <li key={v.valuation.id}>
              {i === 0 ? <span className={styles.meta}>{t("assessment.current")} </span> : null}
              {t("conservation.valuation.summary", {
                amount: `${v.valuation.amount} ${v.valuation.currency}`,
                on: v.valuation.valuedOn,
                valuer: v.valuation.valuer,
                purpose: t(`conservation.purpose.${v.valuation.purpose}`),
              })}
              {v.valuation.revalueOn === undefined ? null : (
                <div className={styles.meta}>
                  {t("conservation.valuation.revalue", { on: v.valuation.revalueOn })}
                </div>
              )}
              {v.valuation.note === undefined ? null : <div>{v.valuation.note}</div>}
            </li>
          ))}
        </ul>
      )}
      {!props.canEdit ? null : adding ? (
        <AddValuation
          recordId={props.recordId}
          onDone={() => {
            setAdding(false);
          }}
        />
      ) : (
        <Button
          variant="secondary"
          onPress={() => {
            setAdding(true);
          }}
        >
          {t("conservation.valuation.add")}
        </Button>
      )}
    </RecordPanel>
  );
}

/** The insurance policies and indemnities naming a record, for people with Finances for them. */
export function RecordPolicies(props: { readonly recordId: string }) {
  const list = useQuery({
    queryKey: policiesKey(props.recordId),
    queryFn: () =>
      api<{ policies: readonly PolicyView[] }>(
        `/api/insurance-policies?recordId=${enc(props.recordId)}`,
      ).then((r) => r.policies),
    retry: false,
  });
  // Nothing to show to someone who may read none: the panel stays away.
  if (list.data === undefined || list.data.length === 0) return null;
  const titleId = `policies-${props.recordId}`;
  return (
    <RecordPanel
      titleId={titleId}
      title={t("conservation.policies.title")}
      status={t("records.panel.count", { count: list.data.length })}
    >
      <ul aria-label={t("conservation.policies.title")}>
        {list.data.map((v) => (
          <li key={v.policy.id}>
            <strong>
              {t("conservation.policy.summary", {
                kind: t(`conservation.policy.kind.${v.policy.kind}`),
                insurer: v.policy.insurer,
                number: v.policy.policyNumber,
              })}
            </strong>
            <div>
              {t("conservation.policy.days", { begins: v.policy.beginsOn, ends: v.policy.endsOn })}
            </div>
            {v.policy.cover === undefined ? null : (
              <div>
                {t("conservation.policy.cover", {
                  cover: `${v.policy.cover.amount} ${v.policy.cover.currency}`,
                })}
              </div>
            )}
            {v.policy.note === undefined ? null : <div>{v.policy.note}</div>}
          </li>
        ))}
      </ul>
    </RecordPanel>
  );
}

/** The three panels together, for an object's or a unit's page. */
export function RecordConservation(props: {
  readonly recordId: string;
  readonly canEdit: boolean;
  readonly canPublish: boolean;
  readonly userId?: string | undefined;
  readonly siteId?: string | undefined;
}) {
  return (
    <>
      <RecordTreatments
        recordId={props.recordId}
        canEdit={props.canEdit}
        canPublish={props.canPublish}
        userId={props.userId}
        siteId={props.siteId}
      />
      <RecordValuations recordId={props.recordId} canEdit={props.canEdit} />
      <RecordPolicies recordId={props.recordId} />
    </>
  );
}

export default RecordConservation;
