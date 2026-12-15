/**
 * A record's "Volunteer transcription" panel (T-140d2, D-504, D-509):
 * whether the record is open for volunteers to type up its pages on its
 * public site, how many pages are done and waiting, and, for whoever the
 * server says may change it, opening it (as free text, or as rows with the
 * columns named here, T-140b) and closing it. Someone who can't change it
 * sees nothing unless it is open. Loaded when shown, outside the admin's
 * first load.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "./Records.module.css";

interface OpeningView {
  readonly recordId: string;
  readonly open: boolean;
  readonly siteId: string | null;
  readonly pagesNeedingReview: number;
  readonly pagesDone: number;
  readonly columns: readonly string[] | null;
  readonly canChange: boolean;
}

export const transcriptionKey = (recordId: string) =>
  ["record", recordId, "transcription"] as const;

/** The columns typed one per line; none for free text. */
export function columnsFrom(text: string): string[] | null {
  const names = text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  return names.length === 0 ? null : names;
}

export function TranscriptionPanel(props: { readonly siteId: string; readonly recordId: string }) {
  const queries = useQueryClient();
  const address = `/api/records/${encodeURIComponent(props.recordId)}/transcription`;
  const read = useQuery({
    queryKey: transcriptionKey(props.recordId),
    queryFn: () => api<OpeningView>(address, { site: props.siteId }),
    retry: false,
  });
  const [columns, setColumns] = useState<string>();
  const change = useMutation({
    mutationFn: (body: { open: boolean; columns?: string[] | null }) =>
      api<OpeningView>(address, { method: "PUT", body, site: props.siteId }),
    onSuccess: (reply) => {
      queries.setQueryData(transcriptionKey(props.recordId), reply);
      setColumns(undefined);
    },
  });

  if (read.isError && read.error instanceof ApiError && [403, 404].includes(read.error.status)) {
    return null;
  }
  const view = read.data;
  if (view !== undefined && !view.canChange && !view.open) return null;
  const typed = columns ?? (view?.columns ?? []).join("\n");

  return (
    <section className={styles.panel} aria-labelledby="transcription-title">
      <h2 id="transcription-title" className={styles.sectionTitle}>
        {t("transcribe.panel.title")}
      </h2>
      {view === undefined ? (
        read.isError ? (
          <Note tone="amber" alert>
            {problemText(read.error)}
          </Note>
        ) : (
          <p role="status">{t("common.loading")}</p>
        )
      ) : (
        <>
          <p>
            {view.open
              ? t("transcribe.panel.open", {
                  done: String(view.pagesDone),
                  waiting: String(view.pagesNeedingReview),
                })
              : t("transcribe.panel.closed")}
          </p>
          {view.canChange ? (
            <>
              <label className={styles.meta}>
                {t("transcribe.panel.columns")}
                <br />
                <textarea
                  name="transcription-columns"
                  rows={3}
                  value={typed}
                  disabled={change.isPending}
                  onChange={(event) => {
                    setColumns(event.currentTarget.value);
                  }}
                />
              </label>
              <div className={styles.actions}>
                <Button
                  variant="primary"
                  isDisabled={change.isPending}
                  onPress={() => {
                    change.mutate({ open: true, columns: columnsFrom(typed) });
                  }}
                >
                  {view.open ? t("transcribe.panel.save_columns") : t("transcribe.panel.do_open")}
                </Button>
                {view.open ? (
                  <Button
                    variant="secondary"
                    isDisabled={change.isPending}
                    onPress={() => {
                      change.mutate({ open: false });
                    }}
                  >
                    {t("transcribe.panel.do_close")}
                  </Button>
                ) : null}
              </div>
              <div aria-live="polite">
                {change.isError ? (
                  <Note tone="amber">{problemText(change.error)}</Note>
                ) : change.isSuccess ? (
                  <Note tone="green">{t("protocols.record.done")}</Note>
                ) : null}
              </div>
            </>
          ) : null}
        </>
      )}
    </section>
  );
}
