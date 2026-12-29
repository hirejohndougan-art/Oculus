/**
 * "Lend an item" (T-184): a loan out, in the order the work goes. To whom
 * (a person or organization in the catalog), why and for how long, which
 * items, the value and insurance, the terms, and the loan's number. Saved
 * as a loan with the status "requested" through `POST /api/loans`, exactly
 * as the loan screen's own save does, so the server's checks apply (the
 * dates, the lender's own items, one borrower at a time, what the person may
 * edit). What follows is on the loan's own screen (S-472): its agreement
 * from the organization's wording, sending the items out, reminders before
 * the return date and the return with its own condition check. The order follows Spectrum 5.1's loan-out
 * procedure (a reference only).
 */
import { useNavigate } from "react-router";
import { t } from "../i18n";
import { api } from "../api";
import { CatalogPicker } from "../accessions/CatalogPicker";
import { BookedNoteLazy } from "../bookings/lazy";
import { Button, Note, TextLink } from "../components/ui";
import ui from "../components/ui.module.css";
import { useMe } from "../frame/useMe";
import { Choice, TextInput } from "../records/controls";
import { useSiteAbilities } from "../records/queries";
import styles from "../records/Records.module.css";
import type { LoanView } from "../loans/model";
import { Wizard, type PossibleDuplicate } from "./Wizard";
import type { WizardStep } from "./model";
import { useStartItem } from "./startItem";

export const ADD_LOAN = "add-loan";

export interface LoanAnswers {
  readonly agentId: string;
  readonly agentLabel: string;
  readonly purpose: string;
  readonly beginOn: string;
  readonly endOn: string;
  readonly items: readonly { readonly recordId: string; readonly title: string }[];
  readonly amount: string;
  readonly currency: string;
  readonly insurance: string;
  readonly terms: string;
  readonly authorisedBy: string;
  readonly number: string;
  /** The condition found on the check before it leaves (T-018): "", good, fair or needs_conservation. */
  readonly condition: string;
  readonly checkedBy: string;
  readonly conditionNote: string;
}

const EMPTY: LoanAnswers = Object.freeze({
  agentId: "",
  agentLabel: "",
  purpose: "",
  beginOn: "",
  endOn: "",
  items: [],
  amount: "",
  currency: "USD",
  insurance: "",
  terms: "",
  authorisedBy: "",
  number: "",
  condition: "",
  checkedBy: "",
  conditionNote: "",
});

/** The conditions a check before a loan out can find, in plain words. */
export const CONDITION_CHOICES: readonly { readonly id: string; readonly label: string }[] = [
  {
    id: "good",
    get label() {
      return t("admin.wizard.add_loan.good");
    },
  },
  {
    id: "fair",
    get label() {
      return t("admin.wizard.add_loan.fair");
    },
  },
  {
    id: "needs_conservation",
    get label() {
      return t("admin.wizard.add_loan.needs_conservation_not_fit_to_travel");
    },
  },
];

