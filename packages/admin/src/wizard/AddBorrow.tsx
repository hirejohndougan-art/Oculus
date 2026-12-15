/**
 * "Borrow an item" (T-185): a loan in, in the order the work goes. From
 * whom (a person or organization in the catalog), why and for how long,
 * which items with the lender's own numbers, the condition on arrival,
 * who insures it and for how much, where it will be kept and shown, and the
 * loan's number. Saved as a loan "in" with the status "requested" through
 * `POST /api/loans`, so the server's checks apply, then the condition check
 * on arrival (reason `loan_in`, T-018) on every item. The lender's numbers
 * and where it will be kept go in the loan's note, which has no fields of
 * their own. What follows on the loan's own screen: intake (T-168), the
 * agreement, and the return. Steps follow Spectrum 5.1's loan-in procedure
 * (a reference only).
 */
import { useNavigate } from "react-router";
import { t } from "../i18n";
import { api } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { Button, Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import { Choice, TextInput } from "../records/controls";
import { useSiteAbilities } from "../records/queries";
import styles from "../records/Records.module.css";
import type { LoanView } from "../loans/model";
import { CONDITION_CHOICES, DayInput, todayText } from "./AddLoan";
import { Wizard, type PossibleDuplicate } from "./Wizard";
import { newWizardDraftId, type WizardStep } from "./model";

export const ADD_BORROW = "add-borrow";

export interface BorrowedItem {
  readonly recordId: string;
  readonly title: string;
  /** The lender's own number for it. */
  readonly ownerNumber: string;
}

export interface BorrowAnswers {
  readonly agentId: string;
  readonly agentLabel: string;
  readonly purpose: string;
  readonly beginOn: string;
  readonly endOn: string;
  readonly items: readonly BorrowedItem[];
  /** "", good, fair or needs_conservation: the condition found on arrival (T-018). */
  readonly condition: string;
  readonly checkedBy: string;
  readonly conditionNote: string;
  /** "lender" or "us": who insures it while it is here. */
  readonly insurer: string;
  readonly amount: string;
  readonly currency: string;
  readonly keptAt: string;
  readonly number: string;
}

const EMPTY: BorrowAnswers = Object.freeze({
  agentId: "",
  agentLabel: "",
  purpose: "",
  beginOn: "",
  endOn: "",
  items: [],
  condition: "",
  checkedBy: "",
  conditionNote: "",
  insurer: "",
  amount: "",
  currency: "USD",
  keptAt: "",
  number: "",
});

export const BORROW_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "lender",
    question: "Who is lending it?",
    why: "The lender is a person or organization already in the catalog; add them with Add a person first if they aren't.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "purpose",
    question: "Why is it being borrowed?",
    why: "An exhibit, research or a photograph: it is on the loan agreement and the record's history.",
    required: false,
    allowNotSure: true,
  },
  {
    key: "dates",
    question: "From when until when?",
    why: "The loan is overdue when the end date passes and an item hasn't gone back.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "items",
    question: "Which items are coming, and what are the lender's numbers?",
    why: "Each item is a record here with the lender's own number beside it, so it goes back to the right owner.",
    required: true,
    allowNotSure: false,
  },
  {
    key: "condition",
    question: "What condition is it in on arrival?",
    why: "A condition check at arrival is what the return is compared with. It is recorded on every item.",
    required: false,
    allowNotSure: true,
  },
  {
    key: "insurance",
    question: "Who insures it, and for how much?",
    why: "Borrowed things are usually insured by the lender or by you. The value is never shown publicly.",
    required: false,
    allowNotSure: true,
  },
  {
    key: "kept",
    question: "Where will it be kept and shown?",
    why: "The lender usually asks, and the next person needs to know where it is.",
    required: false,
    allowNotSure: true,
  },
  {
    key: "number",
    question: "What is the loan's number?",
    why: "Your own reference, like 2026-B-007; no two loans in share one.",
    required: true,
    allowNotSure: false,
  },
]);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT = /^(0|[1-9][0-9]{0,14})(\.[0-9]{1,2})?$/;

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodeBorrow(raw: unknown): BorrowAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...EMPTY };
  for (const k of Object.keys(EMPTY)) {
    if (k === "items") continue;
    const v = a[k];
    if (v === undefined) continue;
    if (typeof v !== "string") return undefined;
    out[k] = v.slice(0, 5000);
  }
  if (a.items !== undefined) {
    if (!Array.isArray(a.items)) return undefined;
    const items: BorrowedItem[] = [];
    for (const i of a.items as unknown[]) {
      if (typeof i !== "object" || i === null) return undefined;
      const { recordId, title, ownerNumber } = i as Record<string, unknown>;
      if (typeof recordId !== "string" || typeof title !== "string") return undefined;
      if (ownerNumber !== undefined && typeof ownerNumber !== "string") return undefined;
      items.push({
        recordId: recordId.slice(0, 80),
        title: title.slice(0, 500),
        ownerNumber: (ownerNumber ?? "").slice(0, 200),
      });
    }
    out.items = items.slice(0, 500);
  }
  return out as unknown as BorrowAnswers;
}

