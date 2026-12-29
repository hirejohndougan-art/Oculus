/**
 * How soon one record or storage place is saved in an emergency (S-627,
 * D-672), on its own page: its priority and a note for whoever carries it,
 * changed by people who may edit it. Left out when the server doesn't give
 * it, and for a reader when nothing is set. STAFF ONLY.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button } from "../components/ui";
import { t } from "../i18n";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";

interface Salvage {
  readonly priority: 1 | 2 | 3 | null;
  readonly note: string;
  readonly mayEdit: boolean;
}

export default function SalvagePanel(props: {
  readonly recordId?: string;
  readonly locationId?: string;
}) {
  const target =
    props.recordId === undefined
      ? { locationId: props.locationId ?? "" }
      : { recordId: props.recordId };
  const id = props.recordId ?? props.locationId ?? "";
  const key = ["salvage", id] as const;
  const queries = useQueryClient();
  const [form, setForm] = useState<{ priority: string; note: string }>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const read = useQuery({
    queryKey: key,
    queryFn: () => api<Salvage>(`/api/salvage-priority?${new URLSearchParams(target).toString()}`),
    retry: false,
  });
  const now = read.data;
  if (now === undefined || (now.priority === null && !now.mayEdit)) return null;

  async function save(next: { priority: string; note: string }) {
    setBusy(true);
    setProblem(undefined);
    try {
      const set = next.priority !== "";
      queries.setQueryData(
        key,
        await api<Salvage>("/api/salvage-priority", {
          method: "PUT",
          body: {
            ...target,
            priority: set ? Number(next.priority) : null,
            ...(set && next.note.trim() !== "" ? { note: next.note.trim() } : {}),
          },
        }),
      );
      await queries.invalidateQueries({ queryKey: ["emergency-plan"] });
      setForm(undefined);
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  const titleId = `salvage-${id}`;
  return (
    <RecordPanel
      titleId={titleId}
      title={t("salvage.title")}
      status={
        now.priority === null ? t("records.panel.none") : t(`salvage.${String(now.priority)}`)
      }
    >
      {form === undefined ? (
        <>
          <p>
            {now.priority === null ? t("salvage.none") : t(`salvage.${String(now.priority)}`)}
            {now.note === "" ? "" : ` · ${now.note}`}
          </p>
          {now.mayEdit ? (
            <Button
              variant="secondary"
              onPress={() => {
                setForm({
                  priority: now.priority === null ? "" : String(now.priority),
                  note: now.note,
                });
              }}
            >
              {t("salvage.change")}
            </Button>
          ) : null}
        </>
      ) : (
        <>
          <Choice
            label={t("salvage.priority")}
            value={form.priority}
            options={[
              { id: "", label: t("salvage.none") },
              ...["1", "2", "3"].map((p) => ({ id: p, label: t(`salvage.${p}`) })),
            ]}
            onChange={(priority) => {
              setForm({ ...form, priority });
            }}
          />
          {form.priority === "" ? null : (
            <TextInput
              label={t("salvage.note")}
              value={form.note}
              onChange={(note) => {
                setForm({ ...form, note });
              }}
              maxLength={500}
              multiline
            />
          )}
          <div className={styles.actions}>
            <Button isDisabled={busy} onPress={() => void save(form)}>
              {t("care.form.save")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setForm(undefined);
                setProblem(undefined);
              }}
            >
              {t("common.cancel")}
            </Button>
          </div>
        </>
      )}
      <Problem>{problem}</Problem>
    </RecordPanel>
  );
}
