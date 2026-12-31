/**
 * A digital file as a copy, on its own page (S-630, D-711): who made it, on
 * which day and how, its own reference number, and who holds rights in the
 * copy itself. Left out when the server doesn't give it. STAFF ONLY.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../api";
import { Problem, problemOf } from "../care/parts";
import { Button } from "../components/ui";
import { t } from "../i18n";
import { RecordPicker, type Picked } from "../records/RecordPicker";
import { RecordPanel } from "../records/RecordPanel";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { METHODS, type CopyDetails, type CopyView } from "./reproduction-words";

const LINES = ["maker", "capturedOn", "reference", "rightsHolder"] as const;
const TEXTS = ["rightsNote", "note"] as const;
/** A field's label: catalog keys are lower case with underscores. */
const labelOf = (key: (typeof LINES)[number] | (typeof TEXTS)[number]): string =>
  t(`copy.${key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`);

function CopyForm(props: {
  readonly recordId: string;
  readonly siteId: string;
  readonly view: CopyView;
  readonly queryKey: readonly string[];
  readonly onDone: () => void;
}) {
  // As it was when the form opened: saved over a newer version, it would undo
  // someone else's change without a word (S-1969).
  const [view] = useState(props.view);
  const now = view.reproduction;
  const queries = useQueryClient();
  const [form, setForm] = useState({
    ...now,
    capturedOn: now.capturedOn ?? "",
    method: now.method ?? "",
  });
  const [maker, setMaker] = useState<Picked | undefined>(
    now.makerId === null
      ? undefined
      : { id: now.makerId, title: view.makerTitle ?? t("copies.unseen") },
  );
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setProblem(undefined);
    try {
      const day = form.capturedOn.trim();
      const reproduction: CopyDetails = {
        ...form,
        makerId: maker?.id ?? null,
        capturedOn: day === "" ? null : day,
        method: form.method === "" ? null : form.method,
      };
      await api(`/api/records/${encodeURIComponent(props.recordId)}/reproduction`, {
        method: "PUT",
        body: { reproduction, expectedVersion: view.version },
      });
      await queries.invalidateQueries({ queryKey: props.queryKey });
      props.onDone();
    } catch (error) {
      setProblem(problemOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className={styles.fieldset}>
      <legend className={styles.legend}>{t("copy.change")}</legend>
      {LINES.map((key) => (
        <TextInput
          key={key}
          day={key === "capturedOn"}
          label={labelOf(key)}
          value={form[key]}
          onChange={(value) => {
            setForm({ ...form, [key]: value });
          }}
          maxLength={key === "capturedOn" ? 10 : 200}
        />
      ))}
      <Choice
        label={t("copy.method")}
        value={form.method}
        options={[
          { id: "", label: t("copy.method.none") },
          ...METHODS.map((m) => ({ id: m, label: t(`copy.method.${m}`) })),
        ]}
        onChange={(method) => {
          setForm({ ...form, method });
        }}
      />
      {TEXTS.map((key) => (
        <TextInput
          key={key}
          label={labelOf(key)}
          value={form[key]}
          onChange={(value) => {
            setForm({ ...form, [key]: value });
          }}
          maxLength={2_000}
          multiline
        />
      ))}
      <RecordPicker
        label={t("copy.maker_record")}
        siteId={props.siteId}
        source="agents"
        value={maker}
        onChange={setMaker}
      />
      <Problem>{problem}</Problem>
      <div className={styles.actions}>
        <Button isDisabled={busy} onPress={() => void save()}>
          {t("copy.save")}
        </Button>
        <Button variant="secondary" onPress={props.onDone}>
          {t("common.cancel")}
        </Button>
      </div>
    </fieldset>
  );
}

export default function CopyPanel(props: { readonly recordId: string; readonly siteId: string }) {
  const { recordId } = props;
  const [changing, setChanging] = useState(false);
  const queryKey = ["reproduction", recordId];
  const read = useQuery({
    queryKey,
    queryFn: () => api<CopyView>(`/api/records/${encodeURIComponent(recordId)}/reproduction`),
    retry: false,
  });
  const view = read.data;
  if (view === undefined) return null;
  const c = view.reproduction;
  const facts = [
    [t("copy.maker"), c.maker === "" ? (view.makerTitle ?? "") : c.maker],
    [t("copy.captured"), c.capturedOn ?? ""],
    [t("copy.method"), c.method === null ? "" : t(`copy.method.${c.method}`)],
    [t("copy.reference"), c.reference],
    [t("copy.rights_holder"), c.rightsHolder],
    [t("copy.rights_note"), c.rightsNote],
    [t("copy.note"), c.note],
  ].filter(([, text]) => text !== "");
  if (facts.length === 0 && !view.mayEdit) return null;
  const id = `copy-${recordId}`;
  return (
    <RecordPanel titleId={id} title={t("copy.title")}>
      {facts.length === 0 ? (
        <p className={styles.meta}>{t("copy.none")}</p>
      ) : (
        <dl>
          {facts.map(([name, text]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd style={{ whiteSpace: "pre-wrap" }}>{text}</dd>
            </div>
          ))}
        </dl>
      )}
      {!view.mayEdit ? null : changing ? (
        <CopyForm
          recordId={recordId}
          siteId={props.siteId}
          view={view}
          queryKey={queryKey}
          onDone={() => {
            setChanging(false);
          }}
        />
      ) : (
        <div className={styles.actions}>
          <Button
            variant="secondary"
            onPress={() => {
              setChanging(true);
            }}
          >
            {t("copy.change")}
          </Button>
        </div>
      )}
    </RecordPanel>
  );
}
