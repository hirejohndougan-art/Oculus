/**
 * A request's next step (S-630, D-711): approving or refusing it, for those
 * who may, then marking it delivered with its copies, each a digital file of
 * a record asked for, a reference number, or both.
 */
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button } from "../components/ui";
import { localToday } from "../events/RecordEvents";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { TextInput } from "../records/controls";
import { REQUESTS_KEY, type Request, type RequestView } from "./reproduction-words";

/** Saves a request with some of it changed, and says what went wrong. */
function useStep(view: RequestView, onDone: () => void) {
  const queries = useQueryClient();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function send(patch: Partial<Request>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`/api/reproduction-requests/${encodeURIComponent(view.id)}`, {
        method: "PUT",
        body: { request: { ...view.request, ...patch }, expectedVersion: view.version },
      });
      await queries.invalidateQueries({ queryKey: REQUESTS_KEY });
      onDone();
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }
  return { send, busy, problem: <Problem>{problem}</Problem> };
}

export function AnswerForm(props: { readonly view: RequestView; readonly onDone: () => void }) {
  const [on, setOn] = useState(localToday);
  const [decision, setDecision] = useState("");
  const step = useStep(props.view, props.onDone);
  const answer = (status: string) =>
    void step.send({ status, decidedOn: on.trim(), decision: decision.trim() });
  return (
    <section className={styles.panel} aria-label={t("copies.answer")}>
      <h2 className={styles.sectionTitle}>{t("copies.answer")}</h2>
      <TextInput
        label={t("copies.decision")}
        help={t("copies.decision_help")}
        value={decision}
        onChange={setDecision}
        maxLength={5_000}
        multiline
      />
      <TextInput day label={t("copies.decided_on")} value={on} onChange={setOn} maxLength={10} />
      {step.problem}
      <div className={styles.actions}>
        <Button
          isDisabled={step.busy}
          onPress={() => {
            answer("approved");
          }}
        >
          {t("copies.approve")}
        </Button>
        <Button
          variant="secondary"
          isDisabled={step.busy}
          onPress={() => {
            answer("refused");
          }}
        >
          {t("copies.refuse")}
        </Button>
      </div>
    </section>
  );
}

export function DeliverForm(props: { readonly view: RequestView; readonly onDone: () => void }) {
  const { view } = props;
  const [on, setOn] = useState(localToday);
  const [how, setHow] = useState("");
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({});
  const [others, setOthers] = useState("");
  const step = useStep(view, props.onDone);
  // The digital files of the records asked for that this person may see.
  const files = useQueries({
    queries: view.request.items
      .filter((i) => view.titles[i.recordId] !== undefined)
      .slice(0, 50)
      .map((i) => ({
        queryKey: ["record", i.recordId, "scans"],
        queryFn: () =>
          api<{ scans: readonly { id: string; title: string }[] }>(
            `/api/records/${encodeURIComponent(i.recordId)}/scans`,
          ),
        retry: false,
      })),
  }).flatMap((q) => q.data?.scans ?? []);
  const copies = [
    ...Object.entries(chosen).map(([assetId, reference]) => ({
      assetId,
      reference: reference.trim(),
      note: "",
    })),
    ...others
      .split("\n")
      .map((r) => r.trim())
      .filter((r) => r !== "")
      .map((reference) => ({ assetId: null, reference, note: "" })),
  ];
  return (
    <section className={styles.panel} aria-label={t("copies.deliver")}>
      <h2 className={styles.sectionTitle}>{t("copies.deliver")}</h2>
      {files.length === 0 ? null : (
        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>{t("copies.files")}</legend>
          {files.map((f) => (
            <div key={f.id}>
              <CheckboxField
                isSelected={chosen[f.id] !== undefined}
                onChange={(on) => {
                  setChosen((now) =>
                    on
                      ? { ...now, [f.id]: "" }
                      : Object.fromEntries(Object.entries(now).filter(([id]) => id !== f.id)),
                  );
                }}
              >
                <CheckboxButton>
                  <span aria-hidden="true">{chosen[f.id] === undefined ? "☐" : "☑"}</span> {f.title}
                </CheckboxButton>
              </CheckboxField>
              {chosen[f.id] === undefined ? null : (
                <TextInput
                  label={t("copies.reference_of", { title: f.title })}
                  value={chosen[f.id] ?? ""}
                  onChange={(reference) => {
                    setChosen((now) => ({ ...now, [f.id]: reference }));
                  }}
                  maxLength={200}
                />
              )}
            </div>
          ))}
        </fieldset>
      )}
      <TextInput
        label={t("copies.others")}
        help={t("copies.others_help")}
        value={others}
        onChange={setOthers}
        maxLength={10_000}
        multiline
      />
      <TextInput label={t("copies.how")} value={how} onChange={setHow} maxLength={200} />
      <TextInput day label={t("copies.delivered_on")} value={on} onChange={setOn} maxLength={10} />
      {step.problem}
      <div className={styles.actions}>
        <Button
          isDisabled={step.busy}
          onPress={() =>
            void step.send({
              status: "delivered",
              deliveredOn: on.trim(),
              deliveredHow: how.trim(),
              copies,
            })
          }
        >
          {t("copies.mark_delivered")}
        </Button>
      </div>
    </section>
  );
}

/** Cancels a request: it stays on record, and can be asked again. */
export function CancelButton(props: { readonly view: RequestView; readonly onDone: () => void }) {
  const step = useStep(props.view, props.onDone);
  const again = props.view.request.status === "cancelled";
  return (
    <>
      <Button
        variant="secondary"
        isDisabled={step.busy}
        onPress={() =>
          void step.send(
            again ? { status: "asked", decidedOn: null, decision: "" } : { status: "cancelled" },
          )
        }
      >
        {again ? t("copies.ask_again") : t("copies.cancel")}
      </Button>
      {step.problem}
    </>
  );
}
