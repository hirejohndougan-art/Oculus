/**
 * The loan screens (mockup Loans, T-076b2): the loan book, the overdue list
 * with each loan's unsettled items and problems, and the report of moves no
 * loan explains, side by side so one can be read against the other. A loan
 * a person may view but not edit is **restricted** (D-196): no lender or
 * borrower, valuation or insurance, and the screens say so.
 */
import { useState } from "react";
import { NavLink } from "react-router";
import { ApiError, problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import { dayText } from "../accessions/model";
import {
  PHASE_LABELS,
  PHASE_TONES,
  REASON_LABELS,
  RESTRICTED_NOTE,
  directionText,
  type LoanMove,
  type LoanState,
  type LoanView,
} from "./model";
import { useLoans, useOverdue, useRecordTitles, useUnexplained } from "./queries";
import { EmptyPicture } from "../icons/EmptyPicture";
import { t } from "../i18n";
import { AreaWizards } from "../wizard/AreaWizards";

export const LOANS_NOT_PERMITTED = () => t("admin.loans.loans.you_can_t_see_loans_you");

export function PhasePill(props: { readonly phase: string }) {
  const tone = PHASE_TONES[props.phase] ?? "gray";
  return (
    <span className={`${styles.pill} ${styles[tone]}`}>
      {PHASE_LABELS[props.phase] ?? props.phase}
    </span>
  );
}

export function failure(error: unknown) {
  return (
    <Note tone="amber" alert>
      {error instanceof ApiError && error.status === 403
        ? LOANS_NOT_PERMITTED()
        : problemText(error)}
    </Note>
  );
}

export function Tabs() {
  return (
    <nav aria-label={t("admin.loans.loans.loan_screens")} className={styles.actions}>
      <NavLink className={styles.pageTab} to="/loans" end>
        {t("admin.loans.loans.loan_book")}
      </NavLink>
      <NavLink className={styles.pageTab} to="/loans/overdue">
        {t("admin.loans.loans.overdue")}
      </NavLink>
      <NavLink className={styles.pageTab} to="/loans/due">
        {t("admin.loans.due.title")}
      </NavLink>
      <NavLink className={styles.pageTab} to="/loans/unexplained">
        {t("admin.loans.loans.unexplained_moves")}
      </NavLink>
    </nav>
  );
}

export function Heading(props: { readonly title: string; readonly lead: string }) {
  return (
    <div className={styles.header}>
      <div>
        <h1 className={frame.pageTitle}>{props.title}</h1>
        <p className={frame.lead}>{props.lead}</p>
      </div>
    </div>
  );
}

/** Whether any loan on a screen is restricted: said once, in words. */
function restrictedNote(loans: readonly { readonly loan: { readonly restricted?: true } }[]) {
  return loans.some((l) => l.loan.restricted === true) ? (
    <Note tone="blue">{RESTRICTED_NOTE()}</Note>
  ) : null;
}

export function LoanBook() {
  const loans = useLoans();
  const [words, setWords] = useState("");
  const [phase, setPhase] = useState("");
  const all = loans.data?.loans ?? [];
  const shown = all.filter((v) => {
    if (phase !== "" && v.state.phase !== phase) return false;
    const text = `${v.loan.number} ${v.loan.purpose ?? ""}`.toLocaleLowerCase();
    return words
      .toLocaleLowerCase()
      .split(/\s+/)
      .filter((w) => w !== "")
      .every((w) => text.includes(w));
  });
  return (
    <>
      <Heading
        title={t("admin.loans.loans.loans")}
        lead={t("admin.loans.loans.objects_borrowed_from_others_and")}
      />
      {loans.data === undefined ? null : <AreaWizards home="loans" />}
      <Tabs />
      {loans.error === null ? null : failure(loans.error)}
      {restrictedNote(all)}
      {all.length === 0 ? null : (
        <div
          className={styles.filters}
          role="search"
          aria-label={t("admin.loans.loans.filter_loans")}
        >
          <div className={styles.search}>
            <TextInput
              className={styles.searchField}
              label={t("admin.loans.loans.number_or_purpose")}
              value={words}
              maxLength={200}
              onChange={setWords}
            />
          </div>
          <Choice
            label={t("admin.loans.loans.where_it_stands")}
            value={phase}
            options={[
              { id: "", label: t("admin.loans.loans.any") },
              ...Object.entries(PHASE_LABELS).map(([id, label]) => ({ id, label })),
            ]}
            onChange={setPhase}
          />
        </div>
      )}
      {loans.data === undefined ? (
        loans.error === null ? (
          <p role="status">{t("admin.loans.loans.loading")}</p>
        ) : null
      ) : all.length === 0 ? (
        <>
          <EmptyPicture icons={["steamer-trunk", "picture-frame", "accession-tag"]} />
          <p className={styles.empty}>{t("admin.loans.loans.no_loans_yet")}</p>
        </>
      ) : shown.length === 0 ? (
        <p className={styles.empty}>{t("admin.loans.loans.no_loans_match_these_filters")}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={`${styles.table} ${styles.cardTable}`}>
            <caption>{t("admin.loans.loans.loans_by_number")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("admin.loans.loans.loan")}</th>
                <th scope="col">{t("admin.loans.loans.direction")}</th>
                <th scope="col">{t("admin.loans.loans.period")}</th>
                <th scope="col">{t("admin.loans.loans.items")}</th>
                <th scope="col">{t("admin.loans.loans.where_it_stands")}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((v) => (
                <LoanRow key={v.loan.id} view={v} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function LoanRow(props: { readonly view: LoanView }) {
  const { loan, state } = props.view;
  return (
    <tr>
      <td>
        <TextLink href={`/loans/${loan.id}`}>{loan.number}</TextLink>
        {loan.purpose === undefined ? null : <div className={styles.meta}>{loan.purpose}</div>}
      </td>
      <td>{directionText(loan.direction)}</td>
      <td>
        {t("admin.loans.loans.begin_on_to_end_on", {
          beginOn: dayText(loan.beginOn),
          endOn: dayText(loan.endOn),
        })}
      </td>
      <td>
        {t("admin.loans.loans.n_items", { items: loan.items.length })}
        {state.unsettled.length > 0 && state.phase !== "unknown"
          ? `, ${t("admin.loans.loans.unsettled_number_not_settled", { unsettled: state.unsettled.length })}`
          : ""}
      </td>
      <td>
        <PhasePill phase={state.phase} />
        {loan.restricted === true ? (
          <div className={styles.meta}>{t("admin.loans.loans.restricted_view")}</div>
        ) : null}
      </td>
    </tr>
  );
}

function OverdueRow(props: {
  readonly state: LoanState;
  readonly titles: ReadonlyMap<string, string | null>;
}) {
  const { state, titles } = props;
  return (
    <tr>
      <td>
        <TextLink href={`/loans/${state.loan.id}`}>{state.loan.number}</TextLink>
        <div className={styles.meta}>{directionText(state.loan.direction)}</div>
      </td>
      <td>{t("admin.loans.loans.was_due_end_on", { endOn: dayText(state.loan.endOn) })}</td>
      <td>
        <ul>
          {state.unsettled.map((id) => (
            <li key={id}>{titles.get(id) ?? t("admin.loans.loans.a_record_you_can_t")}</li>
          ))}
        </ul>
        {state.items.some((i) => i.movedSince) ? (
          <div className={styles.meta}>{t("admin.loans.loans.an_item_moved_after_its")}</div>
        ) : null}
      </td>
      <td>
        <PhasePill phase={state.phase} />
        {state.problems.length > 0 ? (
          <div className={styles.meta}>
            {t("admin.loans.loans.n_problems_with_its_links_open", {
              problems: state.problems.length,
            })}
          </div>
        ) : null}
      </td>
    </tr>
  );
}

function MoveRows(props: {
  readonly moves: readonly LoanMove[];
  readonly titles: ReadonlyMap<string, string | null>;
}) {
  return (
    <>
      {props.moves.map((m) => (
        <tr key={m.id}>
          <td>{props.titles.get(m.recordId) ?? t("admin.loans.loans.a_record_you_can_t")}</td>
          <td>{REASON_LABELS[m.reason] ?? m.reason}</td>
          <td>{dayText(m.movedOn)}</td>
        </tr>
      ))}
    </>
  );
}

export function OverdueLoans() {
  const overdue = useOverdue();
  const unexplained = useUnexplained();
  const states = overdue.data?.loans ?? [];
  const moves = unexplained.data;
  // Only what this screen names: the unexplained moves are only counted here (S-1802).
  const titles = useRecordTitles(states.flatMap((s) => s.unsettled));
  const count =
    moves === undefined
      ? 0
      : moves.departures.length + moves.loanOutMoves.length + moves.arrivals.length;
  return (
    <>
      <Heading
        title={t("admin.loans.loans.overdue_loans")}
        lead={t("admin.loans.loans.agreed_loans_past_their_end")}
      />
      <Tabs />
      {overdue.error === null ? null : failure(overdue.error)}
      {restrictedNote(states)}
      {overdue.data === undefined ? (
        overdue.error === null ? (
          <p role="status">{t("admin.loans.loans.loading")}</p>
        ) : null
      ) : states.length === 0 ? (
        <p className={styles.empty}>{t("admin.loans.loans.nothing_is_overdue")}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={`${styles.table} ${styles.cardTable}`}>
            <caption>{t("admin.loans.loans.overdue_loans_and_what_is")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("admin.loans.loans.loan")}</th>
                <th scope="col">{t("admin.loans.loans.due")}</th>
                <th scope="col">{t("admin.loans.loans.not_settled")}</th>
                <th scope="col">{t("admin.loans.loans.where_it_stands")}</th>
              </tr>
            </thead>
            <tbody>
              {states.map((s) => (
                <OverdueRow key={s.loan.id} state={s} titles={titles} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h2 className={styles.sectionTitle}>{t("admin.loans.loans.moves_no_loan_explains")}</h2>
      {moves === undefined ? (
        // Not read is never said as none (S-1802).
        unexplained.error === null ? (
          <p role="status">{t("admin.loans.loans.loading")}</p>
        ) : (
          failure(unexplained.error)
        )
      ) : count === 0 ? (
        <p className={styles.empty}>{t("admin.loans.loans.every_departure_arrival_and_loan")}</p>
      ) : (
        <p className={styles.meta}>
          {t("admin.loans.loans.n_moves_see_unexplained_moves", { count })}
        </p>
      )}
    </>
  );
}

export function UnexplainedMoves() {
  const unexplained = useUnexplained();
  const moves = unexplained.data;
  const titles = useRecordTitles(
    moves === undefined
      ? []
      : [...moves.departures, ...moves.loanOutMoves, ...moves.arrivals].map((m) => m.recordId),
  );
  const groups: [string, string, readonly LoanMove[]][] =
    moves === undefined
      ? []
      : [
          [
            t("admin.loans.loans.borrowed_records_that_left"),
            t("admin.loans.loans.sent_back_to_a_lender_with"),
            moves.departures,
          ],
          [
            t("admin.loans.loans.records_sent_out_with_no_loan"),
            t("admin.loans.loans.a_loan_out_move_that_no"),
            moves.loanOutMoves,
          ],
          [
            t("admin.loans.loans.borrowed_records_that_arrived"),
            t("admin.loans.loans.brought_into_our_care_in_a"),
            moves.arrivals,
          ],
        ];
  return (
    <>
      <Heading
        title={t("admin.loans.loans.unexplained_moves")}
        lead={t("admin.loans.loans.arrivals_departures_and_loans_out")}
      />
      <Tabs />
      {unexplained.error === null ? null : failure(unexplained.error)}
      {moves === undefined ? (
        unexplained.error === null ? (
          <p role="status">{t("admin.loans.loans.loading")}</p>
        ) : null
      ) : (
        groups.map(([title, lead, list]) => (
          <section key={title} aria-label={title}>
            <h2 className={styles.sectionTitle}>{title}</h2>
            <p className={styles.meta}>{lead}</p>
            {list.length === 0 ? (
              <p className={styles.empty}>{t("admin.loans.loans.none")}</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <caption>{title}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("admin.loans.loans.record")}</th>
                      <th scope="col">{t("admin.loans.loans.what_happened")}</th>
                      <th scope="col">{t("admin.loans.loans.on")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <MoveRows moves={list} titles={titles} />
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))
      )}
    </>
  );
}
