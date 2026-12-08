/**
 * Setting up two-step sign-in at the first sign-in (D-052, D-077), or after
 * a system admin reset it (then the one-time set-up code from the email is
 * needed). Three steps: start (a new secret), scan the QR code or type the
 * key, then confirm with a code from the app; the 10 recovery codes are then
 * shown **once** and never again. The secret and the codes live only in
 * this screen's state: never in storage, a cache or the address bar.
 *
 * T-104c (D-215): the set-up offers the methods the organization's rule
 * allows (`methods` in the pending state): an authenticator app, an emailed
 * code, or a choice of the two. By email, the first code goes to the
 * account's address and confirming it gives the recovery codes the same way.
 *
 * S-163 (John, 2026-12-01 14:15 CT): a system manager offered emailed codes
 * is told plainly, before choosing and again once a code is sent, that they
 * are weaker than an authenticator app (anyone who can read the mailbox can
 * sign in as them) and that while on email they can't reset other people's
 * authenticators (D-215). An authenticator is recommended, never required.
 */
import { useEffect, useState, type SubmitEvent } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { endSession } from "../session";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { AuthLayout, authStyles } from "../components/AuthLayout";
import { OrganizationPicker } from "../components/OrganizationPicker";
import { QrCode } from "../components/QrCode";
import { Button, Field, Note } from "../components/ui";
import type { OrganizationChoice } from "../types";
import { CODE_AGAIN, WRONG_CODE } from "./Code";
import { usePendingSession } from "./pending";
import styles from "./SetUp.module.css";

interface Sent {
  readonly sentTo: string;
  readonly expiresAt: string;
  /** A system manager setting up by email (S-163): said once a reset's set-up code is accepted. */
  readonly emailWarning?: boolean;
}

/** What a refused send says (T-104c). */
export function sendProblem(error: unknown): string {
  if (error instanceof ApiError && error.status === 429) {
    const wait = Number(error.body.retryAfterSeconds ?? 30);
    return `A code was sent a moment ago. You can ask for another in ${String(Math.max(1, Math.ceil(wait)))} seconds.`;
  }
  if (error instanceof ApiError && error.code === "mail_failed") {
    return "The email couldn't be sent just now. Try again in a minute.";
  }
  return problemText(error);
}

interface Secret {
  readonly secret: string;
  readonly otpauthUri: string;
}

/** The warning a system manager sees about emailed codes (S-163, D-215). */
export function EmailCodesWarning(props: { readonly authenticatorOffered: boolean }) {
  return (
    <Note tone="amber">
      <strong>You are a system manager.</strong> Emailed codes are less secure than an authenticator
      app: anyone who can read your email could sign in as you and manage the whole install. While
      you use emailed codes, you can&apos;t reset other people&apos;s authenticator apps. We
      recommend an authenticator app
      {props.authenticatorOffered
        ? "."
        : ": this install allows emailed codes only, which you can change under System settings, Two-step sign-in."}{" "}
      You may still use email.
    </Note>
  );
}

/** The key in groups of four, as authenticator apps show and accept it. */
export function groupedKey(secret: string): string {
  return secret.replace(/(.{4})(?=.)/g, "$1 ");
}

