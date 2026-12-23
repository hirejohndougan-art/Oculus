/**
 * A site's requests for copies (S-630, D-711;
 * `/sites/:siteId/copy-requests`): those waiting for an answer, their copies
 * or their fee, then the finished ones, and a new one. Loaded when opened
 * (lazy.tsx). STAFF ONLY: the server decides who reads and records.
 */
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "../records/Records.module.css";
import { RequestForm } from "./RequestForm";
import { RequestLines } from "./RequestLines";
import { REQUESTS_KEY, type RequestSummary } from "./reproduction-words";

export default function RequestList() {
  const { siteId = "" } = useParams();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: [...REQUESTS_KEY, siteId],
    queryFn: () =>
      api<{ requests: RequestSummary[]; mayAdd: boolean }>(
        `/api/reproduction-requests?siteId=${encodeURIComponent(siteId)}`,
      ),
  });
  const data = list.data;
  const open = (data?.requests ?? []).filter((r) => r.open);
  const done = (data?.requests ?? []).filter((r) => !r.open);
  return (
    <>
      <div>
        <h1 className={styles.pageTitle}>{t("copies.title")}</h1>
        <p className={styles.lead}>{t("copies.lead")}</p>
      </div>
      {data === undefined ? (
        list.error === null ? (
          <p role="status">{t("common.loading")}</p>
        ) : list.error instanceof ApiError && list.error.status === 404 ? (
          <Note tone="blue">{t("copies.not_here")}</Note>
        ) : (
          <Note tone="amber" alert>
            {problemText(list.error)}
          </Note>
        )
      ) : (
        <>
          {!data.mayAdd ? null : adding ? (
            <RequestForm
              siteId={siteId}
              onDone={(saved) => {
                setAdding(false);
                if (saved !== undefined) {
                  void navigate(`/sites/${siteId}/copy-requests/${saved.id}`);
                }
              }}
            />
          ) : (
            <div className={styles.actions}>
              <Button
                onPress={() => {
                  setAdding(true);
                }}
              >
                {t("copies.add")}
              </Button>
            </div>
          )}
          <section className={styles.panel} aria-labelledby="copies-open">
            <h2 id="copies-open" className={styles.sectionTitle}>
              {t("copies.open")}
            </h2>
            {open.length === 0 ? (
              <p className={styles.meta}>{t("copies.none_open")}</p>
            ) : (
              <RequestLines label={t("copies.open")} requests={open} />
            )}
          </section>
          {done.length === 0 ? null : (
            <section className={styles.panel} aria-labelledby="copies-done">
              <h2 id="copies-done" className={styles.sectionTitle}>
                {t("copies.done")}
              </h2>
              <RequestLines label={t("copies.done")} requests={done} />
            </section>
          )}
        </>
      )}
    </>
  );
}
