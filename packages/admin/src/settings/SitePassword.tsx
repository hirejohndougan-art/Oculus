/**
 * Settings › Sites: a site's password (T-019d3, D-019, D-052, D-128). For
 * sites of the organization the session works in (the server changes only
 * those): whether it has one, setting or changing it (typed twice, 15
 * characters at least; the server's own rule decides and its reasons are
 * shown), and removing it. Every change needs a recent sign-in (the
 * password re-entry form appears in place) and ends every unlock, so staff
 * enter the new password the next time they open the site. The password is
 * never shown or read back: the server only says whether there is one, and
 * whether the stored one must be set again (S-091: stored with older
 * protection, or no longer checkable).
 */
import { useState, type SubmitEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api } from "../api";
import { Button, Field, Note } from "../components/ui";
import { useReauthenticated } from "../people/Reauth";
import type { SiteChoice } from "../types";
import { Problems, RowButton } from "./Settings";
import styles from "./Settings.module.css";
import { t } from "../i18n";

interface Protection {
  readonly protected: boolean;
  readonly version: number;
  /** How the stored password stands against today's protection (S-091). */
  readonly stored?: "none" | "current" | "outdated" | "unusable";
}

/** What to tell a system manager about a stored password that needs setting again. */
export function storedProblem(stored: Protection["stored"], siteName: string): string | undefined {
  if (stored === "unusable") {
    return t("admin.settings.site_password.the_password_of_site_name_can", { siteName });
  }
  if (stored === "outdated") {
    return t("admin.settings.site_password.the_password_of_site_name_is", { siteName });
  }
  return undefined;
}

const MIN_LENGTH = 15;

function alreadyRemoved(error: unknown): boolean {
  return error instanceof ApiError && error.code === "not_protected";
}

function key(siteId: string) {
  return ["site-password", siteId] as const;
}

