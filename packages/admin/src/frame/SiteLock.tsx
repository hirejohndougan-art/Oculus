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
 *
 * A password can be set or changed while someone works in the site (S-099).
 * The server then refuses that site's requests exactly as for a site the
 * person has no role on, so the app can't tell from one refusal; instead
 * every refused request (403 or 404; `onRefusal` in api.ts) asks for the
 * locks again (`asksForLocksAgain`, at most once every two seconds), and the frame puts
 * the password page in front of the screens, which stay as they were.
 */
import { useEffect, useRef, useState, type SubmitEvent } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ApiError, api, onRefusal, problemText } from "../api";
import { Button, Field, Note } from "../components/ui";
import records from "../records/Records.module.css";

export const SITE_LOCKS_KEY = ["site-locks"] as const;

/** The least time between two questions about locks that refusals set off. */
export const LOCKS_ASKED_AGAIN_MS = 2000;

/** Asks which of the organization's sites this session hasn't unlocked. */
async function readLocks(background: boolean): Promise<string[]> {
  return (await api<{ locked: string[] }>("/api/site-locks", { background })).locked;
}

/**
 * What to do with each refusal from the server (`onRefusal`, S-099): ask
 * which sites are locked again when a request was refused as not permitted
 * or not there, since that is also how a site locked a moment ago answers.
 * Not for the locks question itself or an unlock (a wrong password is a
 * 403). At most one question every `LOCKS_ASKED_AGAIN_MS`: a refusal that
 * comes sooner is answered by one question when that time is up (`later`),
 * so the last refusal is never left unasked. The question is a background
 * read (T-062, D-098): the refused request was the person's use of the
 * session, and this one, which they didn't make, must not keep an idle
 * session alive. Its answer goes to the frame through the query's data; a
 * failed one changes nothing.
 */
export function asksForLocksAgain(
  queries: QueryClient,
  now: () => number = Date.now,
  later: (run: () => void, ms: number) => unknown = setTimeout,
  read: () => Promise<string[]> = () => readLocks(true),
): (error: unknown, path: string) => void {
  let last = -Infinity;
  let waiting = false;
  const ask = (): void => {
    waiting = false;
    last = now();
    void read().then(
      (locked) => {
        queries.setQueryData(SITE_LOCKS_KEY, locked);
      },
      () => undefined,
    );
  };
  return (error, path) => {
    if (!(error instanceof ApiError) || (error.status !== 403 && error.status !== 404)) return;
    if (path === "/api/site-locks" || /^\/api\/sites\/[^/]+\/unlock$/.test(path)) return;
    if (waiting) return;
    const since = now() - last;
    if (since >= LOCKS_ASKED_AGAIN_MS) {
      ask();
      return;
    }
    waiting = true;
    later(ask, LOCKS_ASKED_AGAIN_MS - since);
  };
}

/** The organization's sites this session hasn't unlocked yet. */
export function useSiteLocks(enabled: boolean) {
  const queries = useQueryClient();
  // A password can be set while someone works in a site: any refusal asks again (S-099).
  useEffect(() => {
    if (!enabled) return undefined;
    // A question still waiting when the frame goes (sign-out) is dropped.
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const stop = onRefusal(
      asksForLocksAgain(queries, Date.now, (run, ms) => {
        const timer = setTimeout(() => {
          timers.delete(timer);
          run();
        }, ms);
        timers.add(timer);
      }),
    );
    return () => {
      stop();
      for (const timer of timers) clearTimeout(timer);
    };
  }, [enabled, queries]);
  return useQuery({
    queryKey: SITE_LOCKS_KEY,
    queryFn: () => readLocks(false),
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
    if (error.code === "not_protected") {
      return "This site has no password any more. Opening it…";
    }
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
export function UnlockSite(props: {
  readonly siteId: string;
  readonly siteName: string;
  /** The site's screens were up when it was locked and are kept behind this page (S-099). */
  readonly workKept?: boolean;
}) {
  const queries = useQueryClient();
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string>();
  // Said on the field itself too (`aria-invalid`, S-099), until it is typed in again.
  const [wrong, setWrong] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // A wrong password puts the person back in the field, which then reads
  // out its name, that it is wrong and why (WCAG 3.3.1).
  useEffect(() => {
    if (!wrong) return;
    const field = form.current?.querySelector<HTMLInputElement>('input[name="site-password"]');
    field?.focus();
    field?.select();
  }, [wrong]);
  const [busy, setBusy] = useState(false);

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem(undefined);
    setWrong(false);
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
      setWrong(error instanceof ApiError && error.code === "wrong_password");
      if (error instanceof ApiError && error.code === "not_protected") {
        await queries.invalidateQueries({ queryKey: SITE_LOCKS_KEY });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      ref={form}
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
      {props.workKept === true ? (
        // Read out as it arrives: the page changed under the person's hands.
        <Note tone="blue" alert>
          The password was set or changed while you were working here. What you had open is kept,
          with anything you typed, and comes back when you enter the password.
        </Note>
      ) : null}
      <Field
        label="Site password"
        name="site-password"
        type="password"
        autoComplete="off"
        value={password}
        onChange={(text) => {
          setPassword(text);
          if (wrong) {
            setWrong(false);
            setProblem(undefined);
          }
        }}
        autoFocus
        {...(wrong && problem !== undefined ? { error: problem } : {})}
      />
      {problem === undefined || wrong ? null : (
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
