/**
 * A site's emergency plan (S-627, D-672; `/sites/:siteId/emergency`): what to
 * do first, whom to call, where objects go, the salvage list by place, the
 * risks and the copies kept elsewhere, with the PDF to print and keep for
 * when there is no network. People who may edit the site's records change
 * the plan here; priorities are set on each record's and place's own page.
 * Loaded when opened (lazy.tsx). STAFF ONLY.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import { ApiError, api, apiFile, problemText } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { recordPath } from "../records/model";
import {
  LISTS,
  MAX_ROWS,
  RISK_LEVELS,
  emptyRow,
  formOfPlan,
  planBody,
  planKey,
  type EmergencyPlan,
  type EmergencyView,
  type ListKey,
  type PlanForm,
  type Row,
  type SalvageGroup,
} from "./plan-words";

function Rows(props: {
  readonly list: ListKey;
  readonly rows: readonly Row[];
  readonly onChange: (rows: readonly Row[]) => void;
}) {
  const { list, rows, onChange } = props;
  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t(`emergency.${list}`)}</legend>
      {rows.map((row, i) => (
        // Rows have no ID of their own; each is edited in place.
        <div key={i} role="group" aria-label={t("emergency.row", { n: i + 1 })}>
          {LISTS[list].map((f) =>
            f.kind === "level" ? (
              <Choice
                key={f.key}
                label={t(`emergency.${list}.${f.key}`)}
                value={row[f.key] ?? "medium"}
                options={RISK_LEVELS.map((l) => ({ id: l, label: t(`emergency.level.${l}`) }))}
                onChange={(value) => {
                  onChange(rows.map((r, at) => (at === i ? { ...r, [f.key]: value } : r)));
                }}
              />
            ) : (
              <TextInput
                key={f.key}
                label={t(`emergency.${list}.${f.key}`)}
                value={row[f.key] ?? ""}
                onChange={(value) => {
                  onChange(rows.map((r, at) => (at === i ? { ...r, [f.key]: value } : r)));
                }}
                maxLength={f.kind === "line" ? 200 : 1_000}
                multiline={f.kind === "text"}
              />
            ),
          )}
          <Button
            variant="link"
            onPress={() => {
              onChange(rows.filter((_, at) => at !== i));
            }}
          >
            {t("emergency.remove_row", { n: i + 1 })}
          </Button>
        </div>
      ))}
      {rows.length >= MAX_ROWS ? null : (
        <Button
          variant="secondary"
          onPress={() => {
            onChange([...rows, emptyRow(list)]);
          }}
        >
          {t(`emergency.${list}.add`)}
        </Button>
      )}
    </fieldset>
  );
}

function PlanEditor(props: {
  readonly siteId: string;
  readonly view: EmergencyView;
  readonly onDone: (saved: boolean) => void;
}) {
  const queries = useQueryClient();
  // As it was when the form was opened: read again meanwhile, a newer
  // version is someone else's change, never to be saved over (S-1980).
  const [view] = useState(props.view);
  const [form, setForm] = useState<PlanForm>(() => formOfPlan(view.plan));
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const rows = (list: ListKey) => (
    <Rows
      list={list}
      rows={form[list]}
      onChange={(next) => {
        setForm({ ...form, [list]: next });
      }}
    />
  );

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`/api/sites/${encodeURIComponent(props.siteId)}/emergency-plan`, {
        method: "PUT",
        body: { plan: planBody(form), expectedVersion: view.version },
      });
      await queries.invalidateQueries({ queryKey: planKey(props.siteId) });
      props.onDone(true);
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-label={t("emergency.change")}>
      <TextInput
        label={t("emergency.steps")}
        help={t("emergency.steps_help")}
        value={form.steps}
        onChange={(steps) => {
          setForm({ ...form, steps });
        }}
        maxLength={5_000}
        multiline
      />
      {rows("contacts")}
      {rows("evacuation")}
      {rows("risks")}
      <TextInput
        day
        label={t("emergency.assessed_on")}
        value={form.assessedOn}
        onChange={(assessedOn) => {
          setForm({ ...form, assessedOn });
        }}
        maxLength={10}
      />
      {rows("copies")}
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button isDisabled={busy} onPress={() => void save()}>
          {t("emergency.save")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            props.onDone(false);
          }}
        >
          {t("common.cancel")}
        </Button>
      </div>
    </section>
  );
}

function Section(props: {
  readonly name: string;
  readonly none: string;
  readonly rows: readonly { readonly head: string; readonly lines: readonly string[] }[];
}) {
  const id = `emergency-${props.name.replace(/\W+/g, "-")}`;
  return (
    <section className={styles.panel} aria-labelledby={id}>
      <h2 id={id} className={styles.sectionTitle}>
        {props.name}
      </h2>
      {props.rows.length === 0 ? (
        <p className={styles.meta}>{props.none}</p>
      ) : (
        <ul>
          {props.rows.map((row, i) => (
            <li key={i}>
              <strong>{row.head}</strong>
              {row.lines
                .filter((line) => line !== "")
                .map((line, at) => (
                  <div key={at}>{line}</div>
                ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PlanShown(props: { readonly plan: EmergencyPlan }) {
  const { plan } = props;
  return (
    <>
      <section className={styles.panel} aria-labelledby="emergency-steps">
        <h2 id="emergency-steps" className={styles.sectionTitle}>
          {t("emergency.steps")}
        </h2>
        {plan.steps === "" ? (
          <p className={styles.meta}>{t("emergency.none")}</p>
        ) : (
          plan.steps.split("\n").map((step, i) => <p key={i}>{step}</p>)
        )}
      </section>
      <Section
        name={t("emergency.contacts")}
        none={t("emergency.none")}
        rows={plan.contacts.map((c) => ({
          head: c.phone === "" ? c.name : `${c.name}: ${c.phone}`,
          lines: [c.role, c.note],
        }))}
      />
      <Section
        name={t("emergency.evacuation")}
        none={t("emergency.none")}
        rows={plan.evacuation.map((p) => ({ head: p.name, lines: [p.note] }))}
      />
    </>
  );
}

/** What to save, by place. */
function SalvageShown(props: {
  readonly siteId: string;
  readonly groups: readonly SalvageGroup[];
  readonly more: boolean;
}) {
  return (
    <section className={styles.panel} aria-labelledby="emergency-salvage">
      <h2 id="emergency-salvage" className={styles.sectionTitle}>
        {t("emergency.salvage")}
      </h2>
      <p className={styles.meta}>{t("emergency.salvage_help")}</p>
      {props.more ? <Note tone="amber">{t("care.more")}</Note> : null}
      {props.groups.length === 0 ? (
        <p className={styles.meta}>{t("emergency.salvage_none")}</p>
      ) : (
        props.groups.map((g) => (
          <div key={g.placeId ?? "none"}>
            <h3 className={styles.sectionTitle}>
              {g.placeId === null ? (
                t("emergency.no_place")
              ) : (
                <TextLink href={`/storage/locations/${encodeURIComponent(g.placeId)}`}>
                  {g.label}
                </TextLink>
              )}
              {g.outside ? ` ${t("emergency.outside")}` : ""}
            </h3>
            {g.priority === null ? null : (
              <p>
                {t("emergency.whole_place", { priority: t(`salvage.${String(g.priority)}`) })}
                {g.note === "" ? "" : ` ${g.note}`}
              </p>
            )}
            <ul aria-label={g.placeId === null ? t("emergency.no_place") : g.label}>
              {g.items.map((i) => {
                const href = recordPath(props.siteId, i.recordId);
                return (
                  <li key={i.recordId}>
                    {t(`salvage.${String(i.priority)}`)}:{" "}
                    {href === undefined ? i.title : <TextLink href={href}>{i.title}</TextLink>}
                    {i.number === "" ? "" : ` (${i.number})`}
                    {i.hazards === "" ? "" : ` · ${t("condition.needs.hazards")}: ${i.hazards}`}
                    {i.handling === "" ? "" : ` · ${t("condition.needs.handling")}: ${i.handling}`}
                    {i.note === "" ? "" : ` · ${i.note}`}
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

export default function EmergencyPlanScreen() {
  const { siteId = "" } = useParams();
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string>();
  const path = `/api/sites/${encodeURIComponent(siteId)}/emergency-plan`;
  const read = useQuery({
    queryKey: planKey(siteId),
    queryFn: () => api<EmergencyView>(path),
    refetchOnWindowFocus: false,
  });
  const heading = (
    <div>
      <h1 className={styles.pageTitle}>{t("emergency.title")}</h1>
      <p className={styles.lead}>{t("emergency.lead")}</p>
    </div>
  );

  async function download() {
    setProblem(undefined);
    try {
      const blob = await apiFile(`${path}.pdf`, { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "emergency-plan-and-salvage-list.pdf";
      a.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      setProblem(problemOf(error));
    }
  }

  const view = read.data;
  if (view === undefined) {
    return (
      <>
        {heading}
        {read.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : read.error instanceof ApiError && read.error.status === 404 ? (
          <Note tone="blue">{t("emergency.not_here")}</Note>
        ) : (
          <Note tone="amber" alert>
            {problemText(read.error)}
          </Note>
        )}
      </>
    );
  }
  if (editing) {
    return (
      <>
        {heading}
        <PlanEditor
          siteId={siteId}
          view={view}
          onDone={(kept) => {
            setEditing(false);
            setSaved(kept);
          }}
        />
      </>
    );
  }
  const newest = view.history[0];
  return (
    <>
      {heading}
      <div aria-live="polite">{saved ? <Note tone="green">{t("care.saved")}</Note> : null}</div>
      <div className={styles.actions}>
        <Button variant="secondary" onPress={() => void download()}>
          {t("emergency.download")}
        </Button>
        {view.mayEdit ? (
          <Button
            onPress={() => {
              setSaved(false);
              setEditing(true);
            }}
          >
            {t("emergency.change")}
          </Button>
        ) : null}
      </div>
      <p className={styles.meta}>
        {t("emergency.download_help")}{" "}
        {newest === undefined
          ? ""
          : t("emergency.saved_by", { when: localDayOf(newest.savedAt), who: newest.savedBy })}
      </p>
      <Problem>{problem}</Problem>
      <PlanShown plan={view.plan} />
      <SalvageShown siteId={siteId} groups={view.salvage} more={view.more} />
      <Section
        name={t("emergency.risks")}
        none={t("emergency.none")}
        rows={[
          ...(view.plan.assessedOn === null
            ? []
            : [{ head: t("emergency.assessed", { when: view.plan.assessedOn }), lines: [] }]),
          ...view.plan.risks.map((r) => ({
            head: r.risk,
            lines: [
              t("emergency.risk_line", {
                likelihood: t(`emergency.level.${r.likelihood}`),
                effect: t(`emergency.level.${r.effect}`),
              }),
              r.action,
            ],
          })),
        ]}
      />
      <Section
        name={t("emergency.copies")}
        none={t("emergency.none")}
        rows={view.plan.copies.map((p) => ({ head: p.name, lines: [p.note] }))}
      />
    </>
  );
}
