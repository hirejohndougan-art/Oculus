/**
 * The Backups tab's "Database password" (S-3750, D-1509): on any server,
 * backups can use the database owner's sign-in saved on it. Saved already
 * (for updates), it takes one button; not saved, it is entered here once,
 * checked against the database and kept sealed. Shown only where the server
 * has no connection of its own for backups.
 */
import { useState, type SubmitEvent } from "react";
import { ApiError, api, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import { t } from "../i18n";
import styles from "../people/People.module.css";
import { when } from "../people/types";

export interface BackupOwnerView {
  readonly canSave: boolean;
  readonly saved: { readonly owner: string; readonly savedAt: string } | null;
  readonly opens: boolean;
  readonly on: boolean;
  /** Updates use the same saved sign-in. */
  readonly shared: boolean;
}

const PATH = "/api/system/backups/owner-sign-in";

function words(error: unknown): string {
  switch (error instanceof ApiError ? error.code : "") {
    case "owner_password_wrong":
      return t("admin.settings.updates_database.the_database_refused_that_password");
    case "not_database_owner":
      return t("admin.settings.updates_database.that_database_user_doesn_t_own");
    case "too_many_tries":
      return t("admin.settings.updates_database.save_locked");
    case "database_unreachable":
      return t("admin.settings.updates_database.database_unreachable");
    case "owner_sign_in_not_saved":
      return t("admin.settings.backup_owner.gone");
    default:
      return problemText(error);
  }
}

export function BackupOwner(props: {
  readonly view: BackupOwnerView;
  readonly busy: boolean;
  /** Runs one request, signing in again first where it is needed; answers what to say. */
  readonly send: (work: () => Promise<string>, words: (error: unknown) => string) => Promise<void>;
}) {
  const { view, busy } = props;
  const [owner, setOwner] = useState(view.saved?.owner ?? "");
  const [password, setPassword] = useState("");
  const [typing, setTyping] = useState(false);
  const works = view.on && view.opens;
  // Nothing saved that opens: the boxes are there at once.
  const form = typing || !view.opens;

  const turnOn = (body: Record<string, string>) =>
    props.send(async () => {
      await api(PATH, { method: "PUT", body });
      setPassword("");
      setTyping(false);
      return t("admin.settings.backup_owner.turned_on");
    }, words);

  return (
    <section className={styles.panel} aria-labelledby="backup-owner">
      <h2 id="backup-owner" className={styles.panelTitle}>
        {t("admin.settings.updates_database.saved_sign_in_title")}
      </h2>
      {works && view.saved !== null ? (
        <p>
          {t("admin.settings.backup_owner.on", {
            owner: view.saved.owner,
            when: when(view.saved.savedAt),
          })}
        </p>
      ) : (
        <p>{t("admin.settings.backup_owner.why")}</p>
      )}
      {view.on && !view.opens ? (
        <Note tone="amber">{t("admin.settings.backup_owner.gone")}</Note>
      ) : null}
      {form ? (
        <form
          aria-labelledby="backup-owner"
          onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
            event.preventDefault();
            if (!busy) void turnOn({ owner: owner.trim(), password });
          }}
        >
          <Field
            label={t("admin.settings.updates_database.the_database_owner_s_user")}
            name="backup-owner"
            value={owner}
            onChange={setOwner}
            autoComplete="off"
            help={t("admin.settings.updates_database.the_postgresql_user_that_ran")}
            isRequired
            maxLength={63}
          />
          <Field
            label={t("admin.settings.updates_database.the_database_owner_s_password")}
            name="backup-owner-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
            isRequired
            maxLength={1024}
          />
          <p className={styles.muted}>
            {t("admin.settings.backup_owner.risk")}
            {view.shared ? ` ${t("admin.settings.backup_owner.shared")}` : null}
          </p>
          <div className={styles.actions}>
            <Button
              type="submit"
              variant="primary"
              isDisabled={busy || owner.trim() === "" || password === ""}
            >
              {t("admin.settings.backup_owner.save")}
            </Button>
            {view.opens ? (
              <Button
                variant="secondary"
                onPress={() => {
                  setTyping(false);
                  setPassword("");
                }}
              >
                {t("admin.settings.updates_database.cancel")}
              </Button>
            ) : null}
          </div>
        </form>
      ) : (
        <div className={styles.actions}>
          {works ? (
            <Button
              variant="secondary"
              isDisabled={busy}
              onPress={() =>
                void props.send(async () => {
                  await api(PATH, { method: "DELETE", body: {} });
                  return t("admin.settings.backup_owner.turned_off");
                }, words)
              }
            >
              {view.shared
                ? t("admin.settings.backup_owner.stop")
                : t("admin.settings.backup_owner.stop_and_forget")}
            </Button>
          ) : (
            <Button variant="primary" isDisabled={busy} onPress={() => void turnOn({})}>
              {t("admin.settings.backup_owner.use_saved")}
            </Button>
          )}
          <Button
            variant="link"
            isDisabled={busy}
            onPress={() => {
              setTyping(true);
            }}
          >
            {t("admin.settings.backup_owner.enter_another")}
          </Button>
        </div>
      )}
    </section>
  );
}
