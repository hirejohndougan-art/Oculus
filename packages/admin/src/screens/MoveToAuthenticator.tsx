/**
 * Moving from emailed codes to an authenticator app (T-104d, D-220). Two
 * ways in:
 *
 * - **Required**: the organization's rule no longer allows emailed codes
 *   (or mail can't be sent). Right after signing in with one last emailed
 *   code, the frame shows this screen instead of anything else (`GET
 *   /api/me` says `twoStepMove: "required"`), as a page of its own with
 *   only "Sign out" beside it.
 * - **Offered**: under "either", from the account menu (`/two-step`), inside
 *   the frame.
 *
 * Steps, as setting up at the first sign-in (SetUp.tsx): start (a new
 * secret; the password and a code again first if the last entry is over 10
 * minutes old), scan the QR code or type the key, confirm with the code
 * emailed for the move (sent as the QR code shows; or a recovery code) and
 * a code from the app; then the new recovery codes are shown **once**. The emailed
 * codes keep working until the app's code is confirmed. The secret and the
 * codes live only in this screen's state: never in storage, a cache or the
 * address bar.
 */
import { useState, type ReactNode, type SubmitEvent } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { CheckboxButton, CheckboxField } from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { clearCaptureQueue } from "../records/captureQueue";
import { AuthLayout, authStyles } from "../components/AuthLayout";
import { QrCode } from "../components/QrCode";
import { Button, Field, Note } from "../components/ui";
import { ME_KEY } from "../frame/useMe";
import frame from "../frame/Frame.module.css";
import { announceSignedOut } from "../idle/channel";
import { Reauth } from "../people/Reauth";
import { endSession } from "../session";
import { WRONG_CODE } from "./Code";
import { SetUpFromAccount } from "./SetUpFromAccount";
import { sendProblem } from "./sendProblem";
import { groupedKey } from "./SetUp";
import styles from "./SetUp.module.css";
import { t } from "../i18n";

interface Secret {
  readonly secret: string;
  readonly otpauthUri: string;
}

const REQUIRED_INTRO = () =>
  t("admin.screens.move_to_authenticator.your_organization_now_asks_everyone_to");
const OFFERED_INTRO = () =>
  t("admin.screens.move_to_authenticator.an_authenticator_app_on_your_phone");

