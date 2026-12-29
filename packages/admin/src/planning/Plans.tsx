/**
 * A site's documentation plans (S-633, D-680): the backlog counted now by
 * procedure, then each plan with its objectives and projects, who looks
 * after each and how far it is. A project on a counted backlog has its
 * progress read from the records; any other says how many are done.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import {
  MEASURES,
  PROCEDURES,
  PROJECT_STATES,
  planBody,
  planValues,
  projectBody,
  projectValues,
  type Plan,
  type PlanList,
  type Project,
} from "./model";
import { PLANNING_KEY, PlanningForm, Waiting, type FormField } from "./parts";

const enc = encodeURIComponent;
const PLANS = "/api/documentation-plans";

const planFields = (): FormField[] => [
  { key: "title", label: t("planning.plan.name"), max: 200, required: true },
  {
    key: "objectives",
    label: t("planning.plan.objectives"),
    help: t("planning.plan.objectives_help"),
    max: 5_000,
    multiline: true,
  },
  { key: "startsOn", label: t("planning.starts"), max: 10, required: true },
  { key: "endsOn", label: t("planning.plan.ends"), max: 10 },
];

function Backlog(props: { readonly list: PlanList }) {
  const { objects, counts } = props.list.backlog;
  return (
    <section className={styles.panel} aria-labelledby="planning-backlog">
      <h2 id="planning-backlog" className={styles.sectionTitle}>
        {t("planning.backlog")}
      </h2>
      <p className={styles.meta}>{t("planning.backlog.lead", { count: objects })}</p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">{t("planning.procedure")}</th>
              <th scope="col">{t("planning.backlog.what")}</th>
              <th scope="col">{t("planning.backlog.count")}</th>
            </tr>
          </thead>
          <tbody>
            {MEASURES.map(([measure, procedure]) => (
              <tr key={measure}>
                <td>{t(`planning.procedure.${procedure}`)}</td>
                <td>{t(`planning.measure.${measure}`)}</td>
                <td>{String(counts[measure] ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ProjectForm(props: {
  readonly siteId: string;
  readonly plan: Plan;
  readonly project?: Project;
  readonly onDone: () => void;
  readonly onCancel: () => void;
}) {
  // As it was when the form was opened: read again meanwhile, a newer
  // version is someone else's change, never to be saved over (S-1980).
  const [project] = useState(props.project);
  const staff = useQuery({
    queryKey: ["planning-staff", props.siteId],
    queryFn: async () =>
      (
        await api<{ people: { userId: string; name: string }[] }>(
          `/api/documentation-staff?siteId=${enc(props.siteId)}`,
        )
      ).people,
  });
  const people = (staff.data ?? []).map((p) => ({ id: p.userId, label: p.name }));
  // Someone the project names now stays in the list even if they may no longer edit.
  const named = project?.ownerId ?? null;
  if (named !== null && !people.some((p) => p.id === named)) {
    people.push({ id: named, label: project?.ownerName ?? "" });
  }
  const counted = (v: Readonly<Record<string, string>>) => v.measure !== "";
  const fields: FormField[] = [
    { key: "title", label: t("planning.project.name"), max: 200, required: true },
    {
      key: "procedure",
      label: t("planning.procedure"),
      options: PROCEDURES.map((p) => ({ id: p, label: t(`planning.procedure.${p}`) })),
    },
    {
      key: "measure",
      label: t("planning.project.measure"),
      help: t("planning.project.measure_help"),
      options: [
        { id: "", label: t("planning.project.by_hand") },
        ...MEASURES.map(([m]) => ({ id: m, label: t(`planning.measure.${m}`) })),
      ],
    },
    {
      key: "target",
      label: t("planning.project.target"),
      help: t("planning.project.target_help"),
      max: 9,
    },
    { key: "doneCount", label: t("planning.project.done_count"), max: 9, hidden: counted },
    {
      key: "ownerId",
      label: t("planning.project.owner"),
      options: [{ id: "", label: t("planning.nobody") }, ...people],
    },
    { key: "dueOn", label: t("planning.project.due"), max: 10 },
    {
      key: "state",
      label: t("planning.project.state"),
      options: PROJECT_STATES.map((s) => ({ id: s, label: t(`planning.state.${s}`) })),
    },
    { key: "note", label: t("planning.note"), max: 2_000, multiline: true },
  ];
  return (
    <PlanningForm
      title={
        project === undefined
          ? t("planning.project.add")
          : t("planning.change_one", { what: project.title })
      }
      fields={fields}
      start={projectValues(project)}
      actions={[
        {
          label: t("planning.save"),
          send: (v) =>
            project === undefined
              ? api(`${PLANS}/${enc(props.plan.id)}/projects`, {
                  method: "POST",
                  body: { project: projectBody(v) },
                })
              : api(`/api/documentation-projects/${enc(project.id)}`, {
                  method: "PUT",
                  body: { project: projectBody(v), expectedVersion: project.version },
                }),
        },
      ]}
      onDone={props.onDone}
      onCancel={props.onCancel}
    />
  );
}

/** How far a project is, in words. */
export function progressWords(p: Project): string {
  const progress =
    p.measure === null
      ? p.target === 0
        ? undefined
        : t("planning.progress.by_hand", { done: p.doneCount, target: p.target })
      : t("planning.progress.counted", {
          now: p.countNow ?? 0,
          start: p.startCount,
          target: p.target,
        });
  return [
    t(`planning.state.${p.state}`),
    ...(p.percent === null ? [] : [t("planning.progress.percent", { percent: p.percent })]),
    ...(progress === undefined ? [] : [progress]),
    p.ownerName ?? t("planning.nobody"),
    ...(p.dueOn === null ? [] : [t("planning.due", { when: p.dueOn })]),
  ].join(" · ");
}

