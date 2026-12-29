/**
 * A NAGPRA summary's or inventory's repatriation requests (T-171e, D-655),
 * and an inventory's notice of inventory completion: each request with who
 * asks, what for, where it stands, what is due next and under which section
 * of 43 CFR, its steps, and the forms for the next step, taking the last one
 * back, the transfer (an object exit) and a drafted statement or notice. The
 * days and the order are the server's (core's `nagpra-requests`); a refusal
 * is shown in its own words. Nothing is sent (D-004).
 *
 * STAFF ONLY. Not legal advice.
 */
import { useState } from "react";
import { draftNoticeOfIntendedRepatriation } from "@oculus/core/nagpra";
import { draftRepatriationStatement, nagpraStepOutcomes } from "@oculus/core/nagpra-requests";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { localDayOf } from "../localDay";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { reminderText } from "./NagpraDocuments";
import type { DocumentView, RepatriationRequest, RequestStep } from "./queries";
import { Problem, useSave } from "./save";

const enc = encodeURIComponent;
const EXIT_METHODS = ["in_person", "post", "courier", "collected", "other"] as const;

function partyName(doc: DocumentView, id: string): string {
  return doc.parties.find((p) => p.recordId === id)?.title ?? t("nagpra.consult.party_hidden");
}

function NoticeDays(props: { readonly doc: DocumentView }) {
  const { doc } = props;
  const { save, problem, busy } = useSave(doc.id);
  const [submittedOn, setSubmittedOn] = useState(doc.noticeSubmittedOn ?? "");
  const [returnedOn, setReturnedOn] = useState(doc.noticeReturnedOn ?? "");
  const [publishedOn, setPublishedOn] = useState(doc.noticePublishedOn ?? "");
  const day = (label: string, value: string, onChange: (v: string) => void) => (
    <TextInput
      label={label}
      value={value}
      onChange={onChange}
      help={t("nagpra.docs.day_help")}
      maxLength={10}
    />
  );
  const or = (value: string) => (value === "" ? null : value);
  return (
    <section className={styles.panel} aria-labelledby="nagpra-doc-notice">
      <h2 id="nagpra-doc-notice" className={styles.sectionTitle}>
        {t("nagpra.docs.draft_completion")}
      </h2>
      <p className={styles.meta}>
        {doc.noticePublishedOn !== null
          ? t("nagpra.req.notice_published", { day: doc.noticePublishedOn })
          : doc.noticeReturnedOn !== null
            ? t("nagpra.req.notice_returned", { day: doc.noticeReturnedOn })
            : doc.noticeSubmittedOn !== null
              ? t("nagpra.req.notice_submitted", { day: doc.noticeSubmittedOn })
              : t("nagpra.req.notice_not_sent")}
      </p>
      {doc.canChange && doc.completedOn !== null ? (
        <>
          {day(t("nagpra.req.submitted_on"), submittedOn, setSubmittedOn)}
          {day(t("nagpra.req.returned_on"), returnedOn, setReturnedOn)}
          {day(t("nagpra.req.published_on"), publishedOn, setPublishedOn)}
          <div className={styles.actions}>
            <Button
              isDisabled={busy}
              onPress={() =>
                void save("/notice", "PUT", {
                  expectedVersion: doc.version,
                  notice: {
                    submittedOn: or(submittedOn),
                    returnedOn: or(returnedOn),
                    publishedOn: or(publishedOn),
                  },
                })
              }
            >
              {t("nagpra.req.notice_save")}
            </Button>
          </div>
        </>
      ) : null}
      <Problem text={problem} />
    </section>
  );
}

/** What is due next, with its days and its section, or null. */
function dueText(request: RepatriationRequest): string | null {
  const due = request.due;
  if (due === null) return null;
  const step = t(`nagpra.req.step.${due.step}`);
  const rule = t("admin.nagpra.nagpra_requests.43_cfr_rule", { rule: due.rule });
  if (due.earliest !== null && due.latest !== null) {
    return t("nagpra.req.due_between", { step, from: due.earliest, to: due.latest, rule });
  }
  return t("nagpra.req.due_by", { step, to: due.latest ?? "", rule });
}