export const LOAN_STEPS: readonly WizardStep[] = Object.freeze([
  {
    key: "borrower",
    get question() {
      return t("admin.wizard.add_loan.who_is_borrowing_it");
    },
    get why() {
      return t("admin.wizard.add_loan.the_borrower_is_a_person_or");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "purpose",
    get question() {
      return t("admin.wizard.add_loan.why_is_it_being_borrowed");
    },
    get why() {
      return t("admin.wizard.add_loan.an_exhibit_research_or_a_photograph");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "dates",
    get question() {
      return t("admin.wizard.add_loan.from_when_until_when");
    },
    get why() {
      return t("admin.wizard.add_loan.the_loan_is_overdue_when_the");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "items",
    get question() {
      return t("admin.wizard.add_loan.which_items_are_going");
    },
    get why() {
      return t("admin.wizard.add_loan.each_item_gets_its_own_return");
    },
    required: true,
    allowNotSure: false,
  },
  {
    key: "condition",
    get question() {
      return t("admin.wizard.add_loan.what_condition_is_it_in_before");
    },
    get why() {
      return t("admin.wizard.add_loan.a_condition_check_made_now_is");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "value",
    get question() {
      return t("admin.wizard.add_loan.what_is_it_worth_and_who");
    },
    get why() {
      return t("admin.wizard.add_loan.the_value_is_for_the_insurance");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "terms",
    get question() {
      return t("admin.wizard.add_loan.are_there_conditions_of_the_loan");
    },
    get why() {
      return t("admin.wizard.add_loan.handling_display_lighting_or_credit_lines");
    },
    required: false,
    allowNotSure: true,
  },
  {
    key: "number",
    get question() {
      return t("admin.wizard.add_loan.what_is_the_loan_s_number");
    },
    get why() {
      return t("admin.wizard.add_loan.your_own_reference_like_2026_l");
    },
    required: true,
    allowNotSure: false,
  },
]);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT = /^(0|[1-9][0-9]{0,14})(\.[0-9]{1,2})?$/;

export function todayText(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${String(now.getFullYear())}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Stored answers read back, or undefined when they aren't this wizard's shape. */
export function decodeLoan(raw: unknown): LoanAnswers | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const a = raw as Record<string, unknown>;
  const text = (k: keyof LoanAnswers): string | undefined => {
    const v = a[k];
    if (v === undefined) return "";
    return typeof v === "string" ? v.slice(0, 5000) : undefined;
  };
  const out: Record<string, unknown> = { ...EMPTY };
  for (const k of Object.keys(EMPTY) as (keyof LoanAnswers)[]) {
    if (k === "items") continue;
    const v = text(k);
    if (v === undefined) return undefined;
    if (a[k] !== undefined) out[k] = v;
  }
  if (a.items !== undefined) {
    if (!Array.isArray(a.items)) return undefined;
    const items: { recordId: string; title: string }[] = [];
    for (const i of a.items as unknown[]) {
      if (typeof i !== "object" || i === null) return undefined;
      const { recordId, title } = i as Record<string, unknown>;
      if (typeof recordId !== "string" || typeof title !== "string") return undefined;
      items.push({ recordId: recordId.slice(0, 80), title: title.slice(0, 500) });
    }
    out.items = items.slice(0, 500);
  }
  return out as unknown as LoanAnswers;
}

/**
 * The loan the answers make, as `POST /api/loans` takes it: the server gives
 * it its ID and its organization, and refuses a loan that brings its own.
 */
export function loanBody(
  a: LoanAnswers,
  notSure: readonly string[],
  today: string,
): Record<string, unknown> {
  const asked = (key: string) => !notSure.includes(key);
  const loan: Record<string, unknown> = {
    direction: "out",
    number: a.number.trim(),
    agentId: a.agentId,
    beginOn: a.beginOn,
    endOn: a.endOn,
    status: "requested",
    statusOn: today,
    items: a.items.map((i) => ({ recordId: i.recordId })),
  };
  if (asked("purpose") && a.purpose.trim() !== "") loan.purpose = a.purpose.trim();
  if (asked("value")) {
    if (a.amount.trim() !== "") {
      loan.valuation = { amount: a.amount.trim(), currency: a.currency.trim().toUpperCase() };
    }
    if (a.insurance.trim() !== "") loan.insurance = a.insurance.trim();
  }
  if (asked("terms")) {
    if (a.terms.trim() !== "") loan.terms = a.terms.trim();
    if (a.authorisedBy.trim() !== "") loan.authorisedBy = a.authorisedBy.trim();
  }
  return loan;
}

/** The condition check made for each item going out, as `POST /api/records/:id/condition-checks` takes it; none when "not sure" or unanswered. */
export function conditionChecks(
  a: LoanAnswers,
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
      reason: "loan_out",
      loanId,
      ...(a.conditionNote.trim() === "" ? {} : { note: a.conditionNote.trim() }),
    },
  }));
}

/** What a step's answer reads as in the review, "" when unanswered. */
export function loanAnswerText(step: WizardStep, a: LoanAnswers): string {
  switch (step.key) {
    case "borrower":
      return a.agentId === "" ? "" : a.agentLabel || a.agentId;
    case "purpose":
      return a.purpose.trim();
    case "dates":
      return DAY.test(a.beginOn) && DAY.test(a.endOn)
        ? t("admin.wizard.add_loan.begin_on_to_end_on", { beginOn: a.beginOn, endOn: a.endOn })
        : "";
    case "items":
      return a.items.map((i) => i.title || i.recordId).join("; ");
    case "value":
      return [
        a.amount.trim() === "" ? "" : `${a.amount.trim()} ${a.currency.trim().toUpperCase()}`,
        a.insurance.trim() === "" ? "" : `${t("wizard.add_loan.insurance")}: ${a.insurance.trim()}`,
      ]
        .filter((s) => s !== "")
        .join("; ");
    case "condition":
      return a.condition === "" || a.checkedBy.trim() === ""
        ? ""
        : t("admin.wizard.add_loan.find_checked_by_checked_by", {
            find: CONDITION_CHOICES.find((c) => c.id === a.condition)?.label ?? a.condition,
            checkedBy: a.checkedBy.trim(),
          });
    case "terms":
      return [
        a.terms.trim(),
        a.authorisedBy.trim() === ""
          ? ""
          : `${t("wizard.add_loan.authorised_by")}: ${a.authorisedBy.trim()}`,
      ]
        .filter((s) => s !== "")
        .join("; ");
    case "number":
      return a.number.trim();
    default:
      return "";
  }
}

export function DayInput(props: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (v: string) => void;
}) {
  return (
    <label className={ui.field}>
      <span className={ui.label}>{props.label}</span>
      <input
        className={ui.input}
        type="date"
        value={props.value}
        onChange={(event) => {
          props.onChange(event.target.value);
        }}
      />
    </label>
  );
}

