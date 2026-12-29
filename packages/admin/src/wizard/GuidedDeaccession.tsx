/**
 * "Deaccession an item" (S-475, the fourth of T-191's Spectrum procedures):
 * a guided path on T-146's deaccession routes. Which records, why and the
 * case for it, the donor, the approval, the method of disposal and the
 * completion, one plain question at a time.
 *
 * Everything goes through the ordinary routes, so the service decides as it
 * does on the deaccession's own page: `POST /api/deaccessions` saves the
 * proposal, and its reply carries the checks approval and completion look
 * at (an agreed loan, an open exhibition, a deed's restrictions, a published
 * record, an open part). When the governing body has already decided, the
 * proposer may record that decision with its day and minute (S-311, D-464),
 * so the wizard then takes the approval step (`PUT` with `If-Match`), and,
 * when the disposal is done and the donor told, the completion step. A
 * second person's approval is never taken here: it is given on the
 * deaccession's page by someone else (D-339). A step the server refuses
 * leaves the deaccession where it got to, with the server's words on the
 * done screen; nothing is saved twice. Proceeds of a sale stay on the
 * deaccession's page, where the money rules (D-338) apply.
 *
 * The order follows Spectrum 5.1's deaccessioning and disposal procedure (a
 * reference only; no text is copied).
 */
import { useNavigate } from "react-router";
import { api, serverWords } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { Button, Note } from "../components/ui";
import { METHOD_LABELS, REASON_LABELS } from "../deaccessions/labels";
import { type Deaccession, type DeaccessionView } from "../deaccessions/queries";
import { useMe } from "../frame/useMe";
import { t } from "../i18n";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { DayInput, todayText } from "./AddLoan";
import { Wizard, type PossibleDuplicate } from "./Wizard";
import type { WizardStep } from "./model";
import { useStartItem } from "./startItem";

export const DEACCESSION = "deaccession";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Disposal methods that hand it to someone: completion names the recipient. */
const WITH_RECIPIENT = new Set([
  "transfer",
  "return_to_donor",
  "return_to_owner",
  "repatriation",
  "exchange",
  "sale",
]);

export interface DeaccessionAnswers {
  readonly records: readonly { readonly recordId: string; readonly title: string }[];
  readonly reason: string;
  readonly reasonNote: string;
  /** not_needed, to_notify or notified. */
  readonly donorNotice: string;
  readonly notifiedOn: string;
  /** "later" (someone approves it on its page) or "board" (the board has decided). */
  readonly approval: string;
  readonly decidedOn: string;
  readonly minute: string;
  /** "yes" when the deed's restrictions were read. */
  readonly reviewed: string;
  readonly method: string;
  readonly recipient: string;
  readonly disposedOn: string;
  readonly disposalNote: string;
  /** "yes" to complete it now (with the board's decision and the disposal done). */
  readonly complete: string;
  readonly number: string;
}

const EMPTY: DeaccessionAnswers = Object.freeze({
  records: [],
  reason: "",
  reasonNote: "",
  donorNotice: "not_needed",
  notifiedOn: "",
  approval: "later",
  decidedOn: "",
  minute: "",
  reviewed: "",
  method: "",
  recipient: "",
  disposedOn: "",
  disposalNote: "",
  complete: "",
  number: "",
});

const options = (labels: Readonly<Record<string, string>>) =>
  Object.entries(labels).map(([id, label]) => ({ id, label }));

export const NOTICE_CHOICES = [
  {
    id: "not_needed",
    get label() {
      return t("admin.wizard.guided_deaccession.no_there_is_no_donor_to");
    },
  },
  {
    id: "to_notify",
    get label() {
      return t("admin.wizard.guided_deaccession.yes_but_they_haven_t_been");
    },
  },
  {
    id: "notified",
    get label() {
      return t("admin.wizard.guided_deaccession.yes_and_they_have_been_told");
    },
  },
];

export const APPROVAL_CHOICES = [
  {
    id: "later",
    get label() {
      return t("admin.wizard.guided_deaccession.not_yet_someone_else_approves_it");
    },
  },
  {
    id: "board",
    get label() {
      return t("admin.wizard.guided_deaccession.the_board_or_governing_body_has");
    },
  },
];

