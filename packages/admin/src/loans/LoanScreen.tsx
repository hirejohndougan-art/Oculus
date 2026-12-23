/**
 * One loan (T-076b2): its period and state, each item with where it is and
 * how it was settled, what the move log says no longer fits, fit-to-move
 * warnings, its history, and for people who may change it the "never sent"
 * and "never received" marks. A restricted loan (D-196) has no lender or
 * borrower, valuation, insurance, terms or notes and says so. Only the
 * server decides what a person may do: a refusal is shown in words.
 */
import { LoanItemActionsLazy, LoanStepsLazy } from "./lazy";
import { LoanPoliciesLazy } from "../conservation/lazy";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router";
import { ApiError, problemText } from "../api";
import { dayText } from "../accessions/model";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import styles from "../records/Records.module.css";
import { Said } from "./focus";
import { PhasePill, LOANS_NOT_PERMITTED } from "./Loans";
import {
  RESTRICTED_NOTE,
  SETTLED_LABELS,
  directionText,
  valuationText,
  type LoanBody,
  type LoanDetail,
  type LoanItem,
  loanForSave,
  type LoanItemState,
  type LoanView,
  type OnSaid,
} from "./model";
import {
  LOANS_KEY,
  OVERDUE_KEY,
  loanHistoryKey,
  loanKey,
  saveLoan,
  useLoan,
  useLoanHistory,
  useLoans,
  useRecordTitles,
} from "./queries";
import { t } from "../i18n";

export { loanForSave };

const NOT_THERE = () => t("admin.loans.loan_screen.a_record_you_can_t_open");

/** The items with `recordId` marked never sent or never received. */
export function markedNever(loan: LoanBody, recordId: string): readonly LoanItem[] {
  return loan.items.map((item) =>
    item.recordId !== recordId
      ? item
      : loan.direction === "out"
        ? { ...item, notSent: true }
        : { ...item, notReceived: true },
  );
}

