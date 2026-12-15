/**
 * "Forgot your password?" (D-078): asks for a reset link. The reply is the
 * same whether or not the address has an account, so this screen says the
 * same thing either way.
 */
import { useState, type SubmitEvent } from "react";
import { api, problemText } from "../api";
import { AuthLayout, authStyles } from "../components/AuthLayout";
import { EN_BASE as EN } from "@oculus/core/i18n";
import { Button, Field, Note, TextLink } from "../components/ui";
import { t } from "../i18n";

export const RESET_SENT = EN["auth.reset.sent"] ?? "";

export function ResetRequest() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (email.trim() === "") {
      setProblem(t("auth.reset.type_email"));
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      await api("/api/password-reset", { body: { email } });
      setSent(true);
    } catch (error) {
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title={t("auth.reset.title")} intro={t("auth.reset.intro")}>
      {sent ? (
        <Note tone="green" alert>
          {t("auth.reset.sent")}
        </Note>
      ) : (
        <form className={authStyles.form} onSubmit={(e) => void submit(e)} noValidate>
          <Field
            label={t("auth.email")}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            value={email}
            onChange={setEmail}
            isRequired
            autoFocus
          />
          {problem === undefined ? null : (
            <Note tone="amber" alert>
              {problem}
            </Note>
          )}
          <Button type="submit" isDisabled={busy}>
            {busy ? t("auth.reset.sending") : t("auth.reset.send")}
          </Button>
        </form>
      )}
      <div className={authStyles.row}>
        <TextLink href="/sign-in">{t("auth.back_to_sign_in")}</TextLink>
      </div>
    </AuthLayout>
  );
}