export const DEACCESSION_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "records",
    get question() {
      return t("admin.wizard.guided_deaccession.what_is_leaving_the_collection");
    },
    get why() {
      return t("admin.wizard.guided_deaccession.find_each_catalogued_item_nothing_is");
    },
    required: true,
    allowNotSure: false,
    get standard() {
      return t("admin.wizard.guided_deaccession.spectrum_5_1_deaccessioning_and_disposal");
    },
  },
  {
    key: "reason",
    get question() {
      return t("admin.wizard.guided_deaccession.why_is_it_leaving");
    },
    get why() {
      return t("admin.wizard.guided_deaccession.the_reason_and_a_few_sentences");
    },
    required: true,
    allowNotSure: false,
    get standard() {
      return t("admin.wizard.guided_deaccession.spectrum_5_1_deaccessioning_and_disposal");
    },
  },
  {
    key: "donor",
    get question() {
      return t("admin.wizard.guided_deaccession.should_the_donor_be_told");
    },
    get why() {
      return t("admin.wizard.guided_deaccession.many_deeds_and_donors_expect_to");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "approval",
    get question() {
      return t("admin.wizard.guided_deaccession.has_it_been_approved");
    },
    get why() {
      return t("admin.wizard.guided_deaccession.someone_other_than_you_approves_it");
    },
    required: false,
    allowNotSure: true,
    get standard() {
      return t("admin.wizard.guided_deaccession.spectrum_5_1_deaccessioning_and_disposal");
    },
  },
  {
    key: "disposal",
    get question() {
      return t("admin.wizard.guided_deaccession.how_will_it_leave");
    },
    get why() {
      return t("admin.wizard.guided_deaccession.transfer_return_sale_or_destruction_who");
    },
    required: false,
    allowNotSure: true,
    get standard() {
      return t("admin.wizard.guided_deaccession.spectrum_5_1_deaccessioning_and_disposal");
    },
  },
  {
    key: "complete",
    get question() {
      return t("admin.wizard.guided_deaccession.is_it_finished");
    },
    get why() {
      return t("admin.wizard.guided_deaccession.completing_it_says_the_items_have");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "number",
    get question() {
      return t("admin.wizard.guided_deaccession.what_is_the_deaccession_number");
    },
    get why() {
      return t("admin.wizard.guided_deaccession.your_own_reference_like_2026_d");
    },
    required: true,
    allowNotSure: false,
  },
]);

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodeDeaccession(raw: unknown): DeaccessionAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...EMPTY };
  for (const k of Object.keys(EMPTY)) {
    if (k === "records" || a[k] === undefined) continue;
    if (typeof a[k] !== "string") return undefined;
    out[k] = a[k].slice(0, 5000);
  }
  if (a.records !== undefined) {
    if (!Array.isArray(a.records)) return undefined;
    const records: { recordId: string; title: string }[] = [];
    for (const x of a.records as unknown[]) {
      if (typeof x !== "object" || x === null) return undefined;
      const o = x as Record<string, unknown>;
      if (typeof o.recordId !== "string" || typeof o.title !== "string") return undefined;
      records.push({ recordId: o.recordId.slice(0, 100), title: o.title.slice(0, 500) });
    }
    out.records = records.slice(0, 200);
  }
  return out as unknown as DeaccessionAnswers;
}

type Body = Omit<Deaccession, "id" | "organizationId" | "proposedBy">;

/**
 * How it is to leave, for the proposal's notes when nothing is approved yet
 * (S-1804): a disposal is recorded only on an approved one, and what was
 * answered here is gone once the wizard is saved. "" when nothing was answered.
 */
export function plannedDisposal(a: DeaccessionAnswers, notSure: readonly string[]): string {
  if (boardDecided(a, notSure) || disposalOf(a, notSure) === undefined) return "";
  const how = [
    METHOD_LABELS[a.method] ?? a.method,
    a.recipient.trim() === "" || !WITH_RECIPIENT.has(a.method)
      ? ""
      : t("admin.wizard.guided_deaccession.to_recipient", { recipient: a.recipient.trim() }),
    DAY.test(a.disposedOn)
      ? t("admin.wizard.guided_deaccession.on_disposed_on", { disposedOn: a.disposedOn })
      : "",
  ]
    .filter((x) => x !== "")
    .join(" ");
  return [t("admin.wizard.guided_deaccession.planned_disposal", { how }), a.disposalNote.trim()]
    .filter((x) => x !== "")
    .join("\n")
    .slice(0, 2000);
}