function StepLine(props: { readonly step: RequestStep }) {
  const { step } = props;
  return (
    <li>
      <p>
        {step.doneOn} · {t(`nagpra.req.step.${step.kind}`)}
        {step.outcome === null ? null : `: ${t(`nagpra.req.outcome.${step.outcome}`)}`}
        {step.late ? ` · ${t("nagpra.req.late")}` : null}
        {step.exitId === null || step.takenBackAt !== null ? null : (
          <>
            {" · "}
            <TextLink href={`/exits/${step.exitId}`}>{t("nagpra.req.exit_link")}</TextLink>
          </>
        )}
      </p>
      {step.resolvedOn === null ? null : (
        <p className={styles.meta}>{t("nagpra.req.resolved_was", { day: step.resolvedOn })}</p>
      )}
      {step.text === "" ? null : <p className={styles.meta}>{step.text}</p>}
      {step.lateReason === "" ? null : (
        <p className={styles.meta}>{t("nagpra.req.late_was", { text: step.lateReason })}</p>
      )}
      {step.takenBackAt === null ? null : (
        <p className={styles.meta}>
          {t("nagpra.req.taken_back", {
            day: localDayOf(step.takenBackAt),
            text: step.takenBackReason ?? "",
          })}
        </p>
      )}
    </li>
  );
}

function NextStep(props: { readonly doc: DocumentView; readonly request: RepatriationRequest }) {
  const { doc, request } = props;
  const { save, problem, busy } = useSave(doc.id);
  const kinds = request.allowed.filter((k) => k !== "transfer");
  const suggested = kinds.find((k) => k === request.due?.step) ?? kinds[0] ?? "";
  const [chosen, setKind] = useState<string>();
  // What may come next can change with the document's own days: never keep a step that may not.
  const kind = kinds.find((k) => k === chosen) ?? suggested;
  const outcomes = nagpraStepOutcomes(doc.kind, kind as (typeof kinds)[number]);
  const [chosenOutcome, setOutcome] = useState<string>();
  const outcome = outcomes.find((o) => o === chosenOutcome) ?? outcomes[0] ?? "";
  const [doneOn, setDoneOn] = useState("");
  const [resolvedOn, setResolvedOn] = useState("");
  const [text, setText] = useState("");
  const [lateReason, setLateReason] = useState("");
  if (kinds.length === 0) return null;
  return (
    <>
      <h4 className={styles.legend}>{t("nagpra.req.next")}</h4>
      <Choice
        label={t("nagpra.req.step_label")}
        value={kind}
        onChange={(next) => {
          setKind(next);
          setOutcome(undefined);
        }}
        options={kinds.map((id) => ({ id, label: t(`nagpra.req.step.${id}`) }))}
      />
      {outcomes.length === 0 ? null : (
        <Choice
          label={t("nagpra.req.outcome_label")}
          value={outcome}
          onChange={setOutcome}
          options={outcomes.map((id) => ({ id, label: t(`nagpra.req.outcome.${id}`) }))}
        />
      )}
      {kind === "resolution" ? (
        <TextInput
          label={t("nagpra.req.resolved_on")}
          value={resolvedOn}
          onChange={setResolvedOn}
          help={t("nagpra.docs.day_help")}
          maxLength={10}
        />
      ) : null}
      <TextInput
        label={t("nagpra.req.done_on")}
        value={doneOn}
        onChange={setDoneOn}
        help={t("nagpra.docs.day_help")}
        maxLength={10}
      />
      <TextInput
        label={t("nagpra.req.text")}
        value={text}
        onChange={setText}
        help={t("nagpra.req.text_help")}
        multiline
        maxLength={4000}
      />
      <TextInput
        label={t("nagpra.req.late_reason")}
        value={lateReason}
        onChange={setLateReason}
        help={t("nagpra.req.late_reason_help")}
        maxLength={4000}
      />
      <div className={styles.actions}>
        <Button
          isDisabled={busy || doneOn === ""}
          onPress={() =>
            void save(`/requests/${enc(request.id)}/steps`, "POST", {
              expectedVersion: request.version,
              step: {
                kind,
                ...(outcomes.length === 0 ? {} : { outcome }),
                doneOn,
                ...(kind === "resolution" ? { resolvedOn } : {}),
                text,
                lateReason,
              },
            })
          }
        >
          {t("nagpra.req.step_save")}
        </Button>
      </div>
      <Problem text={problem} />
    </>
  );
}