/** The password cell and its actions for one site of the session's organization. */
export function SitePassword(props: { readonly site: SiteChoice }) {
  const { site } = props;
  const queries = useQueryClient();
  const state = useQuery({
    queryKey: key(site.siteId),
    queryFn: () => api<Protection>(`/api/sites/${encodeURIComponent(site.siteId)}/password`),
  });
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [mismatch, setMismatch] = useState<string>();
  const [done, setDone] = useState<string>();
  const reauth = useReauthenticated(t("admin.settings.site_password.for_changes_to_a_site_s"));
  const after = async (text: string) => {
    setEditing(false);
    setConfirmRemove(false);
    setFirst("");
    setSecond("");
    setDone(text);
    await queries.invalidateQueries({ queryKey: key(site.siteId) });
  };
  const save = useMutation({
    mutationFn: (password: string) =>
      api<Protection>(`/api/sites/${encodeURIComponent(site.siteId)}/password`, {
        method: "PUT",
        body: { password },
      }),
    onSuccess: () => after(t("admin.settings.site_password.password_saved_staff_enter_it_the")),
  });
  const remove = useMutation({
    mutationFn: () =>
      api<Protection>(`/api/sites/${encodeURIComponent(site.siteId)}/password`, {
        method: "DELETE",
      }),
    onSuccess: () => after(t("admin.settings.site_password.password_removed_anyone_with_a_role")),
    // Someone else removed it meanwhile (S-099): what was wanted is so; say that.
    onError: (error) => {
      if (alreadyRemoved(error))
        void after(t("admin.settings.site_password.this_site_had_no_password_any"));
    },
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    setDone(undefined);
    setMismatch(undefined);
    if (first !== second) {
      setMismatch(t("admin.settings.site_password.the_two_passwords_aren_t_the"));
      return;
    }
    const password = first;
    void reauth
      .run(async () => {
        await save.mutateAsync(password);
        // Saved: the mutation would otherwise keep the password as its variable.
        save.reset();
      })
      .catch(() => undefined);
  }

  function removeNow() {
    setDone(undefined);
    void reauth
      .run(async () => {
        await remove.mutateAsync();
      })
      .catch(() => undefined);
  }

  const has = state.data?.protected === true;
  const stale = storedProblem(state.data?.stored, site.siteName);
  return (
    <div className={styles.passwordCell}>
      <span className={styles.muted}>
        {state.data === undefined
          ? state.isError
            ? t("admin.settings.site_password.couldn_t_check")
            : t("admin.settings.site_password.checking")
          : has
            ? t("admin.settings.site_password.has_a_password")
            : t("admin.settings.site_password.no_password")}
      </span>
      {editing ? (
        <form onSubmit={submit} className={styles.passwordForm}>
          <Field
            label={t("admin.settings.site_password.new_password_for_site_name", {
              siteName: site.siteName,
            })}
            name={`site-password-${site.siteId}`}
            type="password"
            autoComplete="new-password"
            value={first}
            onChange={setFirst}
            autoFocus
            help={t("admin.settings.site_password.at_least_min_length_number_characters", {
              MIN_LENGTH,
            })}
            isRequired
          />
          <Field
            label={t("admin.settings.site_password.the_same_password_again")}
            name={`site-password-again-${site.siteId}`}
            type="password"
            autoComplete="new-password"
            value={second}
            onChange={setSecond}
            error={mismatch}
            isRequired
          />
          <div className={styles.row}>
            <Button
              type="submit"
              variant="primary"
              isDisabled={save.isPending || first.length === 0 || second.length === 0}
            >
              {t("admin.settings.site_password.save_password")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setEditing(false);
                setFirst("");
                setSecond("");
                setMismatch(undefined);
                save.reset();
                // A save waiting for "Confirm it's you" is dropped with it.
                reauth.cancel();
              }}
            >
              {t("admin.settings.site_password.cancel")}
            </Button>
          </div>
        </form>
      ) : confirmRemove ? (
        <div
          role="group"
          aria-label={t("admin.settings.site_password.remove_the_password_of_site_name", {
            siteName: site.siteName,
          })}
        >
          <p>
            {t("admin.settings.site_password.remove_the_password_anyone_with_a", {
              siteName: site.siteName,
            })}
          </p>
          <div className={styles.row}>
            <Button variant="primary" isDisabled={remove.isPending} onPress={removeNow}>
              {t("admin.settings.site_password.remove_password")}
            </Button>
            <Button
              variant="secondary"
              onPress={() => {
                setConfirmRemove(false);
                remove.reset();
                reauth.cancel();
              }}
            >
              {t("admin.settings.site_password.keep_it")}
            </Button>
          </div>
        </div>
      ) : state.data === undefined ? null : (
        <div className={styles.row}>
          <RowButton
            // The name starts with the words on the button (WCAG 2.5.3).
            label={t("admin.settings.site_password.what_of_site_name", {
              what: has
                ? t("admin.settings.site_password.change_password")
                : t("admin.settings.site_password.set_password"),
              siteName: site.siteName,
            })}
            onPress={() => {
              setEditing(true);
              setDone(undefined);
            }}
          >
            {has
              ? t("admin.settings.site_password.change_password")
              : t("admin.settings.site_password.set_password")}
          </RowButton>
          {has ? (
            <RowButton
              label={t("admin.settings.site_password.remove_the_password_of_site_name", {
                siteName: site.siteName,
              })}
              onPress={() => {
                setConfirmRemove(true);
                setDone(undefined);
              }}
            >
              {t("admin.settings.site_password.remove")}
            </RowButton>
          ) : null}
        </div>
      )}
      {stale === undefined ? null : <Note tone="amber">{stale}</Note>}
      {reauth.form}
      <Problems error={save.error ?? (alreadyRemoved(remove.error) ? null : remove.error)} />
      {/* Always there, so the words are announced when they arrive. */}
      <div aria-live="polite">{done === undefined ? null : <Note tone="green">{done}</Note>}</div>
    </div>
  );
}
