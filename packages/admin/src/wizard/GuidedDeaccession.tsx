/**
 * "Take something out of the collection" (S-475, the fourth procedure of
 * T-191): deaccessioning (T-146, D-339) as a guided path on the wizard
 * framework (T-179). A deaccession is several people's work on several
 * days, so the wizard starts by asking whether this is a new one or one
 * already under way, and then asks only what that one needs next:
 *
 * 1. **propose**: which records, why, the donor, its number;
 * 2. **decide**: what the checks found (loans, exhibitions, the deed's
 *    restrictions, published parts), then a second person's approval, the
 *    board's decision with its date and minute, or a rejection;
 * 3. **how it leaves**: the method, who receives it, the proceeds, the day
 *    it left, the donor told, and completion.
 *
 * Everything is saved whole through the ordinary route
 * (`/api/deaccessions`, `If-Match` the version read when it was chosen), so
 * the server and the database check every step and who may take it: the one
 * who proposed it never approves it, and nothing leaves before a decision.
 * No record is ever deleted. The order follows Spectrum's deaccessioning
 * and disposal procedure (a reference only; no text is copied).
 *
 * STAFF ONLY.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { t } from "../i18n";
import { ApiError, api, problemText } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { Button, Note, TextLink } from "../components/ui";
import {
  deaccessionBody,
  textOf,
  type Step as SaveStep,
  type Text,
} from "../deaccessions/DeaccessionScreen";
import {
  DEACCESSIONS_KEY,
  METHOD_LABELS,
  NOTICE_LABELS,
  REASON_LABELS,
  STATUS_LABELS,
  deaccessionKey,
  saveDeaccession,
  useDeaccession,
  useDeaccessions,
  type DeaccessionView,
} from "../deaccessions/queries";
import { useMe } from "../frame/useMe";
import { Choice, TextInput } from "../records/controls";
import { isRecordId } from "../records/model";
import styles from "../records/Records.module.css";
import { DayInput, todayText } from "./AddLoan";
import { Wizard, type PossibleDuplicate } from "./Wizard";
import { WizardProblem } from "./problems";
import type { WizardStep } from "./model";

export const GUIDED_DEACCESSION = "deaccession";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,4})?$/;

/** Methods that hand it to someone: the recipient is named before it is completed. */
const TO_SOMEONE: ReadonlySet<string> = new Set([
  "transfer",
  "return_to_donor",
  "return_to_owner",
  "repatriation",
  "exchange",
  "sale",
]);
/** Methods that bring money in. */
const FOR_MONEY: ReadonlySet<string> = new Set(["sale", "exchange"]);

export interface NamedRecord {
  readonly id: string;
  readonly title: string;
}

/** What the wizard asks, all as text; `stage` says which part of the path it is on. */
export interface DeaccessionAnswers {
  /** `new`, `proposed` or `approved`. */
  readonly stage: string;
  readonly deaccessionId: string;
  /** The version read when it was chosen, sent as `If-Match`. */
  readonly version: string;
  readonly label: string;
  /** "yes" when a record's deed of gift has restrictions to read before approving. */
  readonly restricted: string;
  /** "yes" when the donor is still to be told. */
  readonly tellDonor: string;
  readonly records: readonly NamedRecord[];
  readonly reason: string;
  readonly reasonNote: string;
  readonly donorNotice: string;
  readonly notifiedOn: string;
  readonly number: string;
  /** `person`, `board` or `reject`. */
  readonly decision: string;
  readonly decidedOn: string;
  readonly minute: string;
  readonly decisionNote: string;
  readonly restrictionsRead: string;
  readonly method: string;
  readonly recipient: string;
  readonly proceeds: string;
  readonly currency: string;
  readonly fund: string;
  readonly disposedOn: string;
  readonly disposalNote: string;
  /** "yes": it has left, complete it; "no": keep what is known so far. */
  readonly finished: string;
}

export const DEACCESSION_EMPTY: DeaccessionAnswers = Object.freeze({
  stage: "new",
  deaccessionId: "",
  version: "",
  label: "",
  restricted: "",
  tellDonor: "",
  records: [],
  reason: "",
  reasonNote: "",
  donorNotice: "",
  notifiedOn: "",
  number: "",
  decision: "",
  decidedOn: "",
  minute: "",
  decisionNote: "",
  restrictionsRead: "",
  method: "",
  recipient: "",
  proceeds: "",
  currency: "",
  fund: "",
  disposedOn: "",
  disposalNote: "",
  finished: "",
});

