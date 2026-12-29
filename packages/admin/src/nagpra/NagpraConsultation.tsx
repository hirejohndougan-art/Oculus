/**
 * A NAGPRA summary's or inventory's consulting parties and its record of
 * consultation (T-171d1, D-635): the parties are person, family or
 * organization authorities with their kind (an Indian Tribe, a Native
 * Hawaiian organization, a lineal descendant); each consultation keeps the
 * day sent or held, how, who it went to, who was present, the proof of
 * receipt, the answer's due day (counted by the server past weekends and
 * Federal holidays, 43 CFR 10.1(f)) and the outcome. A consultation is
 * changed, never deleted, and keeps its letters and other files (T-171d2).
 * The server decides who may see and change them.
 *
 * STAFF ONLY. Not legal advice.
 */
import { useState } from "react";
import { FileTrigger } from "react-aria-components";
import { useQueryClient } from "@tanstack/react-query";
import {
  NAGPRA_CONSULTATION_METHODS,
  NAGPRA_CONSULTATION_OUTCOMES,
  NAGPRA_PARTY_KINDS,
} from "@oculus/core/nagpra";
import { api, uploadFile } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import { failureText } from "../records/FilesPanel";
import styles from "../records/Records.module.css";
import {
  consultationFilesPath,
  documentKey,
  historyKey,
  type ConsultationEntry,
  type DocumentView,
} from "./queries";
import { Problem, refusalText, useSave } from "./save";

