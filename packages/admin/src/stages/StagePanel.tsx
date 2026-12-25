/**
 * A record's working stage on its page (T-193b; D-470): the stage it is in
 * and since when, the moves this person may make now (the server's
 * `canMoveTo` and `canLeave`) with an optional note, the checks a refused
 * move failed, shown by field, and its last moves. Shown only when a stage
 * set applies to the record (the server answers which). A move never
 * publishes, withdraws or sends the record for review: those stay with the
 * publishing state's own buttons.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { TextInput } from "../records/controls";
import { whenText, type FieldTemplate } from "../records/model";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import {
  failedChecks,
  recordStageKey,
  stageErrorText,
  stageLabel,
  stageSetsKey,
  type RecordStageView,
} from "./model";

interface Props {
  readonly siteId: string;
  readonly recordId: string;
  /** The record's template, for the names of fields a check needs. */
  readonly template?: FieldTemplate | undefined;
  /** The signed-in person (their own moves read "You"). */
  readonly userId?: string | undefined;
}

export function StagePanel(props: Props) {
  const queries = useQueryClient();
  const path = `/api/records/${encodeURIComponent(props.recordId)}/stage`;
  const view = useQuery({
    queryKey: recordStageKey(props.recordId),
    queryFn: async () =>
      (await api<{ stage: RecordStageView }>(path, { site: props.siteId })).stage,
    retry: false,
  });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [checks, setChecks] = useState<{ fields: readonly string[]; image: boolean }>();
  const [done, setDone] = useState<string>();

  const data = view.data;
  if (data?.set == null) return null;
  const definition = data.set.definition;
  const current = data.stage?.setId === data.set.id ? data.stage.key : null;
  const fieldName = (key: string) =>
    key === "title"
      ? t("stages.field_title")
      : (props.template?.fields.find((f) => f.key === key)?.label ?? key);
  const who = (event: RecordStageView["history"][number]) =>
    event.actorId !== null && event.actorId === props.userId
      ? t("stages.you")
      : (event.actorName ?? t("stages.someone"));
  const titleId = `stage-${props.recordId}`;

  async function move(to: string | null) {
    setBusy(true);
    setProblem(undefined);
    setChecks(undefined);
    setDone(undefined);
    try {
      const trimmed = note.trim();
      await api(path, {
        method: "POST",
        body: { from: current, to, ...(trimmed === "" ? {} : { note: trimmed }) },
        site: props.siteId,
      });
      setNote("");
      setDone(
        to === null ? t("stages.left") : t("stages.moved", { stage: stageLabel(definition, to) }),
      );
      await queries.invalidateQueries({ queryKey: recordStageKey(props.recordId) });
      await queries.invalidateQueries({ queryKey: stageSetsKey });
    } catch (error) {
      const failed = failedChecks(error);
      if (failed.fields.length > 0 || failed.image) setChecks(failed);
      else setProblem(stageErrorText(error));
      if (failed.fields.length === 0 && !failed.image) {
        await queries.invalidateQueries({ queryKey: recordStageKey(props.recordId) });
      }
    } finally {
      setBusy(false);
    }
  }

  const stageNote =
    current === null ? undefined : definition.stages.find((s) => s.key === current)?.note;
  const moves = definition.stages.filter((s) => data.canMoveTo.includes(s.key));

  return (
    <RecordPanel
      titleId={titleId}
      title={t("stages.panel_title")}
      status={current === null ? t("stages.not_in_stage") : stageLabel(definition, current)}
    >
      <p className={styles.meta}>{t("stages.panel_lead", { set: definition.label })}</p>
      <p>
        {current === null
          ? t("stages.not_in_stage")
          : t("stages.in_stage", {
              stage: stageLabel(definition, current),
              when: whenText(data.stage?.enteredAt ?? ""),
            })}
      </p>
      {stageNote === undefined ? null : <Note tone="blue">{stageNote}</Note>}
      {moves.length > 0 || (data.canLeave && current !== null) ? (
        <>
          <TextInput
            label={t("stages.note_label")}
            value={note}
            onChange={setNote}
            maxLength={1000}
            help={t("stages.note_help")}
          />
          <div className={styles.actions} role="group" aria-label={t("stages.moves")}>
            {moves.map((s) => (
              <Button
                key={s.key}
                variant="secondary"
                isDisabled={busy}
                onPress={() => void move(s.key)}
              >
                {t("stages.move_to", { stage: s.label })}
              </Button>
            ))}
            {data.canLeave && current !== null ? (
              <Button variant="link" isDisabled={busy} onPress={() => void move(null)}>
                {t("stages.leave")}
              </Button>
            ) : null}
          </div>
        </>
      ) : (
        <p className={styles.meta}>{t("stages.no_moves")}</p>
      )}
      {done === undefined ? null : (
        <p role="status" className={styles.meta}>
          {done}
        </p>
      )}
      {checks === undefined ? null : (
        <div role="alert">
          <Note tone="amber">{t("stages.checks_failed")}</Note>
          <ul aria-label={t("stages.checks_list")}>
            {checks.fields.map((f) => (
              <li key={f}>{t("stages.check_field", { field: fieldName(f) })}</li>
            ))}
            {checks.image ? <li>{t("stages.check_image")}</li> : null}
          </ul>
        </div>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {data.history.length === 0 ? null : (
        <>
          <h3 className={styles.legend}>{t("stages.history")}</h3>
          <ul aria-label={t("stages.history")}>
            {data.history.slice(0, 10).map((e, i) => (
              <li key={`${e.occurredAt}-${String(i)}`}>
                {t("stages.history_line", {
                  from: stageLabel(definition, e.from),
                  to: stageLabel(definition, e.to),
                  who: who(e),
                  when: whenText(e.occurredAt),
                })}
                {e.note === null ? null : (
                  <>
                    {" "}
                    <q>{e.note}</q>
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </RecordPanel>
  );
}