const STANDARD = "Spectrum deaccessioning and disposal";

const START: WizardStep = {
  key: "start",
  question: "Is this a new one, or one already under way?",
  why: "Taking something out of the collection is done in three parts, often by different people: propose it, decide it, then record how it left.",
  required: true,
  allowNotSure: false,
};

const PROPOSE_STEPS: readonly WizardStep[] = [
  {
    key: "records",
    question: "What should leave the collection?",
    why: "Pick each record from the catalog. Nothing is deleted: the records stay, marked as deaccessioned, with their whole history.",
    required: true,
    allowNotSure: false,
    standard: STANDARD,
  },
  {
    key: "reason",
    question: "Why should it leave?",
    why: "The reason and the case for it are what the person or board deciding reads.",
    required: true,
    allowNotSure: false,
    standard: STANDARD,
  },
  {
    key: "donor",
    question: "Does the donor have to be told?",
    why: "Some deeds promise it, and it is good manners where they don't. If they are to be told, it can't be completed until they are.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "number",
    question: "What is the deaccession number?",
    why: "Your own number, like 2026-D-3; no two deaccessions share one.",
    required: true,
    allowNotSure: false,
    standard: STANDARD,
  },
];

const DECIDE_STEPS: readonly WizardStep[] = [
  {
    key: "checks",
    question: "What did the checks find?",
    why: "Oculus looks for open loans, exhibitions, restrictions in the deed of gift and published parts, because any of them can stop it.",
    required: false,
    allowNotSure: false,
    standard: STANDARD,
  },
  {
    key: "decision",
    question: "What was decided?",
    why: "Someone other than the person who proposed it approves it, or the board's decision is written down with its date and minute. Nothing leaves before this.",
    required: true,
    allowNotSure: false,
    standard: STANDARD,
  },
];

const RESTRICTIONS_STEP: WizardStep = {
  key: "restrictions",
  question: "Have you read the deed's restrictions?",
  why: "A record's deed of gift has restrictions. They may forbid this, or ask for something first.",
  required: true,
  allowNotSure: false,
};

const METHOD_STEP: WizardStep = {
  key: "method",
  question: "How does it leave?",
  why: "A transfer to another public collection is usually looked at first, so it stays where people can see it.",
  required: true,
  allowNotSure: false,
  standard: STANDARD,
};

const RECIPIENT_STEP: WizardStep = {
  key: "recipient",
  question: "Who receives it?",
  why: "Their name is part of its history, so anyone asking later can be told where it went.",
  required: true,
  allowNotSure: false,
  standard: STANDARD,
};

const PROCEEDS_STEP: WizardStep = {
  key: "proceeds",
  question: "What did it bring in?",
  why: "Money from a collection goes to buying for the collection or its direct care, so the amount and the fund are recorded.",
  required: false,
  allowNotSure: true,
};

const TELL_STEP: WizardStep = {
  key: "told",
  question: "When was the donor told?",
  why: "The donor is to be told, and it can't be completed until they are.",
  required: false,
  allowNotSure: true,
};

const LEFT_STEP: WizardStep = {
  key: "left",
  question: "Has it left?",
  why: "Say yes with the day it left to complete the deaccession. Say no to keep what you have so far and come back.",
  required: true,
  allowNotSure: false,
  standard: STANDARD,
};

