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
 * finished (installed or failed) is announced here and in the bell, to each
 * system manager, until they close it.
 */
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

/** A finished update from the Updates tab (S-330). */
export interface InstallNotice {
  readonly state: "updated" | "failed";
  readonly kind: "database" | "code";
  readonly commit: string;
  readonly at: string;
  readonly step: string | null;
  readonly backup: string | null;
  readonly version: string | null;
}

const FAILED_STEP: Readonly<Record<string, string>> = {
  get building() {
    return t("admin.frame.update_notice.getting_the_new_version_ready");
  },
  get backing_up() {
    return t("admin.frame.update_notice.backing_up_the_database");
  },
  get migrating() {
    return t("admin.frame.update_notice.applying_the_database_changes");
  },
  get granting() {
    return t("admin.frame.update_notice.giving_the_site_s_database_user");
  },
  get placing() {
    return t("admin.frame.update_notice.copying_the_admin_s_files_into");
  },
  get switching() {
    return t("admin.frame.update_notice.switching_to_the_new_version");
  },
};

function InstallResult(props: { readonly install: InstallNotice }) {
  const queries = useQueryClient();
  const i = props.install;
  const what =
    i.version === null
      ? t("admin.frame.update_notice.commit_commit", { commit: i.commit.slice(0, 8) })
      : t("admin.frame.update_notice.version_version", { version: i.version });
  async function close() {
    try {
      await api("/api/system/update/notice/install-seen", { body: { at: i.at } });
    } catch {
      // Left as it is: it can be closed again.
    } finally {
      await queries.invalidateQueries({ queryKey: UPDATE_NOTICE_KEY });
      document.getElementById("main")?.focus();
    }
  }
  return (
    <section
      className={styles.updateNotice}
      aria-labelledby="install-notice-title"
      role={i.state === "failed" ? "alert" : undefined}
    >
      <h2 id="install-notice-title" className={styles.updateTitle}>
        {i.state === "updated"
          ? t("admin.frame.update_notice.oculus_was_updated_to_what", { what })
          : t("admin.frame.update_notice.the_update_to_what_didn_t", { what })}
      </h2>
      <p>
        {t("admin.frame.update_notice.what_only_system_managers_see_this", {
          what:
            i.state === "updated"
              ? t("admin.frame.update_notice.it_finished_at", { at: when(i.at) })
              : t("admin.frame.update_notice.it_stopped_at_while_step_so", {
                  at: when(i.at),
                  step: FAILED_STEP[i.step ?? ""] ?? t("admin.frame.update_notice.updating"),
                  what:
                    i.backup === null
                      ? ""
                      : ` ${t("admin.frame.update_notice.the_database_was_backed_up_first", { backup: i.backup })}`,
                }),
        })}
      </p>
      <div className={styles.updateActions}>
        <Button variant="secondary" onPress={() => void close()}>
          {t("admin.frame.update_notice.close_this_notice")}
        </Button>
      </div>
    </section>
  );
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
  if (n === null) return install === null ? null : <InstallResult install={install} />;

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
      {install === null ? null : <InstallResult install={install} />}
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
