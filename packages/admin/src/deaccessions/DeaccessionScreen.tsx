/**
 * One deaccession (T-146b, D-339): propose it (the records, the reason and
 * the case, whether the donor must be told), then, as someone other than
 * the proposer, approve it, or record the board's decision with its date
 * and minute (the proposer may too, S-311), or reject it; then record how it left and complete it once
 * its records are withdrawn. Saved whole, from the version read
 * (`If-Match`). The server checks every step and who may take it; this
 * screen shows what it says.
 *
 * STAFF ONLY.
 */
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError, problemText } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { BackLink, Button, Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import { Choice, TextInput } from "../records/controls";
import { isRecordId } from "../records/model";
import styles from "../records/Records.module.css";
import { METHOD_LABELS, NOTICE_LABELS, REASON_LABELS, STATUS_LABELS } from "./labels";
import {
  DEACCESSIONS_KEY,
  deaccessionKey,
  saveDeaccession,
  useDeaccession,
  type Deaccession,
  type DeaccessionView,
} from "./queries";
import { t } from "../i18n";
import { UseWizard } from "../wizard/AreaWizards";

type Fields =
  | "number"
  | "reason"
  | "reasonNote"
  | "proposedOn"
  | "donorNotice"
  | "notifiedOn"
  | "notes"
  | "approvalKind"
  | "decidedOn"
  | "minute"
  | "approvalNote"
  | "restrictionsReviewed"
  | "rejectionNote"
  | "method"
  | "recipient"
  | "proceeds"
  | "currency"
  | "proceedsFund"
  | "disposedOn"
  | "disposalNote";

type Text = Record<Fields, string>;

/** Today on this computer's calendar (not UTC: a US evening is still today). */
const PART_STATE_LABELS: Readonly<Record<string, string>> = {
  draft: "draft",
  get ready_for_review() {
    return t("admin.deaccessions.deaccession_screen.waiting_for_review");
  },
  published: "published",
  withdrawn: "withdrawn",
};

const today = (): string => {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

function textOf(d: Deaccession | undefined): Text {
  return {
    number: d?.number ?? "",
    reason: d?.reason ?? "duplicate",
    reasonNote: d?.reasonNote ?? "",
    proposedOn: d?.proposedOn ?? today(),
    donorNotice: d?.donorNotice ?? "not_needed",
    notifiedOn: d?.notifiedOn ?? "",
    notes: d?.notes ?? "",
    approvalKind: d?.approval?.kind ?? "person",
    decidedOn: d?.approval?.decidedOn ?? "",
    minute: d?.approval?.minute ?? "",
    approvalNote: d?.approval?.note ?? "",
    restrictionsReviewed: d?.restrictionsReviewed === true ? "yes" : "no",
    rejectionNote: d?.rejectionNote ?? "",
    method: d?.disposal?.method ?? "",
    recipient: d?.disposal?.recipient ?? "",
    proceeds: d?.disposal?.proceeds ?? "",
    currency: d?.disposal?.currency ?? "",
    proceedsFund: d?.disposal?.proceedsFund ?? "",
    disposedOn: d?.disposal?.disposedOn ?? "",
    disposalNote: d?.disposal?.note ?? "",
  };
}

/** A value when filled in, trimmed; an empty box is left out, never sent as "". */
function given(value: string): string | undefined {
  const v = value.trim();
  return v === "" ? undefined : v;
}

/** A note as typed (not trimmed, so a stored one is sent back exactly); an empty box left out. */
function note(value: string): string | undefined {
  return value.trim() === "" ? undefined : value;
}

function only<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

type Step = "save" | "approve" | "reject" | "cancel" | "complete";

/** The deaccession to send for a step, from the form and what was read. */
export function deaccessionBody(
  text: Text,
  recordIds: readonly string[],
  stored: Deaccession | undefined,
  step: Step,
  me: string,
): Omit<Deaccession, "id" | "organizationId" | "proposedBy"> {
  const status =
    step === "approve"
      ? "approved"
      : step === "reject"
        ? "rejected"
        : step === "cancel"
          ? "cancelled"
          : step === "complete"
            ? "completed"
            : (stored?.status ?? "proposed");
  const approval =
    step === "approve"
      ? text.approvalKind === "board"
        ? only({
            kind: "board",
            by: me,
            decidedOn: given(text.decidedOn),
            minute: given(text.minute),
            note: note(text.approvalNote),
          })
        : only({ kind: "person", by: me, approvedOn: today(), note: note(text.approvalNote) })
      : stored?.approval;
  const method = given(text.method);
  const disposal =
    method === undefined || status === "proposed" || status === "rejected"
      ? undefined
      : only({
          method,
          recipient: given(text.recipient),
          ...(stored?.disposal?.recipientId === undefined
            ? {}
            : { recipientId: stored.disposal.recipientId }),
          proceeds: given(text.proceeds),
          currency: given(text.currency),
          proceedsFund: given(text.proceedsFund),
          disposedOn: given(text.disposedOn),
          note: note(text.disposalNote),
        });
  const reviewed =
    step === "approve" ? text.restrictionsReviewed === "yes" : stored?.restrictionsReviewed;
  return {
    ...(only({
      reasonNote: note(text.reasonNote),
      notifiedOn: text.donorNotice === "notified" ? given(text.notifiedOn) : undefined,
      notes: note(text.notes),
      rejectionNote: step === "reject" ? note(text.rejectionNote) : undefined,
      completedOn: step === "complete" ? today() : stored?.completedOn,
    }) as Record<string, string>),
    ...(approval === undefined
      ? {}
      : { approval: approval as NonNullable<Deaccession["approval"]> }),
    ...(disposal === undefined
      ? {}
      : { disposal: disposal as NonNullable<Deaccession["disposal"]> }),
    ...(reviewed === true ? { restrictionsReviewed: true } : {}),
    number: text.number.trim(),
    status,
    recordIds: [...recordIds],
    reason: text.reason,
    proposedOn: text.proposedOn.trim(),
    donorNotice: text.donorNotice,
  };
}

function Form(props: { readonly view: DeaccessionView | undefined }) {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const me = useMe().data?.userId ?? "";
  // The version the form was filled from. A newer one read later (the screen
  // opens on the last copy it had, then reads it again) fills the form only
  // while nothing is changed in it; else saving says someone else saved it,
  // never goes over what they did (S-1796).
  const [base, setBase] = useState(props.view);
  const [text, setText] = useState<Text>(textOf(base?.deaccession));
  const [recordIds, setRecordIds] = useState<string[]>([...(base?.deaccession.recordIds ?? [])]);
  const [names, setNames] = useState<Record<string, string>>({ ...(base?.titles ?? {}) });
  const read = props.view;
  if (
    read !== undefined &&
    base !== undefined &&
    read.version > base.version &&
    JSON.stringify([text, recordIds]) ===
      JSON.stringify([textOf(base.deaccession), base.deaccession.recordIds])
  ) {
    setBase(read);
    setText(textOf(read.deaccession));
    setRecordIds([...read.deaccession.recordIds]);
    setNames({ ...names, ...(read.titles ?? {}) });
  }
  // Read again at the same version: its checks and parts are the newer ones.
  const view = read !== undefined && read.version === base?.version ? read : base;
  const stored = view?.deaccession;
  const [status, setStatus] = useState<{
    tone: "green" | "amber";
    text: string;
    issues?: string[];
  }>();
  const [busy, setBusy] = useState(false);
  const set = (key: Fields) => (v: string) => {
    setText({ ...text, [key]: v });
  };
  const nameOf = (id: string) => names[id] ?? id;
  const state = stored?.status ?? "proposed";
  const open = state === "proposed" || state === "approved";
  const proposing = state === "proposed";
  const restricted = (view?.checks ?? []).some((c) => c.deedRestricted);

  async function save(step: Step) {
    setBusy(true);
    setStatus(undefined);
    try {
      const saved = await saveDeaccession(
        deaccessionBody(text, recordIds, stored, step, me),
        stored?.id,
        view?.version ?? 0,
      );
      await queries.invalidateQueries({ queryKey: DEACCESSIONS_KEY });
      queries.setQueryData(deaccessionKey(saved.deaccession.id), saved);
      if (view === undefined) {
        await navigate(`/deaccessions/${saved.deaccession.id}`, { replace: true });
        return;
      }
      setBase(saved);
      setStatus({ tone: "green", text: t("admin.deaccessions.deaccession_screen.saved") });
    } catch (error) {
      const issues =
        error instanceof ApiError && Array.isArray(error.body.issues)
          ? (error.body.issues as { path?: unknown[]; message?: unknown }[]).map(
              (i) =>
                `${Array.isArray(i.path) ? i.path.join(" › ") : ""}: ${typeof i.message === "string" ? i.message : ""}`,
            )
          : [];
      setStatus({
        tone: "amber",
        text:
          error instanceof ApiError && error.status === 412
            ? t("admin.deaccessions.deaccession_screen.someone_else_saved_this_deaccession_since")
            : t("admin.deaccessions.deaccession_screen.not_saved_problem", {
                problem: problemText(error),
              }),
        issues,
      });
    } finally {
      setBusy(false);
    }
  }

  const action = (step: Step, label: string, variant: "primary" | "secondary" = "secondary") => (
    <Button
      variant={variant}
      isDisabled={busy || (step === "approve" && me === "")}
      onPress={() => {
        void save(step);
      }}
    >
      {label}
    </Button>
  );

  return (
    <>
      <BackLink href="/deaccessions">
        {t("admin.deaccessions.deaccession_screen.back_to_deaccessions")}
      </BackLink>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>
            {view === undefined
              ? t("admin.deaccessions.deaccession_screen.propose_a_deaccession")
              : t("admin.deaccessions.deaccession_screen.deaccession_number_2", {
                  number: stored?.number ?? "",
                })}
          </h1>
          <p className={styles.lead}>
            {view === undefined
              ? t("admin.deaccessions.deaccession_screen.records_that_should_leave_the")
              : t("admin.deaccessions.deaccession_screen.state_version_version", {
                  state: STATUS_LABELS[state] ?? state,
                  version: view.version,
                })}
          </p>
        </div>
      </div>
      {(view?.checks ?? []).some((c) => c.onAgreedLoan || c.inOpenExhibition) ? (
        <Note tone="amber">{t("admin.deaccessions.deaccession_screen.a_record_is_on_an")}</Note>
      ) : null}
      {restricted ? (
        <Note tone="amber">{t("admin.deaccessions.deaccession_screen.a_record_s_deed_of")}</Note>
      ) : null}
      {state === "approved" && (view?.checks ?? []).some((c) => c.published) ? (
        <Note tone="amber">
          {t("admin.deaccessions.deaccession_screen.withdraw_its_published_records_from")}
        </Note>
      ) : null}
      <div className={styles.grid}>
        <TextInput
          label={t("admin.deaccessions.deaccession_screen.deaccession_number")}
          value={text.number}
          onChange={set("number")}
          isRequired
          isReadOnly={!open}
        />
        <Choice
          label={t("admin.deaccessions.deaccession_screen.reason")}
          value={text.reason}
          onChange={set("reason")}
          isDisabled={!proposing}
          options={Object.entries(REASON_LABELS).map(([id, label]) => ({ id, label }))}
        />
        <TextInput
          label={t("admin.deaccessions.deaccession_screen.the_case_for_it")}
          value={text.reasonNote}
          onChange={set("reasonNote")}
          multiline
          isReadOnly={!proposing}
        />
        <TextInput
          day
          label={t("admin.deaccessions.deaccession_screen.proposed_on_yyyy_mm_dd")}
          value={text.proposedOn}
          onChange={set("proposedOn")}
          isReadOnly={view !== undefined}
        />
        <Choice
          label={t("admin.deaccessions.deaccession_screen.the_donor")}
          value={text.donorNotice}
          onChange={set("donorNotice")}
          isDisabled={!open}
          options={Object.entries(NOTICE_LABELS).map(([id, label]) => ({ id, label }))}
        />
        {text.donorNotice === "notified" ? (
          <TextInput
            day
            label={t("admin.deaccessions.deaccession_screen.told_on_yyyy_mm_dd")}
            value={text.notifiedOn}
            onChange={set("notifiedOn")}
            isReadOnly={!open}
          />
        ) : null}
        <TextInput
          label={t("admin.deaccessions.deaccession_screen.notes")}
          value={text.notes}
          onChange={set("notes")}
          multiline
          isReadOnly={!open}
        />
      </div>
      <section aria-labelledby="deaccession-records">
        <h2 id="deaccession-records">{t("admin.deaccessions.deaccession_screen.records")}</h2>
        {recordIds.length === 0 ? (
          <p>{t("admin.deaccessions.deaccession_screen.none_yet")}</p>
        ) : null}
        <ul>
          {recordIds.map((id) => (
            <li key={id}>
              {nameOf(id)}{" "}
              {proposing ? (
                <Button
                  variant="secondary"
                  onPress={() => {
                    setRecordIds(recordIds.filter((r) => r !== id));
                  }}
                >
                  {t("admin.deaccessions.deaccession_screen.remove_id", { id: nameOf(id) })}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {proposing ? (
          <CatalogPicker
            label={t("admin.deaccessions.deaccession_screen.find_a_record_in_the")}
            want="record"
            verb={t("admin.deaccessions.deaccession_screen.add")}
            onChoose={(hit) => {
              if (!isRecordId(hit.recordId) || recordIds.includes(hit.recordId)) return;
              setNames({ ...names, [hit.recordId]: hit.title });
              setRecordIds([...recordIds, hit.recordId]);
            }}
          />
        ) : null}
      </section>
      {view !== undefined && ((view.parts ?? []).length > 0 || (view.partsNotShown ?? 0) > 0) ? (
        <section aria-labelledby="deaccession-parts">
          <h2 id="deaccession-parts">
            {t("admin.deaccessions.deaccession_screen.parts_and_scans")}
          </h2>
          <p>{t("admin.deaccessions.deaccession_screen.records_filed_under_these_records")}</p>
          {view.partsOpen === true ? (
            <Note tone="amber">{t("admin.deaccessions.deaccession_screen.a_part_or_scan_is")}</Note>
          ) : null}
          <ul>
            {(view.parts ?? []).map((p) => (
              <li key={p.recordId}>
                {t("admin.deaccessions.deaccession_screen.title_what_of_under_id_workflow", {
                  title: p.title || p.recordId,
                  what:
                    p.via === "scan"
                      ? t("admin.deaccessions.deaccession_screen.a_scan")
                      : t("admin.deaccessions.deaccession_screen.a_part"),
                  underId: nameOf(p.underId),
                  workflowState: PART_STATE_LABELS[p.workflowState] ?? p.workflowState,
                })}
              </li>
            ))}
          </ul>
          {(view.partsNotShown ?? 0) > 0 ? (
            <p>
              {t("admin.deaccessions.deaccession_screen.and_parts_not_shown_more_that", {
                partsNotShown: String(view.partsNotShown),
              })}
            </p>
          ) : null}
        </section>
      ) : null}
      {view !== undefined && proposing ? (
        <section aria-labelledby="deaccession-decision">
          <h2 id="deaccession-decision">
            {t("admin.deaccessions.deaccession_screen.the_decision")}
          </h2>
          <p>{t("admin.deaccessions.deaccession_screen.someone_other_than_the_one")}</p>
          <div className={styles.grid}>
            <Choice
              label={t("admin.deaccessions.deaccession_screen.approved_by")}
              value={text.approvalKind}
              onChange={set("approvalKind")}
              options={[
                {
                  id: "person",
                  label: t("admin.deaccessions.deaccession_screen.me_as_the_second_person"),
                },
                {
                  id: "board",
                  label: t("admin.deaccessions.deaccession_screen.the_board_i_record_its_decision"),
                },
              ]}
            />
            {text.approvalKind === "board" ? (
              <>
                <TextInput
                  day
                  label={t("admin.deaccessions.deaccession_screen.the_board_decided_on_yyyy")}
                  value={text.decidedOn}
                  onChange={set("decidedOn")}
                />
                <TextInput
                  label={t("admin.deaccessions.deaccession_screen.minute_or_resolution")}
                  value={text.minute}
                  onChange={set("minute")}
                />
              </>
            ) : null}
            <TextInput
              label={t("admin.deaccessions.deaccession_screen.note_on_the_decision")}
              value={text.approvalNote}
              onChange={set("approvalNote")}
            />
            {restricted ? (
              <Choice
                label={t("admin.deaccessions.deaccession_screen.i_have_read_the_deed")}
                value={text.restrictionsReviewed}
                onChange={set("restrictionsReviewed")}
                options={[
                  { id: "no", label: t("admin.deaccessions.deaccession_screen.not_yet") },
                  {
                    id: "yes",
                    label: t("admin.deaccessions.deaccession_screen.yes_they_allow_this"),
                  },
                ]}
              />
            ) : null}
            <TextInput
              label={t("admin.deaccessions.deaccession_screen.why_it_is_rejected_when")}
              value={text.rejectionNote}
              onChange={set("rejectionNote")}
            />
          </div>
        </section>
      ) : null}
      {state === "approved" || state === "completed" ? (
        <section aria-labelledby="deaccession-disposal">
          <h2 id="deaccession-disposal">
            {t("admin.deaccessions.deaccession_screen.how_it_leaves")}
          </h2>
          <div className={styles.grid}>
            <Choice
              label={t("admin.deaccessions.deaccession_screen.method")}
              value={text.method}
              onChange={set("method")}
              isDisabled={state !== "approved"}
              options={[
                { id: "", label: t("admin.deaccessions.deaccession_screen.not_decided_yet") },
                ...Object.entries(METHOD_LABELS).map(([id, label]) => ({ id, label })),
              ]}
            />
            <TextInput
              label={t("admin.deaccessions.deaccession_screen.recipient")}
              value={text.recipient}
              onChange={set("recipient")}
              isReadOnly={state !== "approved"}
            />
            <TextInput
              label={t("admin.deaccessions.deaccession_screen.proceeds_sale_or_exchange")}
              help={t("admin.deaccessions.deaccession_screen.restricted_to_acquisitions_or_the")}
              value={text.proceeds}
              onChange={set("proceeds")}
              isReadOnly={state !== "approved"}
            />
            <TextInput
              label={t("admin.deaccessions.deaccession_screen.currency_usd")}
              value={text.currency}
              onChange={set("currency")}
              isReadOnly={state !== "approved"}
            />
            <TextInput
              label={t("admin.deaccessions.deaccession_screen.fund")}
              value={text.proceedsFund}
              onChange={set("proceedsFund")}
              isReadOnly={state !== "approved"}
            />
            <TextInput
              day
              label={t("admin.deaccessions.deaccession_screen.left_on_yyyy_mm_dd")}
              value={text.disposedOn}
              onChange={set("disposedOn")}
              isReadOnly={state !== "approved"}
            />
            <TextInput
              label={t("admin.deaccessions.deaccession_screen.note_on_the_disposal")}
              value={text.disposalNote}
              onChange={set("disposalNote")}
              isReadOnly={state !== "approved"}
            />
          </div>
        </section>
      ) : null}
      {open ? (
        <div className={styles.actions}>
          {action(
            "save",
            busy
              ? t("admin.deaccessions.deaccession_screen.saving")
              : view === undefined
                ? t("admin.deaccessions.deaccession_screen.propose")
                : t("admin.deaccessions.deaccession_screen.save"),
            "primary",
          )}
          {view !== undefined && proposing
            ? action("approve", t("admin.deaccessions.deaccession_screen.approve"))
            : null}
          {view !== undefined && proposing
            ? action("reject", t("admin.deaccessions.deaccession_screen.reject"))
            : null}
          {state === "approved"
            ? action(
                "complete",
                t("admin.deaccessions.deaccession_screen.complete_it_has_left_the_collection"),
              )
            : null}
          {view !== undefined
            ? action("cancel", t("admin.deaccessions.deaccession_screen.cancel_the_deaccession"))
            : null}
        </div>
      ) : null}
      {/* Always there, so screen readers announce what appears in it. */}
      <div role="status">
        {status?.tone === "green" ? <Note tone="green">{status.text}</Note> : null}
      </div>
      <div role="alert">
        {status?.tone === "amber" ? (
          <>
            <Note tone="amber">{status.text}</Note>
            {status.issues === undefined || status.issues.length === 0 ? null : (
              <ul className={styles.issues}>
                {status.issues.map((t, i) => (
                  <li key={String(i)}>{t}</li>
                ))}
              </ul>
            )}
          </>
        ) : null}
      </div>
    </>
  );
}

/** `/deaccessions/new` and `/deaccessions/:deaccessionId`. */
export function DeaccessionScreen(props: { readonly isNew?: boolean }) {
  const { deaccessionId } = useParams();
  const id = props.isNew === true ? undefined : deaccessionId;
  const valid = id !== undefined && isRecordId(id);
  const read = useDeaccession(id ?? "", valid);
  if (props.isNew === true) {
    return (
      <>
        <UseWizard job="deaccession" />
        <Form view={undefined} />
      </>
    );
  }
  if (!valid || read.isError) {
    return (
      <>
        <BackLink href="/deaccessions">
          {t("admin.deaccessions.deaccession_screen.back_to_deaccessions")}
        </BackLink>
        <h1 className={styles.pageTitle}>
          {t("admin.deaccessions.deaccession_screen.deaccession_not_found")}
        </h1>
        <Note tone="amber">
          {t("admin.deaccessions.deaccession_screen.there_is_no_such_deaccession")}
          {read.isError ? ` ${problemText(read.error)}` : ""}
        </Note>
      </>
    );
  }
  if (read.isPending)
    return <p role="status">{t("admin.deaccessions.deaccession_screen.loading")}</p>;
  return <Form key={read.data.deaccession.id} view={read.data} />;
}
