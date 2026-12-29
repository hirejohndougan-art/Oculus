/**
 * The Updates tab's top (S-365, designed with John on 2026-12-07, the
 * "Oculus Updates page mockup" canvas): one card saying a new version is
 * ready, with Install update and See what's new. See what's new opens the
 * whole list of what the update brings in a dialog that scrolls inside
 * itself. Install first asks whether to back up the database beforehand
 * (yes by default; for an update with database changes, no only with the
 * host's own backup confirmed); then the update goes ahead as before, and
 * its progress shows below the card only once it has started.
 */
import { useState } from "react";
import {
  Button as AriaButton,
  Dialog,
  DialogTrigger,
  Heading,
  Modal,
  ModalOverlay,
} from "react-aria-components";
import { when } from "../people/types";
import styles from "./UpdatesCard.module.css";
import type { GitVersions } from "./Updates";
import { t } from "../i18n";
import { tx } from "../tx";

/** What the person chose at Install. */
export interface BackupChoice {
  /** Oculus backs up the database first. */
  readonly backup: boolean;
  /** Without one: they confirmed their host's own (needed for database changes). */
  readonly hostBackupConfirmed: boolean;
}

/** "A new version is ready", with Install update and See what's new. */
export function NewVersionCard(props: {
  readonly commit: string;
  readonly versions: GitVersions | null;
  readonly migrations: number;
  readonly checkedAt: string | null;
  /** An install is under way (or asked for): the button says so and waits. */
  readonly installing: boolean;
  readonly onInstall: (choice: BackupChoice) => void;
}) {
  const [asking, setAsking] = useState(false);
  // Each Install asks afresh: an earlier "no backup" is never left chosen (S-1869).
  const [asked, setAsked] = useState(0);
  const v = props.versions;
  const count = v === null ? null : v.changes.length + v.more;
  const parts = [
    count === null || count === 0
      ? null
      : t("admin.settings.updates_card.n_improvements_and_fixes", { count }),
    props.migrations === 0
      ? t("admin.settings.updates_card.no_database_changes_2")
      : t("admin.settings.updates_card.includes_n_database_changes", {
          migrations: props.migrations,
        }),
    props.checkedAt === null
      ? null
      : t("admin.settings.updates_card.checked_checked_at", { checkedAt: when(props.checkedAt) }),
  ].filter((p): p is string => p !== null);
  return (
    <section className={styles.card} aria-labelledby="new-version-title">
      <div className={styles.head}>
        <span className={styles.icon} aria-hidden="true">
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3v12" />
            <path d="M7 10l5 5 5-5" />
            <path d="M4 21h16" />
          </svg>
        </span>
        <div>
          <h3 id="new-version-title" className={styles.title}>
            {t("admin.settings.updates_card.a_new_version_is_ready")}
          </h3>
          <p className={styles.summary}>
            {v === null ? (
              <>
                {tx("admin.settings.updates_card.commit_name", {
                  name: <code>{props.commit.slice(0, 8)}</code>,
                })}
                {" · "}
              </>
            ) : (
              <>
                {tx("admin.settings.updates_card.version_version_commit_name", {
                  version: v.latest.version,
                  name: <code>{v.latest.commit.slice(0, 8)}</code>,
                })}
                {" · "}
              </>
            )}
            {parts.join(" · ")}
          </p>
        </div>
      </div>
      <div className={styles.actions}>
        <AriaButton
          className={styles.install}
          isDisabled={props.installing}
          onPress={() => {
            setAsked((n) => n + 1);
            setAsking(true);
          }}
        >
          {props.installing
            ? t("admin.settings.updates_card.installing")
            : t("admin.settings.updates_card.install_update")}
        </AriaButton>
        {v === null || v.changes.length === 0 ? null : <WhatsNew versions={v} />}
      </div>
      <p className={styles.note}>
        {props.migrations === 0
          ? t("admin.settings.updates_card.install_asks_whether_to_back")
          : t("admin.settings.updates_card.install_asks_whether_to_back_2")}
      </p>
      <BackupQuestion
        key={asked}
        isOpen={asking}
        migrations={props.migrations}
        onCancel={() => {
          setAsking(false);
        }}
        onContinue={(choice) => {
          setAsking(false);
          props.onInstall(choice);
        }}
      />
    </section>
  );
}

