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
import { Button, Note, TextLink } from "../components/ui";
import { useMe } from "../frame/useMe";
import { Choice, TextInput } from "../records/controls";
import { isRecordId } from "../records/model";
import styles from "../records/Records.module.css";
import {
  DEACCESSIONS_KEY,
  METHOD_LABELS,
  NOTICE_LABELS,
  REASON_LABELS,
  STATUS_LABELS,
  deaccessionKey,
  saveDeaccession,
  useDeaccession,
  type Deaccession,
  type DeaccessionView,
} from "./queries";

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
  ready_for_review: "waiting for review",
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
  const view = props.view;
  const stored = view?.deaccession;
  const [text, setText] = useState<Text>(textOf(stored));
  const [recordIds, setRecordIds] = useState<string[]>([...(stored?.recordIds ?? [])]);
  const [names, setNames] = useState<Record<string, string>>({ ...(view?.titles ?? {}) });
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
      setStatus({ tone: "green", text: "Saved." });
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
            ? "Someone else saved this deaccession since you opened it. Reload it to see their changes."
            : `Not saved. ${problemText(error)}`,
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
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>
            {view === undefined ? "Propose a deaccession" : `Deaccession ${stored?.number ?? ""}`}
          </h1>
          <p className={styles.lead}>
            {view === undefined
              ? "Records that should leave the collection, and why. Someone else decides."
              : `${STATUS_LABELS[state] ?? state} · version ${String(view.version)}`}
          </p>
        </div>
        <div className={styles.actions}>
          <TextLink href="/deaccessions">Back to deaccessions</TextLink>
        </div>
      </div>
      {(view?.checks ?? []).some((c) => c.onAgreedLoan || c.inOpenExhibition) ? (
        <Note tone="amber">
          A record is on an agreed loan or in a planned or installed exhibition: it can&apos;t be
          approved until that ends.
        </Note>
      ) : null}
      {restricted ? (
        <Note tone="amber">
          A record&apos;s deed of gift has restrictions. Someone who may read the deeds (Donor
          relations) reviews them and approves.
        </Note>
      ) : null}
      {state === "approved" && (view?.checks ?? []).some((c) => c.published) ? (
        <Note tone="amber">
          Withdraw its published records from the public sites before completing.
        </Note>
      ) : null}
      <div className={styles.grid}>
        <TextInput
          label="Deaccession number"
          value={text.number}
          onChange={set("number")}
          isRequired
          isReadOnly={!open}
        />
        <Choice
          label="Reason"
          value={text.reason}
          onChange={set("reason")}
          isDisabled={!proposing}
          options={Object.entries(REASON_LABELS).map(([id, label]) => ({ id, label }))}
        />
        <TextInput
          label="The case for it"
          value={text.reasonNote}
          onChange={set("reasonNote")}
          multiline
          isReadOnly={!proposing}
        />
        <TextInput
          label="Proposed on (YYYY-MM-DD)"
          value={text.proposedOn}
          onChange={set("proposedOn")}
          isReadOnly={view !== undefined}
        />
        <Choice
          label="The donor"
          value={text.donorNotice}
          onChange={set("donorNotice")}
          isDisabled={!open}
          options={Object.entries(NOTICE_LABELS).map(([id, label]) => ({ id, label }))}
        />
        {text.donorNotice === "notified" ? (
          <TextInput
            label="Told on (YYYY-MM-DD)"
            value={text.notifiedOn}
            onChange={set("notifiedOn")}
            isReadOnly={!open}
          />
        ) : null}
        <TextInput
          label="Notes"
          value={text.notes}
          onChange={set("notes")}
          multiline
          isReadOnly={!open}
        />
      </div>
      <section aria-labelledby="deaccession-records">
        <h2 id="deaccession-records">Records</h2>
        {recordIds.length === 0 ? <p>None yet.</p> : null}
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
                  Remove {nameOf(id)}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {proposing ? (
          <CatalogPicker
            label="Find a record in the catalog"
            want="record"
            verb="Add"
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
          <h2 id="deaccession-parts">Parts and scans</h2>
          <p>
            Records filed under these records, or scans of them, that this deaccession doesn&apos;t
            name. They stay in the collection. While one is published or waiting for review, it
            can&apos;t be approved or completed: name it here (before approval), withdraw it or move
            it elsewhere first.
          </p>
          {view.partsOpen === true ? (
            <Note tone="amber">A part or scan is published or waiting for review.</Note>
          ) : null}
          <ul>
            {(view.parts ?? []).map((p) => (
              <li key={p.recordId}>
                {p.title || p.recordId} ({p.via === "scan" ? "a scan" : "a part"} of{" "}
                {nameOf(p.underId)}, {PART_STATE_LABELS[p.workflowState] ?? p.workflowState})
              </li>
            ))}
          </ul>
          {(view.partsNotShown ?? 0) > 0 ? (
            <p>
              {`And ${String(view.partsNotShown)} more that you can't see or that don't fit here.`}
            </p>
          ) : null}
        </section>
      ) : null}
      {view !== undefined && proposing ? (
        <section aria-labelledby="deaccession-decision">
          <h2 id="deaccession-decision">The decision</h2>
          <p>
            Someone other than the one who proposed it approves it. The one who proposed it may
            record the board&apos;s decision, with the meeting&apos;s date and minute.
          </p>
          <div className={styles.grid}>
            <Choice
              label="Approved by"
              value={text.approvalKind}
              onChange={set("approvalKind")}
              options={[
                { id: "person", label: "Me, as the second person" },
                { id: "board", label: "The board (I record its decision)" },
              ]}
            />
            {text.approvalKind === "board" ? (
              <>
                <TextInput
                  label="The board decided on (YYYY-MM-DD)"
                  value={text.decidedOn}
                  onChange={set("decidedOn")}
                />
                <TextInput
                  label="Minute or resolution"
                  value={text.minute}
                  onChange={set("minute")}
                />
              </>
            ) : null}
            <TextInput
              label="Note on the decision"
              value={text.approvalNote}
              onChange={set("approvalNote")}
            />
            {restricted ? (
              <Choice
                label="I have read the deed's restrictions"
                value={text.restrictionsReviewed}
                onChange={set("restrictionsReviewed")}
                options={[
                  { id: "no", label: "Not yet" },
                  { id: "yes", label: "Yes, they allow this" },
                ]}
              />
            ) : null}
            <TextInput
              label="Why it is rejected (when rejecting)"
              value={text.rejectionNote}
              onChange={set("rejectionNote")}
            />
          </div>
        </section>
      ) : null}
      {state === "approved" || state === "completed" ? (
        <section aria-labelledby="deaccession-disposal">
          <h2 id="deaccession-disposal">How it leaves</h2>
          <div className={styles.grid}>
            <Choice
              label="Method"
              value={text.method}
              onChange={set("method")}
              isDisabled={state !== "approved"}
              options={[
                { id: "", label: "Not decided yet" },
                ...Object.entries(METHOD_LABELS).map(([id, label]) => ({ id, label })),
              ]}
            />
            <TextInput
              label="Recipient"
              value={text.recipient}
              onChange={set("recipient")}
              isReadOnly={state !== "approved"}
            />
            <TextInput
              label="Proceeds (sale or exchange)"
              help="Restricted to acquisitions or the care of the collection."
              value={text.proceeds}
              onChange={set("proceeds")}
              isReadOnly={state !== "approved"}
            />
            <TextInput
              label="Currency (USD)"
              value={text.currency}
              onChange={set("currency")}
              isReadOnly={state !== "approved"}
            />
            <TextInput
              label="Fund"
              value={text.proceedsFund}
              onChange={set("proceedsFund")}
              isReadOnly={state !== "approved"}
            />
            <TextInput
              label="Left on (YYYY-MM-DD)"
              value={text.disposedOn}
              onChange={set("disposedOn")}
              isReadOnly={state !== "approved"}
            />
            <TextInput
              label="Note on the disposal"
              value={text.disposalNote}
              onChange={set("disposalNote")}
              isReadOnly={state !== "approved"}
            />
          </div>
        </section>
      ) : null}
      {open ? (
        <div className={styles.actions}>
          {action("save", busy ? "Saving…" : view === undefined ? "Propose" : "Save", "primary")}
          {view !== undefined && proposing ? action("approve", "Approve") : null}
          {view !== undefined && proposing ? action("reject", "Reject") : null}
          {state === "approved" ? action("complete", "Complete: it has left the collection") : null}
          {view !== undefined ? action("cancel", "Cancel the deaccession") : null}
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
  if (props.isNew === true) return <Form view={undefined} />;
  if (!valid || read.isError) {
    return (
      <>
        <h1 className={styles.pageTitle}>Deaccession not found</h1>
        <Note tone="amber">
          There is no such deaccession, or it names a record you can&apos;t open.
          {read.isError ? ` ${problemText(read.error)}` : ""}
        </Note>
        <TextLink href="/deaccessions">Back to deaccessions</TextLink>
      </>
    );
  }
  if (read.isPending) return <p role="status">Loading…</p>;
  return <Form key={read.data.deaccession.id} view={read.data} />;
}
