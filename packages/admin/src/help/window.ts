/** The name of help's own window, which shows help alone, without the menus. */
export const HELP_WINDOW = "oculus-help";

export const inHelpWindow = (pathname: string): boolean =>
  typeof window !== "undefined" && window.name === HELP_WINDOW && pathname === "/help";