/** Changes a plan, from what it said when the form was opened (S-1980). */
function PlanForm(props: {
  readonly plan: Plan;
  readonly today: string;
  readonly onDone: () => void;
  readonly onCancel: () => void;
}) {
  const [plan] = useState(props.plan);
  const save = (closed: boolean) => (v: Readonly<Record<string, string>>) =>
    api(`${PLANS}/${enc(plan.id)}`, {
      method: "PUT",
      body: { plan: planBody(v, closed), expectedVersion: plan.version },
    });
  return (
    <PlanningForm
      title={t("planning.change_one", { what: plan.title })}
      fields={planFields()}
      start={planValues(plan, props.today)}
      actions={[
        { label: t("planning.save"), send: save(plan.closed) },
        {
          label: plan.closed ? t("planning.plan.open_again") : t("planning.plan.close"),
          send: save(!plan.closed),
        },
      ]}
      onDone={props.onDone}
      onCancel={props.onCancel}
    />
  );
}

function PlanPanel(props: {
  readonly siteId: string;
  readonly plan: Plan;
  readonly today: string;
  readonly mayEdit: boolean;
  readonly onSaved: () => void;
}) {
  const { plan } = props;
  // "plan", "new", or the ID of the project being changed.
  const [open, setOpen] = useState<string>();
  const close = () => {
    setOpen(undefined);
  };
  const done = () => {
    close();
    props.onSaved();
  };
  return (
    <section className={styles.panel} aria-labelledby={`plan-${plan.id}`}>
      <h2 id={`plan-${plan.id}`} className={styles.sectionTitle}>
        {plan.title}
      </h2>
      <p className={styles.meta}>
        {plan.endsOn === null
          ? t("planning.plan.from", { from: plan.startsOn })
          : t("planning.plan.from_to", { from: plan.startsOn, to: plan.endsOn })}
        {plan.closed ? ` · ${t("planning.plan.closed")}` : ""}
      </p>
      {plan.objectives === "" ? null : <p style={{ whiteSpace: "pre-line" }}>{plan.objectives}</p>}
      {plan.projects.length === 0 ? (
        <p className={styles.meta}>{t("planning.project.none")}</p>
      ) : (
        <ul className={styles.parts} aria-label={t("planning.projects_of", { plan: plan.title })}>
          {plan.projects.map((p) => (
            <li key={p.id}>
              <p>
                <strong>{p.title}</strong> · {t(`planning.procedure.${p.procedure}`)}
                <br />
                <span className={styles.meta}>{progressWords(p)}</span>
              </p>
              {p.note === "" ? null : <p>{p.note}</p>}
              {props.mayEdit && !plan.closed ? (
                open === p.id ? (
                  <ProjectForm
                    siteId={props.siteId}
                    plan={plan}
                    project={p}
                    onDone={done}
                    onCancel={close}
                  />
                ) : (
                  <Button
                    variant="link"
                    aria-label={t("planning.change_one", { what: p.title })}
                    onPress={() => {
                      setOpen(p.id);
                    }}
                  >
                    {t("planning.change")}
                  </Button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {!props.mayEdit ? null : open === "plan" ? (
        <PlanForm plan={plan} today={props.today} onDone={done} onCancel={close} />
      ) : open === "new" ? (
        <ProjectForm siteId={props.siteId} plan={plan} onDone={done} onCancel={close} />
      ) : (
        <div className={styles.actions}>
          {plan.closed ? null : (
            <Button
              variant="secondary"
              onPress={() => {
                setOpen("new");
              }}
            >
              {t("planning.project.add")}
            </Button>
          )}
          <Button
            variant="secondary"
            aria-label={t("planning.change_one", { what: plan.title })}
            onPress={() => {
              setOpen("plan");
            }}
          >
            {t("planning.plan.change")}
          </Button>
        </div>
      )}
    </section>
  );
}

export function Plans(props: { readonly siteId: string }) {
  const { siteId } = props;
  const queries = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState(false);
  const list = useQuery({
    queryKey: [...PLANNING_KEY, "plans", siteId],
    queryFn: () => api<PlanList>(`${PLANS}?siteId=${enc(siteId)}`),
  });
  const data = list.data;
  if (data === undefined) return <Waiting error={list.error} />;
  const onSaved = () => {
    setSaved(true);
    setAdding(false);
    void queries.invalidateQueries({ queryKey: PLANNING_KEY });
  };
  return (
    <>
      <div aria-live="polite">{saved ? <Note tone="green">{t("planning.saved")}</Note> : null}</div>
      <Backlog list={data} />
      {!data.mayEdit ? null : adding ? (
        <PlanningForm
          title={t("planning.plan.add")}
          fields={planFields()}
          start={planValues(undefined, data.today)}
          actions={[
            {
              label: t("planning.save"),
              send: (v) =>
                api(PLANS, { method: "POST", body: { siteId, plan: planBody(v, false) } }),
            },
          ]}
          onDone={onSaved}
          onCancel={() => {
            setAdding(false);
          }}
        />
      ) : (
        <div className={styles.actions}>
          <Button
            onPress={() => {
              setSaved(false);
              setAdding(true);
            }}
          >
            {t("planning.plan.add")}
          </Button>
        </div>
      )}
      {data.plans.length === 0 ? <p className={styles.meta}>{t("planning.plan.none")}</p> : null}
      {data.plans.map((plan) => (
        <PlanPanel
          key={plan.id}
          siteId={siteId}
          plan={plan}
          today={data.today}
          mayEdit={data.mayEdit}
          onSaved={onSaved}
        />
      ))}
    </>
  );
}
