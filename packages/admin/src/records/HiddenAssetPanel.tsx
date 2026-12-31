/**
 * "Hide from the public" (T-132b, D-391, D-403), on a digital asset's
 * screen: a hidden asset may stay published, its title and description
 * public, but its files are never served publicly; the public pages draw
 * "Available to view in person" in their place (T-132c). The server says
 * whether the person may hide it (editing or publishing it) and show it
 * again (publishing it); someone who may do neither doesn't see the panel.
 */
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { Note } from "../components/ui";
import { t } from "../i18n";
import settings from "../settings/Settings.module.css";
import { assetHiddenKey, type AssetHidden } from "./assetHidden";
import { issuesIn, whenText } from "./model";
import { RecordPanel } from "./RecordPanel";
import styles from "./Records.module.css";

/** The refusals the panel says in its own words; the rest as `problemText` says them. */
const PROBLEMS: Readonly<Record<string, string>> = {
  not_permitted: "hidden.problem.not_permitted",
  not_an_asset: "hidden.problem.not_an_asset",
};

export function HiddenAssetPanel(props: { readonly siteId: string; readonly recordId: string }) {
  const queries = useQueryClient();
  const read = useQuery({
    queryKey: assetHiddenKey(props.recordId),
    queryFn: () =>
      api<AssetHidden>(`/api/records/${encodeURIComponent(props.recordId)}/hidden`, {
        site: props.siteId,
      }),
    retry: false,
  });
  const [status, setStatus] = useState<{ tone: "green" | "amber"; text: string }>();
  const [busy, setBusy] = useState(false);
  // A ref, not only state: a second press before the re-render must not send twice.
  const sending = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status !== undefined) statusRef.current?.focus();
  }, [status]);

  async function change(hidden: boolean) {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    let result: { tone: "green" | "amber"; text: string };
    try {
      await api(`/api/records/${encodeURIComponent(props.recordId)}/hidden`, {
        method: "PUT",
        body: { hidden },
        site: props.siteId,
      });
      result = { tone: "green", text: t(hidden ? "hidden.done.hidden" : "hidden.done.shown") };
    } catch (error) {
      const code =
        error instanceof ApiError && (error.status === 422 || error.status === 403)
          ? (issuesIn(error.body)[0]?.code ?? error.code)
          : undefined;
      const key = code !== undefined && Object.hasOwn(PROBLEMS, code) ? PROBLEMS[code] : undefined;
      result = { tone: "amber", text: key === undefined ? problemText(error) : t(key) };
    }
    // And the pictures of whatever it is a scan of, which say so too (S-3530).
    await queries.invalidateQueries({
      predicate: ({ queryKey }) => queryKey[0] === "record" && queryKey[2] === "scans",
    });
    await queries.invalidateQueries({ queryKey: assetHiddenKey(props.recordId) });
    setStatus(result);
    setBusy(false);
    sending.current = false;
  }

  // Out of sight or not theirs to change: nothing to show here.
  if (read.isError && read.error instanceof ApiError && [403, 404].includes(read.error.status)) {
    return null;
  }
  if (read.isSuccess && !read.data.canHide && !read.data.canShow) return null;

  return (
    <RecordPanel
      titleId="asset-hidden-title"
      title={t("hidden.title")}
      status={
        read.data === undefined
          ? undefined
          : t(read.data.hidden ? "records.panel.hidden" : "records.panel.not_hidden")
      }
    >
      <p className={styles.meta}>{t("hidden.help")}</p>
      <div ref={statusRef} tabIndex={-1} aria-live="polite" aria-atomic="true">
        {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
      </div>
      {read.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : read.isError ? (
        <Note tone="amber" alert>
          {t("hidden.unreadable", { problem: problemText(read.error) })}
        </Note>
      ) : (
        <>
          <CheckboxField
            isSelected={read.data.hidden}
            isDisabled={busy || (read.data.hidden ? !read.data.canShow : !read.data.canHide)}
            onChange={(hidden) => void change(hidden)}
          >
            <CheckboxButton className={settings.check}>
              <span className={settings.box} aria-hidden="true" />
              {t("hidden.switch")}
            </CheckboxButton>
          </CheckboxField>
          {read.data.hidden && read.data.hiddenAt !== null ? (
            <p className={styles.meta}>
              {t("hidden.since", { when: whenText(read.data.hiddenAt) })}
            </p>
          ) : null}
          {read.data.hidden && !read.data.canShow ? (
            <p className={styles.meta}>{t("hidden.publisher_only")}</p>
          ) : null}
        </>
      )}
    </RecordPanel>
  );
}