/** The loan's note: the lender's numbers and where it is kept. "" when there is nothing to say. */
export function borrowNote(a: BorrowAnswers, notSure: readonly string[]): string {
  const lines: string[] = [];
  const numbered = a.items.filter((i) => i.ownerNumber.trim() !== "");
  if (numbered.length > 0) {
    lines.push(
      `Lender's numbers: ${numbered
        .map((i) => `${i.title || i.recordId} (${i.ownerNumber.trim()})`)
        .join("; ")}.`,
    );
  }
  if (!notSure.includes("kept") && a.keptAt.trim() !== "") {
    lines.push(`Kept and shown: ${a.keptAt.trim()}.`);
  }
  return lines.join(" ").slice(0, 2000);
}

/** The loan the answers make, as `POST /api/loans` takes it. */
export function borrowBody(
  a: BorrowAnswers,
  notSure: readonly string[],
  organizationId: string,
  id: string,
  today: string,
): Record<string, unknown> {
  const asked = (key: string) => !notSure.includes(key);
  const loan: Record<string, unknown> = {
    id,
    organizationId,
    direction: "in",
    number: a.number.trim(),
    agentId: a.agentId,
    beginOn: a.beginOn,
    endOn: a.endOn,
    status: "requested",
    statusOn: today,
    items: a.items.map((i) => ({ recordId: i.recordId })),
  };
  if (asked("purpose") && a.purpose.trim() !== "") loan.purpose = a.purpose.trim();
  if (asked("insurance")) {
    if (a.amount.trim() !== "") {
      loan.valuation = { amount: a.amount.trim(), currency: a.currency.trim().toUpperCase() };
    }
    if (a.insurer === "lender") loan.insurance = "Insured by the lender.";
    if (a.insurer === "us") loan.insurance = "Insured by us while it is here.";
  }
  const note = borrowNote(a, notSure);
  if (note !== "") loan.note = note;
  return loan;
}

/** The condition check on arrival for each item, as `POST /api/records/:id/condition-checks` takes it; none when "not sure" or unanswered. */
export function arrivalChecks(
  a: BorrowAnswers,
  notSure: readonly string[],
  loanId: string,
  today: string,
): { readonly recordId: string; readonly check: Record<string, unknown> }[] {
  if (notSure.includes("condition") || a.condition === "" || a.checkedBy.trim() === "") return [];
  return a.items.map((i) => ({
    recordId: i.recordId,
    check: {
      checkedOn: today,
      checkedBy: a.checkedBy.trim(),
      condition: a.condition,
      reason: "loan_in",
      loanId,
      ...(a.conditionNote.trim() === "" ? {} : { note: a.conditionNote.trim() }),
    },
  }));
}

