/**
 * The second step (T-045, D-052, D-077): the 6-digit code from the
 * authenticator app, or one recovery code instead. A person in several
 * organizations then chooses one; the same code is sent again with it
 * (nothing was used up). Five wrong codes end the waiting session.
 */
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { endSession } from "../session";
import { ApiError, api, problemText } from "../api";
import { AuthLayout, authStyles } from "../components/AuthLayout";
import { OrganizationPicker } from "../components/OrganizationPicker";
import { Button, Field, Note } from "../components/ui";
import { EN_BASE as EN } from "@oculus/core/i18n";
import type { OrganizationChoice, PendingState } from "../types";
import { usePendingSession } from "./pending";
import { sendProblem } from "./sendProblem";
import { t } from "../i18n";

export const WRONG_CODE = EN["auth.code.wrong"] ?? "";
export const CODE_AGAIN = EN["auth.code.again"] ?? "";

export function Code() {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const pending = usePendingSession();
  const [recovery, setRecovery] = useState(false);
  const [code, setCode] = useState("");
  const [organizations, setOrganizations] = useState<readonly OrganizationChoice[]>();
  const [organizationId, setOrganizationId] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [cancelFailed, setCancelFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (pending?.next === "set_up") void navigate("/sign-in/set-up", { replace: true });
  }, [pending, navigate]);

  // The desktop version (T-105b, D-216), and the sign-in rules' password
  // alone (S-309, D-342): someone with no two-step set-up is signed in
  // without a code; only a choice of organization may be asked.
  const passwordOnly = pending?.next === "password";
  const desktop = pending?.next === "desktop" || passwordOnly;
  const desktopTried = useRef(false);
  // Emailed codes (T-104c, D-215): the first code is sent when the screen
  // opens; "Send a new code" asks again (the server limits how often).
  const byEmail = pending?.method === "email";
  const emailAsked = useRef(false);
  const [emailNote, setEmailNote] = useState<string>();
  // S-422 (D-414): "Lost your code?" emails a link that starts over.
  const [lostNote, setLostNote] = useState<string>();

  async function lostCode() {
    setProblem(undefined);
    try {
      await api("/api/sign-in/lost-code", { body: {} });
      setLostNote(t("auth.code.lost_sent"));
    } catch (error) {
      setProblem(sendProblem(error));
    }
  }

  async function sendCode() {
    setProblem(undefined);
    try {
      const reply = await api<{ sentTo: string }>("/api/sign-in/send-code", { body: {} });
      setEmailNote(t("auth.code.email_sent", { to: reply.sentTo }));
    } catch (error) {
      setProblem(sendProblem(error));
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (desktop) {
      await finish();
      return;
    }
    if (code.trim() === "") {
      setProblem(recovery ? t("auth.code.type_recovery") : t("auth.code.type_code"));
      return;
    }
    if (organizations !== undefined && organizationId === undefined) {
      setProblem(t("auth.code.choose_org_first"));
      return;
    }
    await finish();
  }

  /** Sends the code (or, on the desktop, nothing) with the organization if one was chosen. */
  async function finish() {
    if (desktop && organizations !== undefined && organizationId === undefined) {
      setProblem(t("auth.code.choose_org_first"));
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      await api(
        passwordOnly
          ? "/api/sign-in/password"
          : desktop
            ? "/api/sign-in/desktop"
            : "/api/sign-in/code",
        {
          body: {
            ...(desktop ? {} : recovery ? { recoveryCode: code } : { code }),
            ...(organizationId === undefined ? {} : { organizationId }),
          },
        },
      );
      setCode("");
      // A new session: nothing of an earlier one may show (its token is the reply's).
      endSession(queries, { keepCsrfToken: true });
      await navigate("/", { replace: true });
    } catch (error) {
      if (!(error instanceof ApiError)) {
        setProblem(problemText(error));
      } else if (error.code === "choose_organization") {
        setOrganizations((error.body.organizations ?? []) as OrganizationChoice[]);
      } else if (error.code === "invalid_code" && organizations !== undefined) {
        // The code timed out (or was used) while the organization was
        // chosen: ask for a fresh one, keeping the choice.
        setOrganizations(undefined);
        setCode("");
        setProblem(t("auth.code.again"));
      } else if (error.code === "invalid_code") {
        setProblem(t("auth.code.wrong"));
      } else if (error.code === "use_recovery_code") {
        setRecovery(true);
        setCode("");
        setProblem(t("auth.code.app_unavailable"));
      } else if (error.code === "code_required") {
        // The desktop's mark went, the sign-in rules changed, or a set-up
        // came into use meanwhile.
        await navigate("/sign-in", {
          replace: true,
          state: { notice: t("auth.code.two_step_needed") },
        });
      } else if (error.code === "set_up_required") {
        await navigate("/sign-in/set-up", { replace: true });
      } else if (error.code === "too_many_attempts" || error.code === "unauthenticated") {
        await navigate("/sign-in", {
          replace: true,
          state: {
            notice:
              error.code === "too_many_attempts"
                ? t("auth.code.too_many")
                : t("auth.code.took_too_long"),
          },
        });
      } else {
        setProblem(problemText(error));
      }
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (byEmail && !emailAsked.current) {
      emailAsked.current = true;
      void sendCode();
    }
    if (desktop && !desktopTried.current) {
      desktopTried.current = true;
      void finish();
    }
  });

  async function cancel() {
    // Back to sign in only once the waiting session has really ended (or
    // the server says there is none).
    try {
      await api("/api/sign-out", { body: {} });
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) {
        setCancelFailed(true);
        setProblem(t("auth.code.not_cancelled", { problem: problemText(error) }));
        return;
      }
    }
    await navigate("/sign-in", { replace: true });
  }

  return (
    <AuthLayout
      title={
        organizations !== undefined
          ? t("auth.code.title_org")
          : desktop
            ? t("auth.code.title_desktop")
            : t("auth.code.title_code")
      }
      intro={
        organizations !== undefined
          ? t("auth.code.intro_org")
          : passwordOnly
            ? t("auth.code.intro_password_only")
            : desktop
              ? t("auth.code.intro_desktop")
              : recovery
                ? t("auth.code.intro_recovery")
                : byEmail
                  ? (emailNote ??
                    t("auth.code.intro_email", {
                      to: pending.sentTo ?? t("auth.code.your_email"),
                    }))
                  : t("auth.code.intro_app")
      }
    >
      <form className={authStyles.form} onSubmit={(e) => void submit(e)} noValidate>
        {pending?.moveToAuthenticator === true && organizations === undefined ? (
          // T-104d (D-220): the rule no longer allows emailed codes.
          <Note tone="blue">{t("auth.code.move_to_app")}</Note>
        ) : null}
        {organizations === undefined && desktop ? null : organizations === undefined ? (
          recovery ? (
            <Field
              key="recovery"
              label={t("auth.code.recovery_label")}
              name="recoveryCode"
              autoComplete="off"
              help={t("auth.code.recovery_help")}
              value={code}
              onChange={setCode}
              isRequired
              autoFocus
              maxLength={64}
            />
          ) : (
            <Field
              key="code"
              label={byEmail ? t("auth.code.email_code_label") : t("auth.code.code_label")}
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={setCode}
              isRequired
              autoFocus
              maxLength={16}
            />
          )
        ) : (
          <OrganizationPicker
            organizations={organizations}
            value={organizationId}
            onChange={setOrganizationId}
          />
        )}
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
        {cancelFailed ? (
          <Button
            variant="secondary"
            onPress={() => {
              setCancelFailed(false);
              void cancel();
            }}
          >
            {t("auth.code.try_again")}
          </Button>
        ) : null}
        <Button type="submit" isDisabled={busy || pending === undefined}>
          {busy ? t("auth.code.checking") : t("auth.code.continue")}
        </Button>
        <div className={authStyles.row}>
          {organizations === undefined && !desktop ? (
            <Button
              variant="link"
              onPress={() => {
                setRecovery(!recovery);
                setCode("");
                setProblem(undefined);
              }}
            >
              {recovery
                ? byEmail
                  ? t("auth.code.use_emailed")
                  : t("auth.code.use_app")
                : t("auth.code.use_recovery")}
            </Button>
          ) : null}
          {organizations === undefined && byEmail && !recovery ? (
            <Button variant="link" onPress={() => void sendCode()}>
              {t("auth.code.send_new")}
            </Button>
          ) : null}
          {organizations === undefined && !desktop && pending?.lostCode === true ? (
            <Button variant="link" onPress={() => void lostCode()}>
              {t("auth.code.lost")}
            </Button>
          ) : null}
          <Button variant="link" onPress={() => void cancel()}>
            {t("auth.code.cancel")}
          </Button>
        </div>
        {lostNote === undefined ? null : <Note tone="blue">{lostNote}</Note>}
        {organizations === undefined &&
        !desktop &&
        pending !== undefined &&
        pending.lostCode !== true ? (
          // S-422: no link while mail isn't set up or the rules say no.
          <Note tone="blue">{t("auth.code.lost_no_mail")}</Note>
        ) : null}
      </form>
    </AuthLayout>
  );
}

export type { PendingState };
