/**
 * "Send out a loan" and "Return a loan" (S-472), and "Receive borrowed items"
 * (S-474), which also makes the intake: the moves a loan makes, in
 * the order the work goes. Which loan, which of its items, each item's
 * condition (the return shows what was found before it left, beside what is
 * found now), where they go, the day and how. Sending is a loan's object
 * exit: its receipt is the loan's own (D-690), as an object exit record is
 * for things that leave other than on a loan (D-354). The order follows
 * Spectrum 5.1's lending and borrowing procedures (a reference only).
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router";
import { t } from "../i18n";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { Choice, TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import type { FilledAgreement, LoanView } from "../loans/model";
import { directionText } from "../loans/model";
import { readLoan, useLoans } from "../loans/queries";
import { pathOf } from "../storage/boxList";
import { useStorage, type StorageView } from "../storage/queries";
import { CONDITION_CHOICES, DayInput, todayText } from "./AddLoan";
import { ENTRY_METHODS, ReceiptLink } from "./ObjectMovement";
import { Wizard } from "./Wizard";
import {
  EMPTY_MOVE,
  answersFor,
  carryOutLoanMove,
  checkForLoan,
  conditionLabel,
  decodeLoanMove,
  goesToOther,
  isWorse,
  loanMoveAnswerText,
  movableItems,
  onlyItem,
  type LoanMoveAnswers,
  type LoanMoveOutcome,
  type LoanStage,
  type SavedCheck,
} from "./loanMoveRules";
import type { WizardStep } from "./model";

export const LOAN_SEND = "loan-send";
export const LOAN_RETURN = "loan-return";
export const LOAN_RECEIVE = "loan-receive";

const STANDARD = "Spectrum 5.1 lending objects";

export const SEND_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "loan",
    question: "Which loan is leaving?",
    why: "Only an agreed loan can leave: record the signed agreement on the loan's page first.",
    required: true,
    allowNotSure: false,
    standard: STANDARD,
  },
  {
    key: "items",
    question: "Which items are going now?",
    why: "A loan can leave in more than one trip. What stays behind is still owed to the borrower.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "condition",
    question: "What condition is each item in as it leaves?",
    why: "This is what its return is compared with, and what you show if it comes back damaged.",
    required: false,
    allowNotSure: true,
    standard: STANDARD,
  },
  {
    key: "place",
    question: "Where at the borrower's is it going?",
    why: "The move log then says where every item is while it is away.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "day",
    question: "What day does it leave?",
    why: "The day it leaves your care, inside the loan's dates.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "how",
    question: "How is it going?",
    why: "The courier, the crate, who carried it: kept with the move.",
    required: false,
    allowNotSure: true,
  },
]);

export const RECEIVE_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "loan",
    question: "Which loan has arrived?",
    why: "Only an agreed loan can arrive: record the signed agreement on the loan's page first.",
    required: true,
    allowNotSure: false,
    standard: "Spectrum 5.1 borrowing objects",
  },
  {
    key: "items",
    question: "Which items are here?",
    why: "Check each against the lender's own number, shown in brackets. Untick any that haven't come.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "condition",
    question: "What condition is each item in as it arrives?",
    why: "This is what you compare with before it goes back. Tell the lender now about anything you find.",
    required: false,
    allowNotSure: true,
    standard: "Spectrum 5.1 borrowing objects",
  },
  {
    key: "place",
    question: "Where are you putting it?",
    why: "The room, shelf or case it will be kept in, so anyone can find it.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "day",
    question: "What day did it arrive?",
    why: "The day it came into your care, inside the loan's dates.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "entry",
    question: "What is the entry number, and how did it come?",
    why: "This makes an intake with a receipt for the lender, due back on the loan's end date. It takes Donor relations; choose Not sure to leave it out.",
    required: false,
    allowNotSure: true,
    standard: "Spectrum 5.1 object entry",
  },
  {
    key: "how",
    question: "Anything to note about the journey?",
    why: "The courier, the crate, who carried it: kept with the move.",
    required: false,
    allowNotSure: true,
  },
]);

export const RETURN_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "loan",
    question: "Which loan is going back?",
    why: "Your items coming home, or borrowed items going back to their lender.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "items",
    question: "Which items are going back now?",
    why: "Untick any that aren't here yet: the loan stays open, and overdue once its end date passes, until each one is back.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "condition",
    question: "What condition is each item in now?",
    why: "Compare it with what was found before, shown beside each one. Do this before anyone signs for it.",
    required: false,
    allowNotSure: true,
    standard: STANDARD,
  },
  {
    key: "place",
    question: "Where is it going?",
    why: "The shelf or room it goes back to, or the lender's address for something borrowed.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "day",
    question: "What day did it go back?",
    why: "The day it came home, or the day it left you for its lender.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "how",
    question: "How did it travel?",
    why: "The courier, the crate, who carried it: kept with the move.",
    required: false,
    allowNotSure: true,
  },
]);

/** What each stage is called, asks and is kept under. */
const STAGES = {
  send: { key: LOAN_SEND, steps: SEND_STEPS, done: "sent out" },
  receive: { key: LOAN_RECEIVE, steps: RECEIVE_STEPS, done: "arrived" },
  return: { key: LOAN_RETURN, steps: RETURN_STEPS, done: "gone back" },
} as const;