/** What a step's answer reads as in the review, "" when unanswered. */
export function borrowAnswerText(step: WizardStep, a: BorrowAnswers): string {
  switch (step.key) {
    case "lender":
      return a.agentId === "" ? "" : a.agentLabel || a.agentId;
    case "purpose":
      return a.purpose.trim();
    case "dates":
      return DAY.test(a.beginOn) && DAY.test(a.endOn) && a.endOn >= a.beginOn
        ? `${a.beginOn} to ${a.endOn}`
        : "";
    case "items":
      return a.items
        .map((i) =>
          i.ownerNumber.trim() === ""
            ? i.title || i.recordId
            : `${i.title || i.recordId} (${i.ownerNumber.trim()})`,
        )
        .join("; ");
    case "condition":
      return a.condition === "" || a.checkedBy.trim() === ""
        ? ""
        : `${CONDITION_CHOICES.find((c) => c.id === a.condition)?.label ?? a.condition}, checked by ${a.checkedBy.trim()}`;
    case "insurance": {
      if (a.amount.trim() !== "" && !AMOUNT.test(a.amount.trim())) return "";
      return [
        a.insurer === "lender"
          ? "Insured by the lender"
          : a.insurer === "us"
            ? "Insured by us"
            : "",
        a.amount.trim() === "" ? "" : `${a.amount.trim()} ${a.currency.trim().toUpperCase()}`,
      ]
        .filter((s) => s !== "")
        .join("; ");
    }
    case "kept":
      return a.keptAt.trim();
    case "number":
      return a.number.trim();
    default:
      return "";
  }
}

