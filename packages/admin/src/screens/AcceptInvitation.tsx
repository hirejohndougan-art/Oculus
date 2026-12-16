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

export const DEAD_INVITATION = "This invitation link can't be used. Ask for a new one.";
export const WRONG_ADDRESS_OR_DEAD =
  "This invitation can't be used with that email address. Check that you typed the address the invitation was sent to. If it's right, the link has been used or has expired: ask for a new one.";
export const MAYBE_MADE =
  "If it happens again, your account may already be made: try signing in with the password you chose.";
export const SIGN_IN_FIRST =
  "Sign in to your Oculus account in this browser first, then open the invitation link from your email again.";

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
      setProblem("Type your email address, your name and a password.");
      return;
    }
    if (password !== again) {
      setProblem("The two passwords aren't the same. Type them again.");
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
        setProblem(WRONG_ADDRESS_OR_DEAD);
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
        setProblem(`${problemText(error)} ${MAYBE_MADE}`);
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
        setProblem(SIGN_IN_FIRST);
      } else if (error instanceof ApiError && error.code === "already_member") {
        setProblem("You're already in this organization. Sign in as usual.");
      } else if (error instanceof ApiError && error.code === "invalid_invitation") {
        setProblem(
          `${DEAD_INVITATION} If you are signed in, check it is the account the invitation was sent to.`,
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
        intro="Invitation links work once, until they expire, and only for the address they were sent to."
      >
        <Note tone="amber" alert>
          {DEAD_INVITATION}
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
        intro="Sign in to finish setting it up."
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
        intro="Your account now works in one more organization."
      >
        <Note tone="green" alert>
          {organizationName === ""
            ? t("admin.screens.accept_invitation.you_ve_joined_the_organization")
            : `You've joined ${organizationName}.`}{" "}
          Choose it from the organization menu, or when you next sign in.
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
        intro="This invitation can be added to the Oculus account you already have."
      >
        <Note tone="blue">
          You already have an Oculus account with that email address. If you're signed in to it in
          this browser, join with it now. If not, {SIGN_IN_FIRST.charAt(0).toLowerCase()}
          {SIGN_IN_FIRST.slice(1)}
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
      intro="You've been invited to catalog, arrange and publish the collection. Make your account: then you'll set up two-step sign-in."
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
