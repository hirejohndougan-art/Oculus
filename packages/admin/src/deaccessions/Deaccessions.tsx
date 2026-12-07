/**
 * Deaccessions (T-146b, D-339): the organization's deaccessions, newest
 * first, and the sidebar's link to them. The server lists only
 * deaccessions whose every record the person may view, and decides who may
 * take each step; the screens ask.
 *
 * STAFF ONLY.
 */
import { useState } from "react";
import { NavLink } from "react-router";
import { Link as AriaLink } from "react-aria-components";
import { problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import ui from "../components/ui.module.css";
import frame from "../frame/Frame.module.css";
import { NavIcon } from "../icons/NavIcon";
import { TextInput } from "../records/controls";
import styles from "../records/Records.module.css";
import { REASON_LABELS, STATUS_LABELS, useDeaccessions } from "./queries";

/** The sidebar's link, shown only when the server lists deaccessions for this person. */
export function DeaccessionNav() {
  const list = useDeaccessions();
  if (list.data === undefined) return null;
  return (
    <ul className={frame.navList} aria-label="Deaccessions">
      <li>
        <NavLink className={frame.navLink} to="/deaccessions" end>
          <NavIcon id="picture-frame" />
          Deaccessions
        </NavLink>
      </li>
    </ul>
  );
}

/** The yearly report's downloads (T-146c): every deaccession completed in a year. */
function YearReport() {
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const valid = /^\d{4}$/.test(year);
  const href = (format: "csv" | "pdf") =>
    `/api/deaccessions/report?year=${encodeURIComponent(year)}&format=${format}`;
  return (
    <section aria-labelledby="deaccession-report">
      <h2 id="deaccession-report">Deaccessions completed in a year</h2>
      <TextInput label="Year" value={year} onChange={setYear} />
      {valid ? (
        <p>
          <a href={href("csv")} download>
            Download the {year} report as a spreadsheet (CSV)
          </a>{" "}
          ·{" "}
          <a href={href("pdf")} download>
            Download it as a PDF
          </a>
        </p>
      ) : (
        <p>Give the year as four digits.</p>
      )}
    </section>
  );
}

export function DeaccessionList() {
  const list = useDeaccessions();
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>Deaccessions</h1>
          <p className={styles.lead}>
            Records leaving the collection: proposed, decided by a second person or the board,
            disposed of and completed. Nothing is deleted; a completed deaccession&apos;s records
            are never published again.
          </p>
        </div>
        <div className={styles.actions}>
          <AriaLink className={`${ui.button} ${ui.primary}`} href="/deaccessions/new">
            + Propose a deaccession
          </AriaLink>
        </div>
      </div>
      {list.isPending ? (
        <p role="status">Loading deaccessions…</p>
      ) : list.isError ? (
        <Note tone="amber" alert>
          The deaccessions couldn&apos;t be loaded. {problemText(list.error)}
        </Note>
      ) : list.data.deaccessions.length === 0 ? (
        <p>No deaccessions yet.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption>Deaccessions, newest first</caption>
            <thead>
              <tr>
                <th scope="col">Number</th>
                <th scope="col">Status</th>
                <th scope="col">Reason</th>
                <th scope="col">Proposed</th>
                <th scope="col">Records</th>
              </tr>
            </thead>
            <tbody>
              {list.data.deaccessions.map((v) => {
                const d = v.deaccession;
                return (
                  <tr key={d.id}>
                    <td>
                      <TextLink href={`/deaccessions/${d.id}`}>{d.number}</TextLink>
                    </td>
                    <td>{STATUS_LABELS[d.status] ?? d.status}</td>
                    <td>{REASON_LABELS[d.reason] ?? d.reason}</td>
                    <td>{d.proposedOn}</td>
                    <td>
                      {d.recordIds.length === 1
                        ? "1 record"
                        : `${String(d.recordIds.length)} records`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <YearReport />
    </>
  );
}
