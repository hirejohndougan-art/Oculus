/**
 * Choosing a new password from a reset link (D-078). The link carries the
 * token in the fragment (`/reset#<token>`), which the browser never sends to
 * the server or in a Referer; this screen reads it once and takes it out of
 * the address bar and history at once. Nobody is signed in by a reset: the
 * person signs in afresh, with their code.
 */
import { useState, type SubmitEvent } from "react";
import { ApiError, api, problemText } from "../api";
import { AuthLayout, authStyles } from "../components/AuthLayout";
import { Button, Field, Note, TextLink } from "../components/ui";
import { t } from "../i18n";

/** Reads the token from the fragment once and removes it from the address bar. */
function takeToken(): string {
  const hash = window.location.hash;
  if (hash.length > 1) {
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }
  return hash.startsWith("#") ? hash.slice(1) : "";
}

export function ResetComplete() {
  const [token] = useState(takeToken);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [state, setState] = useState<"form" | "done" | "dead">(token === "" ? "dead" : "form");
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    setFieldError(undefined);
    setProblem(undefined);
    if (password === "") {
      setFieldError(t("auth.complete.type_new"));
      return;
    }
    if (password !== again) {
      setProblem(t("auth.complete.mismatch"));
      return;
    }
    setBusy(true);
    try {
      await api("/api/password-reset/complete", { body: { token, password } });
      setPassword("");
      setAgain("");
      setState("done");
    } catch (error) {
      if (error instanceof ApiError && error.code === "invalid_reset") {
        setState("dead");
      } else if (error instanceof ApiError && error.code === "invalid_password") {
        const issues = Array.isArray(error.body.issues) ? error.body.issues : [];
        const first = issues[0] as { message?: unknown } | undefined;
        setFieldError(typeof first?.message === "string" ? first.message : t("auth.complete.weak"));
      } else {
        setProblem(problemText(error));
      }
    } finally {
      setBusy(false);
    }
  }

  if (state === "dead") {
    return (
      <AuthLayout title={t("auth.complete.dead_title")} intro={t("auth.complete.dead_intro")}>
        <Note tone="amber" alert>
          {t("auth.complete.dead_note")}
        </Note>
        <div className={authStyles.row}>
          <TextLink href="/forgot">{t("auth.complete.ask_new")}</TextLink>
          <TextLink href="/sign-in">{t("auth.back_to_sign_in")}</TextLink>
        </div>
      </AuthLayout>
    );
  }

  if (state === "done") {
    return (
      <AuthLayout title={t("auth.complete.done_title")} intro={t("auth.complete.done_intro")}>
        <Note tone="green" alert>
          {t("auth.complete.done_note")}
        </Note>
        <div className={authStyles.row}>
          <TextLink href="/sign-in">{t("auth.signin.submit")}</TextLink>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t("auth.reset.title")} intro={t("auth.complete.intro")}>
      <form className={authStyles.form} onSubmit={(e) => void submit(e)} noValidate>
        <Field
          label={t("auth.complete.new_password")}
          name="password"
          type="password"
          autoComplete="new-password"
          help={t("auth.complete.password_help")}
          value={password}
          onChange={setPassword}
          error={fieldError}
          isRequired
          autoFocus
        />
        <Field
          label={t("auth.complete.again")}
          name="again"
          type="password"
          autoComplete="new-password"
          value={again}
          onChange={setAgain}
          isRequired
        />
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
        <Button type="submit" isDisabled={busy}>
          {busy ? t("auth.complete.saving") : t("auth.complete.save")}
        </Button>
      </form>
    </AuthLayout>
  );
}