function Summary(props: {
  readonly detail: LoanDetail;
  readonly names: ReadonlyMap<string, string | null>;
}) {
  const { loan } = props.detail;
  const rows: [string, string][] = [
    [
      t("admin.loans.loan_screen.period"),
      t("admin.loans.loan_screen.begin_on_to_end_on", {
        beginOn: dayText(loan.beginOn),
        endOn: dayText(loan.endOn),
      }),
    ],
    [
      t("admin.loans.loan_screen.agreement"),
      t("admin.loans.loan_screen.status_since_status_on", {
        status: loan.status,
        statusOn: dayText(loan.statusOn),
      }),
    ],
  ];
  if (loan.purpose !== undefined) rows.push([t("admin.loans.loan_screen.purpose"), loan.purpose]);
  if (loan.restricted !== true) {
    const who =
      loan.agentId === undefined ? undefined : (props.names.get(loan.agentId) ?? NOT_THERE());
    if (who !== undefined)
      rows.push([
        loan.direction === "in"
          ? t("admin.loans.loan_screen.lender")
          : t("admin.loans.loan_screen.borrower"),
        who,
      ]);
    if (loan.valuation !== undefined)
      rows.push([t("admin.loans.loan_screen.valued_at"), valuationText(loan.valuation)]);
    if (loan.insurance !== undefined)
      rows.push([t("admin.loans.loan_screen.insurance"), loan.insurance]);
    if (loan.terms !== undefined) rows.push([t("admin.loans.loan_screen.terms"), loan.terms]);
    if (loan.authorisedBy !== undefined) {
      rows.push([
        t("admin.loans.loan_screen.authorised_by"),
        `${loan.authorisedBy}${loan.authorisedOn === undefined ? "" : `, ${dayText(loan.authorisedOn)}`}`,
      ]);
    }
    if (loan.note !== undefined) rows.push([t("admin.loans.loan_screen.note"), loan.note]);
  }
  return (
    <dl className={styles.panel}>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function itemText(state: LoanItemState, direction: string): string {
  if (state.settledBy !== null) return SETTLED_LABELS[state.settledBy] ?? state.settledBy;
  if (state.out) {
    return direction === "out"
      ? t("admin.loans.loan_screen.out_with_the_borrower_what", {
          what:
            state.dueBack === null
              ? ""
              : `, ${t("admin.loans.loan_screen.due_back_due_back", { dueBack: dayText(state.dueBack) })}`,
        })
      : t("admin.loans.loan_screen.here_borrowed");
  }
  return direction === "out"
    ? t("admin.loans.loan_screen.not_sent_yet")
    : t("admin.loans.loan_screen.not_arrived_yet");
}

/** The loan that continues `recordId`'s item of loan `id`, among those the person may see. */
export function continuedBy(
  known: readonly LoanView[] | undefined,
  id: string,
  recordId: string,
): string | null {
  return (
    known?.find((v) =>
      v.loan.items.some((i) => i.recordId === recordId && i.continuesLoanId === id),
    )?.loan.id ?? null
  );
}

/**
 * The loan before or after this one, by number and linked when it is in the
 * person's own loan book; else only that there is an earlier one.
 */
function OtherLoan(props: {
  readonly known: readonly LoanView[] | undefined;
  readonly id: string | null;
  readonly words: "continues" | "continued";
}) {
  const number = props.known?.find((v) => v.loan.id === props.id)?.loan.number;
  if (number === undefined || props.id === null) {
    return props.words === "continues" ? (
      <>{t("admin.loans.loan_screen.continues_unseen")}</>
    ) : null;
  }
  return (
    <TextLink href={`/loans/${props.id}`}>
      {t(`admin.loans.loan_screen.${props.words}`, { number })}
    </TextLink>
  );
}

export function LoanScreen() {
  const { loanId = "" } = useParams();
  const book = useLoans();
  const loan = useLoan(loanId);
  const [showHistory, setShowHistory] = useState(false);
  const history = useLoanHistory(loanId, showHistory);
  const detail = loan.data;
  const titles = useRecordTitles([
    ...(detail?.loan.items.map((i) => i.recordId) ?? []),
    ...(detail?.loan.agentId === undefined ? [] : [detail.loan.agentId]),
  ]);
  const [asked, setAsked] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // What was just saved, on the loan it was saved on: a renewal opens the new one.
  const [said, setSaid] = useState<{ readonly loanId: string; readonly text: string }>();
  const onSaid: OnSaid = (id, text) => {
    setSaid({ loanId: id, text });
  };
  // Asking first swaps the button for its answers, so the focus goes with it.
  const answer = useRef<string | null>(null);
  useEffect(() => {
    const id = asked ?? answer.current;
    if (id !== null) document.getElementById(`never-${id}`)?.focus();
    answer.current = asked;
  }, [asked]);
  const queries = useQueryClient();

  async function mark(recordId: string, name: string) {
    if (detail === undefined) return;
    setBusy(true);
    setProblem(null);
    try {
      await saveLoan(
        loanId,
        loanForSave(detail.loan, markedNever(detail.loan, recordId)),
        detail.version,
      );
      setAsked(null);
      await Promise.all([
        queries.invalidateQueries({ queryKey: loanKey(loanId) }),
        queries.invalidateQueries({ queryKey: loanHistoryKey(loanId) }),
        queries.invalidateQueries({ queryKey: LOANS_KEY }),
        queries.invalidateQueries({ queryKey: OVERDUE_KEY }),
      ]);
      onSaid(loanId, t(`admin.loans.said.never_${detail.loan.direction}`, { name }));
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.status === 412
          ? t("admin.loans.loan_screen.someone_saved_this_loan_since_you")
          : problemText(error),
      );
    } finally {
      setBusy(false);
    }
  }

  if (detail === undefined) {
    if (loan.error === null) return <p role="status">{t("admin.loans.loan_screen.loading")}</p>;
    const missing = loan.error instanceof ApiError && loan.error.status === 404;
    return (
      <>
        <h1 className={frame.pageTitle}>{t("admin.loans.loan_screen.loan")}</h1>
        <Note tone="amber" alert>
          {missing
            ? t("admin.loans.loan_screen.there_is_no_such_loan")
            : loan.error instanceof ApiError && loan.error.status === 403
              ? LOANS_NOT_PERMITTED()
              : problemText(loan.error)}
        </Note>
        <TextLink href="/loans">{t("admin.loans.loan_screen.back_to_the_loan_book")}</TextLink>
      </>
    );
  }
  const manages = !detail.restricted;
  const whole = detail.loan;
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>
            {t("admin.loans.loan_screen.loan_number", { number: whole.number })}
          </h1>
          <p className={frame.lead}>
            {directionText(whole.direction)} <PhasePill phase={detail.state.phase} />
          </p>
        </div>
        <TextLink href="/loans">{t("admin.loans.loan_screen.back_to_the_loan_book")}</TextLink>
      </div>
      <Said>{said?.loanId === loanId ? said.text : ""}</Said>
      {detail.restricted ? <Note tone="blue">{RESTRICTED_NOTE()}</Note> : null}
      {detail.state.problems.length > 0 ? (
        <Note tone="amber">
          {t("admin.loans.loan_screen.this_loan_no_longer_fits_the", {
            problems: detail.state.problems.length,
            problem: detail.state.problems.map((p) => p.message).join(" "),
          })}
        </Note>
      ) : null}
      <Summary detail={detail} names={titles} />
      {manages ? (
        <LoanStepsLazy
          key={`${loanId} ${String(detail.version)}`}
          detail={detail}
          onSaid={onSaid}
        />
      ) : null}
      {/* The insurance policies naming it (T-170d2), for people with Finances for them. */}
      <LoanPoliciesLazy loanId={whole.id} />
      {detail.fitWarnings.length > 0 ? (
        <Note tone="amber">
          {detail.fitWarnings
            .map(
              (w) =>
                `${titles.get(w.recordId) ?? NOT_THERE()}: ${
                  w.because === "unfit"
                    ? t("admin.loans.loan_screen.its_last_condition_check_says_it")
                    : w.because === "stale"
                      ? t("admin.loans.loan_screen.its_last_condition_check_is_out")
                      : t("admin.loans.loan_screen.it_has_no_condition_check")
                }.`,
            )
            .join(" ")}
        </Note>
      ) : null}
      {problem === null ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <h2 className={styles.sectionTitle}>{t("admin.loans.loan_screen.items")}</h2>
      <div className={styles.tableWrap}>
        <table className={`${styles.table} ${styles.cardTable}`}>
          <caption>{t("admin.loans.loan_screen.items_on_this_loan_and")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("admin.loans.loan_screen.record")}</th>
              <th scope="col">{t("admin.loans.loan_screen.where_it_stands")}</th>
              <th scope="col">{t("admin.loans.loan_screen.moves")}</th>
              {manages ? <th scope="col">{t("admin.loans.loan_screen.action")}</th> : null}
            </tr>
          </thead>
          <tbody>
            {detail.state.items.map((item) => {
              const theirs = whole.items.find((i) => i.recordId === item.recordId)?.lenderNumber;
              const name = titles.get(item.recordId) ?? NOT_THERE();
              const never =
                whole.direction === "out"
                  ? t("admin.loans.loan_screen.never_sent")
                  : t("admin.loans.loan_screen.never_received");
              const canMark =
                manages &&
                item.settledBy === null &&
                item.started === null &&
                item.continues === null;
              return (
                <tr key={item.recordId}>
                  <td>
                    {name}
                    {theirs === undefined ? null : (
                      <div className={styles.meta}>
                        {t("admin.loans.loan_screen.lender_number", { number: theirs })}
                      </div>
                    )}
                  </td>
                  <td data-label={t("admin.loans.loan_screen.where_it_stands")}>
                    {itemText(item, whole.direction)}
                    {item.settledBy !== "renewed" ? null : (
                      <div className={styles.meta}>
                        <OtherLoan
                          known={book.data?.loans}
                          id={continuedBy(book.data?.loans, whole.id, item.recordId)}
                          words="continued"
                        />
                      </div>
                    )}
                    {item.movedSince ? (
                      <div className={styles.meta}>
                        {t("admin.loans.loan_screen.it_moved_again_after_its")}
                      </div>
                    ) : null}
                    {!item.dueMatchesLoan ? (
                      <div className={styles.meta}>
                        {t("admin.loans.loan_screen.its_due_date_in_the")}
                      </div>
                    ) : null}
                  </td>
                  <td data-label={t("admin.loans.loan_screen.moves")}>
                    {item.continues !== null ? (
                      <OtherLoan known={book.data?.loans} id={item.continues} words="continues" />
                    ) : item.started === null ? (
                      t("admin.loans.loan_screen.none_yet")
                    ) : (
                      dayText(item.started.movedOn)
                    )}
                    {item.ended === null
                      ? ""
                      : `, ${t("admin.loans.loan_screen.then_moved_on", { movedOn: dayText(item.ended.movedOn) })}`}
                  </td>
                  {manages ? (
                    <td className={styles.cardActions}>
                      <LoanItemActionsLazy
                        key={detail.version}
                        detail={detail}
                        item={item}
                        name={name}
                        onSaid={onSaid}
                      />
                      {!canMark ? null : asked === item.recordId ? (
                        <div className={styles.actions}>
                          <Button
                            id={`never-${item.recordId}`}
                            variant="secondary"
                            isDisabled={busy}
                            onPress={() => void mark(item.recordId, name)}
                          >
                            {t("admin.loans.loan_screen.yes_mark_name_as_never", { name, never })}
                          </Button>
                          <Button
                            variant="link"
                            onPress={() => {
                              setAsked(null);
                            }}
                          >
                            {t("admin.loans.loan_screen.cancel")}
                          </Button>
                        </div>
                      ) : (
                        <Button
                          id={`never-${item.recordId}`}
                          variant="link"
                          onPress={() => {
                            setAsked(item.recordId);
                          }}
                        >
                          {t("admin.loans.loan_screen.mark_name_as_never", { name, never })}
                        </Button>
                      )}
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h2 className={styles.sectionTitle}>{t("admin.loans.loan_screen.history")}</h2>
      {!showHistory ? (
        <Button
          variant="secondary"
          onPress={() => {
            setShowHistory(true);
          }}
        >
          {t("admin.loans.loan_screen.show_history")}
        </Button>
      ) : history.data === undefined ? (
        history.error === null ? (
          <p role="status">{t("admin.loans.loan_screen.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(history.error)}
          </Note>
        )
      ) : (
        <ol aria-label={t("admin.loans.loan_screen.saved_versions_oldest_first")}>
          {history.data.versions.map((v) => (
            <li key={v.version}>
              {t("admin.loans.loan_screen.version_version_status_saved_saved_at", {
                version: v.version,
                status: v.loan.status,
                savedAt: dayText(v.savedAt.slice(0, 10)),
              })}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
