/** The shapes the sign-in routes and `GET /api/me` answer with (D-081). */

export interface SiteChoice {
  readonly organizationId: string;
  readonly organizationName: string;
  readonly siteId: string;
  readonly siteName: string;
  /**
   * The site's public address (`OCULUS_PUBLIC_SITES`, checked at startup),
   * or null when it has none (T-070, D-109).
   */
  readonly publicOrigin?: string | null;
}

export interface Me {
  readonly userId: string;
  readonly organizationId: string;
  readonly organizationName: string;
  readonly systemAdmin: boolean;
  /** A system manager whose organization hasn't finished "Check my setup" (T-189b, D-534). */
  readonly setupUnfinished?: boolean;
  readonly displayName: string;
  /** Their photo's mark, or null (S-3170). */
  readonly photo?: string | null;
  /** They have no profile yet and haven't said "later". */
  readonly profileToDo?: boolean;
  readonly email: string;
  /** Their own language in the admin, or null to follow the browser (T-139a4, D-406). */
  readonly language?: string | null;
  /** A reviewer's test install (S-467): languages awaiting review are offered too. */
  readonly draftLanguages?: boolean;
  readonly expiresAt: string;
  readonly idleExpiresAt: string;
  /** How long the session may sit unused, in seconds (T-062, D-098). */
  readonly idleSeconds?: number;
  /** A short non-secret name for the session, for the tabs' messages (T-062, D-098). */
  readonly sessionMarker?: string;
  readonly csrfToken: string | null;
  readonly sites: readonly SiteChoice[];
  /** The desktop launcher opens public sites in the default browser (T-071). */
  readonly opensPublicSites?: "desktop";
  /** Wrong two-step codes for this account in the last 30 days (D-077, D-085). */
  readonly secondStepAlerts?: { readonly recent: number; readonly lastAt: string | null };
  /**
   * Moving from emailed codes to an authenticator app (T-104d, D-220):
   * `required` when the rule no longer allows emailed codes (the frame shows
   * the set-up first), `offered` when it allows both.
   */
  readonly twoStepMove?: "required" | "offered" | null;
  /** S-318 (D-380): what someone with no two-step set-up may set up from their account. */
  readonly twoStepSetUp?: readonly ("authenticator" | "email")[];
  /** S-390: after a system manager's reset, that set-up asks for the set-up code from the link. */
  readonly twoStepSetUpLinkRequired?: boolean;
  /**
   * The sign-in rules let this person in with the password alone just now
   * (S-309, D-342): re-entry for a sensitive change asks only for it.
   */
  readonly passwordOnly?: boolean;
  /** This computer's Oculus was set up without an account (S-3790): re-entry asks only for a yes. */
  readonly noPassword?: boolean;
}

export interface PendingState {
  readonly expiresAt: string;
  /**
   * `desktop`: the desktop version signs this person in without a code
   * (T-105b, D-216). `password`: the sign-in rules allow the password alone
   * and this person has no set-up; the code screen signs them in (S-309).
   * `signed_in`: the password step itself signed them in (S-309).
   */
  readonly next: "code" | "set_up" | "desktop" | "password" | "signed_in";
  readonly setUpLinkRequired: boolean;
  /** How the code comes when set up (T-104b): an authenticator or email. */
  readonly method?: "authenticator" | "email" | null;
  /** For email: the masked address the codes go to. */
  readonly sentTo?: string | null;
  /** The methods set-up may offer (T-104b). */
  readonly methods?: readonly ("authenticator" | "email")[];
  /** After this emailed code, an authenticator app's set-up (T-104d, D-220). */
  readonly moveToAuthenticator?: boolean;
  /** A system manager at set-up with email offered: warn that emailed codes are weaker (S-163). */
  readonly emailWarning?: boolean;
  /**
   * "Lost your code?" is offered (S-422, D-414): mail goes out, the setting
   * is on and there is a set-up to start over. Otherwise the screen says to
   * use a recovery code or ask a system manager.
   */
  readonly lostCode?: boolean;
  readonly csrfToken: string | null;
}

export interface OrganizationChoice {
  readonly organizationId: string;
  readonly name: string;
}

/** What the sign-in screens pass each other through the router's state. */
export interface SignInNotice {
  readonly notice?: string;
  /** A "Lost your code?" link opened before signing in: used once the password is typed (S-422). */
  readonly lostCodeLink?: string;
}

/** The "Lost your code?" link's token, held in the router's state only (S-422), never stored. */
export interface LostCodeState {
  readonly lostCodeLink?: string;
}
