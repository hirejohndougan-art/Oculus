/**
 * Insurance and value at risk (`/donors/insurance`, T-170d2; D-468, D-469):
 * the value at risk by storage place or by open exhibition, the insurance
 * policies and indemnities the person may read (all, or those due for
 * renewal, with a reminder to the staff who may read them, T-170c2b), and
 * making or changing one, naming objects, units and loans.
 * A loan's page lists the policies naming it (`LoanPolicies`).
 *
 * The server decides everything: a policy is read only by people holding
 * the Finances permission for every record it names (through its loans
 * too), and value at risk counts only the sites where they hold it. Every
 * value is rendered as text by React, never as HTML. STAFF ONLY.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, api } from "../api";
import { Button, Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import { siteToStart } from "../frame/workingSite";
import { t } from "../i18n";
import { nextToRemind } from "../care/Remind";
import { localDayOf } from "../localDay";
import { listLoans, useRecordTitles } from "../loans/queries";
import { RecordPicker, type Picked } from "../records/RecordPicker";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { errorText } from "../storage/Storage";

const MAX_LINE = 200;
const MAX_NOTE = 2_000;
const enc = encodeURIComponent;

export interface Policy {
  readonly id: string;
  readonly kind: "insurance" | "indemnity";
  readonly insurer: string;
  readonly policyNumber: string;
  readonly beginsOn: string;
  readonly endsOn: string;
  readonly cover?: { readonly amount: string; readonly currency: string };
  readonly recordIds: readonly string[];
  readonly loanIds?: readonly string[];
  readonly note?: string;
}

export interface PolicyView {
  readonly policy: Policy;
  readonly version: number;
  /** When staff were last reminded of its renewal (only in the due list). */
  readonly remindedAt?: string;
}

interface RiskReply {
  readonly by: "location" | "exhibition";
  readonly groups: readonly {
    readonly label: string;
    readonly records: number;
    readonly totals: Readonly<Record<string, string>>;
  }[];
  readonly totals: Readonly<Record<string, string>>;
  readonly sitesCounted: number;
  readonly more: boolean;
}

const POLICIES_KEY = ["insurance-policies"] as const;

/** Totals per currency as one line: "1200.00 USD · 50.00 EUR". */
export function moneyLine(totals: Readonly<Record<string, string>>): string {
  return Object.entries(totals)
    .map(([currency, amount]) => `${amount} ${currency}`)
    .join(" · ");
}

export interface PolicyForm {
  readonly kind: string;
  readonly insurer: string;
  readonly policyNumber: string;
  readonly beginsOn: string;
  readonly endsOn: string;
  readonly amount: string;
  readonly currency: string;
  readonly recordIds: readonly string[];
  readonly loanIds: readonly string[];
  readonly note: string;
}

export function policyForm(p?: Policy): PolicyForm {
  return {
    kind: p?.kind ?? "insurance",
    insurer: p?.insurer ?? "",
    policyNumber: p?.policyNumber ?? "",
    beginsOn: p?.beginsOn ?? "",
    endsOn: p?.endsOn ?? "",
    amount: p?.cover?.amount ?? "",
    currency: p?.cover?.currency ?? "USD",
    recordIds: p?.recordIds ?? [],
    loanIds: p?.loanIds ?? [],
    note: p?.note ?? "",
  };
}

/** What is sent for the form: trimmed, the cover only with an amount, loans only when named. */
export function policyBody(form: PolicyForm): Record<string, unknown> {
  const body: Record<string, unknown> = {
    kind: form.kind,
    insurer: form.insurer.trim(),
    policyNumber: form.policyNumber.trim(),
    beginsOn: form.beginsOn.trim(),
    endsOn: form.endsOn.trim(),
    recordIds: [...form.recordIds],
  };
  if (form.amount.trim() !== "") {
    body.cover = { amount: form.amount.trim(), currency: form.currency.trim().toUpperCase() };
  }
  if (form.loanIds.length > 0) body.loanIds = [...form.loanIds];
  if (form.note.trim() !== "") body.note = form.note.trim();
  return body;
}

