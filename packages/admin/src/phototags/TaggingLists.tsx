/**
 * `/sites/:siteId/photo-tagging` (T-195c2; D-471, D-475): the tagging work
 * lists for the site: "Photos with people not yet identified" (scans and
 * files holding unidentified tags, most first, linked to the item they show
 * or to themselves) and "People with no photo" (person records no tag
 * names, by title). Each opens the record's page, where its tagger is.
 * The server lists only records of the sites the reader sees whole.
 *
 * STAFF ONLY. Every value is shown as text.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import { t } from "../i18n";
import { StatePill } from "../records/controls";
import { recordPath } from "../records/model";
import styles from "../records/Records.module.css";

interface Page<T> {
  readonly records: readonly T[];
  readonly next?: string;
}

interface UnidentifiedPhoto {
  readonly id: string;
  readonly title: string;
  readonly workflowState: string;
  readonly itemId: string | null;
  readonly unidentified: number;
}

interface PersonWithoutPhoto {
  readonly id: string;
  readonly title: string;
  readonly workflowState: string;
}

function Linked(props: { readonly siteId: string; readonly id: string; readonly title: string }) {
  const href = recordPath(props.siteId, props.id);
  return href === undefined ? <>{props.title}</> : <TextLink href={href}>{props.title}</TextLink>;
}

type Row = UnidentifiedPhoto | PersonWithoutPhoto;

function WorkList(props: {
  readonly siteId: string;
  readonly path: string;
  readonly title: string;
  readonly empty: string;
  readonly line: (row: Row) => React.ReactNode;
}) {
  const first = useQuery({
    queryKey: ["photo-tag-work", props.path, props.siteId],
    queryFn: () => api<Page<Row>>(`${props.path}?limit=50`, { site: props.siteId }),
    retry: false,
  });
  const [more, setMore] = useState<readonly Row[]>([]);
  const [next, setNext] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const after = next ?? first.data?.next;
  const rows = [...(first.data?.records ?? []), ...more];
  const id = `work-${props.path.split("/").pop() ?? ""}`;

  async function load() {
    if (after === undefined || after === "") return;
    setProblem(undefined);
    setBusy(true);
    try {
      const reply = await api<Page<Row>>(
        `${props.path}?limit=50&after=${encodeURIComponent(after)}`,
        { site: props.siteId },
      );
      setMore((m) => [...m, ...reply.records]);
      setNext(reply.next ?? "");
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby={id}>
      <h2 id={id} className={styles.sectionTitle}>
        {props.title}
      </h2>
      {first.error === null ? null : (
        <Note tone="amber" alert>
          {problemText(first.error)}
        </Note>
      )}
      {first.data === undefined ? null : rows.length === 0 ? (
        <p className={styles.empty}>{props.empty}</p>
      ) : (
        <ul aria-label={props.title}>
          {rows.map((row) => (
            <li key={row.id}>{props.line(row)}</li>
          ))}
        </ul>
      )}
      {after !== undefined && after !== "" ? (
        <div className={styles.actions}>
          <Button variant="secondary" isDisabled={busy} onPress={() => void load()}>
            {t("stages.queue_more")}
          </Button>
        </div>
      ) : null}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
    </section>
  );
}

export function TaggingLists(props: { readonly siteId: string }) {
  return (
    <>
      <h1 className={styles.pageTitle}>{t("phototags.work_title")}</h1>
      <p className={styles.lead}>{t("phototags.work_lead")}</p>
      <WorkList
        siteId={props.siteId}
        path="/api/photo-tags/unidentified"
        title={t("phototags.work_unidentified")}
        empty={t("phototags.work_unidentified_none")}
        line={(row) =>
          "unidentified" in row ? (
            <>
              <Linked siteId={props.siteId} id={row.itemId ?? row.id} title={row.title} />{" "}
              <StatePill state={row.workflowState} />{" "}
              {t("phototags.work_count", { count: row.unidentified })}
            </>
          ) : null
        }
      />
      <WorkList
        siteId={props.siteId}
        path="/api/photo-tags/people-without-photos"
        title={t("phototags.work_people")}
        empty={t("phototags.work_people_none")}
        line={(row) => (
          <>
            <Linked siteId={props.siteId} id={row.id} title={row.title} />{" "}
            <StatePill state={row.workflowState} />
          </>
        )}
      />
    </>
  );
}