export function AddLoan(props: { readonly siteId: string; readonly draftId?: string | null }) {
  const { siteId } = props;
  const navigate = useNavigate();
  const me = useMe();
  const abilities = useSiteAbilities(siteId);
  const start = useStartItem(siteId, props.draftId);
  if (abilities.isPending || me.isPending || start.pending)
    return <p role="status">{t("common.loading")}</p>;
  const organizationId = me.data?.organizationId;
  if (
    organizationId === undefined ||
    abilities.data === undefined ||
    abilities.data.createKinds.length === 0
  ) {
    return (
      <>
        <h1 className={styles.pageTitle}>{t("wizard.add_loan.title")}</h1>
        <Note tone="blue">{t("wizard.add_loan.no_rights")}</Note>
      </>
    );
  }
  return (
    <Wizard<LoanAnswers>
      siteId={siteId}
      wizard={ADD_LOAN}
      title={t("wizard.add_loan.title")}
      lead={t("wizard.add_loan.lead")}
      steps={LOAN_STEPS}
      initial={start.item === undefined ? EMPTY : { ...EMPTY, items: [start.item] }}
      again={EMPTY}
      draftId={props.draftId ?? undefined}
      decode={decodeLoan}
      encode={(a) => ({ ...a, items: a.items.map((i) => ({ ...i })) })}
      label={(a) => a.number.trim() || a.agentLabel || t("admin.wizard.add_loan.a_new_loan")}
      renderStep={(step, a, set) => {
        switch (step.key) {
          case "borrower":
            return (
              <>
                {a.agentId === "" ? null : (
                  <p>
                    {t("wizard.add_loan.chosen")} <strong>{a.agentLabel || a.agentId}</strong>
                  </p>
                )}
                <CatalogPicker
                  label={t("wizard.add_loan.find_borrower")}
                  want="agent"
                  verb={t("admin.wizard.add_loan.choose")}
                  onChoose={(hit) => {
                    set({ ...a, agentId: hit.recordId, agentLabel: hit.title });
                  }}
                />
              </>
            );
          case "purpose":
            return (
              <TextInput
                label={t("wizard.add_loan.purpose")}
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
                  label={t("wizard.add_loan.goes_out")}
                  value={a.beginOn}
                  onChange={(v) => {
                    set({ ...a, beginOn: v });
                  }}
                />
                <DayInput
                  label={t("wizard.add_loan.due_back")}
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
                  <ul aria-label={t("wizard.add_loan.items_aria")}>
                    {a.items.map((i) => (
                      <li key={i.recordId}>
                        {i.title || i.recordId}{" "}
                        <Button
                          variant="link"
                          aria-label={t("admin.wizard.add_loan.take_title_off_the_loan", {
                            title: i.title || i.recordId,
                          })}
                          onPress={() => {
                            set({ ...a, items: a.items.filter((x) => x.recordId !== i.recordId) });
                          }}
                        >
                          {t("wizard.add_loan.remove")}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                <BookedNoteLazy
                  recordIds={a.items.map((i) => i.recordId)}
                  from={a.beginOn}
                  to={a.endOn}
                  nameOf={(id) => a.items.find((i) => i.recordId === id)?.title ?? id}
                />
                <CatalogPicker
                  label={t("wizard.add_loan.find_item")}
                  want="record"
                  verb={t("admin.wizard.add_loan.add")}
                  onChoose={(hit) => {
                    if (a.items.some((i) => i.recordId === hit.recordId)) return;
                    set({
                      ...a,
                      items: [...a.items, { recordId: hit.recordId, title: hit.title }],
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
                  maxLength={2000}
                  multiline
                />
              </>
            );
          case "value":
            return (
              <>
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
                <TextInput
                  label={t("wizard.add_loan.insurance")}
                  help={t("wizard.add_loan.insurance_help")}
                  value={a.insurance}
                  onChange={(v) => {
                    set({ ...a, insurance: v });
                  }}
                  maxLength={2000}
                  multiline
                />
              </>
            );
          case "terms":
            return (
              <>
                <TextInput
                  label={t("wizard.add_loan.conditions")}
                  value={a.terms}
                  onChange={(v) => {
                    set({ ...a, terms: v });
                  }}
                  maxLength={2000}
                  multiline
                />
                <TextInput
                  label={t("wizard.add_loan.authorised_by")}
                  help={t("wizard.add_loan.authorised_help")}
                  value={a.authorisedBy}
                  onChange={(v) => {
                    set({ ...a, authorisedBy: v });
                  }}
                  maxLength={200}
                />
              </>
            );
          default:
            return (
              <TextInput
                label={t("wizard.add_loan.number")}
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
      answerText={(step, a) => {
        // A required step with a half answer counts as unanswered, so the review says so.
        if (step.key === "dates" && a.beginOn !== "" && a.endOn !== "" && a.endOn < a.beginOn) {
          return "";
        }
        if (step.key === "value" && a.amount.trim() !== "" && !AMOUNT.test(a.amount.trim())) {
          return "";
        }
        return loanAnswerText(step, a);
      }}
      checkDuplicates={async (a) => {
        const number = a.number.trim().toLowerCase();
        if (number === "") return [];
        const reply = await api<{ loans: readonly LoanView[] }>("/api/loans");
        return reply.loans
          .filter(
            (v) => v.loan.direction === "out" && v.loan.number.trim().toLowerCase() === number,
          )
          .map((v): PossibleDuplicate => ({
            id: v.loan.id,
            title: t("admin.wizard.add_loan.loan_number", { number: v.loan.number }),
            href: `/loans/${v.loan.id}`,
          }));
      }}
      fullForm={() => {
        void navigate("/loans");
      }}
      save={async (a, notSure) => {
        const saved = await api<LoanView>("/api/loans", {
          method: "POST",
          body: { loan: loanBody(a, notSure, todayText()) },
        });
        // The loan is saved; a check that fails now is said so, never retried
        // by saving the loan again (it would be a second loan).
        let failed = 0;
        for (const c of conditionChecks(a, notSure, saved.loan.id, todayText())) {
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
          title: t("admin.wizard.add_loan.loan_number_2", { number: saved.loan.number }),
          href: `/loans/${saved.loan.id}`,
          after: (
            <p>
              <TextLink href={`/loans/${saved.loan.id}/agreement`}>
                {t("admin.loans.steps.agreement")}
              </TextLink>
            </p>
          ),
          ...(failed === 0
            ? {}
            : {
                madeWhat: t("admin.wizard.add_loan.a_loan_request_n_condition_checks", { failed }),
              }),
        };
      }}
      madeWhat={t("admin.wizard.add_loan.a_loan_request")}
      saveLabel={t("admin.wizard.add_loan.save_the_loan_request")}
    />
  );
}
