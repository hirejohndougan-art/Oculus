/**
 * The Login screen (mockup Login, T-045): email and password. A right
 * password starts a session waiting for its code (or for setting up
 * two-step sign-in, D-052); every wrong answer reads the same (D-068).
 * Above it, a button for each single sign-on provider that is on (T-156b,
 * D-417): the provider's own page, then back to the code screen; a failed
 * one comes back as `/sign-in?provider=failed`, which says one thing. The
 * tab opened to confirm it's you there (S-442) also ends here, with only
 * whether it worked: the page that asked is in the other tab.
 */
import { useEffect, useState, type SubmitEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { endSession } from "../session";
import { ApiError, api, problemText } from "../api";
import { AuthLayout, authStyles } from "../components/AuthLayout";
import { Button, Field, Note, TextLink } from "../components/ui";
import { EN_BASE as EN } from "@oculus/core/i18n";
import type { PendingState, SignInNotice } from "../types";
import { t } from "../i18n";

export const WRONG_PASSWORD = EN["auth.signin.wrong_password"] ?? "";

export function SignIn() {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const location = useLocation();
  const notice = (location.state as SignInNotice | null)?.notice;
  // S-422: a "Lost your code?" link opened before the password was typed,
  // kept in memory only (the history entry is replaced at once).
  const held = (location.state as SignInNotice | null)?.lostCodeLink;
  const [lostCodeLink] = useState(held);
  useEffect(() => {
    if (held !== undefined) {
      void navigate(location.pathname, { replace: true, state: { notice } });
    }
  }, [held, notice, location.pathname, navigate]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const from = new URLSearchParams(location.search).get("provider");
  const providerFailed = from === "failed";
  const confirming = from === "confirmed" || from === "not_confirmed";
  const [providers, setProviders] = useState<readonly { id: string; label: string }[]>([]);
  const [going, setGoing] = useState<string>();
  useEffect(() => {
    if (confirming) return;
    let live = true;
    api<{ providers: readonly { id: string; label: string }[] }>("/api/sign-in/providers")
      .then((reply) => {
        if (live) setProviders(reply.providers);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [confirming]);

  async function withProvider(provider: { id: string; label: string }) {
    if (going !== undefined) return;
    setGoing(provider.id);
    setProblem(undefined);
    try {
      const reply = await api<{ url: string }>(`/api/sign-in/providers/${provider.id}/start`, {
        body: {},
      });
      window.location.assign(reply.url);
    } catch (error) {
      setProblem(problemText(error));
      setGoing(undefined);
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (email.trim() === "" || password === "") {
      setProblem(t("auth.signin.type_both"));
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      const reply = await api<PendingState>("/api/sign-in", { body: { email, password } });
      setPassword("");
      if (reply.next === "signed_in") {
        // S-309 (D-342): the sign-in rules allow the password alone and this
        // person has no set-up, so the password step signed them in. A new
        // session: nothing of an earlier one may show.
        endSession(queries, { keepCsrfToken: true });
        await navigate("/", { replace: true });
        return;
      }
      if (typeof lostCodeLink === "string" && lostCodeLink !== "") {
        // Back to the link, which now finds this sign-in waiting.
        await navigate("/lost-code", { replace: true, state: { lostCodeLink } });
        return;
      }
      // Only someone who must set up two-step sign-in goes to set it up. A
      // code, or the desktop version's sign-in without one (T-105b, D-216),
      // is the code screen's: it signs the desktop in by itself.
      await navigate(reply.next === "set_up" ? "/sign-in/set-up" : "/sign-in/code");
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.code === "invalid_credentials"
          ? t("auth.signin.wrong_password")
          : problemText(error),
      );
    } finally {
      setBusy(false);
    }
  }

  if (confirming) {
    return (
      <AuthLayout title={t("auth.signin.confirm_title")} intro={null}>
        {from === "confirmed" ? (
          <Note tone="blue">{t("auth.signin.confirmed")}</Note>
        ) : (
          <Note tone="amber" alert>
            {t("auth.signin.not_confirmed")}
          </Note>
        )}
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t("auth.signin.title")} intro={t("auth.signin.intro")}>
      {notice === undefined ? null : <Note tone="blue">{notice}</Note>}
      {providerFailed ? (
        <Note tone="amber" alert>
          {t("auth.signin.provider_failed")}
        </Note>
      ) : null}
      {providers.length === 0 ? null : (
        <div className={authStyles.form}>
          {providers.map((provider) => (
            <Button
              key={provider.id}
              isDisabled={going !== undefined}
              onPress={() => void withProvider(provider)}
            >
              {going === provider.id
                ? t("auth.signin.provider_busy", { label: provider.label })
                : t("auth.signin.provider", { label: provider.label })}
            </Button>
          ))}
          <p>{t("auth.signin.or")}</p>
        </div>
      )}
      <form className={authStyles.form} onSubmit={(e) => void submit(e)} noValidate>
        <Field
          label={t("auth.email")}
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          value={email}
          onChange={setEmail}
          isRequired
          autoFocus
        />
        <Field
          label={t("auth.password")}
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          isRequired
        />
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
        <Button type="submit" isDisabled={busy}>
          {busy ? t("auth.signin.busy") : t("auth.signin.submit")}
        </Button>
        <div className={authStyles.row}>
          <TextLink href="/forgot">{t("auth.signin.forgot")}</TextLink>
        </div>
      </form>
      <Note tone="blue">{t("auth.signin.volunteers")}</Note>
    </AuthLayout>
  );
}