export function MoveToAuthenticator(props: {
  /** The rule requires it: a page of its own, before anything else. */
  readonly required: boolean;
  /** The session's marker, for telling the other tabs on signing out. */
  readonly sessionMarker?: string;
  /**
   * A system manager: while required, System settings' sign-in rules stay
   * open to them (S-167), so one who narrowed the rule can widen it again.
   */
  readonly systemManager?: boolean;
}) {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const [reauth, setReauth] = useState(false);
  const [secret, setSecret] = useState<Secret>();
  const [code, setCode] = useState("");
  // The person's own emailed code (sent for this move) or a recovery code:
  // the app's code alone doesn't replace their two-step sign-in (D-220).
  const [proof, setProof] = useState("");
  const [emailed, setEmailed] = useState<string>();
  const [recoveryCodes, setRecoveryCodes] = useState<readonly string[]>();
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function failed(error: unknown) {
    if (!(error instanceof ApiError)) {
      setProblem(problemText(error));
    } else if (error.code === "reauthentication_required") {
      setReauth(true);
    } else if (error.code === "invalid_code") {
      setProblem(WRONG_CODE());
    } else if (error.code === "move_not_started") {
      setSecret(undefined);
      setCode("");
      setProblem(t("admin.screens.move_to_authenticator.that_set_up_has_ended_start"));
    } else if (error.code === "not_by_email") {
      // Already on an authenticator (another tab finished it, say).
      await queries.invalidateQueries({ queryKey: ME_KEY });
      await navigate("/", { replace: true });
    } else if (error.code === "method_not_allowed") {
      setProblem(
        t("admin.screens.move_to_authenticator.your_organization_doesn_t_use_authenticator"),
      );
    } else if (error.code === "too_many_attempts" || error.code === "unauthenticated") {
      endSession(queries);
      await navigate("/sign-in", {
        replace: true,
        state: {
          notice:
            error.code === "too_many_attempts"
              ? t("admin.screens.move_to_authenticator.too_many_wrong_codes_sign_in")
              : t("admin.screens.move_to_authenticator.your_session_has_ended_sign_in"),
        },
      });
    } else {
      setProblem(problemText(error));
    }
  }

  async function start() {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      setSecret(await api<Secret>("/api/two-step/move", { body: {} }));
      setReauth(false);
      await emailCode();
    } catch (error) {
      await failed(error);
    } finally {
      setBusy(false);
    }
  }

  /** A code to the person's email for this move (the server limits how often). */
  async function emailCode() {
    setEmailed(undefined);
    // What was wrong with the last code, or its sending, isn't about this one.
    setProblem(undefined);
    try {
      const reply = await api<{ sentTo: string }>("/api/two-step/send-code", {
        body: { purpose: "move" },
      });
      setEmailed(
        t("admin.screens.move_to_authenticator.we_sent_a_code_to_sent", { sentTo: reply.sentTo }),
      );
    } catch (error) {
      setProblem(
        error instanceof ApiError && error.code === "method_not_allowed"
          ? t("admin.screens.move_to_authenticator.oculus_can_t_send_email_here")
          : sendProblem(error),
      );
    }
  }

  async function confirm(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const typedProof = proof.trim();
    if (typedProof === "") {
      setProblem(t("admin.screens.move_to_authenticator.type_the_code_from_your_email"));
      return;
    }
    if (code.trim() === "") {
      setProblem(t("admin.screens.move_to_authenticator.type_the_6_digit_code_your"));
      return;
    }
    setBusy(true);
    setProblem(undefined);
    try {
      const reply = await api<{ recoveryCodes: string[] }>("/api/two-step/move/confirm", {
        body: /^\d{6}$/.test(typedProof)
          ? { code, emailCode: typedProof }
          : { code, recoveryCode: typedProof },
      });
      setSecret(undefined);
      setCode("");
      setProof("");
      setEmailed(undefined);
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

  async function signOut() {
    try {
      await api("/api/sign-out", { body: {} });
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) {
        setProblem(
          t("admin.screens.move_to_authenticator.you_are_still_signed_in_problem", {
            problem: problemText(error),
          }),
        );
        return;
      }
    }
    announceSignedOut(props.sessionMarker, "manual");
    await clearCaptureQueue();
    endSession(queries);
    await navigate("/sign-in", {
      replace: true,
      state: { notice: t("admin.screens.move_to_authenticator.you_are_signed_out") },
    });
  }

  const problemNote =
    problem === undefined ? null : (
      <Note tone="amber" alert>
        {problem}
      </Note>
    );
  const signOutLink = props.required ? (
    <div className={authStyles.row}>
      {props.systemManager === true ? (
        <Button
          variant="link"
          onPress={() => {
            void navigate("/settings/sign-in");
          }}
        >
          {t("admin.screens.move_to_authenticator.change_the_sign_in_rules")}
        </Button>
      ) : null}
      <Button variant="link" onPress={() => void signOut()}>
        {t("admin.screens.move_to_authenticator.sign_out")}
      </Button>
    </div>
  ) : null;

  if (recoveryCodes !== undefined) {
    return (
      <Page
        required={props.required}
        title={t("admin.screens.move_to_authenticator.save_your_new_recovery_codes")}
        intro={t("admin.screens.move_to_authenticator.your_authenticator_app_is_set_up")}
      >
        <Note tone="amber">
          {t("admin.screens.move_to_authenticator.write_these_down_or_print")}
        </Note>
        <ol
          className={styles.codes}
          aria-label={t("admin.screens.move_to_authenticator.recovery_codes")}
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
            {t("admin.screens.move_to_authenticator.i_have_saved_these_codes_somewhere")}
          </CheckboxButton>
        </CheckboxField>
        <div>
          <Button variant="primary" isDisabled={!saved} onPress={() => void finish()}>
            {t("admin.screens.move_to_authenticator.continue_to_oculus")}
          </Button>
        </div>
      </Page>
    );
  }

  if (secret !== undefined) {
    return (
      <Page
        required={props.required}
        title={t("admin.screens.move_to_authenticator.scan_the_code_with_your")}
        intro={t("admin.screens.move_to_authenticator.open_an_authenticator_app_on_your")}
      >
        <div className={styles.qr}>
          <QrCode
            value={secret.otpauthUri}
            label={t("admin.screens.move_to_authenticator.qr_code_to_add_oculus")}
          />
        </div>
        <div>
          <p className={styles.keyLabel}>
            {t("admin.screens.move_to_authenticator.can_t_scan_it_type")}
          </p>
          <p className={styles.key}>
            <code>{groupedKey(secret.secret)}</code>
          </p>
        </div>
        <form className={authStyles.form} onSubmit={(e) => void confirm(e)} noValidate>
          {emailed === undefined ? null : <Note tone="blue">{emailed}</Note>}
          <Field
            label={t("admin.screens.move_to_authenticator.code_from_your_email_or")}
            name="proof"
            autoComplete="one-time-code"
            value={proof}
            onChange={setProof}
            isRequired
            maxLength={64}
          />
          <Field
            label={t("admin.screens.move_to_authenticator.6_digit_code_from_the")}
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
                ? t("admin.screens.move_to_authenticator.checking")
                : t("admin.screens.move_to_authenticator.confirm")}
            </Button>
          </div>
          <div className={authStyles.row}>
            <Button variant="link" onPress={() => void emailCode()}>
              {t("admin.screens.move_to_authenticator.send_a_new_code")}
            </Button>
          </div>
        </form>
        {signOutLink}
      </Page>
    );
  }

  return (
    <Page
      required={props.required}
      title={
        props.required
          ? t("admin.screens.move_to_authenticator.set_up_an_authenticator_app")
          : t("admin.screens.move_to_authenticator.use_an_authenticator_app")
      }
      intro={props.required ? REQUIRED_INTRO() : OFFERED_INTRO()}
    >
      {reauth ? (
        <Reauth
          what={t("admin.screens.move_to_authenticator.to_set_up_an_authenticator_app")}
          onDone={() => void start()}
          onCancel={() => {
            setReauth(false);
          }}
        />
      ) : (
        <div className={authStyles.form}>
          {problemNote}
          <div>
            <Button variant="primary" isDisabled={busy} onPress={() => void start()}>
              {busy
                ? t("admin.screens.move_to_authenticator.starting")
                : t("admin.screens.move_to_authenticator.start_setting_up")}
            </Button>
          </div>
        </div>
      )}
      {signOutLink}
    </Page>
  );
}