/** The steps for where this deaccession stands, and for the answers so far. */
export function deaccessionSteps(a: DeaccessionAnswers): readonly WizardStep[] {
  if (a.stage === "proposed") {
    return [
      START,
      ...DECIDE_STEPS,
      ...(a.restricted === "yes" && a.decision !== "reject" ? [RESTRICTIONS_STEP] : []),
    ];
  }
  if (a.stage === "approved") {
    return [
      START,
      METHOD_STEP,
      ...(TO_SOMEONE.has(a.method) ? [RECIPIENT_STEP] : []),
      ...(FOR_MONEY.has(a.method) ? [PROCEEDS_STEP] : []),
      ...(a.tellDonor === "yes" ? [TELL_STEP] : []),
      LEFT_STEP,
    ];
  }
  return [START, ...PROPOSE_STEPS];
}

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodeDeaccession(raw: unknown): DeaccessionAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...DEACCESSION_EMPTY };
  for (const k of Object.keys(DEACCESSION_EMPTY)) {
    if (k === "records" || a[k] === undefined) continue;
    if (typeof a[k] !== "string") return undefined;
    out[k] = a[k].slice(0, 5000);
  }
  if (!["new", "proposed", "approved"].includes(String(out.stage))) return undefined;
  if (a.records !== undefined) {
    if (!Array.isArray(a.records)) return undefined;
    const records: NamedRecord[] = [];
    for (const x of a.records as unknown[]) {
      if (typeof x !== "object" || x === null) return undefined;
      const { id, title } = x as Record<string, unknown>;
      if (typeof id !== "string" || typeof title !== "string") return undefined;
      records.push({ id, title: title.slice(0, 500) });
    }
    out.records = records.slice(0, 200);
  }
  return out as unknown as DeaccessionAnswers;
}

/** The answers for one already under way: where it stands, and what is known of how it leaves. */
export function carryOn(view: DeaccessionView): DeaccessionAnswers {
  const d = view.deaccession;
  return {
    ...DEACCESSION_EMPTY,
    stage: d.status === "approved" ? "approved" : "proposed",
    deaccessionId: d.id,
    version: String(view.version),
    label: `${d.number} (${STATUS_LABELS[d.status] ?? d.status})`,
    restricted: (view.checks ?? []).some((c) => c.deedRestricted) ? "yes" : "",
    tellDonor: d.donorNotice === "to_notify" ? "yes" : "",
    number: d.number,
    method: d.disposal?.method ?? "",
    recipient: d.disposal?.recipient ?? "",
    proceeds: d.disposal?.proceeds ?? "",
    currency: d.disposal?.currency ?? "",
    fund: d.disposal?.proceedsFund ?? "",
    disposedOn: d.disposal?.disposedOn ?? "",
    disposalNote: d.disposal?.note ?? "",
  };
}

/** Which save the answers ask for: the same steps as the deaccession's own page. */
export function saveStep(a: DeaccessionAnswers): SaveStep {
  if (a.stage === "proposed") return a.decision === "reject" ? "reject" : "approve";
  return a.stage === "approved" && a.finished === "yes" ? "complete" : "save";
}

/** The whole deaccession to send: what is stored, with the answers on top. */
export function guidedBody(
  a: DeaccessionAnswers,
  notSure: readonly string[],
  stored: DeaccessionView | undefined,
  me: string,
) {
  const d = stored?.deaccession;
  const text: Text = { ...textOf(d) };
  if (d === undefined) {
    Object.assign(text, {
      number: a.number,
      reason: a.reason,
      reasonNote: a.reasonNote,
      proposedOn: todayText(),
      donorNotice: a.donorNotice,
      notifiedOn: a.notifiedOn,
    });
    return deaccessionBody(
      text,
      a.records.map((r) => r.id),
      undefined,
      "save",
      me,
    );
  }
  const step = saveStep(a);
  if (a.stage === "proposed") {
    Object.assign(text, {
      approvalKind: a.decision === "board" ? "board" : "person",
      decidedOn: a.decidedOn,
      minute: a.minute,
      approvalNote: a.decisionNote,
      rejectionNote: a.decisionNote,
      restrictionsReviewed: a.restrictionsRead === "yes" ? "yes" : "no",
    });
  } else {
    const money = FOR_MONEY.has(a.method) && !notSure.includes("proceeds");
    const proceeds = money ? a.proceeds : "";
    Object.assign(text, {
      method: a.method,
      recipient: TO_SOMEONE.has(a.method) ? a.recipient : "",
      proceeds,
      // The currency and the fund go with an amount only.
      currency: proceeds.trim() === "" ? "" : a.currency.trim().toUpperCase(),
      proceedsFund: proceeds.trim() === "" ? "" : a.fund,
      disposedOn: a.finished === "yes" ? a.disposedOn : "",
      disposalNote: a.disposalNote,
    });
    if (a.tellDonor === "yes" && !notSure.includes("told") && DAY.test(a.notifiedOn)) {
      text.donorNotice = "notified";
      text.notifiedOn = a.notifiedOn;
    }
  }
  return deaccessionBody(text, d.recordIds, d, step, me);
}

