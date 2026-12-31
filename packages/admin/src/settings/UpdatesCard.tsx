/**
 * The Updates tab's card (S-365 and S-3130, both designed with John): up to
 * date, with Check for updates; or an update ready, with what it brings (all
 * of it in a dialog that scrolls inside itself) and Update. Update first asks
 * whether to back up the database (yes by default; for an update with a
 * database part, no only with the host's own backup confirmed), then does
 * the whole update.
 */
import { useEffect, useState } from "react";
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

/** How long the list of changes is waited for before the card says so. */
const WAIT_MS = 60_000;
/** Changes named on the card itself; the rest are in the dialog. */
const NAMED = 5;

function CardIcon(props: { readonly done: boolean }) {
  return (
    <span className={props.done ? styles.iconDone : styles.icon} aria-hidden="true">
      <svg
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {props.done ? <path d="M5 12l5 5 9-10" /> : <path d="M12 3v12M7 10l5 5 5-5M4 21h16" />}
      </svg>
    </span>
  );
}

/** The version and the last look, in one line. */
function lineOf(version: string | null, checkedAt: string | null): string {
  return [
    version === null ? null : t("admin.settings.updates_card.version_version", { version }),
    checkedAt === null
      ? null
      : t("admin.settings.updates_card.checked_checked_at", { checkedAt: when(checkedAt) }),
  ]
    .filter((part) => part !== null)
    .join(" · ");
}

/** Nothing to install, with Check for updates (S-3130). */
export function UpToDateCard(props: {
  readonly title: string;
  readonly version: string | null;
  readonly checkedAt: string | null;
  readonly checking: boolean;
  readonly onCheck: () => void;
}) {
  return (
    <section className={styles.card} aria-labelledby="update-state-title">
      <div className={styles.head}>
        <CardIcon done />
        <div className={styles.words}>
          <h3 id="update-state-title" className={styles.title}>
            {props.title}
          </h3>
          <p className={styles.summary}>{lineOf(props.version, props.checkedAt)}</p>
        </div>
        <AriaButton
          className={styles.secondary}
          isDisabled={props.checking}
          onPress={props.onCheck}
        >
          {props.checking
            ? t("admin.settings.updates_card.checking")
            : t("admin.settings.updates_card.check_for_updates")}
        </AriaButton>
      </div>
    </section>
  );
}

/** An update is ready: what it brings, and Update (S-365, S-3130). */
export function NewVersionCard(props: {
  readonly commit: string;
  readonly versions: GitVersions | null;
  readonly checkedAt: string | null;
  /** An install is under way (or asked for): the button says so and waits. */
  readonly installing: boolean;
  /** Going without a backup by Oculus needs the host's own, confirmed. */
  readonly needsHostBackup: boolean;
  readonly onInstall: (choice: BackupChoice) => void;
}) {
  const [asking, setAsking] = useState(false);
  // Each Install asks afresh: an earlier "no backup" is never left chosen (S-1869).
  const [asked, setAsked] = useState(0);
  const v = props.versions;
  const count = v === null ? 0 : v.changes.length + v.more;
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (v !== null) return;
    const wait = setTimeout(() => {
      setWaited(true);
    }, WAIT_MS);
    return () => {
      clearTimeout(wait);
      setWaited(false);
    };
  }, [v]);
  return (
    <section className={styles.card} aria-labelledby="new-version-title">
      <div className={styles.head}>
        <CardIcon done={false} />
        <div className={styles.words}>
          <h3 id="new-version-title" className={styles.title}>
            {t("admin.settings.updates_card.an_update_is_ready")}
          </h3>
          <p className={styles.summary}>
            {lineOf(v?.latest.version ?? props.commit.slice(0, 8), props.checkedAt)}
          </p>
        </div>
        <AriaButton
          className={styles.install}
          isDisabled={props.installing}
          onPress={() => {
            setAsked((n) => n + 1);
            setAsking(true);
          }}
        >
          {props.installing
            ? t("admin.settings.updates_card.updating")
            : t("admin.settings.updates_card.update")}
        </AriaButton>
      </div>
      {v === null ? (
        // The list comes a moment after the update itself: never "nothing" (S-3640).
        <p className={styles.note} role="status">
          {t(
            waited
              ? "admin.settings.updates_card.changes_not_read"
              : "admin.settings.updates_card.reading_the_changes",
          )}
        </p>
      ) : v.changes.length === 0 ? (
        <p className={styles.note}>{t("admin.settings.updates.nothing_listed")}</p>
      ) : (
        <div className={styles.brings}>
          <h4 className={styles.choiceTitle}>
            {t("admin.settings.updates_card.what_this_update_brings")}
          </h4>
          <ul className={styles.changes}>
            {v.changes.slice(0, NAMED).map((c) => (
              <li key={c.id}>{c.title}</li>
            ))}
          </ul>
          {count > NAMED ? <WhatsNew versions={v} count={count} /> : null}
        </div>
      )}
      <BackupQuestion
        key={asked}
        isOpen={asking}
        needsHostBackup={props.needsHostBackup}
        changes={v?.changes ?? []}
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
function WhatsNew(props: { readonly versions: GitVersions; readonly count: number }) {
  const v = props.versions;
  return (
    <DialogTrigger>
      <AriaButton className={styles.secondary}>
        {t("admin.settings.updates_card.see_all", { count: props.count })}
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
                {/* Scrolls inside the dialog, however long (John, 2026-12-07). */}
                <div
                  className={styles.scroll}
                  tabIndex={0}
                  aria-label={t("admin.settings.updates_card.the_changes")}
                >
                  <ul className={styles.changes}>
                    {v.changes.map((c) => (
                      <li key={c.id}>{c.title}</li>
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
  readonly needsHostBackup: boolean;
  /** What the update brings, said once more before it goes in (S-3640). */
  readonly changes: GitVersions["changes"];
  readonly onCancel: () => void;
  readonly onContinue: (choice: BackupChoice) => void;
}) {
  const [answer, setAnswer] = useState<"yes" | "no">("yes");
  const [hostBackup, setHostBackup] = useState(false);
  const needsHost = props.needsHostBackup && answer === "no";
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
          {props.changes.length === 0 ? null : (
            <details className={styles.brings}>
              <summary>{t("admin.settings.updates_card.what_this_update_brings")}</summary>
              <ul className={styles.changes}>
                {props.changes.map((c) => (
                  <li key={c.id}>{c.title}</li>
                ))}
              </ul>
            </details>
          )}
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
                <strong>{t("admin.settings.updates_card.no_install_without_a_backup")}</strong>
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
              {t("admin.settings.updates_card.update_now")}
            </AriaButton>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
