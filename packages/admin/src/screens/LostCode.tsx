/**
 * "Lost your code?" (S-422, D-414): the link from the email
 * (`/lost-code#<token>`). The token is in the fragment, which the browser
 * never sends to the server or in a Referer; this screen reads it once and
 * takes it out of the address bar at once. The link works only in a browser
 * whose sign-in waits for its second step (the password typed): with one,
 * it is used at once and the person goes on to set up again, the token
 * standing for the set-up code; without one, the person signs in first and
 * comes back here with the token held in the router's state, never in
 * storage.
 */
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { ApiError, api, problemText } from "../api";
import { AuthLayout, authStyles } from "../components/AuthLayout";
import { Note, TextLink } from "../components/ui";
import type { LostCodeState, PendingState } from "../types";
import { t } from "../i18n";

/** Reads the token from the fragment once and removes it from the address bar. */
function takeToken(): string {
  const hash = window.location.hash;
  if (hash.length > 1) {
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }
  return hash.startsWith("#") ? hash.slice(1) : "";
}

export function LostCode() {
  const navigate = useNavigate();
  const location = useLocation();
  const held = (location.state as LostCodeState | null)?.lostCodeLink;
  const [token] = useState(() => (typeof held === "string" && held !== "" ? held : takeToken()));
  const [problem, setProblem] = useState<string>();
  const [dead, setDead] = useState(token === "");
  const tried = useRef(false);

  useEffect(() => {
    if (tried.current || token === "") return;
    tried.current = true;
    void (async () => {
      try {
        // The waiting sign-in (and this page's CSRF token).
        await api<PendingState>("/api/sign-in/pending");
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          // Sign in first; the sign-in screen brings the token back here.
          await navigate("/sign-in", {
            replace: true,
            state: { notice: t("auth.lost.sign_in_first"), lostCodeLink: token },
          });
          return;
        }
        setProblem(problemText(error));
        return;
      }
      try {
        await api("/api/sign-in/lost-code/use", { body: { link: token } });
        const next: LostCodeState = { lostCodeLink: token };
        await navigate("/sign-in/set-up", { replace: true, state: next });
      } catch (error) {
        if (error instanceof ApiError && error.code === "link_not_valid") {
          setDead(true);
        } else if (error instanceof ApiError && error.status === 401) {
          await navigate("/sign-in", {
            replace: true,
            state: { notice: t("auth.lost.sign_in_first"), lostCodeLink: token },
          });
        } else {
          setProblem(problemText(error));
        }
      }
    })();
  }, [token, navigate]);

  if (dead) {
    return (
      <AuthLayout title={t("auth.lost.dead_title")} intro={t("auth.lost.dead_intro")}>
        <Note tone="amber" alert>
          {token === "" ? t("auth.lost.no_link") : t("auth.lost.not_valid")}
        </Note>
        <div className={authStyles.row}>
          <TextLink href="/sign-in">{t("auth.back_to_sign_in")}</TextLink>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t("auth.lost.title")} intro={t("auth.lost.working")}>
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <div className={authStyles.row}>
        <TextLink href="/sign-in">{t("auth.back_to_sign_in")}</TextLink>
      </div>
    </AuthLayout>
  );
}
