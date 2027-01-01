/**
 * Entering the password and a code again (D-069, D-077) before a change to
 * a person, shown in the page where the change was asked for (no modal).
 * The server answers a change made without a recent entry with
 * `reauthentication_required`; `useReauthenticated` keeps the change and
 * runs it again once the form succeeds.
 *
 * Someone who signed in with their organization's account may sign in there
 * again, in a new tab so nothing typed here is lost, in place of the
 * password (S-442, D-740); Oculus's own code is always typed here.
 */
import { useEffect, useState, type SubmitEvent } from "react";
import { ApiError, api, problemText } from "../api";
import { sendProblem } from "../screens/sendProblem";
import { Button, Field, Note } from "../components/ui";
import { useMe } from "../frame/useMe";
import styles from "./People.module.css";
import { t } from "../i18n";

export function Reauth(props: {
  readonly onDone: () => void;
  readonly onCancel: () => void;
  /** What the change is, as "For changes to people". */
  readonly what?: string;
}) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [emailed, setEmailed] = useState<string>();
  // S-309 (D-342): someone the sign-in rules let in with the password alone
  // re-enters only the password (the server decides again).
  const me = useMe().data;
  // S-3790: nobody here has a password, so the person only says yes.
  const noPassword = me?.noPassword === true;
  const passwordOnly = noPassword || me?.passwordOnly === true;
  const [provider, setProvider] = useState<string>();
  /** Whether the provider stands in for the password now. */
  const [there, setThere] = useState(false);
  useEffect(() => {
    let live = true;
    api<{ provider: { label: string } | null }>("/api/reauthenticate/provider")
      .then((reply) => {
        if (live) setProvider(reply.provider?.label);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  async function withProvider() {
    setProblem(undefined);
    // Opened at once, while the press still allows it, then sent there.
    const tab = window.open("about:blank", "_blank");
    if (tab === null) {
      setProblem(t("admin.people.reauth.tab_blocked"));
      return;
    }
    tab.opener = null;
    try {
      const reply = await api<{ url: string }>("/api/reauthenticate/provider/start", { body: {} });
      tab.location.replace(reply.url);
      setPassword("");
      setThere(true);
    } catch (error) {
      tab.close();
      setProblem(problemText(error));
    }
  }

  // T-104c (D-215): for people on emailed codes, a code for this re-entry.
  async function emailCode() {
    setProblem(undefined);
    try {
      const reply = await api<{ sentTo: string }>("/api/two-step/send-code", {
        body: { purpose: "reauth" },
      });
      setEmailed(t("admin.people.reauth.we_sent_a_code_to_sent", { sentTo: reply.sentTo }));
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.code === "not_by_email"
          ? t("admin.people.reauth.your_account_uses_an_authenticator_app")
          : error instanceof ApiError && error.code === "method_not_allowed"
            ? t("admin.people.reauth.oculus_can_t_send_email_here")
            : sendProblem(error),
      );
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(undefined);
    const typed = code.trim();
    // No code: the desktop version, for someone with no two-step set-up
    // (T-105b, D-216); the server asks for one otherwise.
    const first = noPassword ? { with: "yes" } : there ? { with: "provider" } : { password };
    const body =
      typed === ""
        ? first
        : /^\d{6}$/.test(typed)
          ? { ...first, code: typed }
          : { ...first, recoveryCode: typed };
    try {
      await api("/api/reauthenticate", { body });
      setPassword("");
      setCode("");
      props.onDone();
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.code === "provider_not_confirmed"
          ? t("admin.people.reauth.provider_not_confirmed", { label: provider ?? "" })
          : error instanceof ApiError &&
              (error.code === "invalid_credentials" || error.code === "invalid_code")
            ? t("admin.people.reauth.that_password_or_code_isn_t")
            : error instanceof ApiError &&
                (error.code === "code_required" || error.code === "bad_body")
              ? t("admin.people.reauth.enter_a_code_too_from_your")
              : problemText(error),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className={styles.confirm}
      aria-labelledby="reauth-title"
      onSubmit={(event) => void submit(event)}
    >
      <h2 id="reauth-title" className={styles.confirmTitle}>
        {t("admin.people.reauth.confirm_it_s_you")}
      </h2>
      <p>
        {noPassword
          ? t("admin.people.reauth.just_say_yes")
          : t("admin.people.reauth.what_enter_your_password_what2_again", {
              what: props.what ?? t("admin.people.reauth.for_changes_to_people"),
              what2: passwordOnly ? "" : t("admin.people.reauth.and_a_code"),
            })}
      </p>
      {provider === undefined ? null : (
        <Button variant="secondary" onPress={() => void withProvider()}>
          {t("admin.people.reauth.with_provider", { label: provider })}
        </Button>
      )}
      {there ? (
        <Note tone="blue">
          {t("admin.people.reauth.provider_tab", { label: provider ?? "" })}{" "}
          <Button
            variant="link"
            onPress={() => {
              setThere(false);
            }}
          >
            {t("admin.people.reauth.use_password")}
          </Button>
        </Note>
      ) : noPassword ? null : (
        <Field
          label={t("admin.people.reauth.your_password")}
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          autoFocus
        />
      )}
      {passwordOnly ? null : (
        <Field
          label={t("admin.people.reauth.code_from_your_app_or")}
          name="code"
          autoComplete="one-time-code"
          value={code}
          onChange={setCode}
        />
      )}
      {emailed === undefined ? null : <Note tone="blue">{emailed}</Note>}
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <div className={styles.actions}>
        <Button
          type="submit"
          variant="primary"
          isDisabled={busy || (!noPassword && (there ? code.trim() === "" : password === ""))}
        >
          {t("admin.people.reauth.confirm_and_continue")}
        </Button>
        <Button variant="secondary" onPress={props.onCancel}>
          {t("admin.people.reauth.cancel")}
        </Button>
        {passwordOnly ? null : (
          <Button variant="link" onPress={() => void emailCode()}>
            {t("admin.people.reauth.email_me_a_code")}
          </Button>
        )}
      </div>
    </form>
  );
}

/**
 * Runs a change; if the server asks for a recent entry, keeps the change
 * until `reauth` is done (render `form` where the change was asked for).
 */
export function useReauthenticated(what?: string) {
  const [waiting, setWaiting] = useState<(() => Promise<void>) | undefined>();
  async function run(change: () => Promise<void>): Promise<void> {
    try {
      await change();
    } catch (error) {
      if (error instanceof ApiError && error.code === "reauthentication_required") {
        setWaiting(() => change);
        return;
      }
      throw error;
    }
  }
  const form =
    waiting === undefined ? null : (
      <Reauth
        {...(what === undefined ? {} : { what })}
        onDone={() => {
          const change = waiting;
          setWaiting(undefined);
          void run(change).catch(() => undefined);
        }}
        onCancel={() => {
          setWaiting(undefined);
        }}
      />
    );
  /** Drops a change waiting for the form (the person changed what they were saving, S-060a). */
  function cancel(): void {
    setWaiting(undefined);
  }
  return { run, form, cancel };
}
