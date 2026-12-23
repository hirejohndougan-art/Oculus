/**
 * Setting up two-step sign-in from a signed-in account (S-318, D-380). With
 * Password only ticked in the sign-in rules, the password completes the
 * sign-in, so nobody is offered a set-up on the way in; this screen (`/two-step`,
 * "Set up two-step sign-in" in the account menu) lets someone with none set
 * one up: an authenticator app or an emailed code, as the rule allows. The
 * password again first if the last entry is over 10 minutes old; then the
 * QR code (or the emailed code), the code to confirm, and the recovery codes
 * shown **once**. Every other session of the person ends when it is
 * confirmed. The secret and the codes live only in this screen's state.
 */
import { useState, type ReactNode, type SubmitEvent } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  CheckboxButton,
  CheckboxField,
  Label,
  RadioButton,
  RadioField,
  RadioGroup,
} from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { t } from "../i18n";
import { authStyles } from "../components/AuthLayout";
import picker from "../components/OrganizationPicker.module.css";
import { QrCode } from "../components/QrCode";
import { Button, Field, Note } from "../components/ui";
import { ME_KEY } from "../frame/useMe";
import frame from "../frame/Frame.module.css";
import { Reauth } from "../people/Reauth";
import { endSession } from "../session";
import { WRONG_CODE } from "./Code";
import { groupedKey } from "./SetUp";
import { sendProblem } from "./sendProblem";
import styles from "./SetUp.module.css";

type Method = "authenticator" | "email";

type Started =
  | { readonly method: "authenticator"; readonly secret: string; readonly otpauthUri: string }
  | { readonly method: "email"; readonly sentTo: string; readonly expiresAt: string };

const INTRO =
  "Your organization lets you sign in with your password alone. A second step keeps your account safe even if someone learns your password: once it is set up, you sign in with your password and a code.";

