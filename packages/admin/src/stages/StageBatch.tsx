/**
 * "Move to stage" on a saved set's screen (T-193b; D-470): every record of
 * the set into one stage of a stage set, a hundred a call, each moved as on
 * its own page (the stage's roles, its checks on the way forward). Records
 * in that stage already are left as they are; records this person may not
 * see are counted, never named; refusals are listed by record with the
 * server's reasons. Shown only when the organization has stage sets.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import type { SetView } from "../sets/queries";
import { stageErrorText, stageSetsKey, useStageSets, type BatchStageResult } from "./model";

interface Outcome {
  readonly moved: number;
  readonly hidden: number;
  readonly refused: BatchStageResult["refused"];
}

export function StageBatchPanel(props: { readonly siteId: string; readonly set: SetView }) {
  const queries = useQueryClient();
  const sets = useStageSets(props.siteId);
  const [setId, setSetId] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [outcome, setOutcome] = useState<Outcome>();
  const list = sets.data ?? [];
  if (list.length === 0) return null;
  const chosen = list.find((s) => s.id === setId) ?? list[0];
  const stages = chosen?.definition.stages ?? [];
  const target = stages.some((s) => s.key === to) ? to : (stages[0]?.key ?? "");
  const titles = new Map(props.set.records.map((r) => [r.id, r.title]));

  async function run() {
    if (target === "") return;
    setBusy(true);
    setProblem(undefined);
    setOutcome(undefined);
    const trimmed = note.trim();
    let moved = 0;
    let hidden = 0;
    const refused: BatchStageResult["refused"][number][] = [];
    try {
      let after: string | undefined;
      do {
        const reply: BatchStageResult = await api<BatchStageResult>(
          `/api/sets/${encodeURIComponent(props.set.id)}/batch-stage`,
          {
            method: "POST",
            body: {
              to: target,
              ...(trimmed === "" ? {} : { note: trimmed }),
              ...(after === undefined ? {} : { after }),
            },
            site: props.siteId,
          },
        );
        moved += reply.moved;
        hidden += reply.hidden;
        refused.push(...reply.refused);
        after = reply.next;
      } while (after !== undefined);
      setOutcome({ moved, hidden, refused });
      await queries.invalidateQueries({ queryKey: stageSetsKey });
      await queries.invalidateQueries({ queryKey: ["record-stage"] });
    } catch (error) {
      if (moved > 0 || refused.length > 0) setOutcome({ moved, hidden, refused });
      setProblem(stageErrorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="batch-stage-title">
      <h2 id="batch-stage-title" className={styles.sectionTitle}>
        {t("stages.batch_title")}
      </h2>
      <p className={styles.meta}>{t("stages.batch_lead")}</p>
      {list.length > 1 ? (
        <Choice
          label={t("stages.queue_set")}
          value={chosen?.id ?? ""}
          options={list.map((s) => ({ id: s.id, label: s.definition.label }))}
          onChange={(v) => {
            setSetId(v);
            setTo("");
          }}
        />
      ) : null}
      <Choice
        label={t("stages.batch_to")}
        value={target}
        options={stages.map((s) => ({ id: s.key, label: s.label }))}
        onChange={setTo}
      />
      <TextInput
        label={t("stages.note_label")}
        value={note}
        onChange={setNote}
        maxLength={1000}
        help={t("stages.note_help")}
      />
      <div className={styles.actions}>
        <Button variant="secondary" isDisabled={busy || target === ""} onPress={() => void run()}>
          {t("stages.batch_run", { count: props.set.records.length })}
        </Button>
      </div>
      {outcome === undefined ? null : (
        <div role="status">
          <p>{t("stages.batch_moved", { count: outcome.moved })}</p>
          {outcome.hidden === 0 ? null : (
            <p className={styles.meta}>{t("stages.batch_hidden", { count: outcome.hidden })}</p>
          )}
          {outcome.refused.length === 0 ? null : (
            <ul aria-label={t("stages.batch_refused")}>
              {outcome.refused.map((r) => (
                <li key={r.id}>
                  {t("stages.batch_refused_line", {
                    title: titles.get(r.id) ?? r.id,
                    why: r.issues.map((i) => i.message).join(" "),
                  })}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </section>
  );
}