function Transfer(props: { readonly doc: DocumentView; readonly request: RepatriationRequest }) {
  const { doc, request } = props;
  const { save, problem, busy } = useSave(doc.id);
  const [doneOn, setDoneOn] = useState("");
  const [number, setNumber] = useState("");
  const [authorisedBy, setAuthorisedBy] = useState("");
  const [method, setMethod] = useState("");
  const [text, setText] = useState("");
  return (
    <>
      <h4 className={styles.legend}>{t("nagpra.req.transfer")}</h4>
      <p className={styles.meta}>{t("nagpra.req.transfer_help")}</p>
      <TextInput
        label={t("nagpra.req.transfer_on")}
        value={doneOn}
        onChange={setDoneOn}
        help={t("nagpra.docs.day_help")}
        maxLength={10}
      />
      <TextInput
        label={t("nagpra.req.exit_number")}
        value={number}
        onChange={setNumber}
        maxLength={200}
      />
      <TextInput
        label={t("nagpra.req.authorised_by")}
        value={authorisedBy}
        onChange={setAuthorisedBy}
        maxLength={200}
      />
      <Choice
        label={t("nagpra.req.method_label")}
        value={method}
        onChange={setMethod}
        options={[
          { id: "", label: t("nagpra.req.method.none") },
          ...EXIT_METHODS.map((id) => ({ id, label: t(`nagpra.req.method.${id}`) })),
        ]}
      />
      <TextInput
        label={t("nagpra.req.text")}
        value={text}
        onChange={setText}
        multiline
        maxLength={4000}
      />
      <div className={styles.actions}>
        <Button
          isDisabled={busy || doneOn === "" || number.trim() === "" || authorisedBy.trim() === ""}
          onPress={() =>
            void save(`/requests/${enc(request.id)}/transfer`, "POST", {
              expectedVersion: request.version,
              transfer: {
                doneOn,
                number: number.trim(),
                authorisedBy,
                ...(method === "" ? {} : { method }),
                text,
              },
            })
          }
        >
          {t("nagpra.req.transfer_save")}
        </Button>
      </div>
      <Problem text={problem} />
    </>
  );
}

function TakeBack(props: {
  readonly doc: DocumentView;
  readonly request: RepatriationRequest;
  readonly step: RequestStep;
}) {
  const { doc, request, step } = props;
  const { save, problem, busy } = useSave(doc.id);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) {
    return (
      <Button
        variant="secondary"
        onPress={() => {
          setOpen(true);
        }}
      >
        {t("nagpra.req.take_back")}
      </Button>
    );
  }
  return (
    <>
      <TextInput
        label={t("nagpra.req.take_back_reason")}
        value={reason}
        onChange={setReason}
        help={t("nagpra.req.take_back_help")}
        maxLength={4000}
      />
      <div className={styles.actions}>
        <Button
          variant="secondary"
          isDisabled={busy || reason.trim() === ""}
          onPress={() =>
            void save(`/requests/${enc(request.id)}/steps/${enc(step.id)}/take-back`, "POST", {
              expectedVersion: request.version,
              reason,
            })
          }
        >
          {t("nagpra.req.take_back_save")}
        </Button>
      </div>
      <Problem text={problem} />
    </>
  );
}

function Draft(props: {
  readonly doc: DocumentView;
  readonly request: RepatriationRequest;
  readonly institution: string;
}) {
  const { doc, request, institution } = props;
  const [which, setWhich] = useState("");
  const requestors = request.parties.map((p) => partyName(doc, p));
  const entries = doc.entries.filter((e) => request.records.includes(e.recordId));
  const text =
    which === "statement"
      ? draftRepatriationStatement({
          kind: doc.kind,
          title: doc.title,
          institution,
          contact: "",
          requestors,
          receivedOn: request.receivedOn,
          entries,
        })
      : draftNoticeOfIntendedRepatriation({
          ...doc,
          entries,
          institution,
          contact: "",
          requestors: requestors.join("; "),
        });
  return (
    <>
      <Choice
        label={t("nagpra.req.draft")}
        value={which}
        onChange={setWhich}
        options={[
          { id: "", label: t("nagpra.req.draft_none") },
          { id: "statement", label: t("nagpra.req.step.statement") },
          ...(doc.kind === "summary"
            ? [{ id: "notice", label: t("nagpra.docs.draft_repatriation") }]
            : []),
        ]}
      />
      {which === "" ? null : (
        <TextInput
          key={text}
          label={t("nagpra.docs.draft_text")}
          value={text}
          onChange={() => undefined}
          multiline
          isReadOnly
        />
      )}
    </>
  );
}

