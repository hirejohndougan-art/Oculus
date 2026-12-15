/**
 * Data Cleaning (T-138e1, D-298): the working site's Library of Congress
 * terms typed without their id.loc.gov address, and links whose label
 * differs from the linked record's name, each opening a record to fix.
 * Reads only: nothing here changes a record.
 *
 * STAFF ONLY: names and labels of unpublished records.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { Choice } from "../records/controls";
import { recordPath } from "../records/model";
import styles from "../records/Records.module.css";
import { t as tr } from "../i18n";

type Report = "terms" | "labels";

const VOCABULARY_NAMES: Readonly<Record<string, string>> = {
  lcsh: "LC Subject Headings",
  lcnaf: "LC Name Authority File",
  lcgft: "LC Genre/Form Terms",
};

interface TermEntry {
  readonly vocabulary: string;
  readonly label: string;
  readonly uses: number;
  readonly records: number;
  readonly sampleRecordId: string;
  readonly sampleTitle: string;
}

interface LabelEntry {
  readonly recordId: string;
  readonly title: string;
  readonly field: string;
  readonly label: string;
  readonly linkedRecordId: string;
  readonly linkedTitle: string;
}

type Reply =
  | {
      readonly report: "terms";
      readonly entries: readonly TermEntry[];
      readonly total: number;
      readonly next: string | null;
    }
  | {
      readonly report: "labels";
      readonly entries: readonly LabelEntry[];
      readonly total: number;
      readonly next: string | null;
    };

export function DataCleaning(props: { readonly siteId: string; readonly siteName: string }) {
  const { siteId } = props;
  const [report, setReport] = useState<Report>("terms");
  const [pages, setPages] = useState<(string | undefined)[]>([undefined]);
  const after = pages.at(-1);
  const data = useQuery({
    queryKey: ["data-cleaning", siteId, report, after],
    queryFn: () =>
      api<Reply>(
        `/api/data-cleaning?report=${report}&limit=50${after === undefined ? "" : `&after=${encodeURIComponent(after)}`}`,
        { site: siteId },
      ),
  });
  const link = (id: string, text: string) => {
    const href = recordPath(siteId, id);
    return href === undefined ? text : <TextLink href={href}>{text}</TextLink>;
  };

  return (
    <>
      <div className={styles.header}>
        <div>
          <h1 className={styles.pageTitle}>
            {tr("admin.authorities.data_cleaning.data_cleaning")}
          </h1>
          <p className={styles.lead}>
            Headings and links on {props.siteName} worth a second look. Nothing here changes a
            record: open one to fix it.
          </p>
        </div>
        <div className={styles.actions}>
          <TextLink href={`/sites/${siteId}/authorities`}>
            {tr("admin.authorities.data_cleaning.back_to_authorities")}
          </TextLink>
        </div>
      </div>

      <div className={styles.filters}>
        <Choice
          label={tr("admin.authorities.data_cleaning.show")}
          value={report}
          onChange={(value) => {
            setReport(value === "labels" ? "labels" : "terms");
            setPages([undefined]);
          }}
          options={[
            { id: "terms", label: "Library of Congress terms with no address" },
            { id: "labels", label: "Link labels that differ from the name" },
          ]}
        />
      </div>

      {report === "terms" ? (
        <p className={styles.meta}>
          {tr("admin.authorities.data_cleaning.look_each_heading_up_on")}
        </p>
      ) : (
        <p className={styles.meta}>{tr("admin.authorities.data_cleaning.a_link_keeps_the_name")}</p>
      )}

      <div aria-live="polite" aria-busy={data.isFetching}>
        {data.isPending ? (
          <p role="status">{tr("admin.authorities.data_cleaning.loading")}</p>
        ) : data.isError ? (
          <Note tone="amber" alert>
            The report couldn't be loaded. {problemText(data.error)}
          </Note>
        ) : data.data.entries.length === 0 ? (
          <p>{tr("admin.authorities.data_cleaning.nothing_to_clean_up_here")}</p>
        ) : data.data.report === "terms" ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>
                {String(data.data.total)} headings with no address, page {String(pages.length)}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{tr("admin.authorities.data_cleaning.heading")}</th>
                  <th scope="col">{tr("admin.authorities.data_cleaning.vocabulary")}</th>
                  <th scope="col">{tr("admin.authorities.data_cleaning.used")}</th>
                  <th scope="col">{tr("admin.authorities.data_cleaning.for_example")}</th>
                </tr>
              </thead>
              <tbody>
                {data.data.entries.map((t) => (
                  <tr key={`${t.vocabulary}\u0000${t.label}`}>
                    <td>{t.label}</td>
                    <td>{VOCABULARY_NAMES[t.vocabulary] ?? t.vocabulary}</td>
                    <td>
                      {t.uses === 1
                        ? tr("admin.authorities.data_cleaning.once")
                        : `${String(t.uses)} times`}{" "}
                      on{" "}
                      {t.records === 1
                        ? tr("admin.authorities.data_cleaning.1_record")
                        : `${String(t.records)} records`}
                    </td>
                    <td>{link(t.sampleRecordId, t.sampleTitle)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>
                {String(data.data.total)} links, page {String(pages.length)}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{tr("admin.authorities.data_cleaning.record")}</th>
                  <th scope="col">{tr("admin.authorities.data_cleaning.field")}</th>
                  <th scope="col">{tr("admin.authorities.data_cleaning.label_on_the_link")}</th>
                  <th scope="col">{tr("admin.authorities.data_cleaning.name_of_the_record_it")}</th>
                </tr>
              </thead>
              <tbody>
                {data.data.entries.map((l, i) => (
                  <tr key={`${l.recordId}\u0000${l.field}\u0000${l.label}\u0000${String(i)}`}>
                    <td>{link(l.recordId, l.title)}</td>
                    <td>{l.field}</td>
                    <td>{l.label}</td>
                    <td>{link(l.linkedRecordId, l.linkedTitle)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {pages.length > 1 || (data.data?.next ?? null) !== null ? (
        <nav className={styles.pager} aria-label={tr("admin.authorities.data_cleaning.pages")}>
          <Button
            variant="secondary"
            isDisabled={pages.length <= 1}
            onPress={() => {
              setPages(pages.slice(0, -1));
            }}
          >
            {tr("admin.authorities.data_cleaning.previous_page")}
          </Button>
          <Button
            variant="secondary"
            isDisabled={(data.data?.next ?? null) === null}
            onPress={() => {
              const next = data.data?.next ?? null;
              if (next !== null) setPages([...pages, next]);
            }}
          >
            {tr("admin.authorities.data_cleaning.next_page")}
          </Button>
        </nav>
      ) : null}
    </>
  );
}