const readPaper = (loanId: string) =>
  api<FilledAgreement>(`/api/loans/${encodeURIComponent(loanId)}/agreement`);

function LoanStep(props: {
  readonly loans: readonly LoanView[];
  readonly stage: LoanStage;
  readonly answers: LoanMoveAnswers;
  readonly set: (a: LoanMoveAnswers) => void;
}) {
  const { answers: a, stage } = props;
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const eligible = props.loans.filter((v) => movableItems(v, stage).length > 0);
  const waiting = props.loans.filter(
    (v) =>
      stage !== "return" &&
      v.loan.direction === (stage === "send" ? "out" : "in") &&
      v.loan.status === "requested",
  );
  const choose = async (view: LoanView) => {
    setBusy(true);
    setProblem("");
    try {
      props.set(answersFor(view, await readPaper(view.loan.id), stage, todayText()));
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {a.loanId === "" ? null : (
        <p role="status">
          {t("admin.wizard.loan_move.chosen")}{" "}
          <strong>{`${a.loanNumber}${a.otherParty === "" ? "" : `, ${a.otherParty}`}`}</strong>
        </p>
      )}
      {problem === "" ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      {eligible.length === 0 ? (
        <p className={styles.empty}>{t("admin.wizard.loan_move.none_to_move")}</p>
      ) : (
        <ul aria-label={t("admin.wizard.loan_move.loans_aria")}>
          {eligible.map((v) => (
            <li key={v.loan.id}>
              <Button
                variant="secondary"
                isDisabled={busy}
                onPress={() => {
                  void choose(v);
                }}
              >
                {t("admin.wizard.loan_move.choose", { number: v.loan.number })}
              </Button>{" "}
              <span className={styles.meta}>
                {[
                  directionText(v.loan.direction),
                  ...(v.loan.purpose === undefined ? [] : [v.loan.purpose]),
                  t("admin.wizard.loan_move.due", { day: v.loan.endOn }),
                ].join(", ")}
              </span>
            </li>
          ))}
        </ul>
      )}
      {waiting.length === 0 ? null : (
        <p className={styles.meta}>
          {t("admin.wizard.loan_move.waiting_agreement")}{" "}
          {waiting.slice(0, 20).map((v, i) => (
            <span key={v.loan.id}>
              {i === 0 ? "" : ", "}
              <TextLink href={`/loans/${v.loan.id}`}>{v.loan.number}</TextLink>
            </span>
          ))}
        </p>
      )}
    </>
  );
}

function ItemsStep(props: {
  readonly answers: LoanMoveAnswers;
  readonly set: (a: LoanMoveAnswers) => void;
}) {
  const { answers: a, set } = props;
  return (
    <fieldset className={styles.fieldset}>
      <legend>{t("admin.wizard.loan_move.items_legend")}</legend>
      {a.items.map((item) => (
        <div key={item.recordId}>
          <label>
            <input
              type="checkbox"
              checked={item.going === "yes"}
              onChange={(event) => {
                const going = event.target.checked ? "yes" : "";
                set({
                  ...a,
                  items: a.items.map((i) => (i.recordId === item.recordId ? { ...i, going } : i)),
                });
              }}
            />{" "}
            {item.title || item.recordId}
          </label>
        </div>
      ))}
    </fieldset>
  );
}

/** What was found before the loan began, for one item. */
function useBefore(recordId: string, loanId: string, on: boolean) {
  const read = useQuery({
    queryKey: ["condition-checks", recordId],
    queryFn: () =>
      api<{ checks: readonly SavedCheck[] }>(
        `/api/records/${encodeURIComponent(recordId)}/condition-checks`,
      ),
    enabled: on,
  });
  return {
    pending: on && read.isPending,
    check:
      read.data === undefined
        ? undefined
        : checkForLoan(read.data.checks, loanId, ["loan_out", "loan_in"]),
  };
}

function ItemCondition(props: {
  readonly item: LoanMoveAnswers["items"][number];
  readonly loanId: string;
  readonly stage: LoanStage;
  readonly onChange: (change: { condition?: string; note?: string }) => void;
}) {
  const { item, stage } = props;
  const name = item.title || item.recordId;
  const before = useBefore(item.recordId, props.loanId, stage === "return");
  return (
    <fieldset className={styles.fieldset}>
      <legend>{name}</legend>
      {stage !== "return" || before.pending ? null : before.check === undefined ? (
        <p className={styles.meta}>{t("admin.wizard.loan_move.no_check_before")}</p>
      ) : (
        <p className={styles.meta}>
          {[
            t("admin.wizard.loan_move.before", {
              condition: conditionLabel(before.check.condition),
              name: before.check.checkedBy,
              day: before.check.checkedOn,
            }),
            ...(before.check.note === undefined ? [] : [before.check.note]),
          ].join(". ")}
        </p>
      )}
      <Choice
        label={t("admin.wizard.loan_move.condition_of", { name })}
        value={item.condition}
        options={CONDITION_CHOICES}
        onChange={(condition) => {
          props.onChange({ condition });
        }}
      />
      {isWorse(before.check?.condition, item.condition) ? (
        <Note tone="amber">{t("admin.wizard.loan_move.worse")}</Note>
      ) : null}
      <TextInput
        label={t("admin.wizard.loan_move.found_on", { name })}
        value={item.note}
        maxLength={2000}
        multiline
        onChange={(note) => {
          props.onChange({ note });
        }}
      />
    </fieldset>
  );
}

function ConditionStep(props: {
  readonly answers: LoanMoveAnswers;
  readonly set: (a: LoanMoveAnswers) => void;
  readonly stage: LoanStage;
}) {
  const { answers: a, set } = props;
  return (
    <>
      <TextInput
        label={t("admin.wizard.loan_move.checked_by")}
        help={t("admin.wizard.loan_move.checked_by_help")}
        value={a.checkedBy}
        maxLength={200}
        onChange={(checkedBy) => {
          set({ ...a, checkedBy });
        }}
      />
      {a.items
        .filter((i) => i.going === "yes")
        .map((item) => (
          <ItemCondition
            key={item.recordId}
            item={item}
            loanId={a.loanId}
            stage={props.stage}
            onChange={(change) => {
              set({
                ...a,
                items: a.items.map((i) => (i.recordId === item.recordId ? { ...i, ...change } : i)),
              });
            }}
          />
        ))}
    </>
  );
}

function PlaceStep(props: {
  readonly answers: LoanMoveAnswers;
  readonly set: (a: LoanMoveAnswers) => void;
  readonly stage: LoanStage;
  readonly view: StorageView | undefined;
}) {
  const { answers: a, set, view } = props;
  const [filter, setFilter] = useState("");
  const other = goesToOther(props.stage, a.direction);
  const q = filter.trim().toLowerCase();
  const all = (view?.locations ?? []).map((l) => l.location);
  const places = other
    ? all
        .filter((l) => l.kind === "external" && l.agentId === a.agentId)
        .map((l) => ({ id: l.id, label: l.name }))
    : all
        .filter((l) => l.kind !== "external")
        .map((l) => ({ id: l.id, label: view === undefined ? l.name : pathOf(view, l.id) }))
        .filter((p) => q !== "" && p.label.toLowerCase().includes(q))
        .slice(0, 15);
  return (
    <>
      {a.placeId === "" ? null : (
        <p role="status">
          {t("admin.wizard.loan_move.going_to")} <strong>{a.placeLabel || a.placeId}</strong>
        </p>
      )}
      {other ? null : (
        <TextInput
          label={t("admin.wizard.loan_move.find_place")}
          value={filter}
          maxLength={100}
          onChange={setFilter}
        />
      )}
      {places.length === 0 ? (
        !other && q !== "" ? (
          <p>{t("admin.wizard.loan_move.no_places")}</p>
        ) : null
      ) : (
        <ul aria-label={t("admin.wizard.loan_move.places")}>
          {places.map((p) => (
            <li key={p.id}>
              <Button
                variant="secondary"
                onPress={() => {
                  set({ ...a, placeId: p.id, placeLabel: p.label, newPlace: "" });
                }}
              >
                {p.label}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {other ? (
        <TextInput
          label={t("admin.wizard.loan_move.new_place", { name: a.otherParty || "them" })}
          help={t("admin.wizard.loan_move.new_place_help")}
          value={a.newPlace}
          maxLength={200}
          onChange={(newPlace) => {
            set({ ...a, newPlace, placeId: "", placeLabel: "" });
          }}
        />
      ) : null}
    </>
  );
}

function Outcome(props: { readonly outcome: LoanMoveOutcome; readonly loanId: string }) {
  const { outcome } = props;
  return (
    <>
      {outcome.refused.length === 0 ? null : (
        <>
          <Note tone="amber">{t("admin.wizard.loan_move.some_refused")}</Note>
          <ul aria-label={t("admin.wizard.loan_move.refused_list")}>
            {outcome.refused.map((r) => (
              <li key={r.title}>
                {r.title}: {r.problem}
              </li>
            ))}
          </ul>
        </>
      )}
      {outcome.unchecked.length === 0 ? null : (
        <Note tone="amber">
          {t("admin.wizard.loan_move.checks_failed", { names: outcome.unchecked.join(", ") })}
        </Note>
      )}
      {outcome.intake === undefined ? null : "problem" in outcome.intake ? (
        <Note tone="amber">
          {t("admin.wizard.loan_move.no_intake", { why: outcome.intake.problem })}
        </Note>
      ) : (
        <p>
          <TextLink href={`/intakes/${outcome.intake.id}/receipt`}>
            {t("admin.wizard.loan_move.entry_receipt", { number: outcome.intake.number })}
          </TextLink>
        </p>
      )}
      {outcome.openIntakes.length === 0 ? null : (
        <Note tone="amber">
          {t("admin.wizard.loan_move.intakes_open", { numbers: outcome.openIntakes.join(", ") })}
        </Note>
      )}
      {outcome.phase === "returned" ? <p>{t("admin.wizard.loan_move.all_back")}</p> : null}
      <ReceiptLink href={`/loans/${props.loanId}/receipt`} />
    </>
  );
}

export function LoanMoveWizard(props: {
  readonly siteId: string;
  readonly stage: LoanStage;
  readonly draftId?: string | null;
}) {
  const { siteId, stage } = props;
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const asked = props.draftId == null ? (search.get("loan") ?? "") : "";
  // One item of it, from its row on the loan's page (T-076b2b): only that one is ticked.
  const only = search.get("item");
  const loans = useLoans();
  const storage = useStorage();
  const start = useQuery({
    // Read afresh for this visit, then kept: the wizard starts from it once.
    queryKey: ["loan-move-start", asked],
    queryFn: async () => ({ view: await readLoan(asked), paper: await readPaper(asked) }),
    enabled: asked !== "",
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
  });
  const { key, steps, done } = STAGES[stage];
  const title = t(`admin.wizard.loan_move.${stage}_title`);
  if (loans.isPending || storage.isPending || (asked !== "" && start.isPending)) {
    return <p role="status">{t("common.loading")}</p>;
  }
  if (loans.data === undefined || storage.data === undefined) {
    return (
      <>
        <h1 className={styles.pageTitle}>{title}</h1>
        <Note tone="blue">{t("admin.wizard.loan_move.no_rights")}</Note>
      </>
    );
  }
  const initial =
    start.data !== undefined && movableItems(start.data.view, stage).length > 0
      ? onlyItem(answersFor(start.data.view, start.data.paper, stage, todayText()), only)
      : EMPTY_MOVE;
  return (
    <Wizard<LoanMoveAnswers>
      siteId={siteId}
      wizard={key}
      title={title}
      lead={t(`admin.wizard.loan_move.${stage}_lead`)}
      steps={steps}
      initial={initial}
      draftId={props.draftId ?? undefined}
      decode={decodeLoanMove}
      encode={(a) => ({ ...a, items: a.items.map((i) => ({ ...i })) })}
      label={(a) => (a.loanNumber === "" ? "A loan" : `Loan ${a.loanNumber}`)}
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "loan":
            return <LoanStep loans={loans.data.loans} stage={stage} answers={a} set={set} />;
          case "items":
            return <ItemsStep answers={a} set={set} />;
          case "condition":
            return <ConditionStep answers={a} set={set} stage={stage} />;
          case "place":
            return <PlaceStep answers={a} set={set} stage={stage} view={storage.data} />;
          case "day":
            return (
              <DayInput
                label={t("admin.wizard.loan_move.day")}
                value={a.movedOn}
                onChange={(movedOn) => {
                  set({ ...a, movedOn });
                }}
              />
            );
          case "entry":
            return (
              <>
                <TextInput
                  label={t("admin.wizard.entry.number")}
                  value={a.entryNumber}
                  maxLength={100}
                  onChange={(entryNumber) => {
                    set({ ...a, entryNumber });
                  }}
                />
                <Choice
                  label={t("admin.wizard.entry.how")}
                  value={a.method}
                  options={ENTRY_METHODS.filter((m) => m.id !== "found")}
                  onChange={(method) => {
                    set({ ...a, method });
                  }}
                />
              </>
            );
          default:
            return (
              <TextInput
                label={t("admin.wizard.loan_move.how")}
                value={a.note}
                maxLength={500}
                multiline
                onChange={(note) => {
                  set({ ...a, note });
                }}
              />
            );
        }
      }}
      answerText={loanMoveAnswerText}
      fullForm={(a) => {
        void navigate(a.loanId === "" ? "/loans" : `/loans/${a.loanId}`);
      }}
      save={async (a, notSure) => {
        const outcome = await carryOutLoanMove(a, notSure, stage, siteId);
        const n = outcome.moved.length;
        return {
          title: `loan ${a.loanNumber}`,
          href: `/loans/${a.loanId}`,
          madeWhat: `${done}: ${String(n)} ${n === 1 ? "item" : "items"}`,
          after: <Outcome outcome={outcome} loanId={a.loanId} />,
        };
      }}
      madeWhat=""
      saveLabel={t(`admin.wizard.loan_move.${stage}_save`)}
    />
  );
}
