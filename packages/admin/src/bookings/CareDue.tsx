/**
 * "Due a second look" (`/storage/care-due`, S-634, D-694): objects whose treatment
 * said to look at them again, and objects whose current valuation says to
 * value them again, near their day or past it. Valuations are listed only
 * for people with the Finances permission, and never with an amount. A newer
 * treatment or valuation of the object takes it off the list.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { dayText } from "../accessions/model";
import { ApiError, api, problemText } from "../api";
import { Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { Choice } from "../records/controls";
import styles from "../records/Records.module.css";

interface Due {
  readonly today: string;
  readonly treatments: readonly {
    readonly treatmentId: string;
    readonly recordId: string;
    readonly siteId: string | null;
    readonly title: string;
    readonly status: string;
    readonly recallOn: string;
    readonly past: boolean;
  }[];
  readonly valuations:
    | readonly {
        readonly recordId: string;
        readonly siteId: string | null;
        readonly title: string;
        readonly valuedOn: string;
        readonly revalueOn: string;
        readonly past: boolean;
      }[]
    | null;
  readonly more: boolean;
}

const DAYS = () => [
  { id: "0", label: t("care_due.within_past") },
  { id: "30", label: t("care_due.within_days", { count: 30 }) },
  { id: "90", label: t("care_due.within_days", { count: 90 }) },
  { id: "366", label: t("care_due.within_year") },
];

function DueTable(props: {
  readonly id: string;
  readonly title: string;
  readonly empty: string;
  readonly last: string;
  readonly rows: readonly {
    readonly key: string;
    readonly recordId: string;
    readonly siteId: string | null;
    readonly title: string;
    readonly on: string;
    readonly past: boolean;
    readonly last: string;
  }[];
}) {
  return (
    <section className={styles.panel} aria-labelledby={props.id}>
      <h2 id={props.id} className={styles.sectionTitle}>
        {props.title}
      </h2>
      {props.rows.length === 0 ? (
        <p className={styles.empty}>{props.empty}</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={`${styles.table} ${styles.cardTable}`}>
            <thead>
              <tr>
                <th scope="col">{t("care_due.object")}</th>
                <th scope="col">{t("care_due.day")}</th>
                <th scope="col">{props.last}</th>
              </tr>
            </thead>
            <tbody>
              {props.rows.map((r) => (
                <tr key={r.key}>
                  <td>
                    {r.siteId === null ? (
                      r.title || t("care_due.untitled")
                    ) : (
                      <TextLink href={`/sites/${r.siteId}/records/${r.recordId}`}>
                        {r.title === "" ? t("care_due.untitled") : r.title}
                      </TextLink>
                    )}
                  </td>
                  <td>
                    {dayText(r.on)}{" "}
                    {r.past ? (
                      <span className={`${styles.pill} ${styles.amber}`}>{t("care_due.past")}</span>
                    ) : null}
                  </td>
                  <td>{r.last}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function CareDue() {
  const [days, setDays] = useState("90");
  const due = useQuery({
    queryKey: ["care-due", days],
    queryFn: () => api<Due>(`/api/care-due?withinDays=${days}`),
  });
  const data = due.data;
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>{t("care_due.title")}</h1>
          <p className={styles.lead}>{t("care_due.lead")}</p>
        </div>
      </div>
      <Choice label={t("care_due.within")} value={days} options={DAYS()} onChange={setDays} />
      {due.error === null ? null : (
        <Note tone="amber" alert>
          {due.error instanceof ApiError && due.error.status === 403
            ? t("care_due.not_permitted")
            : problemText(due.error)}
        </Note>
      )}
      {data === undefined ? (
        due.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : null
      ) : (
        <>
          {data.more ? <Note tone="amber">{t("care_due.more")}</Note> : null}
          <DueTable
            id="care-due-treatments"
            title={t("care_due.treatments")}
            empty={t("care_due.treatments_none")}
            last={t("care_due.treatment_status")}
            rows={data.treatments.map((x) => ({
              key: x.treatmentId,
              recordId: x.recordId,
              siteId: x.siteId,
              title: x.title,
              on: x.recallOn,
              past: x.past,
              last: t(
                `conservation.status.${x.status as "proposed" | "approved" | "completed" | "cancelled"}`,
              ),
            }))}
          />
          {data.valuations === null ? null : (
            <DueTable
              id="care-due-valuations"
              title={t("care_due.valuations")}
              empty={t("care_due.valuations_none")}
              last={t("care_due.last_valued")}
              rows={data.valuations.map((x) => ({
                key: x.recordId,
                recordId: x.recordId,
                siteId: x.siteId,
                title: x.title,
                on: x.revalueOn,
                past: x.past,
                last: dayText(x.valuedOn),
              }))}
            />
          )}
        </>
      )}
    </>
  );
}