export function SetUpFromAccount(props: {
  readonly methods: readonly Method[];
  /** S-390: after a system manager's reset, the set-up code from the link is asked for. */
  readonly linkRequired?: boolean;
}) {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [method, setMethod] = useState<Method | undefined>(
    props.methods.length === 1 ? props.methods[0] : undefined,
  );
  const [reauth, setReauth] = useState<Method>();
  const [started, setStarted] = useState<Started>();
  const [code, setCode] = useState("");
  const [link, setLink] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<readonly string[]>();
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function failed(error: unknown, chosen?: Method) {
    if (!(error instanceof ApiError)) {
      setProblem(problemText(error));
    } else if (error.code === "reauthentication_required" && chosen !== undefined) {
      setReauth(chosen);
    } else if (error.code === "invalid_code") {
      setProblem(WRONG_CODE);
    } else if (error.code === "enrolment_required") {
      setStarted(undefined);
      setCode("");
      setProblem("That set-up has ended. Start again.");
    } else if (error.code === "already_enrolled") {
      await queries.invalidateQueries({ queryKey: ME_KEY });
      await navigate("/", { replace: true });
    } else if (error.code === "set_up_link_required") {
      setProblem(t("two_step.set_up_link_wrong"));
    } else if (error.code === "method_not_allowed") {
      setProblem("Your organization doesn't allow that way of signing in just now.");
    } else if (error.code === "too_many_attempts" || error.code === "unauthenticated") {
      endSession(queries);
      await navigate("/sign-in", {
        replace: true,
        state: {
          notice:
            error.code === "too_many_attempts"
              ? "Too many wrong codes. Sign in again."
              : "Your session has ended. Sign in again.",
        },
      });
    } else if (error.status === 429 || error.code === "mail_failed") {
      setProblem(sendProblem(error));
    } else {
      setProblem(problemText(error));
    }
  }

  async function start(chosen: Method) {
    if (busy) return;
    const needsLink = props.linkRequired === true;
    if (needsLink && link.trim() === "") {
      setProblem(t("two_step.set_up_link_missing"));
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      setStarted(
        await api<Started>("/api/two-step/set-up", {
          body: { method: chosen, ...(needsLink ? { setUpLink: link.trim() } : {}) },
        }),
      );
      setReauth(undefined);
      setCode("");
    } catch (error) {
      await failed(error, chosen);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    if (code.trim() === "") {
      setProblem(
        started?.method === "email"
          ? "Type the 6-digit code from your email."
          : "Type the 6-digit code your app shows now.",
      );
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      const reply = await api<{ recoveryCodes: string[] }>("/api/two-step/set-up/confirm", {
        body: { code },
      });
      setStarted(undefined);
      setCode("");
      setRecoveryCodes(reply.recoveryCodes);
    } catch (error) {
      await failed(error);
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setRecoveryCodes(undefined);
    await queries.invalidateQueries({ queryKey: ME_KEY });
    await navigate("/", { replace: true });
  }

  const problemNote =
    problem === undefined ? null : (
      <Note tone="amber" alert>
        {problem}
      </Note>
    );

  if (recoveryCodes !== undefined) {
    return (
      <Screen
        title={t("admin.screens.set_up_from_account.save_your_recovery_codes")}
        intro="Two-step sign-in is set up, and you were signed out everywhere else. If you lose your phone or can't get your email, each of these codes lets you sign in once instead. They are shown only now."
      >
        <Note tone="amber">{t("admin.screens.set_up_from_account.write_these_down_or_print")}</Note>
        <ol
          className={styles.codes}
          aria-label={t("admin.screens.set_up_from_account.recovery_codes")}
        >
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
        <div>
          <Button variant="primary" isDisabled={!saved} onPress={() => void finish()}>
            {t("admin.screens.set_up_from_account.continue_to_oculus")}
          </Button>
        </div>
      </Screen>
    );
  }

  if (started !== undefined) {
    const byApp = started.method === "authenticator";
    return (
      <Screen
        title={
          byApp
            ? t("admin.screens.set_up_from_account.scan_the_code_with_your")
            : t("admin.screens.set_up_from_account.check_your_email")
        }
        intro={
          byApp
            ? "Open an authenticator app on your phone (for example Google Authenticator, Microsoft Authenticator or 2FAS), add an account, and scan this code. Then type the 6-digit code the app shows."
            : `We sent a code to ${started.sentTo}. It works for 10 minutes. Nobody from your organization will ever ask you for it.`
        }
      >
        {started.method === "authenticator" ? (
          <>
            <div className={styles.qr}>
              <QrCode
                value={started.otpauthUri}
                label={t("admin.screens.set_up_from_account.qr_code_to_add_oculus")}
              />
            </div>
            <div>
              <p className={styles.keyLabel}>
                {t("admin.screens.set_up_from_account.can_t_scan_it_type")}
              </p>
              <p className={styles.key}>
                <code>{groupedKey(started.secret)}</code>
              </p>
            </div>
          </>
        ) : null}
        <form className={authStyles.form} onSubmit={(e) => void confirm(e)} noValidate>
          <Field
            label={
              byApp
                ? t("admin.screens.set_up_from_account.6_digit_code_from_the")
                : t("admin.screens.set_up_from_account.6_digit_code_from_your")
            }
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={setCode}
            isRequired
            maxLength={16}
          />
          {problemNote}
          <div>
            <Button type="submit" isDisabled={busy}>
              {busy
                ? t("admin.screens.set_up_from_account.checking")
                : t("admin.screens.set_up_from_account.confirm")}
            </Button>
          </div>
          {byApp ? null : (
            <div className={authStyles.row}>
              <Button variant="link" onPress={() => void start("email")}>
                {t("admin.screens.set_up_from_account.send_a_new_code")}
              </Button>
            </div>
          )}
        </form>
      </Screen>
    );
  }

  return (
    <Screen title={t("admin.screens.set_up_from_account.set_up_two_step_sign")} intro={INTRO}>
      {reauth !== undefined ? (
        <Reauth
          what="To set up two-step sign-in"
          onDone={() => void start(reauth)}
          onCancel={() => {
            setReauth(undefined);
          }}
        />
      ) : (
        <div className={authStyles.form}>
          {props.methods.length > 1 ? (
            <RadioGroup
              className={picker.group}
              value={method ?? null}
              onChange={(value) => {
                setMethod(value === "email" ? "email" : "authenticator");
              }}
              isRequired
            >
              <Label className={picker.label}>
                {t("admin.screens.set_up_from_account.how_would_you_like_to")}
              </Label>
              {props.methods.map((m) => (
                <RadioField key={m} value={m}>
                  <RadioButton className={picker.choice}>
                    <span className={picker.dot} aria-hidden="true" />
                    {m === "authenticator"
                      ? t("admin.screens.set_up_from_account.an_authenticator_app_on_my")
                      : t("admin.screens.set_up_from_account.a_code_emailed_to_me")}
                  </RadioButton>
                </RadioField>
              ))}
            </RadioGroup>
          ) : null}
          {props.linkRequired === true ? (
            <Field
              label={t("two_step.set_up_link_label")}
              name="setUpLink"
              autoComplete="off"
              help={t("two_step.set_up_link_help")}
              value={link}
              onChange={setLink}
              isRequired
              maxLength={100}
            />
          ) : null}
          {problemNote}
          <div>
            <Button
              variant="primary"
              isDisabled={busy || method === undefined}
              onPress={() => {
                if (method !== undefined) void start(method);
              }}
            >
              {busy
                ? t("admin.screens.set_up_from_account.starting")
                : t("admin.screens.set_up_from_account.start_setting_up")}
            </Button>
          </div>
        </div>
      )}
    </Screen>
  );
}

function Screen(props: {
  readonly title: string;
  readonly intro: string;
  readonly children: ReactNode;
}) {
  return (
    <section className={authStyles.form} aria-labelledby="set-up-title">
      <div>
        <h1 id="set-up-title" className={frame.pageTitle}>
          {props.title}
        </h1>
        <p className={frame.lead}>{props.intro}</p>
      </div>
      {props.children}
    </section>
  );
}