/** The proposal the answers make, as `POST /api/deaccessions` takes it. */
export function proposalBody(
  a: DeaccessionAnswers,
  today: string,
  notSure: readonly string[] = [],
): Body {
  const planned = plannedDisposal(a, notSure);
  return {
    number: a.number.trim(),
    status: "proposed",
    recordIds: a.records.map((r) => r.recordId),
    reason: a.reason,
    ...(a.reasonNote.trim() === "" ? {} : { reasonNote: a.reasonNote.trim() }),
    proposedOn: today,
    donorNotice: a.donorNotice,
    ...(a.donorNotice === "notified" && DAY.test(a.notifiedOn) ? { notifiedOn: a.notifiedOn } : {}),
    ...(planned === "" ? {} : { notes: planned }),
  };
}

/** Whether the answers record the board's decision, with its day and minute. */
export function boardDecided(a: DeaccessionAnswers, notSure: readonly string[]): boolean {
  return (
    !notSure.includes("approval") &&
    a.approval === "board" &&
    DAY.test(a.decidedOn) &&
    a.minute.trim() !== ""
  );
}

/** The proposal one step on: approved by the board's decision, recorded by `me`. */
export function approvedBody(proposal: Body, a: DeaccessionAnswers, me: string): Body {
  return {
    ...proposal,
    status: "approved",
    approval: { kind: "board", by: me, decidedOn: a.decidedOn, minute: a.minute.trim() },
    ...(a.reviewed === "yes" ? { restrictionsReviewed: true } : {}),
  };
}

/** The disposal answered, or undefined when there is none to record. */
export function disposalOf(
  a: DeaccessionAnswers,
  notSure: readonly string[],
): Body["disposal"] | undefined {
  if (notSure.includes("disposal") || a.method === "") return undefined;
  return {
    method: a.method,
    // One typed before the method was changed to destruction or loss isn't sent (S-1804).
    ...(a.recipient.trim() === "" || !WITH_RECIPIENT.has(a.method)
      ? {}
      : { recipient: a.recipient.trim().slice(0, 200) }),
    ...(DAY.test(a.disposedOn) ? { disposedOn: a.disposedOn } : {}),
    ...(a.disposalNote.trim() === "" ? {} : { note: a.disposalNote.trim().slice(0, 2000) }),
  };
}

/**
 * Whether the answers are enough to complete it now: the board decided, the
 * disposal is recorded with its day (and recipient where one is needed), the
 * donor is told or needn't be, and the person said it is finished.
 */
export function canComplete(a: DeaccessionAnswers, notSure: readonly string[]): boolean {
  const disposal = disposalOf(a, notSure);
  return (
    boardDecided(a, notSure) &&
    !notSure.includes("complete") &&
    a.complete === "yes" &&
    disposal?.disposedOn !== undefined &&
    (!WITH_RECIPIENT.has(disposal.method) || disposal.recipient !== undefined) &&
    a.donorNotice !== "to_notify"
  );
}