export function AddBorrow(props: { readonly siteId: string; readonly draftId?: string | null }) {
  const { siteId } = props;
  const navigate = useNavigate();
  const me = useMe();
  const abilities = useSiteAbilities(siteId);
  if (abilities.isPending || me.isPending) return <p role="status">{t("common.loading")}</p>;
  const organizationId = me.data?.organizationId;
  if (
    organizationId === undefined ||
    abilities.data === undefined ||
    abilities.data.createKinds.length === 0
  ) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("wizard.add_borrow.title")}</h1>
        <Note tone="blue">{t("wizard.add_borrow.no_rights")}</Note>
      </>
    );
  }
  return (
    <Wizard<BorrowAnswers>
      siteId={siteId}
      wizard={ADD_BORROW}
      title={t("wizard.add_borrow.title")}
      lead={t("wizard.add_borrow.lead")}
      steps={BORROW_STEPS}
      initial={EMPTY}
      draftId={props.draftId ?? undefined}
      decode={decodeBorrow}
      encode={(a) => ({ ...a, items: a.items.map((i) => ({ ...i })) })}
      label={(a) => a.number.trim() || a.agentLabel || "A new loan in"}
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "lender":
            return (
              <>
                {a.agentId === "" ? null : (
                  <p>
                    {t("wizard.add_borrow.chosen")} <strong>{a.agentLabel || a.agentId}</strong>
                  </p>
                )}
                <CatalogPicker
                  label={t("wizard.add_borrow.find_lender")}
                  want="agent"
                  verb="Choose"
                  onChoose={(hit) => {
                    set({ ...a, agentId: hit.recordId, agentLabel: hit.title });
                  }}
                />
              </>
            );
          case "purpose":
            return (
              <TextInput
                label={t("wizard.add_borrow.purpose")}
                value={a.purpose}
                onChange={(v) => {
                  set({ ...a, purpose: v });
                }}
                maxLength={200}
              />
            );
          case "dates":
            return (
              <>
                <DayInput
                  label={t("wizard.add_borrow.arrives")}
                  value={a.beginOn}
                  onChange={(v) => {
                    set({ ...a, beginOn: v });
                  }}
                />
                <DayInput
                  label={t("wizard.add_borrow.goes_back")}
                  value={a.endOn}
                  onChange={(v) => {
                    set({ ...a, endOn: v });
                  }}
                />
              </>
            );
          case "items":
            return (
              <>
                {a.items.length === 0 ? null : (
                  <ul aria-label={t("wizard.add_borrow.items_aria")}>
                    {a.items.map((i) => (
                      <li key={i.recordId}>
                        {i.title || i.recordId}
                        <TextInput
                          label={`Lender's number for ${i.title || i.recordId}`}
                          value={i.ownerNumber}
                          onChange={(v) => {
                            set({
                              ...a,
                              items: a.items.map((x) =>
                                x.recordId === i.recordId ? { ...x, ownerNumber: v } : x,
                              ),
                            });
                          }}
                          maxLength={200}
                        />
                        <Button
                          variant="link"
                          aria-label={`Take ${i.title || i.recordId} off the loan`}
                          onPress={() => {
                            set({ ...a, items: a.items.filter((x) => x.recordId !== i.recordId) });
                          }}
                        >
                          {t("wizard.add_borrow.remove")}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                <CatalogPicker
                  label={t("wizard.add_borrow.find_item")}
                  want="record"
                  verb="Add"
                  onChoose={(hit) => {
                    if (a.items.some((i) => i.recordId === hit.recordId)) return;
                    set({
                      ...a,
                      items: [
                        ...a.items,
                        { recordId: hit.recordId, title: hit.title, ownerNumber: "" },
                      ],
                    });
                  }}
                />
              </>
            );
          case "condition":
            return (
              <>
                <Choice
                  label={t("wizard.add_loan.condition")}
                  value={a.condition}
                  onChange={(v) => {
                    set({ ...a, condition: v });
                  }}
                  options={CONDITION_CHOICES}
                />
                <TextInput
                  label={t("wizard.add_loan.checked_by")}
                  value={a.checkedBy}
                  onChange={(v) => {
                    set({ ...a, checkedBy: v });
                  }}
                  maxLength={200}
                />
                <TextInput
                  label={t("wizard.add_loan.condition_note")}
                  value={a.conditionNote}
                  onChange={(v) => {
                    set({ ...a, conditionNote: v });
                  }}
                  multiline
                />
              </>
            );
          case "insurance":
            return (
              <>
                <Choice
                  label={t("wizard.add_borrow.insurer")}
                  value={a.insurer}
                  onChange={(v) => {
                    set({ ...a, insurer: v });
                  }}
                  options={[
                    { id: "lender", label: "The lender insures it" },
                    { id: "us", label: "We insure it while it is here" },
                  ]}
                />
                <TextInput
                  label={t("wizard.add_loan.value")}
                  help={t("wizard.add_loan.value_help")}
                  value={a.amount}
                  onChange={(v) => {
                    set({ ...a, amount: v });
                  }}
                  maxLength={20}
                />
                <TextInput
                  label={t("wizard.add_loan.currency")}
                  help={t("wizard.add_loan.currency_help")}
                  value={a.currency}
                  onChange={(v) => {
                    set({ ...a, currency: v });
                  }}
                  maxLength={3}
                />
              </>
            );
          case "kept":
            return (
              <TextInput
                label={t("wizard.add_borrow.kept")}
                help={t("wizard.add_borrow.kept_help")}
                value={a.keptAt}
                onChange={(v) => {
                  set({ ...a, keptAt: v });
                }}
                maxLength={500}
                multiline
              />
            );
          default:
            return (
              <TextInput
                label={t("wizard.add_borrow.number")}
                value={a.number}
                onChange={(v) => {
                  set({ ...a, number: v });
                }}
                maxLength={100}
                isRequired
              />
            );
        }
      }}
      answerText={borrowAnswerText}
      checkDuplicates={async (a) => {
        const number = a.number.trim().toLowerCase();
        if (number === "") return [];
        const reply = await api<{ loans: readonly LoanView[] }>("/api/loans");
        return reply.loans
          .filter((v) => v.loan.direction === "in" && v.loan.number.trim().toLowerCase() === number)
          .map((v): PossibleDuplicate => ({
            id: v.loan.id,
            title: `Loan ${v.loan.number}`,
            href: `/loans/${v.loan.id}`,
          }));
      }}
      fullForm={() => {
        void navigate("/loans");
      }}
      save={async (a, notSure) => {
        const id = newWizardDraftId();
        const saved = await api<LoanView>("/api/loans", {
          method: "POST",
          body: { loan: borrowBody(a, notSure, organizationId, id, todayText()) },
        });
        // The loan is saved; a check that fails now is said so, never retried
        // by saving the loan again (it would be a second loan).
        let failed = 0;
        for (const c of arrivalChecks(a, notSure, saved.loan.id, todayText())) {
          try {
            await api(`/api/records/${encodeURIComponent(c.recordId)}/condition-checks`, {
              method: "POST",
              body: { check: c.check },
            });
          } catch {
            failed += 1;
          }
        }
        return {
          title: `loan in ${saved.loan.number}`,
          href: `/loans/${saved.loan.id}`,
          ...(failed === 0
            ? {}
            : {
                madeWhat: `a loan request. ${String(failed)} condition check${failed === 1 ? " wasn't" : "s weren't"} saved: record ${failed === 1 ? "it" : "them"} on the item`,
              }),
        };
      }}
      madeWhat="a loan request"
      saveLabel="Save the loan request"
    />
  );
}
