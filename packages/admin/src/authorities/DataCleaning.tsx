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
          <h1 className={styles.pageTitle}>Data cleaning</h1>
          <p className={styles.lead}>
            Headings and links on {props.siteName} worth a second look. Nothing here changes a
            record: open one to fix it.
          </p>
        </div>
        <div className={styles.actions}>
          <TextLink href={`/sites/${siteId}/authorities`}>Back to authorities</TextLink>
        </div>
      </div>

      <div className={styles.filters}>
        <Choice
          label="Show"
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
          Look each heading up on id.loc.gov and add its address (URI), or leave it when it has
          none, such as a heading built with subdivisions. Nomenclature 4.0 addresses are kept as
          https://nomenclature.info/nom/ and the term's number, and GNIS ones as USGS's page for the
          feature by its Feature ID.
        </p>
      ) : (
        <p className={styles.meta}>
          A link keeps the name it was given when it was made. When the record it links to is
          renamed, update the label, or keep it if the difference is meant.
        </p>
      )}

      <div aria-live="polite" aria-busy={data.isFetching}>
        {data.isPending ? (
          <p role="status">Loading…</p>
        ) : data.isError ? (
          <Note tone="amber" alert>
            The report couldn't be loaded. {problemText(data.error)}
          </Note>
        ) : data.data.entries.length === 0 ? (
          <p>Nothing to clean up here.</p>
        ) : data.data.report === "terms" ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>
                {String(data.data.total)} headings with no address, page {String(pages.length)}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Heading</th>
                  <th scope="col">Vocabulary</th>
                  <th scope="col">Used</th>
                  <th scope="col">For example</th>
                </tr>
              </thead>
              <tbody>
                {data.data.entries.map((t) => (
                  <tr key={`${t.vocabulary}\u0000${t.label}`}>
                    <td>{t.label}</td>
                    <td>{VOCABULARY_NAMES[t.vocabulary] ?? t.vocabulary}</td>
                    <td>
                      {t.uses === 1 ? "once" : `${String(t.uses)} times`} on{" "}
                      {t.records === 1 ? "1 record" : `${String(t.records)} records`}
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
                  <th scope="col">Record</th>
                  <th scope="col">Field</th>
                  <th scope="col">Label on the link</th>
                  <th scope="col">Name of the record it links to</th>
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
        <nav className={styles.pager} aria-label="Pages">
          <Button
            variant="secondary"
            isDisabled={pages.length <= 1}
            onPress={() => {
              setPages(pages.slice(0, -1));
            }}
          >
            Previous page
          </Button>
          <Button
            variant="secondary"
            isDisabled={(data.data?.next ?? null) === null}
            onPress={() => {
              const next = data.data?.next ?? null;
              if (next !== null) setPages([...pages, next]);
            }}
          >
            Next page
          </Button>
        </nav>
      ) : null}
    </>
  );
}