export function deaccessionAnswerText(step: WizardStep, a: DeaccessionAnswers): string {
  switch (step.key) {
    case "records":
      return a.records.map((r) => r.title || r.recordId).join("; ");
    case "reason": {
      const label = REASON_LABELS[a.reason] ?? "";
      return label === ""
        ? ""
        : `${label}${a.reasonNote.trim() === "" ? "" : `: ${a.reasonNote.trim()}`}`;
    }
    case "donor":
      return (
        (NOTICE_CHOICES.find((c) => c.id === a.donorNotice)?.label ?? "") +
        (a.donorNotice === "notified" && DAY.test(a.notifiedOn) ? ` (${a.notifiedOn})` : "")
      );
    case "approval":
      return a.approval === "board" && DAY.test(a.decidedOn) && a.minute.trim() !== ""
        ? t("admin.wizard.guided_deaccession.the_board_decided_on_decided_on", {
            decidedOn: a.decidedOn,
            minute: a.minute.trim(),
            what:
              a.reviewed === "yes"
                ? `; ${t("admin.wizard.guided_deaccession.the_deed_s_restrictions_were_read")}`
                : "",
          })
        : a.approval === "later"
          ? t("admin.wizard.guided_deaccession.someone_else_approves_it_on_its")
          : "";
    case "disposal": {
      if (a.method === "") return "";
      return [
        METHOD_LABELS[a.method] ?? a.method,
        a.recipient.trim() === "" || !WITH_RECIPIENT.has(a.method)
          ? ""
          : t("admin.wizard.guided_deaccession.to_recipient", { recipient: a.recipient.trim() }),
        DAY.test(a.disposedOn)
          ? t("admin.wizard.guided_deaccession.on_disposed_on", { disposedOn: a.disposedOn })
          : "",
      ]
        .filter((x) => x !== "")
        .join(" ");
    }
    case "complete":
      return a.complete === "yes"
        ? t("admin.wizard.guided_deaccession.yes_complete_it_now")
        : a.complete === "no"
          ? t("admin.wizard.guided_deaccession.not_yet")
          : "";
    case "number":
      return a.number.trim();
    default:
      return "";
  }
}

/** What approval and completion will look at, per record, in plain words. */
export function checkLines(view: DeaccessionView): string[] {
  const lines: string[] = [];
  const title = (id: string) => view.titles?.[id] ?? id;
  for (const c of view.checks ?? []) {
    if (c.onAgreedLoan)
      lines.push(t("admin.wizard.deaccession.check_loan", { title: title(c.recordId) }));
    if (c.inOpenExhibition) {
      lines.push(t("admin.wizard.deaccession.check_exhibition", { title: title(c.recordId) }));
    }
    if (c.deedRestricted) {
      lines.push(t("admin.wizard.deaccession.check_deed", { title: title(c.recordId) }));
    }
    if (c.published) {
      lines.push(t("admin.wizard.deaccession.check_published", { title: title(c.recordId) }));
    }
  }
  if (view.partsOpen === true) lines.push(t("admin.wizard.deaccession.check_parts"));
  return lines;
}