function Parties(props: { readonly doc: DocumentView }) {
  const { doc } = props;
  const { save, problem, busy } = useSave(doc.id);
  const [recordId, setRecordId] = useState("");
  const [kind, setKind] = useState<string>(NAGPRA_PARTY_KINDS[0]);
  const path = (id: string) => `/parties/${encodeURIComponent(id.trim())}`;
  return (
    <section className={styles.panel} aria-labelledby="nagpra-doc-parties">
      <h2 id="nagpra-doc-parties" className={styles.sectionTitle}>
        {t("nagpra.consult.parties")}
      </h2>
      {doc.parties.length === 0 ? (
        <p className={styles.meta}>{t("nagpra.consult.no_parties")}</p>
      ) : (
        <ul>
          {doc.parties.map((p) => (
            <li key={p.recordId}>
              {p.title === null ? (
                t("nagpra.consult.party_hidden")
              ) : (
                <TextLink href={`/records/${p.recordId}`}>{p.title}</TextLink>
              )}{" "}
              · {t(`nagpra.consult.kind.${p.kind}`)}{" "}
              {doc.canChange ? (
                <Button
                  variant="secondary"
                  isDisabled={busy}
                  onPress={() => void save(path(p.recordId), "DELETE")}
                >
                  {t("nagpra.consult.party_remove")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {doc.canChange ? (
        <>
          <h3 className={styles.legend}>{t("nagpra.consult.party_add")}</h3>
          <p className={styles.meta}>{t("nagpra.consult.party_add_help")}</p>
          <TextInput
            label={t("nagpra.consult.party_record_id")}
            value={recordId}
            onChange={setRecordId}
            maxLength={36}
          />
          <Choice
            label={t("nagpra.consult.party_kind")}
            value={kind}
            onChange={setKind}
            options={NAGPRA_PARTY_KINDS.map((id) => ({
              id,
              label: t(`nagpra.consult.kind.${id}`),
            }))}
          />
          <div className={styles.actions}>
            <Button
              isDisabled={busy || recordId.trim() === ""}
              onPress={() =>
                void save(path(recordId), "PUT", { kind }).then((ok) => {
                  if (ok) setRecordId("");
                })
              }
            >
              {t("nagpra.consult.party_save")}
            </Button>
          </div>
        </>
      ) : null}
      <Problem text={problem} />
    </section>
  );
}

function fieldsOf(c: ConsultationEntry) {
  return {
    heldOn: c.heldOn,
    method: c.method,
    subject: c.subject,
    parties: c.parties,
    present: c.present,
    proof: c.proof,
    receivedOn: c.receivedOn,
    responseDays: c.responseDays,
    outcome: c.outcome,
    notes: c.notes,
  };
}

/** A consultation's letters and other files (T-171d2): download, add, take off. */
function ConsultationFiles(props: {
  readonly doc: DocumentView;
  readonly entry: ConsultationEntry;
}) {
  const { doc, entry } = props;
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState<string | undefined>();
  const base = consultationFilesPath(doc.id, entry.id);
  const reload = async () => {
    await queries.invalidateQueries({ queryKey: documentKey(doc.id) });
    await queries.invalidateQueries({ queryKey: historyKey(doc.id) });
  };
  const run = async (work: () => Promise<string>, failed: (error: unknown) => string) => {
    setBusy(true);
    setProblem(undefined);
    try {
      setStatus(await work());
    } catch (error) {
      setStatus("");
      setProblem(failed(error));
    } finally {
      await reload();
      setBusy(false);
    }
  };
  return (
    <div>
      <h4 className={styles.legend}>{t("nagpra.consult.files")}</h4>
      {entry.files.length === 0 ? (
        <p className={styles.meta}>{t("nagpra.consult.no_files")}</p>
      ) : (
        <ul>
          {entry.files.map((f) => (
            <li key={f.id}>
              {/* A file's name is the uploader's text: shown as text only. */}
              <a
                className={styles.downloadLink}
                href={`${base}/${encodeURIComponent(f.id)}/content`}
                download
              >
                {t("nagpra.consult.file_download", { name: f.name })}
              </a>{" "}
              {doc.canChange ? (
                <Button
                  variant="secondary"
                  isDisabled={busy}
                  onPress={() =>
                    void run(
                      async () => {
                        await api(`${base}/${encodeURIComponent(f.id)}`, { method: "DELETE" });
                        return t("nagpra.consult.file_removed", { name: f.name });
                      },
                      (error) =>
                        t("nagpra.consult.file_not_removed", {
                          name: f.name,
                          reason: refusalText(error),
                        }),
                    )
                  }
                >
                  {t("nagpra.consult.file_remove", { name: f.name })}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {doc.canChange ? (
        <>
          <p className={styles.meta}>{t("nagpra.consult.file_help")}</p>
          <FileTrigger
            onSelect={(selected) => {
              const file = selected?.[0];
              if (file === undefined || busy) return;
              setStatus(t("nagpra.consult.file_uploading", { name: file.name }));
              void run(
                async () => {
                  await uploadFile(base, file, {});
                  return t("nagpra.consult.file_added", { name: file.name });
                },
                (error) =>
                  t("nagpra.consult.file_not_added", {
                    name: file.name,
                    reason: failureText(error),
                  }),
              );
            }}
          >
            <Button variant="secondary" isDisabled={busy}>
              {t("nagpra.consult.file_add")}
            </Button>
          </FileTrigger>
        </>
      ) : null}
      <p role="status" className={styles.meta}>
        {status}
      </p>
      <Problem text={problem} />
    </div>
  );
}

function ConsultationItem(props: {
  readonly doc: DocumentView;
  readonly entry: ConsultationEntry;
}) {
  const { doc, entry } = props;
  const { save, problem, busy } = useSave(doc.id);
  const [outcome, setOutcome] = useState<string>(entry.outcome);
  // A letter's receipt comes back after it was recorded as sent.
  const [receivedOn, setReceivedOn] = useState(entry.receivedOn ?? "");
  const [proof, setProof] = useState(entry.proof);
  const unchanged =
    outcome === entry.outcome &&
    receivedOn.trim() === (entry.receivedOn ?? "") &&
    proof === entry.proof;
  const names = entry.parties.map(
    (id) => doc.parties.find((p) => p.recordId === id)?.title ?? t("nagpra.consult.party_hidden"),
  );
  return (
    <li>
      <p>
        {entry.heldOn} · {t(`nagpra.consult.method.${entry.method}`)} · {entry.subject}
      </p>
      <p className={styles.meta}>{t("nagpra.consult.with", { parties: names.join("; ") })}</p>
      {entry.present === "" ? null : (
        <p className={styles.meta}>{t("nagpra.consult.present_was", { text: entry.present })}</p>
      )}
      {entry.receivedOn === null && entry.proof === "" ? null : (
        <p className={styles.meta}>
          {t("nagpra.consult.received_was", {
            day: entry.receivedOn ?? "—",
            proof: entry.proof === "" ? "—" : entry.proof,
          })}
        </p>
      )}
      {entry.responseDueOn === null ? null : entry.responseOverdue ? (
        <Note tone="amber">{t("nagpra.consult.answer_overdue", { day: entry.responseDueOn })}</Note>
      ) : (
        <p className={styles.meta}>
          {t("nagpra.consult.answer_due", { day: entry.responseDueOn })}
        </p>
      )}
      <p className={styles.meta}>
        {t("nagpra.consult.outcome_is", { outcome: t(`nagpra.consult.outcome.${entry.outcome}`) })}
      </p>
      {entry.notes === "" ? null : <p className={styles.meta}>{entry.notes}</p>}
      <ConsultationFiles doc={doc} entry={entry} />
      {doc.canChange ? (
        <div className={styles.actions}>
          <Choice
            label={t("nagpra.consult.outcome_label")}
            value={outcome}
            onChange={setOutcome}
            options={NAGPRA_CONSULTATION_OUTCOMES.map((id) => ({
              id,
              label: t(`nagpra.consult.outcome.${id}`),
            }))}
          />
          <TextInput
            label={t("nagpra.consult.received_on")}
            value={receivedOn}
            onChange={setReceivedOn}
            help={t("nagpra.docs.day_help")}
            maxLength={10}
          />
          <TextInput
            label={t("nagpra.consult.proof")}
            value={proof}
            onChange={setProof}
            maxLength={1000}
          />
          <Button
            variant="secondary"
            isDisabled={busy || unchanged}
            onPress={() =>
              void save(`/consultations/${encodeURIComponent(entry.id)}`, "PUT", {
                expectedVersion: entry.version,
                consultation: {
                  ...fieldsOf(entry),
                  outcome,
                  receivedOn: receivedOn.trim() === "" ? null : receivedOn.trim(),
                  proof,
                },
              })
            }
          >
            {t("nagpra.consult.outcome_save")}
          </Button>
        </div>
      ) : null}
      <Problem text={problem} />
    </li>
  );
}

function Consultations(props: { readonly doc: DocumentView }) {
  const { doc } = props;
  const { save, problem, busy } = useSave(doc.id);
  const [heldOn, setHeldOn] = useState("");
  const [method, setMethod] = useState<string>(NAGPRA_CONSULTATION_METHODS[0]);
  const [subject, setSubject] = useState("");
  const [parties, setParties] = useState<readonly string[]>([]);
  const [present, setPresent] = useState("");
  const [proof, setProof] = useState("");
  const [receivedOn, setReceivedOn] = useState("");
  const [responseDays, setResponseDays] = useState("");
  const [notes, setNotes] = useState("");
  const record = async () => {
    const ok = await save("/consultations", "POST", {
      consultation: {
        heldOn,
        method,
        subject,
        parties,
        present,
        proof,
        receivedOn: receivedOn === "" ? null : receivedOn,
        responseDays: responseDays.trim() === "" ? null : Number(responseDays),
        notes,
      },
    });
    if (ok) {
      setHeldOn("");
      setSubject("");
      setParties([]);
      setPresent("");
      setProof("");
      setReceivedOn("");
      setResponseDays("");
      setNotes("");
    }
  };
  return (
    <section className={styles.panel} aria-labelledby="nagpra-doc-consultations">
      <h2 id="nagpra-doc-consultations" className={styles.sectionTitle}>
        {t("nagpra.consult.title")}
      </h2>
      {doc.consultations.length === 0 ? (
        <p className={styles.meta}>{t("nagpra.consult.none")}</p>
      ) : (
        <ul>
          {doc.consultations.map((c) => (
            <ConsultationItem key={`${c.id}-${String(c.version)}`} doc={doc} entry={c} />
          ))}
        </ul>
      )}
      {doc.canChange && doc.parties.length > 0 ? (
        <>
          <h3 className={styles.legend}>{t("nagpra.consult.record")}</h3>
          <TextInput
            label={t("nagpra.consult.held_on")}
            value={heldOn}
            onChange={setHeldOn}
            help={t("nagpra.docs.day_help")}
            maxLength={10}
          />
          <Choice
            label={t("nagpra.consult.method_label")}
            value={method}
            onChange={setMethod}
            options={NAGPRA_CONSULTATION_METHODS.map((id) => ({
              id,
              label: t(`nagpra.consult.method.${id}`),
            }))}
          />
          <TextInput
            label={t("nagpra.consult.subject")}
            value={subject}
            onChange={setSubject}
            maxLength={300}
          />
          <fieldset>
            <legend>{t("nagpra.consult.with_label")}</legend>
            {doc.parties.map((p) => (
              <label key={p.recordId}>
                <input
                  type="checkbox"
                  name={`nagpra-party-${p.recordId}`}
                  checked={parties.includes(p.recordId)}
                  disabled={busy}
                  onChange={(event) => {
                    const on = event.currentTarget.checked;
                    setParties((was) =>
                      on ? [...was, p.recordId] : was.filter((x) => x !== p.recordId),
                    );
                  }}
                />{" "}
                {p.title ?? t("nagpra.consult.party_hidden")}
              </label>
            ))}
          </fieldset>
          <TextInput
            label={t("nagpra.consult.present")}
            value={present}
            onChange={setPresent}
            multiline
            maxLength={4000}
          />
          <TextInput
            label={t("nagpra.consult.proof")}
            value={proof}
            onChange={setProof}
            maxLength={1000}
          />
          <TextInput
            label={t("nagpra.consult.received_on")}
            value={receivedOn}
            onChange={setReceivedOn}
            help={t("nagpra.docs.day_help")}
            maxLength={10}
          />
          <TextInput
            label={t("nagpra.consult.response_days")}
            value={responseDays}
            onChange={setResponseDays}
            help={t("nagpra.consult.response_days_help")}
            maxLength={3}
          />
          <TextInput
            label={t("nagpra.consult.notes")}
            value={notes}
            onChange={setNotes}
            multiline
            maxLength={4000}
          />
          <div className={styles.actions}>
            <Button
              isDisabled={busy || heldOn === "" || subject.trim() === "" || parties.length === 0}
              onPress={() => void record()}
            >
              {t("nagpra.consult.record_save")}
            </Button>
          </div>
        </>
      ) : null}
      <Problem text={problem} />
    </section>
  );
}

export function Consultation(props: { readonly doc: DocumentView }) {
  return (
    <>
      <Parties doc={props.doc} />
      <Consultations doc={props.doc} />
    </>
  );
}
