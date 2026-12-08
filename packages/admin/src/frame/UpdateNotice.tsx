/**
 * The notice of a newer Oculus for system managers (T-106c, D-207, D-209):
 * shown above every screen when the server found a newer release signed
 * by a trusted key. Nobody else asks for it (and the server refuses them).
 * The release notes come from the signed manifest and are shown as plain
 * text, never as HTML or Markdown. "Hide this notice" hides that version
 * for this person; a newer one shows again.
 *
 * S-330: on shared hosting, an update asked for in the Updates tab that has
 * finished (installed or failed) is announced here too, to each system
 * manager the next time they use the admin, until they close it.
 */
import { Link } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { Button } from "../components/ui";
import { when } from "../people/types";
import styles from "./Frame.module.css";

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
  building: "getting the new version ready",
  backing_up: "backing up the database",
  migrating: "applying the database changes",
  granting: "giving the site's database user its rights",
  placing: "copying the admin's files into place",
  switching: "switching to the new version",
};

function InstallResult(props: { readonly install: InstallNotice }) {
  const queries = useQueryClient();
  const i = props.install;
  const what = i.version === null ? `commit ${i.commit.slice(0, 8)}` : `version ${i.version}`;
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
          ? `Oculus was updated to ${what}.`
          : `The update to ${what} didn't finish.`}
      </h2>
      <p>
        {i.state === "updated"
          ? `It finished ${when(i.at)}.`
          : `It stopped ${when(i.at)} while ${FAILED_STEP[i.step ?? ""] ?? "updating"}, so the site stays on its version.${i.backup === null ? "" : ` The database was backed up first, in ${i.backup}.`} The Updates tab has the details.`}{" "}
        Only system managers see this.
      </p>
      <div className={styles.updateActions}>
        <Link to="/settings/updates">Go to Updates</Link>
        <Button variant="secondary" onPress={() => void close()}>
          Close this notice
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
          Oculus {n.version} is available.
        </h2>
        <p>
          Built {when(n.builtAt)}
          {n.publishedAt === null ? "" : `, published ${when(n.publishedAt)}`}. Only system managers
          see this.
        </p>
        {n.notes === "" ? null : <p className={styles.updateNotes}>{n.notes}</p>}
        <p>
          {n.changesDatabase
            ? ready
              ? "It changes the database. It has been downloaded and checked, and is ready to install with npm run release -- install on the server."
              : "It changes the database, so it is never installed automatically: after it is downloaded and checked, install it with npm run release -- install on the server."
            : ready
              ? "It doesn't change the database. It has been downloaded and checked, and can be installed from the Updates tab."
              : "It doesn't change the database, so it can be installed from the Updates tab."}
        </p>
        {n.automatic?.outcome === "failed" ? (
          <p>
            An automatic update to this version failed
            {n.automatic.message === undefined || n.automatic.message === ""
              ? "."
              : `: ${n.automatic.message}`}
          </p>
        ) : null}
        <div className={styles.updateActions}>
          <Link to="/settings/updates">Go to Updates</Link>
          <Button variant="secondary" onPress={() => void hide(n.version)}>
            Hide this notice
          </Button>
        </div>
      </section>
    </>
  );
}
