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
import { useLocation, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { endSession } from "../session";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { AuthLayout, authStyles } from "../components/AuthLayout";
import { OrganizationPicker } from "../components/OrganizationPicker";
import { QrCode } from "../components/QrCode";
import { Button, Field, Note } from "../components/ui";
import type { LostCodeState, OrganizationChoice } from "../types";
import { usePendingSession } from "./pending";
import styles from "./SetUp.module.css";
import { t } from "../i18n";
import { sendProblem } from "./sendProblem";

interface Sent {
  readonly sentTo: string;
  readonly expiresAt: string;
  /** A system manager setting up by email (S-163): said once a reset's set-up code is accepted. */
  readonly emailWarning?: boolean;
}

interface Secret {
  readonly secret: string;
  readonly otpauthUri: string;
}

/** The warning a system manager sees about emailed codes (S-163, D-215). */
export function EmailCodesWarning(props: { readonly authenticatorOffered: boolean }) {
  return (
    <Note tone="amber">
      <strong>{t("auth.setup.warn_title")}</strong> {t("auth.setup.warn_body")}
      {props.authenticatorOffered ? "." : t("auth.setup.warn_only_email")}{" "}
      {t("auth.setup.warn_may_use_email")}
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
  // S-422 (D-414): after a "Lost your code?" link was used, its token is the
  // set-up code. It comes in the router's state and is kept in this screen's
  // memory only: the history entry is replaced at once (independent review),
  // so a reload or a restored session doesn't hold it.
  const location = useLocation();
  const held = (location.state as LostCodeState | null)?.lostCodeLink;
  const [linkFromEmail, setLinkFromEmail] = useState(() =>
    typeof held === "string" && held !== "" ? held : undefined,
  );
  useEffect(() => {
    if (held !== undefined) void navigate(location.pathname, { replace: true, state: null });
  }, [held, location.pathname, navigate]);
  const [lostNote, setLostNote] = useState<string>();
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
      // The emailed link ran out: ask for a set-up code, and offer a new link (S-2015).
      setLinkFromEmail(undefined);
      setProblem(t("auth.setup.link_wrong"));
    } else if (error.code === "set_up_required") {
      // The set-up being confirmed has ended (started again in another tab,
      // say): back to the start, not the same refusal for good (S-2015).
      setSecret(undefined);
      setSent(undefined);
      setOrganizations(undefined);
      setCode("");
      setProblem(t("admin.screens.set_up_from_account.that_set_up_has_ended_start"));
    } else if (error.code === "already_set_up") {
      await navigate("/sign-in/code", { replace: true });
    } else if (error.code === "invalid_code" && organizations !== undefined) {
      // The code ran out while the organization was chosen: ask for a new
      // one, keeping the choice.
      setOrganizations(undefined);
      setCode("");
      setProblem(t("auth.code.again"));
    } else if (error.code === "invalid_code") {
      setProblem(t("auth.code.wrong"));
    } else if (error.code === "choose_organization") {
      setOrganizations((error.body.organizations ?? []) as OrganizationChoice[]);
    } else if (error.code === "too_many_attempts" || error.code === "unauthenticated") {
      await navigate("/sign-in", {
        replace: true,
        state: { notice: t("auth.setup.ended") },
      });
    } else {
      setProblem(problemText(error));
    }
  }

  const methods = pending?.methods ?? ["authenticator"];

  async function start(method: "authenticator" | "email") {
    if (busy) return;
    const given = linkFromEmail ?? link.trim();
    if (pending?.setUpLinkRequired === true && given === "") {
      setProblem(t("auth.setup.type_link"));
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      const body = {
        ...(pending?.setUpLinkRequired === true ? { setUpLink: given } : {}),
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
      setProblem(t("auth.setup.type_app_code"));
      return;
    }
    if (organizations !== undefined && organizationId === undefined) {
      setProblem(t("auth.code.choose_org_first"));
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

  async function lostCode() {
    setProblem(undefined);
    try {
      await api("/api/sign-in/lost-code", { body: {} });
      setLostNote(t("auth.code.lost_sent"));
    } catch (error) {
      setProblem(sendProblem(error));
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
      <AuthLayout title={t("auth.setup.codes_title")} intro={t("auth.setup.codes_intro")}>
        <Note tone="amber">{t("auth.setup.codes_note")}</Note>
        <ol className={styles.codes} aria-label={t("auth.setup.codes_label")}>
          {recoveryCodes.map((c) => (
            <li key={c}>
              <code>{c}</code>
            </li>
          ))}
        </ol>
        <CheckboxField isSelected={saved} onChange={setSaved}>
          <CheckboxButton className={styles.check}>
            <span className={styles.box} aria-hidden="true" />
            {t("auth.setup.codes_saved")}
          </CheckboxButton>
        </CheckboxField>
        <Button variant="primary" isDisabled={!saved} onPress={() => void finish()}>
          {t("auth.setup.codes_continue")}
        </Button>
      </AuthLayout>
    );
  }

  if (sent !== undefined) {
    return (
      <AuthLayout
        title={t("auth.setup.email_title")}
        intro={t("auth.code.email_sent", { to: sent.sentTo })}
      >
        {pending?.emailWarning === true || sent.emailWarning === true ? (
          <EmailCodesWarning authenticatorOffered={methods.includes("authenticator")} />
        ) : null}
        <form className={authStyles.form} onSubmit={(e) => void confirm(e)} noValidate>
          {organizations === undefined ? (
            <Field
              label={t("auth.code.email_code_label")}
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
            {busy ? t("auth.code.checking") : t("auth.setup.confirm")}
          </Button>
          <div className={authStyles.row}>
            <Button variant="link" onPress={() => void sendAgain()}>
              {t("auth.code.send_new")}
            </Button>
          </div>
        </form>
      </AuthLayout>
    );
  }

  if (secret !== undefined) {
    return (
      <AuthLayout title={t("auth.setup.scan_title")} intro={t("auth.setup.scan_intro")}>
        <div className={styles.qr}>
          <QrCode value={secret.otpauthUri} label={t("auth.setup.qr_label")} />
        </div>
        <div>
          <p className={styles.keyLabel}>{t("auth.setup.cant_scan")}</p>
          <p className={styles.key}>
            <code>{groupedKey(secret.secret)}</code>
          </p>
        </div>
        <form className={authStyles.form} onSubmit={(e) => void confirm(e)} noValidate>
          {organizations === undefined ? (
            <Field
              label={t("auth.setup.app_code_label")}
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
            {busy ? t("auth.code.checking") : t("auth.setup.confirm")}
          </Button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={t("auth.setup.title")}
      intro={
        methods.includes("email") && methods.includes("authenticator")
          ? t("auth.setup.intro_both")
          : methods.includes("email")
            ? t("auth.setup.intro_email")
            : t("auth.setup.intro_app")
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
        {pending?.setUpLinkRequired === true && linkFromEmail !== undefined ? (
          <Note tone="blue">{t("auth.setup.from_lost_link")}</Note>
        ) : pending?.setUpLinkRequired === true ? (
          <Field
            label={t("auth.setup.link_label")}
            name="setUpLink"
            autoComplete="off"
            help={t("auth.setup.link_help")}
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
            ? t("auth.setup.starting")
            : methods.includes("authenticator") && methods.includes("email")
              ? t("auth.setup.start_app")
              : methods.includes("email")
                ? t("auth.setup.start_email")
                : t("auth.setup.start")}
        </Button>
        {methods.includes("authenticator") && methods.includes("email") ? (
          <Button
            variant="secondary"
            isDisabled={busy || pending === undefined}
            onPress={() => void start("email")}
          >
            {t("auth.setup.start_email_instead")}
          </Button>
        ) : null}
        {pending?.setUpLinkRequired === true &&
        linkFromEmail === undefined &&
        pending.lostCode === true ? (
          // S-422: the set-up code's email lost too: start over by a new link.
          <div className={authStyles.row}>
            <Button variant="link" onPress={() => void lostCode()}>
              {t("auth.setup.lost")}
            </Button>
          </div>
        ) : null}
        {lostNote === undefined ? null : <Note tone="blue">{lostNote}</Note>}
      </form>
    </AuthLayout>
  );
}
