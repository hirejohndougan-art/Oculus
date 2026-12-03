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

export const LOANS_NOT_PERMITTED = "You can't see loans: you need to view records on a site.";

export function PhasePill(props: { readonly phase: string }) {
  const tone = PHASE_TONES[props.phase] ?? "gray";
  return (
    <span className={`${styles.pill} ${styles[tone]}`}>
      {PHASE_LABELS[props.phase] ?? props.phase}
    </span>
  );
}

function failure(error: unknown) {
  return (
    <Note tone="amber" alert>
      {error instanceof ApiError && error.status === 403 ? LOANS_NOT_PERMITTED : problemText(error)}
    </Note>
  );
}

function Tabs() {
  return (
    <nav aria-label="Loan screens" className={styles.actions}>
      <NavLink className={frame.navLink} to="/loans" end>
        Loan book
      </NavLink>
      <NavLink className={frame.navLink} to="/loans/overdue">
        Overdue
      </NavLink>
      <NavLink className={frame.navLink} to="/loans/unexplained">
        Unexplained moves
      </NavLink>
    </nav>
  );
}

function Heading(props: { readonly title: string; readonly lead: string }) {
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
    <Note tone="blue">{RESTRICTED_NOTE}</Note>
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
        title="Loans"
        lead="Objects borrowed from others and lent to others. A loan is over when every item on it is settled."
      />
      <Tabs />
      {loans.error === null ? null : failure(loans.error)}
      {restrictedNote(all)}
      {all.length === 0 ? null : (
        <div className={styles.filters} role="search" aria-label="Filter loans">
          <div className={styles.search}>
            <TextInput
              className={styles.searchField}
              label="Number or purpose"
              value={words}
              maxLength={200}
              onChange={setWords}
            />
          </div>
          <Choice
            label="Where it stands"
            value={phase}
            options={[
              { id: "", label: "Any" },
              ...Object.entries(PHASE_LABELS).map(([id, label]) => ({ id, label })),
            ]}
            onChange={setPhase}
          />
        </div>
      )}
      {loans.data === undefined ? (
        loans.error === null ? (
          <p role="status">Loading…</p>
        ) : null
      ) : all.length === 0 ? (
        <>
          <EmptyPicture icons={["steamer-trunk", "picture-frame", "accession-tag"]} />
          <p className={styles.empty}>No loans yet.</p>
        </>
      ) : shown.length === 0 ? (
        <p className={styles.empty}>No loans match these filters.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption>Loans, by number</caption>
            <thead>
              <tr>
                <th scope="col">Loan</th>
                <th scope="col">Direction</th>
                <th scope="col">Period</th>
                <th scope="col">Items</th>
                <th scope="col">Where it stands</th>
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
      <td>{`${dayText(loan.beginOn)} to ${dayText(loan.endOn)}`}</td>
      <td>
        {`${String(loan.items.length)} ${loan.items.length === 1 ? "item" : "items"}`}
        {state.unsettled.length > 0 && state.phase !== "unknown"
          ? `, ${String(state.unsettled.length)} not settled`
          : ""}
      </td>
      <td>
        <PhasePill phase={state.phase} />
        {loan.restricted === true ? <div className={styles.meta}>Restricted view</div> : null}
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
      <td>{`was due ${dayText(state.loan.endOn)}`}</td>
      <td>
        <ul>
          {state.unsettled.map((id) => (
            <li key={id}>{titles.get(id) ?? "A record you can't open"}</li>
          ))}
        </ul>
        {state.items.some((i) => i.movedSince) ? (
          <div className={styles.meta}>
            An item moved after its end move was linked, in a move no loan explains.
          </div>
        ) : null}
      </td>
      <td>
        <PhasePill phase={state.phase} />
        {state.problems.length > 0 ? (
          <div className={styles.meta}>
            {`${String(state.problems.length)} ${state.problems.length === 1 ? "problem" : "problems"} with its links: open it to see`}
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
          <td>{props.titles.get(m.recordId) ?? "A record you can't open"}</td>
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
  const titles = useRecordTitles([
    ...states.flatMap((s) => s.unsettled),
    ...(moves === undefined
      ? []
      : [...moves.departures, ...moves.loanOutMoves, ...moves.arrivals].map((m) => m.recordId)),
  ]);
  const count =
    moves === undefined
      ? 0
      : moves.departures.length + moves.loanOutMoves.length + moves.arrivals.length;
  return (
    <>
      <Heading
        title="Overdue loans"
        lead="Agreed loans past their end date with something not settled, and the moves no loan explains, which may be why."
      />
      <Tabs />
      {overdue.error === null ? null : failure(overdue.error)}
      {restrictedNote(states)}
      {overdue.data === undefined ? (
        overdue.error === null ? (
          <p role="status">Loading…</p>
        ) : null
      ) : states.length === 0 ? (
        <p className={styles.empty}>Nothing is overdue.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption>Overdue loans and what is still owed on each</caption>
            <thead>
              <tr>
                <th scope="col">Loan</th>
                <th scope="col">Due</th>
                <th scope="col">Not settled</th>
                <th scope="col">Where it stands</th>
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
      <h2 className={styles.sectionTitle}>Moves no loan explains</h2>
      {count === 0 && moves !== undefined ? (
        <p className={styles.empty}>Every departure, arrival and loan out has a loan.</p>
      ) : (
        <p className={styles.meta}>
          {`${String(count)} ${count === 1 ? "move" : "moves"}: see Unexplained moves.`}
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
            "Borrowed records that left",
            "Sent back to a lender with no loan in naming the move.",
            moves.departures,
          ],
          [
            "Records sent out with no loan",
            "A loan out move that no loan out names.",
            moves.loanOutMoves,
          ],
          [
            "Borrowed records that arrived",
            "Brought into our care in a move no loan in names.",
            moves.arrivals,
          ],
        ];
  return (
    <>
      <Heading
        title="Unexplained moves"
        lead="Arrivals, departures and loans out that no loan accounts for. Link each to its loan, or log the loan it belongs to."
      />
      <Tabs />
      {unexplained.error === null ? null : failure(unexplained.error)}
      {moves === undefined ? (
        unexplained.error === null ? (
          <p role="status">Loading…</p>
        ) : null
      ) : (
        groups.map(([title, lead, list]) => (
          <section key={title} aria-label={title}>
            <h2 className={styles.sectionTitle}>{title}</h2>
            <p className={styles.meta}>{lead}</p>
            {list.length === 0 ? (
              <p className={styles.empty}>None.</p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <caption>{title}</caption>
                  <thead>
                    <tr>
                      <th scope="col">Record</th>
                      <th scope="col">What happened</th>
                      <th scope="col">On</th>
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
