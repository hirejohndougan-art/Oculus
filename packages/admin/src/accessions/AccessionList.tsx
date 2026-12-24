/**
 * The Accessions screen (mockup Accessions, T-073b): the organization's
 * accessions connected to the person's sites, newest first, 100 at a time
 * with "Show more". Each opens its form; "Log an accession" makes a new
 * one. For people with Donor relations; anyone else is told so (403).
 * Filters (T-073c2): words in the number, donor or materials, the deed
 * status and how it was acquired, over the accessions loaded so far (the
 * server has no filtered list yet: "Show more" loads older ones).
 */
import { useState, type ReactNode } from "react";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import frame from "../frame/Frame.module.css";
import styles from "../records/Records.module.css";
import { Choice, TextInput } from "../records/controls";
import {
  DEED_LABELS,
  DEED_STATUSES,
  DEED_TONES,
  METHODS,
  METHOD_LABELS,
  dayText,
  type AccessionView,
} from "./model";
import { useAccessionPages } from "./queries";
import { EmptyPicture } from "../icons/EmptyPicture";
import { t } from "../i18n";
import { AreaWizards } from "../wizard/AreaWizards";

export const DONOR_ONLY = () =>
  t("admin.accessions.accession_list.only_people_with_the_donor_relations");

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
          ? DONOR_ONLY()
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
        {t("admin.accessions.accession_list.show_more_accessions")}
      </Button>
    </div>
  ) : null;
  return { pages, rows, failed, more };
}

/** What the Accessions list is narrowed to. */
export interface AccessionFilter {
  readonly words: string;
  readonly deed: string;
  readonly method: string;
}

export const NO_FILTER: AccessionFilter = { words: "", deed: "", method: "" };

/** Whether `view` passes `filter`: every word in the number, donor or materials (any case). */
export function passes(view: AccessionView, filter: AccessionFilter): boolean {
  const a = view.accession;
  if (filter.deed !== "" && a.deedStatus !== filter.deed) return false;
  if (filter.method !== "" && a.method !== filter.method) return false;
  const text = `${a.number.value} ${a.sourceAgent.label} ${a.materials}`.toLocaleLowerCase();
  return filter.words
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter((w) => w !== "")
    .every((w) => text.includes(w));
}

export function AccessionList() {
  const { pages, rows: loaded, failed, more } = useAccessionRows();
  const [filter, setFilter] = useState<AccessionFilter>(NO_FILTER);
  const filtering = filter.words.trim() !== "" || filter.deed !== "" || filter.method !== "";
  const rows = loaded.filter((view) => passes(view, filter));
  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={frame.pageTitle}>{t("admin.accessions.accession_list.accessions")}</h1>
          <p className={frame.lead}>
            {t("admin.accessions.accession_list.log_new_arrivals_here_first")}
          </p>
        </div>
        <div className={styles.actions}>
          <TextLink href="/accessions/register">
            {t("admin.accessions.accession_list.print_accession_register")}
          </TextLink>
        </div>
      </div>
      {/* The wizard or the accession form, as last picked (S-931), for those who may see donors. */}
      {pages.data === undefined ? null : (
        <AreaWizards home="donations" main={{ key: "add-donation" }} />
      )}
      {pages.data === undefined && failed !== null ? failed : null}
      {loaded.length === 0 ? null : (
        <div
          className={styles.filters}
          role="search"
          aria-label={t("admin.accessions.accession_list.filter_accessions")}
        >
          <div className={styles.search}>
            <TextInput
              className={styles.searchField}
              label={t("admin.accessions.accession_list.number_donor_or_materials")}
              value={filter.words}
              maxLength={200}
              onChange={(words) => {
                setFilter((f) => ({ ...f, words }));
              }}
            />
          </div>
          <Choice
            label={t("admin.accessions.accession_list.deed_of_gift")}
            value={filter.deed}
            options={[
              { id: "", label: t("admin.accessions.accession_list.any") },
              ...DEED_STATUSES.map((d) => ({ id: d, label: DEED_LABELS[d] ?? d })),
            ]}
            onChange={(deed) => {
              setFilter((f) => ({ ...f, deed }));
            }}
          />
          <Choice
            label={t("admin.accessions.accession_list.how_it_was_acquired")}
            value={filter.method}
            options={[
              { id: "", label: t("admin.accessions.accession_list.any") },
              ...METHODS.map((m) => ({ id: m, label: METHOD_LABELS[m] ?? m })),
            ]}
            onChange={(method) => {
              setFilter((f) => ({ ...f, method }));
            }}
          />
          {filtering ? (
            <div className={styles.actions}>
              <Button
                variant="link"
                onPress={() => {
                  setFilter(NO_FILTER);
                }}
              >
                {t("admin.accessions.accession_list.clear_filters")}
              </Button>
            </div>
          ) : null}
        </div>
      )}
      {filtering && pages.data !== undefined ? (
        <p role="status" className={styles.meta}>
          {t("admin.accessions.accession_list.rows_number_of_the_loaded_number", {
            rows: rows.length,
            loaded: loaded.length,
          })}
          {pages.hasNextPage ? t("admin.accessions.accession_list.show_more_to_look_through") : ""}
        </p>
      ) : null}
      {pages.data === undefined ? (
        failed === null ? (
          <p role="status">{t("admin.accessions.accession_list.loading")}</p>
        ) : null
      ) : loaded.length === 0 ? (
        <>
          <EmptyPicture icons={["accession-tag", "archive-box", "deed"]} />
          <p className={styles.empty}>{t("admin.accessions.accession_list.no_accessions_yet")}</p>
        </>
      ) : rows.length === 0 ? (
        <p className={styles.empty}>
          {t("admin.accessions.accession_list.no_accessions_loaded_match_these")}
        </p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={`${styles.table} ${styles.cardTable}`}>
            <caption>{t("admin.accessions.accession_list.accessions_newest_first")}</caption>
            <thead>
              <tr>
                <th scope="col">{t("admin.accessions.accession_list.accession")}</th>
                <th scope="col">{t("admin.accessions.accession_list.donor_or_source")}</th>
                <th scope="col">{t("admin.accessions.accession_list.received")}</th>
                <th scope="col">{t("admin.accessions.accession_list.materials")}</th>
                <th scope="col">{t("admin.accessions.accession_list.deed_of_gift")}</th>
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
