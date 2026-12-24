/**
 * Where to come back to after signing in, when the sign-in was for connecting
 * Claude (T-128) or for a link on a public site's edit bar (S-907a: a record,
 * a page or the site's Design): kept by the frame and used by the home page,
 * apart from those screens so neither fetches them (S-552).
 *
 * An edit bar's link is kept only when it was opened signed out: once this
 * page has had a session, where that person was is never handed to whoever
 * signs in next (D-083).
 */
const RETURN_KEY = "oculus.connectReturn";
const RETURN_PATH = /^\/connect-claude\/[0-9a-f-]{36}$/;

const EDIT_PATH =
  /^\/sites\/[0-9a-f-]{36}\/(?:records\/[0-9a-f-]{36}|design(?:\/pages\/[0-9a-f-]{36}(?:\/builder)?)?)$/;

let hadSession = false;

/** This page has had a signed-in person (`useMe`). */
export function noteSession(): void {
  hadSession = true;
}

/** As a page just loaded (tests). */
export function forgetSessionNote(): void {
  hadSession = false;
}

/** Keeps `path` to come back to after signing in (a connect page, or an edit bar's link). */
export function rememberConnectReturn(path: string): void {
  if (!RETURN_PATH.test(path) && (hadSession || !EDIT_PATH.test(path))) return;
  try {
    sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    // No storage (a private window): the person opens the link from Claude again.
  }
}

/** The page to go back to after signing in, once; or undefined. */
export function connectReturn(): string | undefined {
  try {
    const path = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return path !== null && (RETURN_PATH.test(path) || EDIT_PATH.test(path)) ? path : undefined;
  } catch {
    return undefined;
  }
}