export function SetUp() {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const pending = usePendingSession();
  const [link, setLink] = useState("");
  const [secret, setSecret] = useState<Secret>();
  const [sent, setSent] = useState<Sent>();
  const [code, setCode] = useState("");
  const [organizations, setOrganizations] = useState<readonly OrganizationChoice[]>();
  const [organizationId, setOrganizationId] = useState<string>();
  const [recoveryCodes, setRecoveryCodes] = useState<readonly string[]>();
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  // The desktop version signs in someone with no set-up without one (T-105b,
  // D-216): never offered set-up on the way in, even by an old link or a
  // reload here. Setting one up stays possible from the person's account.
  useEffect(() => {
    // S-309: likewise while the sign-in rules allow the password alone.
    if (pending?.next === "desktop" || pending?.next === "password") {
      void navigate("/sign-in/code", { replace: true });
    }
  }, [pending, navigate]);

  async function failed(error: unknown) {
    if (!(error instanceof ApiError)) {
      setProblem(problemText(error));
    } else if (error.code === "set_up_link_required") {
      setProblem(
        "That set-up code isn't right or has expired. Use the newest email from your administrator, or ask them to send a new one.",
      );
    } else if (error.code === "already_set_up") {
      await navigate("/sign-in/code", { replace: true });
    } else if (error.code === "invalid_code" && organizations !== undefined) {
      // The code ran out while the organization was chosen: ask for a new
      // one, keeping the choice.
      setOrganizations(undefined);
      setCode("");
      setProblem(CODE_AGAIN);
    } else if (error.code === "invalid_code") {
      setProblem(WRONG_CODE);
    } else if (error.code === "choose_organization") {
      setOrganizations((error.body.organizations ?? []) as OrganizationChoice[]);
    } else if (error.code === "too_many_attempts" || error.code === "unauthenticated") {
      await navigate("/sign-in", {
        replace: true,
        state: { notice: "Your sign-in has ended. Sign in again to finish setting up." },
      });
    } else {
      setProblem(problemText(error));
    }
  }

  const methods = pending?.methods ?? ["authenticator"];

  async function start(method: "authenticator" | "email") {
    if (busy) return;
    if (pending?.setUpLinkRequired === true && link.trim() === "") {
      setProblem("Type the set-up code from the email your administrator sent.");
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      const body = {
        ...(pending?.setUpLinkRequired === true ? { setUpLink: link.trim() } : {}),
        ...(method === "email" ? { method } : {}),
      };
      if (method === "email") {
        setSent(await api<Sent>("/api/sign-in/set-up", { body }));
      } else {
        setSecret(await api<Secret>("/api/sign-in/set-up", { body }));
      }
      setLink("");
    } catch (error) {
      await failed(error);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (code.trim() === "") {
      setProblem("Type the 6-digit code your app shows now.");
      return;
    }
    if (organizations !== undefined && organizationId === undefined) {
      setProblem("Choose the organization to work in.");
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      const reply = await api<{ recoveryCodes: string[] }>("/api/sign-in/set-up/confirm", {
        body: { code, ...(organizationId === undefined ? {} : { organizationId }) },
      });
      setSecret(undefined);
      setSent(undefined);
      setCode("");
      setRecoveryCodes(reply.recoveryCodes);
    } catch (error) {
      await failed(error);
    } finally {
      setBusy(false);
    }
  }

  async function sendAgain() {
    setProblem(undefined);
    try {
      setSent(await api<Sent>("/api/sign-in/send-code", { body: {} }));
    } catch (error) {
      setProblem(sendProblem(error));
    }
  }

  async function finish() {
    setRecoveryCodes(undefined);
    // A new session: nothing of an earlier one may show (its token is the reply's).
    endSession(queries, { keepCsrfToken: true });
    await navigate("/", { replace: true });
  }

  if (recoveryCodes !== undefined) {
    return (
      <AuthLayout
        title="Save your recovery codes"
        intro="If you lose your phone or can't get your email, each of these codes lets you sign in once instead of a code. They are shown only now."
      >
        <Note tone="amber">
          Write these down or print them, and keep them somewhere safe, away from your password.
          Oculus can't show them again.
        </Note>
        <ol className={styles.codes} aria-label="Recovery codes">
          {recoveryCodes.map((c) => (
            <li key={c}>
              <code>{c}</code>
            </li>
          ))}
        </ol>
        <CheckboxField isSelected={saved} onChange={setSaved}>
          <CheckboxButton className={styles.check}>
            <span className={styles.box} aria-hidden="true" />I have saved these codes somewhere
            safe
          </CheckboxButton>
        </CheckboxField>
        <Button variant="primary" isDisabled={!saved} onPress={() => void finish()}>
          Continue to Oculus
        </Button>
      </AuthLayout>
    );
  }

  if (sent !== undefined) {
    return (
      <AuthLayout
        title="Check your email"
        intro={`We sent a 6-digit code to ${sent.sentTo}. It works for 10 minutes. Nobody from your organization will ever ask you for it.`}
      >
        {pending?.emailWarning === true || sent.emailWarning === true ? (
          <EmailCodesWarning authenticatorOffered={methods.includes("authenticator")} />
        ) : null}
        <form className={authStyles.form} onSubmit={(e) => void confirm(e)} noValidate>
          {organizations === undefined ? (
            <Field
              label="6-digit code from the email"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={setCode}
              isRequired
              autoFocus
              maxLength={16}
            />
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
          <Button type="submit" isDisabled={busy}>
            {busy ? "Checking…" : "Confirm"}
          </Button>
          <div className={authStyles.row}>
            <Button variant="link" onPress={() => void sendAgain()}>
              Send a new code
            </Button>
          </div>
        </form>
      </AuthLayout>
    );
  }

  if (secret !== undefined) {
    return (
      <AuthLayout
        title="Scan the code with your app"
        intro="Open an authenticator app on your phone (for example Google Authenticator, Microsoft Authenticator or 2FAS), add an account, and scan this code. Then type the 6-digit code the app shows."
      >
        <div className={styles.qr}>
          <QrCode
            value={secret.otpauthUri}
            label="QR code to add Oculus to your authenticator app"
          />
        </div>
        <div>
          <p className={styles.keyLabel}>Can't scan it? Type this key into the app instead:</p>
          <p className={styles.key}>
            <code>{groupedKey(secret.secret)}</code>
          </p>
        </div>
        <form className={authStyles.form} onSubmit={(e) => void confirm(e)} noValidate>
          {organizations === undefined ? (
            <Field
              label="6-digit code from the app"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={setCode}
              isRequired
              maxLength={16}
            />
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
          <Button type="submit" isDisabled={busy}>
            {busy ? "Checking…" : "Confirm"}
          </Button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Set up two-step sign-in"
      intro={
        methods.includes("email") && methods.includes("authenticator")
          ? "Every Oculus account signs in with a password and a second step: a code from an authenticator app on your phone, or a code sent to your email. The app is safer; email is simpler. Setting it up takes a minute."
          : methods.includes("email")
            ? "Every Oculus account signs in with a password and a second step: a code sent to your email. Setting it up takes a minute."
            : "Every Oculus account signs in with a password and a code from an authenticator app on your phone. Setting it up takes a minute."
      }
    >
      <form
        className={authStyles.form}
        onSubmit={(e) => {
          e.preventDefault();
          void start(methods.includes("authenticator") ? "authenticator" : "email");
        }}
        noValidate
      >
        {pending?.emailWarning === true ? (
          <EmailCodesWarning authenticatorOffered={methods.includes("authenticator")} />
        ) : null}
        {pending?.setUpLinkRequired === true ? (
          <Field
            label="Set-up code from the email"
            name="setUpLink"
            autoComplete="off"
            help="Your administrator reset your two-step sign-in. The email they sent has a one-time set-up code."
            value={link}
            onChange={setLink}
            isRequired
            autoFocus
            maxLength={100}
          />
        ) : null}
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
        <Button type="submit" variant="primary" isDisabled={busy || pending === undefined}>
          {busy
            ? "Starting…"
            : methods.includes("authenticator") && methods.includes("email")
              ? "Use an authenticator app"
              : methods.includes("email")
                ? "Email me a code"
                : "Start setting up"}
        </Button>
        {methods.includes("authenticator") && methods.includes("email") ? (
          <Button
            variant="secondary"
            isDisabled={busy || pending === undefined}
            onPress={() => void start("email")}
          >
            Email me a code instead
          </Button>
        ) : null}
      </form>
    </AuthLayout>
  );
}