const DECISIONS: readonly { readonly id: string; readonly label: string }[] = [
  { id: "person", label: "I approve it, as the second person" },
  { id: "board", label: "The board approved it (I record its decision)" },
  { id: "reject", label: "It was turned down: it stays in the collection" },
];

/** What a step's answer reads as in the review; "" when unanswered, or answered only in part. */
export function deaccessionAnswerText(step: WizardStep, a: DeaccessionAnswers): string {
  switch (step.key) {
    case "start":
      return a.stage === "new"
        ? t("admin.wizard.deaccession.a_new_one")
        : a.label || a.deaccessionId;
    case "records":
      return a.records.map((r) => r.title || r.id).join("; ");
    case "reason": {
      const reason = REASON_LABELS[a.reason] ?? "";
      const why = a.reasonNote.trim();
      if (reason === "" || (a.reason === "other" && why === "")) return "";
      return why === "" ? reason : `${reason}: ${why}`;
    }
    case "donor":
      if (a.donorNotice === "notified") {
        return DAY.test(a.notifiedOn) ? `${NOTICE_LABELS.notified ?? ""}: ${a.notifiedOn}` : "";
      }
      return NOTICE_LABELS[a.donorNotice] ?? "";
    case "number":
      return a.number.trim();
    case "checks":
      return t("admin.wizard.deaccession.checks_seen");
    case "decision": {
      const label = DECISIONS.find((x) => x.id === a.decision)?.label ?? "";
      const note = a.decisionNote.trim() === "" ? "" : `: ${a.decisionNote.trim()}`;
      if (a.decision === "board") {
        if (!DAY.test(a.decidedOn) || a.minute.trim() === "") return "";
        return `${label}, ${a.decidedOn}, ${a.minute.trim()}${note}`;
      }
      return label === "" ? "" : `${label}${note}`;
    }
    case "restrictions":
      return a.restrictionsRead === "yes" ? t("admin.wizard.deaccession.restrictions_yes") : "";
    case "method":
      return METHOD_LABELS[a.method] ?? "";
    case "recipient":
      return a.recipient.trim();
    case "proceeds":
      return a.proceeds.trim() === ""
        ? ""
        : `${a.proceeds.trim()} ${a.currency.trim().toUpperCase()}${
            a.fund.trim() === "" ? "" : `, ${a.fund.trim()}`
          }`;
    case "told":
      return DAY.test(a.notifiedOn) ? a.notifiedOn : "";
    case "left":
      if (a.finished === "no") return t("admin.wizard.deaccession.not_yet");
      return a.finished === "yes" && DAY.test(a.disposedOn)
        ? t("admin.wizard.deaccession.left_on_day", { day: a.disposedOn })
        : "";
    default:
      return "";
  }
}

/** What the server's checks say about the records, in words, with what to do about each. */
function Checks(props: { readonly view: DeaccessionView }) {
  const { view } = props;
  const nameOf = (id: string) => view.titles?.[id] ?? id;
  const named = (test: (c: NonNullable<DeaccessionView["checks"]>[number]) => boolean) =>
    (view.checks ?? []).filter(test).map((c) => nameOf(c.recordId));
  const lines = [
    { key: "loan" as const, names: named((c) => c.onAgreedLoan) },
    { key: "exhibition" as const, names: named((c) => c.inOpenExhibition) },
    { key: "restrictions" as const, names: named((c) => c.deedRestricted) },
    { key: "published" as const, names: named((c) => c.published) },
    { key: "parts" as const, names: (view.parts ?? []).filter((p) => p.open).map((p) => p.title) },
  ].filter((x) => x.names.length > 0);
  const hidden = view.partsOpen === true && !lines.some((x) => x.key === "parts");
  if (view.checks === undefined) {
    return <Note tone="blue">{t("admin.wizard.deaccession.checks_hidden")}</Note>;
  }
  if (lines.length === 0 && !hidden) {
    return <Note tone="green">{t("admin.wizard.deaccession.checks_clear")}</Note>;
  }
  return (
    <>
      {lines.map((x) => (
        <Note key={x.key} tone="amber">
          {t(`admin.wizard.deaccession.check_${x.key}`, { names: x.names.join("; ") })}
        </Note>
      ))}
      {hidden ? <Note tone="amber">{t("admin.wizard.deaccession.check_parts_hidden")}</Note> : null}
    </>
  );
}

