/**
 * A record's condition on its own page (S-632 with T-076b4, D-671): whether
 * it is fit to move today, what it needs (hazards first, then handling,
 * packing, storage and display), when its condition is next to be checked,
 * every check made, and a form for a new one. Left out when the server
 * doesn't give it. A check's loan is named only when the server says it
 * (D-196). Every value is rendered as text by React. STAFF ONLY.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { localToday } from "../events/RecordEvents";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import {
  CARE_KEY,
  CHECK_REASONS,
  CONDITIONS,
  MAX_TEXT,
  NEED_KEYS,
  checkBody,
  checksKey,
  needsKey,
  type CareNeeds,
  type CareNeedsView,
  type ConditionReply,
} from "./care-words";
import { Problem, problemOf } from "./parts";

const enc = encodeURIComponent;

function NeedsForm(props: {
  readonly recordId: string;
  readonly view: CareNeedsView;
  readonly onDone: () => void;
}) {
  const queries = useQueryClient();
  // As they were when the form was opened: read again meanwhile, a newer
  // version is someone else's change, never to be saved over (S-1980).
  const [view] = useState(props.view);
  const [form, setForm] = useState<CareNeeds>(view.needs);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      const next = (form.nextCheckOn ?? "").trim();
      await api(`/api/records/${enc(props.recordId)}/care-needs`, {
        method: "PUT",
        body: {
          needs: { ...form, nextCheckOn: next === "" ? null : next },
          expectedVersion: view.version,
        },
      });
      await queries.invalidateQueries({ queryKey: CARE_KEY });
      props.onDone();
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("condition.needs.change")}</legend>
      {NEED_KEYS.map((key) => (
        <TextInput
          key={key}
          label={t(`condition.needs.${key}`)}
          value={form[key]}
          onChange={(value) => {
            setForm({ ...form, [key]: value });
          }}
          maxLength={MAX_TEXT}
          multiline
        />
      ))}
      <TextInput
        day
        label={t("condition.next")}
        help={t("condition.next_help")}
        value={form.nextCheckOn ?? ""}
        onChange={(nextCheckOn) => {
          setForm({ ...form, nextCheckOn });
        }}
        maxLength={10}
      />
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button isDisabled={busy} onPress={() => void save()}>
          {t("care.form.save")}
        </Button>
        <Button variant="secondary" onPress={props.onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}

function CheckForm(props: { readonly recordId: string; readonly onDone: () => void }) {
  const queries = useQueryClient();
  const me = useMe();
  const [form, setForm] = useState({
    checkedOn: localToday(),
    checkedBy: me.data?.displayName ?? "",
    condition: "good",
    reason: "routine",
    fit: "",
    note: "",
  });
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => {
    setForm({ ...form, ...patch });
  };

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`/api/records/${enc(props.recordId)}/condition-checks`, {
        method: "POST",
        body: { check: checkBody(form) },
      });
      await queries.invalidateQueries({ queryKey: checksKey(props.recordId) });
      await queries.invalidateQueries({ queryKey: CARE_KEY });
      props.onDone();
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("condition.check.add")}</legend>
      <TextInput
        day
        label={t("condition.check.on")}
        value={form.checkedOn}
        onChange={(checkedOn) => {
          set({ checkedOn });
        }}
        maxLength={10}
        isRequired
      />
      <TextInput
        label={t("condition.check.by")}
        value={form.checkedBy}
        onChange={(checkedBy) => {
          set({ checkedBy });
        }}
        maxLength={200}
        isRequired
      />
      <Choice
        label={t("condition.check.found")}
        value={form.condition}
        options={CONDITIONS.map((c) => ({ id: c, label: t(`condition.is.${c}`) }))}
        onChange={(condition) => {
          set({ condition });
        }}
        isRequired
      />
      <Choice
        label={t("condition.check.reason")}
        value={form.reason}
        options={CHECK_REASONS.map((r) => ({ id: r, label: t(`condition.reason.${r}`) }))}
        onChange={(reason) => {
          set({ reason });
        }}
        isRequired
      />
      <Choice
        label={t("condition.check.fit")}
        value={form.fit}
        options={[
          { id: "", label: t("condition.check.fit_follows") },
          { id: "yes", label: t("condition.check.fit_yes") },
          { id: "no", label: t("condition.check.fit_no") },
        ]}
        onChange={(fit) => {
          set({ fit });
        }}
      />
      <TextInput
        label={t("condition.check.note")}
        value={form.note}
        onChange={(note) => {
          set({ note });
        }}
        maxLength={MAX_TEXT}
        multiline
      />
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button
          isDisabled={busy || form.checkedBy.trim() === "" || form.checkedOn.trim() === ""}
          onPress={() => void save()}
        >
          {t("condition.check.save")}
        </Button>
        <Button variant="secondary" onPress={props.onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}

export default function ConditionPanel(props: { readonly recordId: string }) {
  const { recordId } = props;
  const [open, setOpen] = useState<"needs" | "check">();
  const close = () => {
    setOpen(undefined);
  };
  const needs = useQuery({
    queryKey: needsKey(recordId),
    queryFn: () => api<CareNeedsView>(`/api/records/${enc(recordId)}/care-needs`),
    retry: false,
  });
  const checks = useQuery({
    queryKey: checksKey(recordId),
    queryFn: () => api<ConditionReply>(`/api/records/${enc(recordId)}/condition-checks`),
    retry: false,
  });
  const view = needs.data;
  const made = checks.data;
  if (view === undefined || made === undefined) return null;
  const titleId = `condition-${recordId}`;
  const said = NEED_KEYS.filter((key) => key !== "hazards" && view.needs[key] !== "");
  const { because } = made.fitToday;
  const last = made.checks.at(-1);
  return (
    <RecordPanel
      titleId={titleId}
      title={t("condition.title")}
      status={
        view.needs.hazards !== ""
          ? `${t("condition.needs.hazards")}: ${view.needs.hazards}`
          : last === undefined
            ? t("records.facts.never_checked")
            : t("records.facts.checked", {
                condition: t(`condition.is.${last.condition}`),
                when: last.checkedOn,
              })
      }
      warn={view.needs.hazards !== ""}
    >
      {view.needs.hazards === "" ? null : (
        <Note tone="amber">
          <strong>{t("condition.needs.hazards")}:</strong> {view.needs.hazards}
        </Note>
      )}
      {because === "fit" ? (
        <p>{t("condition.fit.fit")}</p>
      ) : (
        <Note tone={because === "unfit" ? "amber" : "blue"}>{t(`condition.fit.${because}`)}</Note>
      )}
      {said.length === 0 ? null : (
        <dl>
          {said.map((key) => (
            <div key={key} className={styles.pair}>
              <dt>{t(`condition.needs.${key}`)}</dt>
              <dd>{view.needs[key]}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className={styles.meta}>
        {view.checkState === null
          ? t("condition.planned.none")
          : t(`condition.planned.${view.checkState}`, { when: view.needs.nextCheckOn ?? "" })}
      </p>
      {made.checks.length === 0 ? null : (
        <ul aria-label={t("condition.checks")}>
          {[...made.checks].reverse().map((c) => (
            <li key={c.id}>
              {t("condition.check.line", {
                when: c.checkedOn,
                condition: t(`condition.is.${c.condition}`),
                reason: t(`condition.reason.${c.reason}`),
                who: c.checkedBy,
              })}
              {c.fitToMove === undefined
                ? ""
                : ` · ${t(c.fitToMove ? "condition.check.fit_yes" : "condition.check.fit_no")}`}
              {c.note === undefined ? "" : ` · ${c.note}`}
              {c.loanId === undefined ? null : (
                <>
                  {" · "}
                  <TextLink href={`/loans/${enc(c.loanId)}`}>{t("condition.check.loan")}</TextLink>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {!view.mayEdit ? null : open === "needs" ? (
        <NeedsForm recordId={recordId} view={view} onDone={close} />
      ) : open === "check" ? (
        <CheckForm recordId={recordId} onDone={close} />
      ) : (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setOpen("check");
            }}
          >
            {t("condition.check.add")}
          </Button>
          <Button
            variant="link"
            onPress={() => {
              setOpen("needs");
            }}
          >
            {t("condition.needs.change")}
          </Button>
        </div>
      )}
      {view.history.length < 2 ? null : (
        <details>
          <summary>{t("condition.needs.history", { count: view.history.length })}</summary>
          <ol>
            {view.history.map((v) => (
              <li key={v.version}>
                {t("care.done_line", { when: localDayOf(v.savedAt), who: v.savedBy })}
                {NEED_KEYS.filter((key) => v[key] !== "").map((key) => (
                  <span key={key}>{` · ${t(`condition.needs.${key}`)}: ${v[key]}`}</span>
                ))}
                {v.nextCheckOn === null ? "" : ` · ${t("condition.next")}: ${v.nextCheckOn}`}
              </li>
            ))}
          </ol>
        </details>
      )}
    </RecordPanel>
  );
}
