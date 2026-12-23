/**
 * Joining from an invitation (T-075, D-068). The email links to
 * `/invitation#<token>`: the token is in the fragment, which the browser
 * never sends to the server or in a Referer, and this screen reads it once
 * and takes it out of the address bar and history at once (as the reset
 * link does). It is kept only in this screen's state.
 *
 * A new person types the address the invitation was sent to, their name
 * and a password; the account is made and signed in, and the next screen is
 * setting up two-step sign-in. Someone who already has an Oculus account is
 * told so (only once the whole form is right) and joins with the account
 * they are signed in with instead.
 */
import { useState, type SubmitEvent } from "react";
import { useNavigate } from "react-router";
import { ApiError, api, problemText } from "../api";
import { AuthLayout, authStyles } from "../components/AuthLayout";
import { Button, Field, Note, TextLink } from "../components/ui";
import type { PendingState } from "../types";
import { t } from "../i18n";

/** Reads the token from the fragment once and removes it from the address bar. */
function takeToken(): string {
  const hash = window.location.hash;
  if (hash.length > 1) {
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }
  return hash.startsWith("#") ? hash.slice(1) : "";
}

interface Accepted extends Partial<PendingState> {
  readonly joined: true;
  readonly signedIn: boolean;
}

interface FormIssue {
  readonly path?: readonly unknown[];
  readonly message?: unknown;
}

export const DEAD_INVITATION = () =>
  t("admin.screens.accept_invitation.this_invitation_link_can_t_be");
export const WRONG_ADDRESS_OR_DEAD = () =>
  t("admin.screens.accept_invitation.this_invitation_can_t_be_used");
export const MAYBE_MADE = () =>
  t("admin.screens.accept_invitation.if_it_happens_again_your_account");
export const SIGN_IN_FIRST = () =>
  t("admin.screens.accept_invitation.sign_in_to_your_oculus_account");

type State = "form" | "dead" | "exists" | "made" | "joined";