function ChecksOf(props: { readonly id: string }) {
  const read = useDeaccession(props.id, props.id !== "");
  if (read.isPending) return <p role="status">{t("common.loading")}</p>;
  if (read.isError) return <Note tone="amber">{problemText(read.error)}</Note>;
  const d = read.data.deaccession;
  return (
    <>
      <p>
        {REASON_LABELS[d.reason] ?? d.reason}
        {d.reasonNote === undefined ? null : `: ${d.reasonNote}`}
      </p>
      <ul aria-label={t("admin.wizard.deaccession.records")}>
        {d.recordIds.map((id) => (
          <li key={id}>{read.data.titles?.[id] ?? id}</li>
        ))}
      </ul>
      <Checks view={read.data} />
    </>
  );
}

function PickStart(props: {
  readonly answers: DeaccessionAnswers;
  readonly set: (a: DeaccessionAnswers) => void;
}) {
  const { answers: a, set } = props;
  const list = useDeaccessions();
  const open = (list.data?.deaccessions ?? []).filter(
    (v) => v.deaccession.status === "proposed" || v.deaccession.status === "approved",
  );
  // The list leaves the checks out, so the one chosen is read whole.
  const read = useDeaccession(a.deaccessionId, a.deaccessionId !== "");
  const stale =
    read.data !== undefined && a.version !== "" && String(read.data.version) !== a.version;
  return (
    <>
      <p>
        {t("admin.wizard.deaccession.chosen")}{" "}
        <strong>
          {a.stage === "new" ? t("admin.wizard.deaccession.a_new_one") : a.label || a.deaccessionId}
        </strong>
      </p>
      {stale ? (
        <Note tone="amber">
          {t("admin.wizard.deaccession.changed_since")}{" "}
          <Button
            variant="link"
            onPress={() => {
              set(carryOn(read.data));
            }}
          >
            {t("admin.wizard.deaccession.use_latest")}
          </Button>
        </Note>
      ) : null}
      {a.stage === "new" ? null : (
        <Button
          variant="secondary"
          onPress={() => {
            set(DEACCESSION_EMPTY);
          }}
        >
          {t("admin.wizard.deaccession.start_new")}
        </Button>
      )}
      {list.isPending ? <p role="status">{t("common.loading")}</p> : null}
      {list.isError ? <Note tone="amber">{problemText(list.error)}</Note> : null}
      {open.length === 0 ? (
        list.isSuccess ? (
          <p className={styles.meta}>{t("admin.wizard.deaccession.none_open")}</p>
        ) : null
      ) : (
        <ul aria-label={t("admin.wizard.deaccession.under_way")}>
          {open.map((v) => (
            <li key={v.deaccession.id}>
              <Pick view={v} chosen={v.deaccession.id === a.deaccessionId} set={set} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** One under way: read whole when chosen, because the list leaves out its checks. */
function Pick(props: {
  readonly view: DeaccessionView;
  readonly chosen: boolean;
  readonly set: (a: DeaccessionAnswers) => void;
}) {
  const d = props.view.deaccession;
  const queries = useQueryClient();
  return (
    <>
      {d.number}: {STATUS_LABELS[d.status] ?? d.status}, {REASON_LABELS[d.reason] ?? d.reason}{" "}
      {props.chosen ? null : (
        <Button
          variant="secondary"
          aria-label={t("admin.wizard.deaccession.carry_on_named", { number: d.number })}
          onPress={() => {
            api<DeaccessionView>(`/api/deaccessions/${encodeURIComponent(d.id)}`).then(
              (view) => {
                queries.setQueryData(deaccessionKey(d.id), view);
                props.set(carryOn(view));
              },
              // It can still be carried on: the server's checks decide.
              () => {
                props.set(carryOn(props.view));
              },
            );
          }}
        >
          {t("admin.wizard.deaccession.carry_on")}
        </Button>
      )}
    </>
  );
}

function Decision(props: {
  readonly answers: DeaccessionAnswers;
  readonly set: (a: DeaccessionAnswers) => void;
  readonly me: string;
}) {
  const { answers: a, set } = props;
  const read = useDeaccession(a.deaccessionId, a.deaccessionId !== "");
  const mine = props.me !== "" && read.data?.deaccession.proposedBy === props.me;
  return (
    <>
      {mine ? <Note tone="blue">{t("admin.wizard.deaccession.you_proposed_it")}</Note> : null}
      <Choice
        label={t("admin.wizard.deaccession.decision")}
        value={a.decision}
        options={mine ? DECISIONS.filter((x) => x.id !== "person") : DECISIONS}
        onChange={(v) => {
          set({ ...a, decision: v });
        }}
      />
      {a.decision === "board" ? (
        <>
          <DayInput
            label={t("admin.wizard.deaccession.board_day")}
            value={a.decidedOn}
            onChange={(v) => {
              set({ ...a, decidedOn: v });
            }}
          />
          <TextInput
            label={t("admin.wizard.deaccession.board_minute")}
            help={t("admin.wizard.deaccession.board_minute_help")}
            value={a.minute}
            maxLength={200}
            onChange={(v) => {
              set({ ...a, minute: v });
            }}
          />
        </>
      ) : null}
      <TextInput
        label={
          a.decision === "reject"
            ? t("admin.wizard.deaccession.why_rejected")
            : t("admin.wizard.deaccession.decision_note")
        }
        value={a.decisionNote}
        multiline
        onChange={(v) => {
          set({ ...a, decisionNote: v });
        }}
      />
    </>
  );
}

/** Where a saved deaccession stands, and what comes next, on the done screen. */
function WhatNext(props: { readonly view: DeaccessionView; readonly siteId: string }) {
  const { deaccession: d } = props.view;
  if (d.status === "completed" || d.status === "rejected") return null;
  return (
    <section aria-label={t("admin.wizard.deaccession.what_next")}>
      <h2>{t("admin.wizard.deaccession.what_next")}</h2>
      <p>
        {d.status === "proposed"
          ? t("admin.wizard.deaccession.next_decide")
          : t("admin.wizard.deaccession.next_leave")}
      </p>
      <Checks view={props.view} />
      <p>
        {/* A new visit to the wizard, on this deaccession. */}
        <TextLink href={`/sites/${props.siteId}/wizards/deaccession?deaccession=${d.id}`}>
          {t("admin.wizard.deaccession.carry_on_now")}
        </TextLink>
      </p>
    </section>
  );
}

export function GuidedDeaccession(props: {
  readonly siteId: string;
  readonly draftId?: string | null;
  /** One to carry on with (`?deaccession=`), chosen at the start. */
  readonly deaccessionId?: string | null;
}) {
  const { siteId } = props;
  const navigate = useNavigate();
  const queries = useQueryClient();
  const me = useMe();
  const given = props.deaccessionId ?? "";
  const wanted = isRecordId(given) ? given : "";
  const read = useDeaccession(wanted, wanted !== "");
  if (me.isPending || (wanted !== "" && read.isPending)) {
    return <p role="status">{t("common.loading")}</p>;
  }
  if (me.data?.organizationId === undefined) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("admin.wizard.deaccession.title")}</h1>
        <Note tone="blue">{t("admin.wizard.deaccession.no_rights")}</Note>
      </>
    );
  }
  const userId = me.data.userId;
  const status = read.data?.deaccession.status;
  const initial =
    read.data !== undefined && (status === "proposed" || status === "approved")
      ? carryOn(read.data)
      : DEACCESSION_EMPTY;
  return (
    <Wizard<DeaccessionAnswers>
      siteId={siteId}
      wizard={GUIDED_DEACCESSION}
      title={t("admin.wizard.deaccession.title")}
      lead={t("admin.wizard.deaccession.lead")}
      steps={deaccessionSteps(initial)}
      stepsFor={deaccessionSteps}
      initial={initial}
      draftId={props.draftId ?? undefined}
      decode={decodeDeaccession}
      encode={(a) => ({ ...a, records: a.records.map((r) => ({ ...r })) })}
      label={(a) =>
        a.stage !== "new"
          ? a.label
          : ((a.number.trim() || a.records[0]?.title) ?? t("admin.wizard.deaccession.a_new_one"))
      }
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "start":
            return <PickStart answers={a} set={set} />;
          case "records":
            return (
              <>
                <ul aria-label={t("admin.wizard.deaccession.records")}>
                  {a.records.map((r) => (
                    <li key={r.id}>
                      {r.title}{" "}
                      <Button
                        variant="link"
                        aria-label={t("admin.wizard.deaccession.take_off_named", { name: r.title })}
                        onPress={() => {
                          set({ ...a, records: a.records.filter((x) => x.id !== r.id) });
                        }}
                      >
                        {t("admin.wizard.deaccession.take_off")}
                      </Button>
                    </li>
                  ))}
                </ul>
                <CatalogPicker
                  label={t("admin.wizard.deaccession.find_record")}
                  want="record"
                  verb="Add"
                  onChoose={(hit) => {
                    if (a.records.some((r) => r.id === hit.recordId)) return;
                    set({ ...a, records: [...a.records, { id: hit.recordId, title: hit.title }] });
                  }}
                />
              </>
            );
          case "reason":
            return (
              <>
                <Choice
                  label={t("admin.wizard.deaccession.reason")}
                  value={a.reason}
                  options={Object.entries(REASON_LABELS).map(([id, label]) => ({ id, label }))}
                  onChange={(v) => {
                    set({ ...a, reason: v });
                  }}
                />
                <TextInput
                  label={t("admin.wizard.deaccession.case_for_it")}
                  help={
                    a.reason === "other" ? t("admin.wizard.deaccession.case_needed") : undefined
                  }
                  value={a.reasonNote}
                  multiline
                  onChange={(v) => {
                    set({ ...a, reasonNote: v });
                  }}
                />
              </>
            );
          case "donor":
            return (
              <>
                <Choice
                  label={t("admin.wizard.deaccession.donor")}
                  value={a.donorNotice}
                  options={Object.entries(NOTICE_LABELS).map(([id, label]) => ({ id, label }))}
                  onChange={(v) => {
                    set({ ...a, donorNotice: v });
                  }}
                />
                {a.donorNotice === "notified" ? (
                  <DayInput
                    label={t("admin.wizard.deaccession.told_on")}
                    value={a.notifiedOn}
                    onChange={(v) => {
                      set({ ...a, notifiedOn: v });
                    }}
                  />
                ) : null}
              </>
            );
          case "number":
            return (
              <TextInput
                label={t("admin.wizard.deaccession.number")}
                value={a.number}
                maxLength={200}
                isRequired
                onChange={(v) => {
                  set({ ...a, number: v });
                }}
              />
            );
          case "checks":
            return <ChecksOf id={a.deaccessionId} />;
          case "decision":
            return <Decision answers={a} set={set} me={userId} />;
          case "restrictions":
            return (
              <Choice
                label={t("admin.wizard.deaccession.restrictions")}
                value={a.restrictionsRead}
                options={[
                  { id: "no", label: "Not yet" },
                  { id: "yes", label: "Yes, they allow this" },
                ]}
                onChange={(v) => {
                  set({ ...a, restrictionsRead: v });
                }}
              />
            );
          case "method":
            return (
              <Choice
                label={t("admin.wizard.deaccession.method")}
                value={a.method}
                options={Object.entries(METHOD_LABELS).map(([id, label]) => ({ id, label }))}
                onChange={(v) => {
                  set({ ...a, method: v });
                }}
              />
            );
          case "recipient":
            return (
              <TextInput
                label={t("admin.wizard.deaccession.recipient")}
                value={a.recipient}
                maxLength={200}
                onChange={(v) => {
                  set({ ...a, recipient: v });
                }}
              />
            );
          case "proceeds":
            return (
              <>
                <TextInput
                  label={t("admin.wizard.deaccession.amount")}
                  help={t("admin.wizard.deaccession.amount_help")}
                  value={a.proceeds}
                  maxLength={20}
                  onChange={(v) => {
                    set({ ...a, proceeds: v, currency: a.currency === "" ? "USD" : a.currency });
                  }}
                />
                <TextInput
                  label={t("admin.wizard.deaccession.currency")}
                  value={a.currency}
                  maxLength={3}
                  onChange={(v) => {
                    set({ ...a, currency: v });
                  }}
                />
                <TextInput
                  label={t("admin.wizard.deaccession.fund")}
                  value={a.fund}
                  maxLength={200}
                  onChange={(v) => {
                    set({ ...a, fund: v });
                  }}
                />
              </>
            );
          case "told":
            return (
              <DayInput
                label={t("admin.wizard.deaccession.told_on")}
                value={a.notifiedOn}
                onChange={(v) => {
                  set({ ...a, notifiedOn: v });
                }}
              />
            );
          default:
            return (
              <>
                <Choice
                  label={t("admin.wizard.deaccession.left")}
                  value={a.finished}
                  options={[
                    { id: "yes", label: "Yes, it has left the collection" },
                    { id: "no", label: "Not yet: keep what I have so far" },
                  ]}
                  onChange={(v) => {
                    set({ ...a, finished: v });
                  }}
                />
                {a.finished === "yes" ? (
                  <DayInput
                    label={t("admin.wizard.deaccession.left_on")}
                    value={a.disposedOn}
                    onChange={(v) => {
                      set({ ...a, disposedOn: v });
                    }}
                  />
                ) : null}
                <TextInput
                  label={t("admin.wizard.deaccession.disposal_note")}
                  value={a.disposalNote}
                  multiline
                  onChange={(v) => {
                    set({ ...a, disposalNote: v });
                  }}
                />
                <ChecksOf id={a.deaccessionId} />
              </>
            );
        }
      }}
      answerText={(step, a) => {
        // An amount that can't be read counts as unanswered, so the review says so.
        if (step.key === "proceeds" && !AMOUNT.test(a.proceeds.trim())) return "";
        return deaccessionAnswerText(step, a);
      }}
      checkDuplicates={async (a) => {
        const number = a.number.trim().toLowerCase();
        if (a.stage !== "new" || number === "") return [];
        const reply = await api<{ deaccessions: readonly DeaccessionView[] }>("/api/deaccessions");
        return reply.deaccessions
          .filter((v) => v.deaccession.number.trim().toLowerCase() === number)
          .map((v): PossibleDuplicate => ({
            id: v.deaccession.id,
            title: `Deaccession ${v.deaccession.number}`,
            href: `/deaccessions/${v.deaccession.id}`,
          }));
      }}
      fullForm={(a) => {
        void navigate(a.stage === "new" ? "/deaccessions/new" : `/deaccessions/${a.deaccessionId}`);
      }}
      save={async (a, notSure) => {
        let stored: DeaccessionView | undefined;
        if (a.stage !== "new") {
          stored = await api<DeaccessionView>(
            `/api/deaccessions/${encodeURIComponent(a.deaccessionId)}`,
          );
          // What is decided is what was read: never a version changed since.
          if (String(stored.version) !== a.version) {
            queries.setQueryData(deaccessionKey(a.deaccessionId), stored);
            throw new WizardProblem(t("admin.wizard.deaccession.changed_stop"));
          }
        }
        if (saveStep(a) === "complete" && a.tellDonor === "yes") {
          if (notSure.includes("told") || !DAY.test(a.notifiedOn)) {
            throw new WizardProblem(t("admin.wizard.deaccession.tell_first"));
          }
        }
        let saved: DeaccessionView;
        try {
          saved = await saveDeaccession(
            guidedBody(a, notSure, stored, userId),
            stored?.deaccession.id,
            stored?.version ?? 0,
          );
        } catch (error) {
          if (error instanceof ApiError && error.status === 412) {
            throw new WizardProblem(t("admin.wizard.deaccession.changed_stop"), { cause: error });
          }
          throw error;
        }
        await queries.invalidateQueries({ queryKey: DEACCESSIONS_KEY });
        queries.setQueryData(deaccessionKey(saved.deaccession.id), saved);
        const now = saved.deaccession.status;
        return {
          title: `deaccession ${saved.deaccession.number}`,
          href: `/deaccessions/${saved.deaccession.id}`,
          madeWhat:
            now === "proposed"
              ? "a proposal. Nothing leaves until it is approved"
              : (STATUS_LABELS[now] ?? now).toLowerCase(),
          after: <WhatNext view={saved} siteId={siteId} />,
        };
      }}
      madeWhat="a proposal"
      saveLabel={t("admin.wizard.deaccession.save")}
    />
  );
}
