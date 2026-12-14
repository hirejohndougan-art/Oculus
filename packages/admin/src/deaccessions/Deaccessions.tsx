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
import { t } from "../i18n";

/** The sidebar's link, shown only when the server lists deaccessions for this person. */
export function DeaccessionNav() {
  const list = useDeaccessions();
  if (list.data === undefined) return null;
  return (
    <ul className={frame.navList} aria-label={t("admin.deaccessions.deaccessions.deaccessions")}>
      <li>
        <NavLink className={frame.navLink} to="/deaccessions" end>
          <NavIcon id="picture-frame" />
          {t("admin.deaccessions.deaccessions.deaccessions")}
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
      <h2 id="deaccession-report">
        {t("admin.deaccessions.deaccessions.deaccessions_completed_in_a_year")}
      </h2>
      <TextInput
        label={t("admin.deaccessions.deaccessions.year")}
        value={year}
        onChange={setYear}
      />
      {valid ? (
        <p>
          <a href={href("csv")} download>
            Download the {year} report as a spreadsheet (CSV)
          </a>{" "}
          ·{" "}
          <a href={href("pdf")} download>
            {t("admin.deaccessions.deaccessions.download_it_as_a_pdf")}
          </a>
        </p>
      ) : (
        <p>{t("admin.deaccessions.deaccessions.give_the_year_as_four")}</p>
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
          <h1 className={styles.pageTitle}>{t("admin.deaccessions.deaccessions.deaccessions")}</h1>
          <p className={styles.lead}>
            {t("admin.deaccessions.deaccessions.records_leaving_the_collection_proposed")}
          </p>
        </div>
        <div className={styles.actions}>
          <AriaLink className={`${ui.button} ${ui.primary}`} href="/deaccessions/new">
            + Propose a deaccession
          </AriaLink>
        </div>
      </div>
      {list.isPending ? (
        <p role="status">{t("admin.deaccessions.deaccessions.loading_deaccessions")}</p>
      ) : list.isError ? (
        <Note tone="amber" alert>
          The deaccessions couldn&apos;t be loaded. {problemText(list.error)}
        </Note>
      ) : list.data.deaccessions.length === 0 ? (
        <p>{t("admin.deaccessions.deaccessions.no_deaccessions_yet")}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption>{t("admin.deaccessions.deaccessions.deaccessions_newest_first")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("admin.deaccessions.deaccessions.number")}</th>
                <th scope="col">{t("admin.deaccessions.deaccessions.status")}</th>
                <th scope="col">{t("admin.deaccessions.deaccessions.reason")}</th>
                <th scope="col">{t("admin.deaccessions.deaccessions.proposed")}</th>
                <th scope="col">{t("admin.deaccessions.deaccessions.records")}</th>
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
                        ? t("admin.deaccessions.deaccessions.1_record")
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