/** See what's new: every change the update brings, in a dialog that scrolls inside. */
function WhatsNew(props: { readonly versions: GitVersions }) {
  const v = props.versions;
  const count = v.changes.length + v.more;
  return (
    <DialogTrigger>
      <AriaButton className={styles.secondary}>
        {t("admin.settings.updates_card.see_what_s_new")}
      </AriaButton>
      <ModalOverlay className={styles.overlay} isDismissable>
        <Modal className={styles.modal}>
          <Dialog className={styles.dialog}>
            {({ close }) => (
              <>
                <div className={styles.dialogHead}>
                  <Heading slot="title" className={styles.dialogTitle}>
                    {t("admin.settings.updates_card.what_this_update_brings")}
                  </Heading>
                  <AriaButton
                    className={styles.close}
                    aria-label={t("admin.settings.updates_card.close")}
                    onPress={close}
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      aria-hidden="true"
                    >
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </AriaButton>
                </div>
                <p className={styles.note}>
                  {tx("admin.settings.updates_card.version_version_commit_name_n_improvements", {
                    version: v.latest.version,
                    name: <code>{v.latest.commit.slice(0, 8)}</code>,
                    count,
                    what:
                      v.databaseChanges === 0
                        ? t("admin.settings.updates_card.no_database_changes")
                        : ` · ${t("admin.settings.updates_card.n_database_changes", { databaseChanges: v.databaseChanges })}`,
                  })}
                </p>
                {/* Scrolls inside the dialog, however long (John, 2026-12-07). */}
                <div
                  className={styles.scroll}
                  tabIndex={0}
                  aria-label={t("admin.settings.updates_card.the_changes")}
                >
                  <ul className={styles.changes}>
                    {v.changes.map((c) => (
                      <li key={c.id}>
                        {c.title} <span className={styles.id}>({c.id})</span>
                      </li>
                    ))}
                  </ul>
                  {v.more > 0 ? (
                    <p className={styles.note}>
                      {t("admin.settings.updates_card.and_more_more_too_many_to", { more: v.more })}
                    </p>
                  ) : null}
                </div>
                <div className={styles.footer}>
                  <AriaButton className={styles.secondary} onPress={close}>
                    {t("admin.settings.updates_card.close")}
                  </AriaButton>
                </div>
              </>
            )}
          </Dialog>
        </Modal>
      </ModalOverlay>
    </DialogTrigger>
  );
}

/** Asked at Install (John, 2026-12-07): back up the database first? */
function BackupQuestion(props: {
  readonly isOpen: boolean;
  readonly migrations: number;
  readonly onCancel: () => void;
  readonly onContinue: (choice: BackupChoice) => void;
}) {
  const [answer, setAnswer] = useState<"yes" | "no">("yes");
  const [hostBackup, setHostBackup] = useState(false);
  const needsHost = props.migrations > 0 && answer === "no";
  return (
    <ModalOverlay
      className={styles.overlay}
      isDismissable
      isOpen={props.isOpen}
      onOpenChange={(open) => {
        if (!open) props.onCancel();
      }}
    >
      <Modal className={styles.modal}>
        <Dialog className={styles.dialog}>
          <Heading slot="title" className={styles.dialogTitle}>
            {t("admin.settings.updates_card.back_up_the_database_first")}
          </Heading>
          <fieldset className={styles.choice}>
            <legend className="visually-hidden">
              {t("admin.settings.updates_card.back_up_the_database_first")}
            </legend>
            <label className={styles.radio} data-selected={answer === "yes" ? "" : undefined}>
              <input
                type="radio"
                name="backup-first"
                value="yes"
                checked={answer === "yes"}
                onChange={() => {
                  setAnswer("yes");
                }}
              />
              <span>
                {tx("admin.settings.updates_card.name_recommended_oculus_saves_a_copy", {
                  name: <strong>{t("admin.settings.updates_card.yes_back_up_first")}</strong>,
                })}
              </span>
            </label>
            <label className={styles.radio} data-selected={answer === "no" ? "" : undefined}>
              <input
                type="radio"
                name="backup-first"
                value="no"
                checked={answer === "no"}
                onChange={() => {
                  setAnswer("no");
                }}
              />
              <span>
                <strong>{t("admin.settings.updates_card.no_install_without_a_backup")}</strong>{" "}
                {props.migrations > 0
                  ? t("admin.settings.updates_card.this_update_changes_the_database")
                  : t("admin.settings.updates_card.this_update_doesn_t_change")}
              </span>
            </label>
          </fieldset>
          {needsHost ? (
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={hostBackup}
                onChange={(event) => {
                  setHostBackup(event.target.checked);
                }}
              />
              <span>{t("admin.settings.updates_card.i_made_a_backup_with")}</span>
            </label>
          ) : null}
          <div className={styles.footer}>
            <AriaButton className={styles.secondary} onPress={props.onCancel}>
              {t("admin.settings.updates_card.cancel")}
            </AriaButton>
            <AriaButton
              className={styles.install}
              isDisabled={needsHost && !hostBackup}
              onPress={() => {
                props.onContinue({
                  backup: answer === "yes",
                  hostBackupConfirmed: answer === "no" && hostBackup,
                });
              }}
            >
              {t("admin.settings.updates_card.continue")}
            </AriaButton>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
