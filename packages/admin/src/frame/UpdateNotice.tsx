/**
 * The notice of a newer Oculus for system managers (T-106c, D-207, D-209):
 * shown on the Updates tab, where the bell's notification leads (T-202d,
 * D-820; it was above every screen before), when the server found a newer
 * release signed by a trusted key. Nobody else asks for it (and the server
 * refuses them). The tab itself shows the release's notes, as plain text.
 * "Hide this notice" hides that version for this person; a newer one shows
 * again.
 *
 * S-330: on shared hosting, an update asked for in the Updates tab that has
 * finished (installed or failed) is announced in the bell, to each system
 * manager, until they come to this page (S-3130).
 */
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button } from "../components/ui";
import { when } from "../people/types";
import styles from "./Frame.module.css";
import { t } from "../i18n";

export const UPDATE_NOTICE_KEY = ["system", "update", "notice"] as const;

export interface UpdateNoticeData {
  readonly version: string;
  readonly builtAt: string;
  readonly publishedAt: string | null;
  readonly notes: string;
  readonly changesDatabase: boolean;
  readonly downloaded: boolean;
  readonly automatic: {
    readonly outcome: "installed" | "waiting_for_command" | "failed";
    readonly message?: string;
  } | null;
}

/** A finished update (S-330); only when is used here. */
export interface InstallNotice {
  readonly at: string;
}

export function UpdateNotice() {
  const queries = useQueryClient();
  const notice = useQuery({
    queryKey: UPDATE_NOTICE_KEY,
    queryFn: () =>
      api<{ notice: UpdateNoticeData | null; install?: InstallNotice | null }>(
        "/api/system/update/notice",
        { background: true },
      ),
    // The server checks GitHub about once a day; an hour is often enough here.
    refetchInterval: 60 * 60 * 1000,
    retry: false,
  });
  const n = notice.data?.notice ?? null;
  const install = notice.data?.install ?? null;
  // This page shows how the last update went (S-3130), so coming here is
  // having seen it: the bell's word goes, and nothing is said twice.
  const seenAt = install?.at ?? null;
  useEffect(() => {
    if (seenAt === null) return;
    api("/api/system/update/notice/install-seen", { body: { at: seenAt } }).catch(() => undefined);
  }, [seenAt]);
  if (n === null) return null;

  async function hide(version: string) {
    try {
      await api("/api/system/update/notice/dismiss", { body: { version } });
    } catch {
      // Left as it is: the notice stays and can be hidden again.
    } finally {
      await queries.invalidateQueries({ queryKey: UPDATE_NOTICE_KEY });
      // The button goes with the notice: keep the keyboard in the page (review).
      document.getElementById("main")?.focus();
    }
  }

  const ready = n.downloaded || n.automatic?.outcome === "waiting_for_command";
  return (
    <>
      <section className={styles.updateNotice} aria-labelledby="update-notice-title">
        <h2 id="update-notice-title" className={styles.updateTitle}>
          {t("admin.frame.update_notice.oculus_version_is_available", { version: n.version })}
        </h2>
        <p>
          {t("admin.frame.update_notice.built_built_at_what_only_system", {
            builtAt: when(n.builtAt),
            what:
              n.publishedAt === null
                ? ""
                : `, ${t("admin.frame.update_notice.published_published_at", { publishedAt: when(n.publishedAt) })}`,
          })}
        </p>
        <p>
          {n.changesDatabase
            ? ready
              ? t("admin.frame.update_notice.it_changes_the_database_it")
              : t("admin.frame.update_notice.it_changes_the_database_so")
            : ready
              ? t("admin.frame.update_notice.it_doesn_t_change_the")
              : t("admin.frame.update_notice.it_doesn_t_change_the_2")}
        </p>
        {n.automatic?.outcome === "failed" ? (
          <p>
            {t("admin.frame.update_notice.an_automatic_update_to_this_version", {
              what:
                n.automatic.message === undefined || n.automatic.message === ""
                  ? "."
                  : `: ${n.automatic.message}`,
            })}
          </p>
        ) : null}
        <div className={styles.updateActions}>
          <Button variant="secondary" onPress={() => void hide(n.version)}>
            {t("admin.frame.update_notice.hide_this_notice")}
          </Button>
        </div>
      </section>
    </>
  );
}