/** A page of its own when required (as the sign-in screens), else a screen in the frame. */
function Page(props: {
  readonly required: boolean;
  readonly title: string;
  readonly intro: string;
  readonly children: ReactNode;
}) {
  if (props.required) {
    return (
      <AuthLayout title={props.title} intro={props.intro}>
        {props.children}
      </AuthLayout>
    );
  }
  return (
    <section className={authStyles.form} aria-labelledby="move-title">
      <div>
        <h1 id="move-title" className={frame.pageTitle}>
          {props.title}
        </h1>
        <p className={frame.lead}>{props.intro}</p>
      </div>
      {props.children}
    </section>
  );
}

/** The `/two-step` screen in the frame: the move when offered, else what applies. */
export function TwoStepScreen(props: {
  readonly move: "required" | "offered" | null | undefined;
  /** S-318: the methods someone with no set-up may set up here. */
  readonly setUp?: readonly ("authenticator" | "email")[];
  /** S-390: after a reset, the set-up asks for the set-up code from the link. */
  readonly linkRequired?: boolean;
}) {
  if (props.move === "offered" || props.move === "required") {
    return <MoveToAuthenticator required={false} />;
  }
  if (props.setUp !== undefined && props.setUp.length > 0) {
    return <SetUpFromAccount methods={props.setUp} linkRequired={props.linkRequired === true} />;
  }
  return (
    <section className={authStyles.form} aria-labelledby="two-step-title">
      <h1 id="two-step-title" className={frame.pageTitle}>
        {t("admin.screens.move_to_authenticator.two_step_sign_in")}
      </h1>
      <Note tone="blue">{t("admin.screens.move_to_authenticator.there_is_nothing_to_change")}</Note>
    </section>
  );
}