export function AcceptInvitation() {
  const navigate = useNavigate();
  const [token] = useState(takeToken);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [nameError, setNameError] = useState<string>();
  const [passwordError, setPasswordError] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [state, setState] = useState<State>(token === "" ? "dead" : "form");
  const [organizationName, setOrganizationName] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    setNameError(undefined);
    setPasswordError(undefined);
    setProblem(undefined);
    if (email.trim() === "" || name.trim() === "" || password === "") {
      setProblem(t("admin.screens.accept_invitation.type_your_email_address_your_name"));
      return;
    }
    if (password !== again) {
      setProblem(t("admin.screens.accept_invitation.the_two_passwords_aren_t_the"));
      return;
    }
    setBusy(true);
    try {
      const reply = await api<Accepted>("/api/invitation/accept", {
        body: { token, email: email.trim(), displayName: name.trim(), password },
      });
      setPassword("");
      setAgain("");
      if (reply.signedIn && reply.next !== undefined) {
        await navigate(reply.next === "code" ? "/sign-in/code" : "/sign-in/set-up", {
          replace: true,
        });
      } else {
        setState("made");
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === "invalid_invitation") {
        // A mistyped address reads the same as a dead link (D-068), and the
        // token is out of the address bar: keep the form, so a typo can be
        // put right without asking for a new link.
        setProblem(WRONG_ADDRESS_OR_DEAD());
      } else if (error instanceof ApiError && error.code === "account_exists") {
        setPassword("");
        setAgain("");
        setState("exists");
      } else if (error instanceof ApiError && error.code === "invalid_form") {
        const issues = (Array.isArray(error.body.issues) ? error.body.issues : []) as FormIssue[];
        const messageFor = (field: string) => {
          const found = issues.find((i) => Array.isArray(i.path) && i.path[0] === field);
          return typeof found?.message === "string" ? found.message : undefined;
        };
        setNameError(messageFor("displayName"));
        setPasswordError(messageFor("password"));
      } else {
        // The account may have been made before the reply was lost (a time
        // limit, a dropped connection): trying the link again would then
        // say it can't be used, so say that signing in may work.
        setProblem(`${problemText(error)} ${MAYBE_MADE()}`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function joinSignedIn() {
    if (busy) return;
    setProblem(undefined);
    setBusy(true);
    try {
      // Who is signed in here (and this session's CSRF token).
      await api("/api/me");
      const reply = await api<{ organizationName?: string }>("/api/invitation/accept-signed-in", {
        body: { token },
      });
      setOrganizationName(typeof reply.organizationName === "string" ? reply.organizationName : "");
      setState("joined");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setProblem(SIGN_IN_FIRST());
      } else if (error instanceof ApiError && error.code === "already_member") {
        setProblem(t("admin.screens.accept_invitation.you_re_already_in_this_organization"));
      } else if (error instanceof ApiError && error.code === "invalid_invitation") {
        setProblem(
          t("admin.screens.accept_invitation.dead_invitation_if_you_are_signed", {
            DEAD_INVITATION: DEAD_INVITATION(),
          }),
        );
      } else {
        setProblem(problemText(error));
      }
    } finally {
      setBusy(false);
    }
  }

  if (state === "dead") {
    return (
      <AuthLayout
        title={t("admin.screens.accept_invitation.this_link_can_t_be")}
        intro={t("admin.screens.accept_invitation.invitation_links_work_once_until_they")}
      >
        <Note tone="amber" alert>
          {DEAD_INVITATION()}
        </Note>
        <div className={authStyles.row}>
          <TextLink href="/sign-in">{t("admin.screens.accept_invitation.go_to_sign_in")}</TextLink>
        </div>
      </AuthLayout>
    );
  }

  if (state === "made") {
    return (
      <AuthLayout
        title={t("admin.screens.accept_invitation.your_account_is_ready")}
        intro={t("admin.screens.accept_invitation.sign_in_to_finish_setting_it")}
      >
        <Note tone="green" alert>
          {t("admin.screens.accept_invitation.your_account_is_made_sign")}
        </Note>
        <div className={authStyles.row}>
          <TextLink href="/sign-in">{t("admin.screens.accept_invitation.sign_in")}</TextLink>
        </div>
      </AuthLayout>
    );
  }

  if (state === "joined") {
    return (
      <AuthLayout
        title={t("admin.screens.accept_invitation.you_ve_joined")}
        intro={t("admin.screens.accept_invitation.your_account_now_works_in_one")}
      >
        <Note tone="green" alert>
          {t("admin.screens.accept_invitation.what_choose_it_from_the_organization", {
            what:
              organizationName === ""
                ? t("admin.screens.accept_invitation.you_ve_joined_the_organization")
                : t("admin.screens.accept_invitation.you_ve_joined_organization_name", {
                    organizationName,
                  }),
          })}
        </Note>
        <div className={authStyles.row}>
          <TextLink href="/">{t("admin.screens.accept_invitation.go_to_oculus")}</TextLink>
        </div>
      </AuthLayout>
    );
  }

  if (state === "exists") {
    return (
      <AuthLayout
        title={t("admin.screens.accept_invitation.you_already_have_an_account")}
        intro={t("admin.screens.accept_invitation.this_invitation_can_be_added_to")}
      >
        <Note tone="blue">
          {t("admin.screens.accept_invitation.you_already_have_an_oculus_account", {
            charAt: SIGN_IN_FIRST().charAt(0).toLowerCase(),
            SIGN_IN_FIRST: SIGN_IN_FIRST().slice(1),
          })}
        </Note>
        {problem === undefined ? null : (
          <Note tone="amber" alert>
            {problem}
          </Note>
        )}
        <Button onPress={() => void joinSignedIn()} isDisabled={busy}>
          {busy
            ? t("admin.screens.accept_invitation.joining")
            : t("admin.screens.accept_invitation.join_with_my_account")}
        </Button>
        <div className={authStyles.row}>
          <TextLink href="/sign-in">{t("admin.screens.accept_invitation.go_to_sign_in")}</TextLink>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={t("admin.screens.accept_invitation.join_oculus")}
      intro={t("admin.screens.accept_invitation.you_ve_been_invited_to_catalog")}
    >
      <form className={authStyles.form} onSubmit={(e) => void submit(e)} noValidate>
        <Field
          label={t("admin.screens.accept_invitation.email")}
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          help={t("admin.screens.accept_invitation.the_address_the_invitation_was")}
          value={email}
          onChange={setEmail}
          isRequired
          autoFocus
        />
        <Field
          label={t("admin.screens.accept_invitation.your_name")}
          name="name"
          autoComplete="name"
          help={t("admin.screens.accept_invitation.as_your_colleagues_will_see")}
          value={name}
          onChange={setName}
          error={nameError}
          isRequired
        />
        <Field
          label={t("admin.screens.accept_invitation.password")}
          name="password"
          type="password"
          autoComplete="new-password"
          help={t("admin.screens.accept_invitation.at_least_8_characters_15")}
          value={password}
          onChange={setPassword}
          error={passwordError}
          isRequired
        />
        <Field
          label={t("admin.screens.accept_invitation.type_it_again")}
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
          {busy
            ? t("admin.screens.accept_invitation.making_your_account")
            : t("admin.screens.accept_invitation.make_my_account")}
        </Button>
        <div className={authStyles.row}>
          <Button
            variant="link"
            onPress={() => {
              setState("exists");
            }}
          >
            {t("admin.screens.accept_invitation.i_already_have_an_oculus")}
          </Button>
        </div>
      </form>
    </AuthLayout>
  );
}
