/**
 * The Accessions screen (mockup Accessions, T-073b): the organization's
 * accessions connected to the person's sites, newest first, 100 at a time
 * with "Show more". Each opens its form; "Log an accession" makes a new
 * one. For people with Donor relations; anyone else is told so (403).
 */
import type { ReactNode } from "react";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import styles from "../records/Records.module.css";
import { DEED_LABELS, DEED_TONES, dayText, type AccessionView } from "./model";
import { useAccessionPages } from "./queries";

export const DONOR_ONLY =
  "Only people with the Donor relations role can see accessions and donors.";

export function DeedPill(props: { readonly status: string }) {
  const tone = DEED_TONES[props.status] ?? "gray";
  return (
    <span className={`${styles.pill} ${styles[tone]}`}>
      {DEED_LABELS[props.status] ?? props.status}
    </span>
  );
}

/** The accessions loaded so far, with paging and the refusal in words. */
export function useAccessionRows() {
  const pages = useAccessionPages();
  const rows: AccessionView[] = pages.data?.pages.flatMap((p) => p.accessions) ?? [];
  const failed: ReactNode =
    pages.error === null ? null : (
      <Note tone="amber" alert>
        {pages.error instanceof ApiError && pages.error.status === 403
          ? DONOR_ONLY
          : problemText(pages.error)}
      </Note>
    );
  const more = pages.hasNextPage ? (
    <div className={styles.actions}>
      <Button
        variant="secondary"
        isDisabled={pages.isFetchingNextPage}
        onPress={() => void pages.fetchNextPage()}
      >
        Show more accessions
      </Button>
    </div>
  ) : null;
  return { pages, rows, failed, more };
}

export function AccessionList() {
  const { pages, rows, failed, more } = useAccessionRows();
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>Accessions</h1>
          <p className={frame.lead}>
            Log new arrivals here first: a box of donated materials is one accession, before you
            catalog the individual items inside. It keeps the chain of custody from donor to shelf.
          </p>
        </div>
        <div className={styles.actions}>
          <TextLink href="/accessions/register">Print accession register</TextLink>
          <TextLink href="/accessions/new">Log an accession</TextLink>
        </div>
      </div>
      {pages.data === undefined && failed !== null ? failed : null}
      {pages.data === undefined ? (
        failed === null ? (
          <p role="status">Loading…</p>
        ) : null
      ) : rows.length === 0 ? (
        <p className={styles.empty}>No accessions yet.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption>Accessions, newest first</caption>
            <thead>
              <tr>
                <th scope="col">Accession</th>
                <th scope="col">Donor or source</th>
                <th scope="col">Received</th>
                <th scope="col">Materials</th>
                <th scope="col">Deed of gift</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ accession }) => (
                <tr key={accession.id}>
                  <td>
                    <TextLink href={`/accessions/${accession.id}`}>
                      {accession.number.value}
                    </TextLink>
                  </td>
                  <td>{accession.sourceAgent.label}</td>
                  <td>{dayText(accession.receivedOn)}</td>
                  <td>{accession.materials}</td>
                  <td>
                    <DeedPill status={accession.deedStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages.data !== undefined && failed !== null ? failed : null}
      {more}
    </>
  );
}
