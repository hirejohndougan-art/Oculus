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

const INTRO = () => t("admin.screens.set_up_from_account.your_organization_lets_you_sign_in");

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
      // Also when a new code was asked for: the form is on the first page (S-2015).
      setStarted(undefined);
      setCode("");
      setReauth(chosen);
    } else if (error.code === "invalid_code") {
      setProblem(WRONG_CODE());
    } else if (error.code === "set_up_required") {
      setStarted(undefined);
      setCode("");
      setProblem(t("admin.screens.set_up_from_account.that_set_up_has_ended_start"));
    } else if (error.code === "already_set_up") {
      await queries.invalidateQueries({ queryKey: ME_KEY });
      await navigate("/", { replace: true });
    } else if (error.code === "set_up_link_required") {
      setProblem(t("two_step.set_up_link_wrong"));
    } else if (error.code === "method_not_allowed") {
      setProblem(t("admin.screens.set_up_from_account.your_organization_doesn_t_allow_that"));
    } else if (error.code === "too_many_attempts" || error.code === "unauthenticated") {
      endSession(queries);
      await navigate("/sign-in", {
        replace: true,
        state: {
          notice:
            error.code === "too_many_attempts"
              ? t("admin.screens.set_up_from_account.too_many_wrong_codes_sign_in")
              : t("admin.screens.set_up_from_account.your_session_has_ended_sign_in"),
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
          ? t("admin.screens.set_up_from_account.type_the_6_digit_code_from")
          : t("admin.screens.set_up_from_account.type_the_6_digit_code_your"),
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
        intro={t("admin.screens.set_up_from_account.two_step_sign_in_is_set")}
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
            <span className={styles.box} aria-hidden="true" />
            {t("admin.screens.set_up_from_account.i_have_saved_these_codes_somewhere")}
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
            ? t("admin.screens.set_up_from_account.open_an_authenticator_app_on_your")
            : t("admin.screens.set_up_from_account.we_sent_a_code_to_sent", {
                sentTo: started.sentTo,
              })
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
    <Screen title={t("admin.screens.set_up_from_account.set_up_two_step_sign")} intro={INTRO()}>
      {reauth !== undefined ? (
        <Reauth
          what={t("admin.screens.set_up_from_account.to_set_up_two_step_sign")}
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