function After(props: {
  readonly view: DeaccessionView;
  readonly steps: readonly string[];
  readonly problem: string;
  /** They said it is finished, and something it needs was left out (S-1804). */
  readonly notCompleted: boolean;
}) {
  const lines = checkLines(props.view);
  return (
    <div>
      {props.steps.length === 0 ? null : <Note tone="green">{props.steps.join(" ")}</Note>}
      {props.problem === "" ? null : (
        <Note tone="amber">
          {t("admin.wizard.deaccession.step_refused", { problem: props.problem })}
        </Note>
      )}
      {props.notCompleted ? (
        <Note tone="amber">{t("admin.wizard.deaccession.not_completed")}</Note>
      ) : null}
      {props.view.checks === undefined ? null : lines.length === 0 ? (
        <p>{t("admin.wizard.deaccession.checks_clear")}</p>
      ) : (
        <>
          <p>{t("admin.wizard.deaccession.checks_found")}</p>
          <ul aria-label={t("admin.wizard.deaccession.checks")}>
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function GuidedDeaccession(props: {
  readonly siteId: string;
  readonly draftId?: string | null;
}) {
  const { siteId } = props;
  const navigate = useNavigate();
  const me = useMe();
  const start = useStartItem(siteId, props.draftId);
  if (me.isPending || start.pending) return <p role="status">{t("common.loading")}</p>;
  const userId = me.data?.userId;
  if (me.data?.organizationId === undefined || userId === undefined) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("admin.wizard.deaccession.title")}</h1>
        <Note tone="blue">{t("admin.wizard.movement.no_rights")}</Note>
      </>
    );
  }
  return (
    <Wizard<DeaccessionAnswers>
      siteId={siteId}
      wizard={DEACCESSION}
      title={t("admin.wizard.deaccession.title")}
      lead={t("admin.wizard.deaccession.lead")}
      steps={DEACCESSION_STEPS}
      initial={start.item === undefined ? EMPTY : { ...EMPTY, records: [start.item] }}
      again={EMPTY}
      draftId={props.draftId ?? undefined}
      decode={decodeDeaccession}
      encode={(a) => ({ ...a, records: a.records.map((r) => ({ ...r })) })}
      label={(a) =>
        a.number.trim() ||
        (a.records[0]?.title ?? t("admin.wizard.guided_deaccession.a_deaccession"))
      }
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "records":
            return (
              <>
                {a.records.length === 0 ? null : (
                  <ul aria-label={t("admin.wizard.deaccession.chosen")}>
                    {a.records.map((r) => (
                      <li key={r.recordId}>
                        {r.title || r.recordId}{" "}
                        <Button
                          variant="link"
                          aria-label={t("admin.wizard.move.remove", { name: r.title })}
                          onPress={() => {
                            set({ ...a, records: a.records.filter((x) => x !== r) });
                          }}
                        >
                          {t("wizard.term.remove_button")}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                <CatalogPicker
                  label={t("admin.wizard.deaccession.find")}
                  want="record"
                  verb={t("admin.wizard.guided_deaccession.add")}
                  onChoose={(hit) => {
                    if (a.records.some((r) => r.recordId === hit.recordId)) return;
                    set({
                      ...a,
                      records: [...a.records, { recordId: hit.recordId, title: hit.title }],
                    });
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
                  options={options(REASON_LABELS)}
                  onChange={(v) => {
                    set({ ...a, reason: v });
                  }}
                />
                <TextInput
                  label={t("admin.wizard.deaccession.case")}
                  value={a.reasonNote}
                  multiline
                  maxLength={2000}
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
                  label={t("admin.wizard.deaccession.notice")}
                  value={a.donorNotice}
                  options={NOTICE_CHOICES}
                  onChange={(v) => {
                    set({ ...a, donorNotice: v });
                  }}
                />
                {a.donorNotice === "notified" ? (
                  <DayInput
                    label={t("admin.wizard.deaccession.notified_on")}
                    value={a.notifiedOn}
                    onChange={(v) => {
                      set({ ...a, notifiedOn: v });
                    }}
                  />
                ) : null}
              </>
            );
          case "approval":
            return (
              <>
                <Choice
                  label={t("admin.wizard.deaccession.approved")}
                  value={a.approval}
                  options={APPROVAL_CHOICES}
                  onChange={(v) => {
                    set({ ...a, approval: v });
                  }}
                />
                {a.approval === "board" ? (
                  <>
                    <DayInput
                      label={t("admin.wizard.deaccession.decided_on")}
                      value={a.decidedOn}
                      onChange={(v) => {
                        set({ ...a, decidedOn: v });
                      }}
                    />
                    <TextInput
                      label={t("admin.wizard.deaccession.minute")}
                      help={t("admin.wizard.deaccession.minute_help")}
                      value={a.minute}
                      maxLength={200}
                      onChange={(v) => {
                        set({ ...a, minute: v });
                      }}
                    />
                    <label>
                      <input
                        type="checkbox"
                        checked={a.reviewed === "yes"}
                        onChange={(event) => {
                          set({ ...a, reviewed: event.target.checked ? "yes" : "" });
                        }}
                      />{" "}
                      {t("admin.wizard.deaccession.reviewed")}
                    </label>
                  </>
                ) : null}
              </>
            );
          case "disposal":
            return (
              <>
                {a.approval === "board" ? null : (
                  <p>{t("admin.wizard.deaccession.disposal_later")}</p>
                )}
                <Choice
                  label={t("admin.wizard.deaccession.method")}
                  value={a.method}
                  options={options(METHOD_LABELS)}
                  onChange={(v) => {
                    set({ ...a, method: v });
                  }}
                />
                {WITH_RECIPIENT.has(a.method) ? (
                  <TextInput
                    label={t("admin.wizard.deaccession.recipient")}
                    value={a.recipient}
                    maxLength={200}
                    onChange={(v) => {
                      set({ ...a, recipient: v });
                    }}
                  />
                ) : null}
                <DayInput
                  label={t("admin.wizard.deaccession.disposed_on")}
                  value={a.disposedOn}
                  onChange={(v) => {
                    set({ ...a, disposedOn: v });
                  }}
                />
                <TextInput
                  label={t("admin.wizard.deaccession.disposal_note")}
                  value={a.disposalNote}
                  multiline
                  maxLength={2000}
                  onChange={(v) => {
                    set({ ...a, disposalNote: v });
                  }}
                />
              </>
            );
          case "complete":
            return (
              <Choice
                label={t("admin.wizard.deaccession.finished")}
                value={a.complete}
                options={[
                  {
                    id: "yes",
                    label: t("admin.wizard.guided_deaccession.yes_the_items_have_gone_complete"),
                  },
                  { id: "no", label: t("admin.wizard.guided_deaccession.not_yet") },
                ]}
                onChange={(v) => {
                  set({ ...a, complete: v });
                }}
              />
            );
          default:
            return (
              <TextInput
                label={t("admin.wizard.deaccession.number")}
                value={a.number}
                maxLength={100}
                isRequired
                onChange={(v) => {
                  set({ ...a, number: v });
                }}
              />
            );
        }
      }}
      answerText={deaccessionAnswerText}
      checkDuplicates={async (a) => {
        const number = a.number.trim().toLowerCase();
        if (number === "") return [];
        const reply = await api<{ deaccessions: readonly DeaccessionView[] }>("/api/deaccessions");
        return reply.deaccessions
          .filter((v) => v.deaccession.number.trim().toLowerCase() === number)
          .map((v): PossibleDuplicate => ({
            id: v.deaccession.id,
            title: t("admin.wizard.guided_deaccession.deaccession_number", {
              number: v.deaccession.number,
            }),
            href: `/deaccessions/${v.deaccession.id}`,
          }));
      }}
      fullForm={() => {
        void navigate("/deaccessions/new");
      }}
      save={async (a, notSure) => {
        const today = todayText();
        const proposal = proposalBody(a, today, notSure);
        let view = await api<DeaccessionView>("/api/deaccessions", {
          method: "POST",
          body: { deaccession: proposal },
        });
        const href = `/deaccessions/${view.deaccession.id}`;
        const route = `/api/deaccessions/${encodeURIComponent(view.deaccession.id)}`;
        const done: string[] = [];
        let problem = "";
        let made = t("admin.wizard.guided_deaccession.a_proposed_deaccession_for_someone_else");
        // The later steps go one at a time; the first refused stops there.
        if (boardDecided(a, notSure)) {
          try {
            const approved = approvedBody(proposal, a, userId);
            view = await api<DeaccessionView>(route, {
              method: "PUT",
              body: { deaccession: approved },
              ifMatch: view.version,
            });
            done.push(t("admin.wizard.deaccession.done_approved"));
            made = t("admin.wizard.guided_deaccession.an_approved_deaccession");
            const disposal = disposalOf(a, notSure);
            if (disposal !== undefined) {
              const completing = canComplete(a, notSure);
              view = await api<DeaccessionView>(route, {
                method: "PUT",
                body: {
                  deaccession: {
                    ...approved,
                    disposal,
                    ...(completing ? { status: "completed", completedOn: today } : {}),
                  },
                },
                ifMatch: view.version,
              });
              done.push(t("admin.wizard.deaccession.done_disposal"));
              if (completing) {
                done.push(t("admin.wizard.deaccession.done_completed"));
                made = t("admin.wizard.guided_deaccession.a_completed_deaccession");
              }
            }
          } catch (error) {
            problem = serverWords(error);
          }
        }
        return {
          title: t("admin.wizard.guided_deaccession.deaccession_number_2", {
            number: view.deaccession.number,
          }),
          href,
          madeWhat: made,
          after: (
            <After
              view={view}
              steps={done}
              problem={problem}
              notCompleted={
                problem === "" &&
                a.complete === "yes" &&
                !notSure.includes("complete") &&
                !canComplete(a, notSure)
              }
            />
          ),
        };
      }}
      madeWhat={t("admin.wizard.guided_deaccession.a_proposed_deaccession")}
      saveLabel={t("admin.wizard.guided_deaccession.save_the_deaccession")}
    />
  );
}
