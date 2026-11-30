/**
 * Site passwords in the frame (T-019d3, D-019, D-052, D-128): a site with a
 * password opens only after this session has entered it. `useSiteLocks`
 * asks which of the organization's sites this session hasn't unlocked
 * (`GET /api/site-locks`; none for a system manager, whom site passwords
 * don't limit); `UnlockSite` is the page shown instead of a locked site's
 * screens, with one password field. The right password gives the session a
 * new token (the cookie) and CSRF token (the reply, which `api` keeps), and
 * the site's screens load. The server decides everything: a wrong password,
 * a wait and a site that isn't there are said as it answers them.
 */
import { useState, type SubmitEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, api, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import records from "../records/Records.module.css";

export const SITE_LOCKS_KEY = ["site-locks"] as const;

/** The organization's sites this session hasn't unlocked yet. */
export function useSiteLocks(enabled: boolean) {
  return useQuery({
    queryKey: SITE_LOCKS_KEY,
    queryFn: async () => (await api<{ locked: string[] }>("/api/site-locks")).locked,
    enabled,
    // A password can be set or changed while someone works: asked again
    // whenever they come back to the window (the app's default is never),
    // and by the frame whenever they choose another site.
    refetchOnWindowFocus: "always",
  });
}

/** What to say for a refused unlock. */
export function unlockProblem(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "wrong_password") return "That isn't this site's password.";
    if (error.code === "not_found") return "This site isn't there for you any more.";
    if (error.code === "password_changed") {
      return "The site's password changed just now. Ask for the new one and try again.";
    }
    if (error.code === "password_unusable") {
      return "This site's password has to be set again before anyone can enter it. Ask your system manager to set it in Settings.";
    }
  }
  return problemText(error);
}

/** The page shown in place of a site with a password this session hasn't entered. */
export function UnlockSite(props: { readonly siteId: string; readonly siteName: string }) {
  const queries = useQueryClient();
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      await api(`/api/sites/${encodeURIComponent(props.siteId)}/unlock`, { body: { password } });
      setPassword("");
      // Its screens now load; nothing of the locked page is kept. Everything
      // asked while the site was locked is asked again: the person's rights
      // (the sidebar's People and Audit links among them) were answered
      // without this site.
      await queries.invalidateQueries();
    } catch (error) {
      setProblem(unlockProblem(error));
      if (error instanceof ApiError && error.code === "not_protected") {
        await queries.invalidateQueries({ queryKey: SITE_LOCKS_KEY });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className={records.panel}
      aria-labelledby="unlock-title"
      onSubmit={(event) => void submit(event)}
    >
      <h1 id="unlock-title" className={records.pageTitle}>
        {props.siteName} has a password
      </h1>
      <p className={records.meta}>
        Enter the site&apos;s password to work in it. Your system manager can tell you what it is.
        You stay unlocked until you sign out or the password changes.
      </p>
      <Field
        label="Site password"
        name="site-password"
        type="password"
        autoComplete="off"
        value={password}
        onChange={setPassword}
        autoFocus
      />
      {problem === undefined ? null : (
        <Note tone="amber" alert>
          {problem}
        </Note>
      )}
      <div className={records.actions}>
        <Button type="submit" variant="primary" isDisabled={busy || password === ""}>
          Open site
        </Button>
      </div>
    </form>
  );
}
