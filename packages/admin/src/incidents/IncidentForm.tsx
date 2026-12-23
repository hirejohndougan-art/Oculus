/**
 * The form that records or changes a damage or loss incident (S-628, D-673):
 * what happened, the objects and what became of each, the cause, what was
 * done and learned, and who is told, with a lender's loan offered as a row
 * already filled in. The server checks it and says what is missing.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button } from "../components/ui";
import { localToday } from "../events/RecordEvents";
import { t } from "../i18n";
import { RecordPicker } from "../records/RecordPicker";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import {
  INCIDENTS_KEY,
  KINDS,
  OUTCOMES,
  STATUSES,
  TOLD_AS,
  emptyIncident,
  formOfIncident,
  incidentBody,
  type IncidentForm as Form,
  type IncidentView,
} from "./incident-words";

const TEXTS = ["howFound", "cause", "done", "lessons"] as const;
/** Each text's catalog key: keys are lower case with underscores. */
const TEXT_LABELS = {
  howFound: "incidents.how_found",
  cause: "incidents.cause",
  done: "incidents.done",
  lessons: "incidents.lessons",
} as const;

export function IncidentForm(props: {
  readonly siteId: string;
  /** The incident being changed, or undefined for a new one. */
  readonly view?: IncidentView;
  readonly onDone: (saved: IncidentView | undefined) => void;
}) {
  const { view } = props;
  const queries = useQueryClient();
  const [form, setForm] = useState<Form>(() =>
    view === undefined ? emptyIncident(localToday()) : formOfIncident(view, t("incidents.unseen")),
  );
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Form>) => {
    setForm((now) => ({ ...now, ...patch }));
  };

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      const incident = incidentBody(form);
      const saved =
        view === undefined
          ? await api<IncidentView>("/api/incidents", {
              method: "POST",
              body: { siteId: props.siteId, incident },
            })
          : await api<IncidentView>(`/api/incidents/${encodeURIComponent(view.id)}`, {
              method: "PUT",
              body: { incident, expectedVersion: view.version },
            });
      await queries.invalidateQueries({ queryKey: INCIDENTS_KEY });
      props.onDone(saved);
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  const lenders = (view?.lenders ?? []).filter(
    (l) => !form.told.some((p) => p.loanId === l.loanId),
  );
  return (
    <section
      className={styles.panel}
      aria-label={view === undefined ? t("incidents.add") : t("incidents.change")}
    >
      <Choice
        label={t("incidents.kind")}
        value={form.kind}
        options={KINDS.map((k) => ({ id: k, label: t(`incidents.kind.${k}`) }))}
        onChange={(kind) => {
          set({ kind });
        }}
        isRequired
      />
      <TextInput
        label={t("incidents.summary")}
        value={form.summary}
        onChange={(summary) => {
          set({ summary });
        }}
        maxLength={200}
        isRequired
      />
      <TextInput
        label={t("incidents.happened_on")}
        value={form.happenedOn}
        onChange={(happenedOn) => {
          set({ happenedOn });
        }}
        maxLength={10}
        isRequired
      />
      <TextInput
        label={t("incidents.reported_by")}
        value={form.reportedBy}
        onChange={(reportedBy) => {
          set({ reportedBy });
        }}
        maxLength={200}
        isRequired
      />
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t("incidents.objects")}</legend>
        {form.objects.map((o, i) => (
          <div key={o.id} role="group" aria-label={o.title}>
            <p>
              {o.title}{" "}
              <Button
                variant="link"
                onPress={() => {
                  set({ objects: form.objects.filter((x) => x.id !== o.id) });
                }}
              >
                {t("incidents.take_off", { title: o.title })}
              </Button>
            </p>
            <Choice
              label={t("incidents.outcome")}
              value={o.outcome}
              options={OUTCOMES.map((x) => ({ id: x, label: t(`incidents.outcome.${x}`) }))}
              onChange={(outcome) => {
                set({ objects: form.objects.map((x, at) => (at === i ? { ...x, outcome } : x)) });
              }}
            />
            <TextInput
              label={t("incidents.object_note")}
              value={o.note}
              onChange={(note) => {
                set({ objects: form.objects.map((x, at) => (at === i ? { ...x, note } : x)) });
              }}
              maxLength={1_000}
              multiline
            />
          </div>
        ))}
        <RecordPicker
          label={t("incidents.find_object")}
          siteId={props.siteId}
          kinds={["object", "archival_unit"]}
          value={undefined}
          onChange={(picked) => {
            if (picked === undefined || form.objects.some((o) => o.id === picked.id)) return;
            set({
              objects: [
                ...form.objects,
                { ...picked, outcome: form.kind === "damage" ? "damaged" : "missing", note: "" },
              ],
            });
          }}
        />
      </fieldset>
      {TEXTS.map((key) => (
        <TextInput
          key={key}
          label={t(TEXT_LABELS[key])}
          value={form[key]}
          onChange={(value) => {
            set({ [key]: value });
          }}
          maxLength={5_000}
          multiline
        />
      ))}
      <fieldset className={styles.fieldset}>
        <legend className={styles.legend}>{t("incidents.told")}</legend>
        <p className={styles.meta}>{t("incidents.told_help")}</p>
        {form.told.map((p, i) => {
          const change = (patch: Partial<typeof p>) => {
            set({ told: form.told.map((x, at) => (at === i ? { ...x, ...patch } : x)) });
          };
          return (
            // Rows have no ID of their own; each is edited in place.
            <div key={i} role="group" aria-label={t("incidents.told_row", { n: i + 1 })}>
              <TextInput
                label={t("incidents.told.name")}
                value={p.name}
                onChange={(name) => {
                  change({ name });
                }}
                maxLength={200}
              />
              <Choice
                label={t("incidents.told.as")}
                value={p.as}
                options={TOLD_AS.map((x) => ({ id: x, label: t(`incidents.as.${x}`) }))}
                onChange={(as) => {
                  change({ as });
                }}
              />
              <TextInput
                label={t("incidents.told.on")}
                value={p.toldOn}
                onChange={(toldOn) => {
                  change({ toldOn });
                }}
                maxLength={10}
              />
              <TextInput
                label={t("incidents.told.note")}
                value={p.note}
                onChange={(note) => {
                  change({ note });
                }}
                maxLength={1_000}
                multiline
              />
              <Button
                variant="link"
                onPress={() => {
                  set({ told: form.told.filter((_, at) => at !== i) });
                }}
              >
                {t("incidents.told_remove", { n: i + 1 })}
              </Button>
            </div>
          );
        })}
        <div className={styles.actions}>
          {lenders.map((l) => (
            <Button
              key={l.loanId}
              variant="secondary"
              onPress={() => {
                set({
                  told: [
                    ...form.told,
                    { name: l.lender, as: "lender", loanId: l.loanId, toldOn: "", note: "" },
                  ],
                });
              }}
            >
              {t("incidents.add_lender", { lender: l.lender, number: l.number })}
            </Button>
          ))}
          <Button
            variant="secondary"
            onPress={() => {
              set({
                told: [...form.told, { name: "", as: "owner", loanId: null, toldOn: "", note: "" }],
              });
            }}
          >
            {t("incidents.add_told")}
          </Button>
        </div>
      </fieldset>
      <Choice
        label={t("incidents.status")}
        help={t("incidents.status_help")}
        value={form.status}
        options={STATUSES.map((s) => ({ id: s, label: t(`incidents.status.${s}`) }))}
        onChange={(status) => {
          set({ status });
        }}
      />
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button isDisabled={busy} onPress={() => void save()}>
          {t("incidents.save")}
        </Button>
        <Button
          variant="secondary"
          onPress={() => {
            props.onDone(undefined);
          }}
        >
          {t("common.cancel")}
        </Button>
      </div>
    </section>
  );
}
