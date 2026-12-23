/**
 * Where to come back to after signing in, when the sign-in was for connecting
 * Claude (T-128): kept by the frame and used by the home page, apart from the
 * connections' screens so neither fetches them (S-552).
 */
const RETURN_KEY = "oculus.connectReturn";
const RETURN_PATH = /^\/connect-claude\/[0-9a-f-]{36}$/;

/** Keeps `path` to come back to after signing in (a connect page only). */
export function rememberConnectReturn(path: string): void {
  if (!RETURN_PATH.test(path)) return;
  try {
    sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    // No storage (a private window): the person opens the link from Claude again.
  }
}

/** The connect page to go back to after signing in, once; or undefined. */
export function connectReturn(): string | undefined {
  try {
    const path = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return path !== null && RETURN_PATH.test(path) ? path : undefined;
  } catch {
    return undefined;
  }
}
