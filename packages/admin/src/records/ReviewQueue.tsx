/**
 * Waiting for review (T-046, D-082's approval queue): records sent for
 * review on the sites where the person may publish, a page at a time. Only
 * people who may publish get the list; the server decides, and anyone
 * else is told so. Below it, the changes of published records waiting for
 * approval (T-049, ProposalQueue.tsx).
 */
import { useState } from "react";
import { ApiError, problemText } from "../api";
import { Button, Note, TextLink } from "../components/ui";
import type { SiteChoice } from "../types";
import { KIND_LABELS, recordPath, whenText } from "./model";
import { CommunityWaiting } from "./CommunityWaiting";
import { FileHoldQueue } from "./FileHoldQueue";
import { TrackHoldQueue } from "./TrackHolds";
import { ProposalQueue } from "./ProposalQueue";
import { useReviewQueue } from "./queries";
import styles from "./Records.module.css";
import { EmptyPicture } from "../icons/EmptyPicture";
import { t } from "../i18n";

/**
 * Files added to a record after it was sent for review aren't held for
 * approval (D-140 holds only published records), so the row says so: the
 * reviewer opens the record and looks at them before publishing (S-112).
 */
export function addedSince(n: number): string {
  return t("admin.records.review_queue.n2_files_were_added_after_it", {
    n,
    n2: n.toLocaleString("en-US"),
  });
}

export function ReviewQueue(props: {
  readonly siteId: string;
  readonly sites: readonly SiteChoice[];
}) {
  const [pages, setPages] = useState<(string | undefined)[]>([undefined]);
  const queue = useReviewQueue(props.siteId, pages.at(-1));
  const siteName = (id: string | null) =>
    id === null
      ? t("admin.records.review_queue.no_site")
      : (props.sites.find((s) => s.siteId === id)?.siteName ??
        t("admin.records.review_queue.another_site"));
  const records = queue.data?.records ?? [];

  return (
    <>
      <div>
        <h1 className={styles.pageTitle}>{t("admin.records.review_queue.waiting_for_review")}</h1>
        <p className={styles.lead}>
          {t("admin.records.review_queue.records_someone_has_sent_for")}
        </p>
      </div>
      <div aria-live="polite" aria-busy={queue.isFetching}>
        {queue.isPending ? (
          <p role="status">{t("admin.records.review_queue.loading_the_records_waiting_for")}</p>
        ) : queue.isError ? (
          queue.error instanceof ApiError && queue.error.status === 403 ? (
            <Note tone="blue">{t("admin.records.review_queue.only_people_who_may_publish")}</Note>
          ) : (
            <div className={styles.actions}>
              <Note tone="amber" alert>
                {t("admin.records.review_queue.the_list_couldn_t_be_loaded", {
                  problem: problemText(queue.error),
                })}
              </Note>
              <Button
                variant="secondary"
                onPress={() => {
                  void queue.refetch();
                }}
              >
                {t("admin.records.review_queue.load_the_list_again")}
              </Button>
            </div>
          )
        ) : records.length === 0 ? (
          <div className={styles.empty}>
            <EmptyPicture icons={["magnifier", "catalog-card", "rubber-stamp"]} />
            <p>{t("admin.records.review_queue.nothing_is_waiting_for_review")}</p>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption>
                {t("admin.records.review_queue.records_waiting_for_review_page_pages", {
                  pages: pages.length,
                })}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t("admin.records.review_queue.title")}</th>
                  <th scope="col">{t("admin.records.review_queue.kind")}</th>
                  <th scope="col">{t("admin.records.review_queue.site")}</th>
                  <th scope="col">{t("admin.records.review_queue.last_changed")}</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => {
                  const href = recordPath(props.siteId, r.id);
                  return (
                    <tr key={r.id}>
                      <td>
                        {href === undefined ? r.title : <TextLink href={href}>{r.title}</TextLink>}
                        {(r.filesSinceListed ?? 0) > 0 ? (
                          <p className={styles.meta}>{addedSince(r.filesSinceListed ?? 0)}</p>
                        ) : null}
                      </td>
                      <td>{KIND_LABELS[r.kind] ?? r.kind}</td>
                      <td>{siteName(r.siteId)}</td>
                      <td>{whenText(r.updatedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {pages.length > 1 || (queue.data?.next ?? null) !== null ? (
        <nav className={styles.pager} aria-label={t("admin.records.review_queue.pages")}>
          <Button
            variant="secondary"
            isDisabled={pages.length <= 1}
            onPress={() => {
              setPages(pages.slice(0, -1));
            }}
          >
            {t("admin.records.review_queue.previous_page")}
          </Button>
          <Button
            variant="secondary"
            isDisabled={(queue.data?.next ?? null) === null}
            onPress={() => {
              const next = queue.data?.next ?? undefined;
              if (next !== undefined) setPages([...pages, next]);
            }}
          >
            {t("admin.records.review_queue.next_page")}
          </Button>
        </nav>
      ) : null}
      <ProposalQueue siteId={props.siteId} />
      <FileHoldQueue siteId={props.siteId} />
      <TrackHoldQueue siteId={props.siteId} />
      <CommunityWaiting siteId={props.siteId} />
    </>
  );
}