function RequestItem(props: {
  readonly doc: DocumentView;
  readonly request: RepatriationRequest;
  readonly institution: string;
}) {
  const { doc, request } = props;
  const [editing, setEditing] = useState(false);
  const due = dueText(request);
  const reminder =
    request.due?.latest == null ? null : reminderText(request.reminder, request.due.latest);
  const last = request.steps.filter((s) => s.takenBackAt === null).at(-1);
  return (
    <li>
      <h3 className={styles.legend}>
        {t("nagpra.req.from", {
          day: request.receivedOn,
          parties: request.parties.map((p) => partyName(doc, p)).join("; "),
        })}
      </h3>
      <p>{t(`nagpra.req.status.${request.status}`)}</p>
      {request.countedOn === null || request.countedOn === request.receivedOn ? null : (
        <p className={styles.meta}>{t("nagpra.req.counted", { day: request.countedOn })}</p>
      )}
      {due === null ? null : request.reminder === "overdue" ? (
        <Note tone="amber">
          {due} {reminder}
        </Note>
      ) : (
        <p className={styles.meta}>
          {due} {reminder}
        </p>
      )}
      {request.competing.map((c) => (
        <Note key={c.id} tone="blue">
          {t("nagpra.req.competes", { day: c.receivedOn, title: c.documentTitle })}
        </Note>
      ))}
      <ul>
        {request.records.map((id) => {
          const title = doc.entries.find((e) => e.recordId === id)?.title ?? null;
          return (
            <li key={id}>
              {title === null ? (
                t("nagpra.docs.entry_hidden")
              ) : (
                <TextLink href={`/records/${id}`}>{title}</TextLink>
              )}
            </li>
          );
        })}
      </ul>
      {request.support === "" ? null : (
        <p className={styles.meta}>{t("nagpra.req.support_was", { text: request.support })}</p>
      )}
      {request.sensitive === "" ? null : (
        <p className={styles.meta}>{t("nagpra.req.sensitive_was", { text: request.sensitive })}</p>
      )}
      {request.notes === "" ? null : <p className={styles.meta}>{request.notes}</p>}
      {request.steps.length === 0 ? null : (
        <ol>
          {request.steps.map((s) => (
            <StepLine key={s.id} step={s} />
          ))}
        </ol>
      )}
      {doc.canChange ? (
        <>
          {request.allowed.includes("transfer") ? <Transfer doc={doc} request={request} /> : null}
          <NextStep doc={doc} request={request} />
          {last === undefined ? (
            editing ? (
              <RequestForm doc={doc} request={request} />
            ) : (
              <Button
                variant="secondary"
                onPress={() => {
                  setEditing(true);
                }}
              >
                {t("nagpra.req.edit")}
              </Button>
            )
          ) : (
            <TakeBack doc={doc} request={request} step={last} />
          )}
        </>
      ) : null}
      <Draft doc={doc} request={request} institution={props.institution} />
    </li>
  );
}