function ValueAtRisk() {
  const [by, setBy] = useState<"location" | "exhibition">("location");
  const risk = useQuery({
    queryKey: ["value-at-risk", by],
    queryFn: () => api<RiskReply>(`/api/value-at-risk?by=${by}`),
    retry: false,
  });
  return (
    <section className={styles.panel} aria-labelledby="risk-title">
      <h2 id="risk-title" className={styles.sectionTitle}>
        {t("insurance.risk.title")}
      </h2>
      <p className={styles.meta}>{t("insurance.risk.lead")}</p>
      <Choice
        label={t("insurance.risk.by")}
        value={by}
        options={[
          { id: "location", label: t("insurance.risk.by_location") },
          { id: "exhibition", label: t("insurance.risk.by_exhibition") },
        ]}
        onChange={(v) => {
          setBy(v === "exhibition" ? "exhibition" : "location");
        }}
      />
      {risk.data === undefined ? (
        risk.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber">{errorText(risk.error)}</Note>
        )
      ) : (
        <>
          <p>
            {t("insurance.risk.total", {
              total: moneyLine(risk.data.totals) || "0",
              sites: risk.data.sitesCounted,
            })}
          </p>
          {risk.data.more ? <Note tone="amber">{t("insurance.risk.more")}</Note> : null}
          {risk.data.groups.length === 0 ? (
            <p className={styles.meta}>{t("insurance.risk.none")}</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">
                      {by === "location"
                        ? t("insurance.risk.place")
                        : t("insurance.risk.exhibition")}
                    </th>
                    <th scope="col">{t("insurance.risk.records")}</th>
                    <th scope="col">{t("insurance.risk.value")}</th>
                  </tr>
                </thead>
                <tbody>
                  {risk.data.groups.map((g) => (
                    <tr key={g.label}>
                      <td>{g.label === "" ? t("insurance.risk.not_placed") : g.label}</td>
                      <td>{String(g.records)}</td>
                      <td>{moneyLine(g.totals)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function PolicyEditor(props: { readonly view?: PolicyView; readonly onDone: () => void }) {
  const queries = useQueryClient();
  const me = useMe();
  // As everywhere, the sites of the organization the person is in.
  const sites = (me.data?.sites ?? []).filter((s) => s.organizationId === me.data?.organizationId);
  const [siteChoice, setSiteChoice] = useState("");
  const siteId =
    siteChoice !== ""
      ? siteChoice
      : (siteToStart(me.data === undefined ? undefined : { userId: me.data.userId, sites }) ?? "");
  const loans = useQuery({ queryKey: ["loans"], queryFn: listLoans, retry: false });
  const [form, setForm] = useState<PolicyForm>(() => policyForm(props.view?.policy));
  const [titles, setTitles] = useState<Readonly<Record<string, string>>>({});
  // What the policy named already is called; its ID would say nothing (S-1989).
  const stored = useRecordTitles(props.view?.policy.recordIds ?? []);
  const titleOf = (id: string) =>
    titles[id] ?? stored.get(id) ?? t("admin.storage.container.a_record");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<PolicyForm>) => {
    setForm({ ...form, ...patch });
  };
  const loanNumber = (id: string) =>
    loans.data?.loans.find((l) => l.loan.id === id)?.loan.number ?? id;

  async function save() {
    setBusy(true);
    setProblem(null);
    try {
      const view = props.view;
      await api(
        view === undefined
          ? "/api/insurance-policies"
          : `/api/insurance-policies/${enc(view.policy.id)}`,
        view === undefined
          ? { method: "POST", body: { policy: policyBody(form) } }
          : { method: "PUT", body: { policy: policyBody(form), expectedVersion: view.version } },
      );
      await queries.invalidateQueries({ queryKey: POLICIES_KEY });
      props.onDone();
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  const text = (key: keyof PolicyForm, label: string, max: number, multiline = false) => (
    <TextInput
      day={max === 10}
      label={label}
      value={form[key] as string}
      onChange={(v) => {
        set({ [key]: v });
      }}
      maxLength={max}
      multiline={multiline}
    />
  );
  const ready =
    form.insurer.trim() !== "" &&
    form.policyNumber.trim() !== "" &&
    form.beginsOn.trim() !== "" &&
    form.endsOn.trim() !== "" &&
    form.recordIds.length + form.loanIds.length > 0;
  const freeLoans = (loans.data?.loans ?? []).filter(
    (l) => !l.restricted && !form.loanIds.includes(l.loan.id),
  );
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>
        {props.view === undefined ? t("insurance.policy.new") : t("insurance.policy.change")}
      </legend>
      <Choice
        label={t("insurance.policy.kind")}
        value={form.kind}
        options={[
          { id: "insurance", label: t("conservation.policy.kind.insurance") },
          { id: "indemnity", label: t("conservation.policy.kind.indemnity") },
        ]}
        onChange={(kind) => {
          set({ kind });
        }}
      />
      {text("insurer", t("insurance.policy.insurer"), MAX_LINE)}
      {text("policyNumber", t("insurance.policy.number"), MAX_LINE)}
      {text("beginsOn", t("insurance.policy.begins"), 10)}
      {text("endsOn", t("insurance.policy.ends"), 10)}
      {text("amount", t("insurance.policy.cover"), 16)}
      {form.amount.trim() === "" ? null : text("currency", t("conservation.currency"), 3)}
      <div role="group" aria-label={t("insurance.policy.records")}>
        <p className={styles.meta}>{t("insurance.policy.records")}</p>
        <ul aria-label={t("insurance.policy.records")}>
          {form.recordIds.map((id) => (
            <li key={id}>
              {titleOf(id)}{" "}
              <Button
                variant="link"
                onPress={() => {
                  set({ recordIds: form.recordIds.filter((x) => x !== id) });
                }}
              >
                {t("insurance.policy.remove", { name: titleOf(id) })}
              </Button>
            </li>
          ))}
        </ul>
        {sites.length > 1 ? (
          <Choice
            label={t("insurance.policy.site")}
            value={siteId}
            options={sites.map((s) => ({ id: s.siteId, label: s.siteName }))}
            onChange={setSiteChoice}
          />
        ) : null}
        {siteId === "" ? null : (
          <RecordPicker
            label={t("insurance.policy.add_record")}
            siteId={siteId}
            kinds={["object", "archival_unit"]}
            value={undefined}
            onChange={(picked: Picked | undefined) => {
              if (picked === undefined || form.recordIds.includes(picked.id)) return;
              setTitles({ ...titles, [picked.id]: picked.title });
              set({ recordIds: [...form.recordIds, picked.id] });
            }}
          />
        )}
      </div>
      <div role="group" aria-label={t("insurance.policy.loans")}>
        <p className={styles.meta}>{t("insurance.policy.loans")}</p>
        <ul aria-label={t("insurance.policy.loans")}>
          {form.loanIds.map((id) => (
            <li key={id}>
              {loanNumber(id)}{" "}
              <Button
                variant="link"
                onPress={() => {
                  set({ loanIds: form.loanIds.filter((x) => x !== id) });
                }}
              >
                {t("insurance.policy.remove", { name: loanNumber(id) })}
              </Button>
            </li>
          ))}
        </ul>
        {freeLoans.length === 0 ? null : (
          <Choice
            label={t("insurance.policy.add_loan")}
            value=""
            options={[
              { id: "", label: t("insurance.policy.choose_loan") },
              ...freeLoans.map((l) => ({ id: l.loan.id, label: l.loan.number })),
            ]}
            onChange={(id) => {
              if (id !== "") set({ loanIds: [...form.loanIds, id] });
            }}
          />
        )}
      </div>
      {text("note", t("insurance.policy.note"), MAX_NOTE, true)}
      <div className={styles.actions}>
        <Button variant="primary" isDisabled={busy || !ready} onPress={() => void save()}>
          {t("insurance.policy.save")}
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

/** One policy as lines of text. */
export function PolicyLines(props: { readonly policy: Policy }) {
  const p = props.policy;
  return (
    <>
      <strong>
        {t("conservation.policy.summary", {
          kind: t(`conservation.policy.kind.${p.kind}`),
          insurer: p.insurer,
          number: p.policyNumber,
        })}
      </strong>
      <div>{t("conservation.policy.days", { begins: p.beginsOn, ends: p.endsOn })}</div>
      {p.cover === undefined ? null : (
        <div>
          {t("conservation.policy.cover", { cover: `${p.cover.amount} ${p.cover.currency}` })}
        </div>
      )}
      <div className={styles.meta}>
        {t("insurance.policy.names", {
          records: p.recordIds.length,
          loans: p.loanIds?.length ?? 0,
        })}
      </div>
      {p.note === undefined ? null : <div>{p.note}</div>}
    </>
  );
}

/** A policy's saved versions (T-170d3), oldest first. */
function PolicyHistory(props: { readonly policyId: string }) {
  const history = useQuery({
    queryKey: [...POLICIES_KEY, "history", props.policyId],
    queryFn: () =>
      api<{ versions: readonly (PolicyView & { readonly savedAt: string })[]; hidden: number }>(
        `/api/insurance-policies/${enc(props.policyId)}/history`,
      ),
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
    <>
      <ol aria-label={t("insurance.policy.history")}>
        {history.data.versions.map((v) => (
          <li key={v.version}>
            {t("insurance.policy.version", {
              version: v.version,
              when: localDayOf(v.savedAt),
              ends: v.policy.endsOn,
            })}
          </li>
        ))}
      </ol>
      {history.data.hidden === 0 ? null : (
        <p className={styles.meta}>
          {t("insurance.policy.versions_hidden", { count: history.data.hidden })}
        </p>
      )}
    </>
  );
}

/** Reminds the staff who may read the due policies (T-170c2b). */
function RemindStaff(props: { readonly policies: readonly PolicyView[] }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string }>();
  // At most a hundred at a time, those not reminded of yet first (S-1982).
  const ids = nextToRemind(
    props.policies.map((v) => ({ id: v.policy.id, remindedAt: v.remindedAt })),
  );
  return (
    <section aria-labelledby="remind-title">
      <h3 id="remind-title" className={styles.sectionTitle}>
        {t("insurance.remind.title")}
      </h3>
      <p className={styles.meta}>{t("insurance.remind.lead")}</p>
      {props.policies.length === ids.length ? null : (
        <p className={styles.meta}>
          {t("care.remind.at_once", { most: ids.length, count: props.policies.length })}
        </p>
      )}
      <TextInput
        label={t("insurance.remind.note")}
        multiline
        value={note}
        onChange={setNote}
        maxLength={MAX_NOTE}
        help={t("insurance.remind.note_help")}
      />
      <div className={styles.actions}>
        <Button
          variant="secondary"
          isDisabled={busy || ids.length === 0}
          onPress={() => {
            setBusy(true);
            setOutcome(undefined);
            api<{ sent: number; reminded: number; skipped: readonly unknown[] }>(
              "/api/policy-reminders",
              { method: "POST", body: { policyIds: ids, ...(note.trim() === "" ? {} : { note }) } },
            )
              .then((r) => {
                setOutcome({
                  ok: r.sent > 0,
                  text: t("insurance.remind.sent", {
                    sent: r.sent,
                    reminded: r.reminded,
                    skipped: r.skipped.length,
                  }),
                });
                void queryClient.invalidateQueries({ queryKey: POLICIES_KEY });
              })
              .catch((error: unknown) => {
                setOutcome({
                  ok: false,
                  text:
                    error instanceof ApiError && error.status === 409
                      ? t("insurance.remind.no_mail")
                      : errorText(error),
                });
              })
              .finally(() => {
                setBusy(false);
              });
          }}
        >
          {t("insurance.remind.send", { count: ids.length })}
        </Button>
      </div>
      {outcome === undefined ? null : (
        <div role="status">
          <Note tone={outcome.ok ? "green" : "amber"}>{outcome.text}</Note>
        </div>
      )}
    </section>
  );
}

function Policies() {
  const [due, setDue] = useState(false);
  const [editing, setEditing] = useState<PolicyView | "new" | undefined>();
  const [shown, setShown] = useState<string>();
  const list = useQuery({
    queryKey: [...POLICIES_KEY, due],
    queryFn: () =>
      api<{ policies: readonly PolicyView[] }>(
        `/api/insurance-policies${due ? "?dueWithin=60" : ""}`,
      ).then((r) => r.policies),
    retry: false,
  });
  return (
    <section className={styles.panel} aria-labelledby="policies-title">
      <h2 id="policies-title" className={styles.sectionTitle}>
        {t("conservation.policies.title")}
      </h2>
      <Choice
        label={t("insurance.policies.show")}
        value={due ? "due" : "all"}
        options={[
          { id: "all", label: t("insurance.policies.all") },
          { id: "due", label: t("insurance.policies.due") },
        ]}
        onChange={(v) => {
          setDue(v === "due");
        }}
      />
      {list.data === undefined ? (
        list.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : (
          <Note tone="amber">{errorText(list.error)}</Note>
        )
      ) : list.data.length === 0 ? (
        <p className={styles.meta}>{t("insurance.policies.none")}</p>
      ) : (
        <ul aria-label={t("conservation.policies.title")}>
          {list.data.map((v) => (
            <li key={v.policy.id}>
              <PolicyLines policy={v.policy} />
              {v.remindedAt === undefined ? null : (
                <p className={styles.meta}>
                  {t("insurance.remind.reminded", { when: localDayOf(v.remindedAt) })}
                </p>
              )}
              <Button
                variant="link"
                onPress={() => {
                  setEditing(v);
                }}
              >
                {t("insurance.policy.change_named", { number: v.policy.policyNumber })}
              </Button>{" "}
              <Button
                variant="link"
                onPress={() => {
                  setShown(shown === v.policy.id ? undefined : v.policy.id);
                }}
              >
                {shown === v.policy.id
                  ? t("insurance.policy.hide_history", { number: v.policy.policyNumber })
                  : t("insurance.policy.show_history", { number: v.policy.policyNumber })}
              </Button>
              {shown === v.policy.id ? <PolicyHistory policyId={v.policy.id} /> : null}
            </li>
          ))}
        </ul>
      )}
      {due && list.data !== undefined && list.data.length > 0 ? (
        <RemindStaff policies={list.data} />
      ) : null}
      {editing === undefined ? (
        <Button
          variant="secondary"
          onPress={() => {
            setEditing("new");
          }}
        >
          {t("insurance.policy.new")}
        </Button>
      ) : (
        <PolicyEditor
          key={editing === "new" ? "new" : editing.policy.id}
          {...(editing === "new" ? {} : { view: editing })}
          onDone={() => {
            setEditing(undefined);
          }}
        />
      )}
    </section>
  );
}

/** `/donors/insurance`. */
export function InsuranceScreen() {
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t("insurance.title")}</h1>
          <p className={styles.lead}>{t("insurance.lead")}</p>
        </div>
      </div>
      <ValueAtRisk />
      <Policies />
    </>
  );
}

/** The policies naming a loan, on its page; nothing when the person may read none. */
export function LoanPolicies(props: { readonly loanId: string }) {
  const list = useQuery({
    queryKey: [...POLICIES_KEY, "loan", props.loanId],
    queryFn: () =>
      api<{ policies: readonly PolicyView[] }>(
        `/api/insurance-policies?loanId=${enc(props.loanId)}`,
      ).then((r) => r.policies),
    retry: false,
  });
  if (list.data === undefined || list.data.length === 0) return null;
  return (
    <section className={styles.panel} aria-labelledby="loan-policies-title">
      <h2 id="loan-policies-title" className={styles.sectionTitle}>
        {t("conservation.policies.title")}
      </h2>
      <ul aria-label={t("conservation.policies.title")}>
        {list.data.map((v) => (
          <li key={v.policy.id}>
            <PolicyLines policy={v.policy} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export default InsuranceScreen;
