/**
 * `/sites/:siteId/work-stages` (T-193b; D-470): the organization's stage
 * sets with how many records wait in each stage (the records of the sites
 * this person sees whole), and one set's queue: the records in the stages
 * chosen, oldest move first, or only those waiting for this person ("Waiting
 * for me": stages whose movers include a role they hold, or with no movers
 * named, on records they may edit). Each record links to its page, where
 * its stage panel moves it.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { Choice, StatePill } from "../records/controls";
import { recordPath, whenText } from "../records/model";
import styles from "../records/Records.module.css";
import settings from "../settings/Settings.module.css";
import {
  kindLabel,
  stageLabel,
  stageQueueKey,
  useStageSets,
  type StageQueue as Queue,
  type StageQueueEntry,
  type StageSetView,
} from "./model";

function Counts(props: { readonly set: StageSetView }) {
  const titleId = `counts-${props.set.id}`;
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table} aria-labelledby={titleId}>
        <caption id={titleId}>
          {t("stages.counts_caption", {
            set: props.set.definition.label,
            kind: kindLabel(props.set.definition.appliesTo.kind),
          })}
        </caption>
        <thead>
          <tr>
            <th scope="col">{t("stages.stage")}</th>
            <th scope="col">{t("stages.waiting")}</th>
          </tr>
        </thead>
        <tbody>
          {props.set.definition.stages.map((s) => (
            <tr key={s.key}>
              <th scope="row">{s.label}</th>
              <td>{String(props.set.counts[s.key] ?? 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function QueueList(props: { readonly siteId: string; readonly set: StageSetView }) {
  const [mine, setMine] = useState(true);
  const [stage, setStage] = useState("");
  const [pages, setPages] = useState<readonly StageQueueEntry[]>([]);
  const [next, setNext] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const base = `/api/stage-sets/${encodeURIComponent(props.set.id)}/queue`;
  const query = (after?: string) =>
    `${base}?mine=${String(mine)}${stage === "" ? "" : `&stages=${encodeURIComponent(stage)}`}${
      after === undefined ? "" : `&after=${encodeURIComponent(after)}`
    }`;
  const first = useQuery({
    queryKey: [...stageQueueKey(props.set.id, mine), stage],
    queryFn: () => api<Queue>(query(), { site: props.siteId }),
    retry: false,
  });

  async function more() {
    const after = next ?? first.data?.next;
    if (after === undefined) return;
    setProblem(undefined);
    try {
      const reply = await api<Queue>(query(after), { site: props.siteId });
      setPages((p) => [...p, ...reply.records]);
      setNext(reply.next ?? "");
    } catch (error) {
      setProblem(problemText(error));
    }
  }

  const records = [...(first.data?.records ?? []), ...pages];
  const hasMore = next === undefined ? first.data?.next !== undefined : next !== "";
  const reset = () => {
    setPages([]);
    setNext(undefined);
  };

  return (
    <>
      <div className={styles.filters}>
        <Choice
          label={t("stages.queue_stage")}
          value={stage}
          options={[
            { id: "", label: t("stages.queue_all") },
            ...props.set.definition.stages.map((s) => ({ id: s.key, label: s.label })),
          ]}
          onChange={(v) => {
            reset();
            setStage(v);
          }}
        />
        <CheckboxField
          isSelected={mine}
          onChange={(on) => {
            reset();
            setMine(on);
          }}
        >
          <CheckboxButton className={settings.check}>
            <span className={settings.box} aria-hidden="true" />
            {t("stages.queue_mine")}
          </CheckboxButton>
        </CheckboxField>
      </div>
      {first.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(first.error)}
        </Note>
      )}
      {first.data === undefined ? null : records.length === 0 ? (
        <p className={styles.empty}>{t("stages.queue_empty")}</p>
      ) : (
        <ul aria-label={t("stages.queue_title", { set: props.set.definition.label })}>
          {records.map((r) => (
            <li key={r.id}>
              {(() => {
                const href = recordPath(props.siteId, r.id);
                return href === undefined ? r.title : <TextLink href={href}>{r.title}</TextLink>;
              })()}{" "}
              <StatePill state={r.workflowState} />{" "}
              {t("stages.queue_line", {
                stage: stageLabel(props.set.definition, r.stageKey),
                when: whenText(r.enteredAt),
              })}
            </li>
          ))}
        </ul>
      )}
      {hasMore ? (
        <div className={styles.actions}>
          <Button variant="secondary" onPress={() => void more()}>
            {t("stages.queue_more")}
          </Button>
        </div>
      ) : null}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </>
  );
}

export function StageQueue(props: { readonly siteId: string }) {
  const sets = useStageSets(props.siteId);
  const [picked, setPicked] = useState<string>();
  const list = sets.data ?? [];
  const chosen = list.find((s) => s.id === picked) ?? list[0];
  return (
    <>
      <h1 className={styles.pageTitle}>{t("stages.queue_page_title")}</h1>
      <p className={styles.lead}>{t("stages.queue_page_lead")}</p>
      {sets.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(sets.error)}
        </Note>
      )}
      {sets.data !== undefined && list.length === 0 ? (
        <p className={styles.empty}>{t("stages.queue_no_sets")}</p>
      ) : null}
      {list.map((s) => (
        <Counts key={s.id} set={s} />
      ))}
      {chosen === undefined ? null : (
        <section className={styles.panel} aria-labelledby="stage-queue-title">
          <h2 id="stage-queue-title" className={styles.sectionTitle}>
            {t("stages.queue_title", { set: chosen.definition.label })}
          </h2>
          {list.length > 1 ? (
            <Choice
              label={t("stages.queue_set")}
              value={chosen.id}
              options={list.map((s) => ({ id: s.id, label: s.definition.label }))}
              onChange={setPicked}
            />
          ) : null}
          <QueueList key={chosen.id} siteId={props.siteId} set={chosen} />
        </section>
      )}
    </>
  );
}