function Ticks(props: {
  readonly legend: string;
  readonly name: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
  readonly chosen: readonly string[];
  readonly onChange: (next: readonly string[]) => void;
}) {
  const { chosen, onChange } = props;
  return (
    <fieldset>
      <legend>{props.legend}</legend>
      {props.options.map((o) => (
        <label key={o.id}>
          <input
            type="checkbox"
            name={`${props.name}-${o.id}`}
            checked={chosen.includes(o.id)}
            onChange={(event) => {
              onChange(
                event.currentTarget.checked
                  ? [...chosen, o.id]
                  : chosen.filter((id) => id !== o.id),
              );
            }}
          />{" "}
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}

/** A new request, or one with no step yet changed. */
function RequestForm(props: {
  readonly doc: DocumentView;
  readonly request?: RepatriationRequest;
}) {
  const { doc, request } = props;
  const { save, problem, busy } = useSave(doc.id);
  const [receivedOn, setReceivedOn] = useState(request?.receivedOn ?? "");
  const [parties, setParties] = useState<readonly string[]>(request?.parties ?? []);
  const [records, setRecords] = useState<readonly string[]>(request?.records ?? []);
  const [support, setSupport] = useState(request?.support ?? "");
  const [sensitive, setSensitive] = useState(request?.sensitive ?? "");
  const [notes, setNotes] = useState(request?.notes ?? "");
  const name = `nagpra-request-${request?.id ?? "new"}`;
  // One ticked that has since left the document stays listed, so it can be unticked.
  const gone = records.filter(
    (id) => !doc.entries.some((e) => e.recordId === id && e.title !== null),
  );
  const offeredParties = doc.parties.map((p) => p.recordId);
  const goneParties = parties.filter((id) => !offeredParties.includes(id));
  const submit = async () => {
    const body = { request: { receivedOn, parties, records, support, sensitive, notes } };
    const ok =
      request === undefined
        ? await save("/requests", "POST", body)
        : await save(`/requests/${enc(request.id)}`, "PUT", {
            expectedVersion: request.version,
            ...body,
          });
    if (ok && request === undefined) {
      setReceivedOn("");
      setParties([]);
      setRecords([]);
      setSupport("");
      setSensitive("");
      setNotes("");
    }
  };
  return (
    <>
      <TextInput
        label={t("nagpra.req.received_on")}
        value={receivedOn}
        onChange={setReceivedOn}
        help={t("nagpra.docs.day_help")}
        maxLength={10}
      />
      <Ticks
        legend={t("nagpra.req.who")}
        name={`${name}-party`}
        options={[...offeredParties, ...goneParties].map((id) => ({
          id,
          label: partyName(doc, id),
        }))}
        chosen={parties}
        onChange={setParties}
      />
      <Ticks
        legend={t("nagpra.req.what")}
        name={`${name}-record`}
        options={[
          ...doc.entries
            .filter((e) => e.title !== null)
            .map((e) => ({ id: e.recordId, label: e.title ?? "" })),
          ...gone.map((id) => ({ id, label: t("nagpra.docs.entry_hidden") })),
        ]}
        chosen={records}
        onChange={setRecords}
      />
      <TextInput
        label={t("nagpra.req.support")}
        value={support}
        onChange={setSupport}
        multiline
        maxLength={4000}
      />
      <TextInput
        label={t("nagpra.req.sensitive")}
        value={sensitive}
        onChange={setSensitive}
        multiline
        maxLength={4000}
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
          isDisabled={busy || receivedOn === "" || parties.length === 0 || records.length === 0}
          onPress={() => void submit()}
        >
          {t("nagpra.req.save")}
        </Button>
      </div>
      <Problem text={problem} />
    </>
  );
}

export function Requests(props: { readonly doc: DocumentView; readonly institution: string }) {
  const { doc } = props;
  const mayAsk = doc.parties.length > 0 && doc.entries.some((e) => e.title !== null);
  return (
    <>
      {doc.kind === "inventory" ? (
        <NoticeDays
          key={JSON.stringify([doc.noticeSubmittedOn, doc.noticeReturnedOn, doc.noticePublishedOn])}
          doc={doc}
        />
      ) : null}
      <section className={styles.panel} aria-labelledby="nagpra-doc-requests">
        <h2 id="nagpra-doc-requests" className={styles.sectionTitle}>
          {t("nagpra.req.title")}
        </h2>
        <p className={styles.meta}>{t("nagpra.req.help")}</p>
        {doc.requests.length === 0 ? (
          <p className={styles.meta}>{t("nagpra.req.none")}</p>
        ) : (
          <ul>
            {doc.requests.map((r) => (
              <RequestItem
                key={`${r.id}-${String(r.version)}`}
                doc={doc}
                request={r}
                institution={props.institution}
              />
            ))}
          </ul>
        )}
        {!doc.canChange ? null : mayAsk ? (
          <>
            <h3 className={styles.legend}>{t("nagpra.req.record")}</h3>
            <RequestForm doc={doc} />
          </>
        ) : (
          <p className={styles.meta}>{t("nagpra.req.needs")}</p>
        )}
      </section>
    </>
  );
}
