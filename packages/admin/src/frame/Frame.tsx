/**
 * The admin's frame (DESIGN.md §5, T-045): the dark sidebar with the Oculus
 * wordmark, the organization's name and the site selector; the white top bar
 * with the person and signing out; the page in between. Every screen after
 * sign-in sits inside it. A skip link jumps past the sidebar.
 */
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useParams } from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button as AriaButton,
  Menu,
  MenuItem,
  MenuTrigger,
  Popover,
  Separator,
} from "react-aria-components";
import { ApiError, api, problemText } from "../api";
import { forgetLists } from "../records/listMemory";
import { clearCaptureQueue, forgetOtherPeople } from "../records/captureQueue";
import { endSession, isSessionEnded } from "../session";
import { Button, Note } from "../components/ui";
import { AdminNav } from "../people/AdminNav";
import { DonorNav } from "../accessions/DonorNav";
import { LoanNav } from "../loans/LoanNav";
import { ReadingRoomNav } from "../readingroom/ReadingRoom";
import { ExhibitionNav } from "../exhibitions/Exhibitions";
import { DeaccessionNav } from "../deaccessions/Deaccessions";
import { StorageNav } from "../storage/StorageNav";
import type { Me, SiteChoice } from "../types";
import styles from "./Frame.module.css";
import { SiteSelector } from "./SiteSelector";
import { ViewPublicSite } from "./ViewPublicSite";
import { ClaudeLauncher } from "../assistant/ClaudePanel";
import { SITE_LOCKS_KEY, UnlockSite, useSiteLocks } from "./SiteLock";
import { KeptPromptPlace } from "./kept";
import { usePublicAccess } from "../sitesettings/SiteSettings";
import { SignInSettings } from "../settings/Settings";
import { useApprovalStep, useSiteAbilities } from "../records/queries";
import { ME_KEY, useMe } from "./useMe";
import { UpdateNotice } from "./UpdateNotice";
import { IdleGuard } from "../idle/IdleGuard";
import { announceSignedOut, isSessionMarker } from "../idle/channel";
import { MoveToAuthenticator } from "../screens/MoveToAuthenticator";
import { NavIcon } from "../icons/NavIcon";
import { rememberConnectReturn } from "../assistant/Connections";
import { applyAdminLanguage, chooseAdminLanguage, loadAdminCatalog, t } from "../i18n";

/** Up to two initials for the round account button. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters
    .map((w) => Array.from(w ?? "")[0] ?? "")
    .join("")
    .toUpperCase();
}

export interface FrameContext {
  readonly me: Me;
  readonly chooseSite: (site: SiteChoice) => void;
  readonly switching: boolean;
}

export function Frame() {
  const navigate = useNavigate();
  const location = useLocation();
  const queries = useQueryClient();
  const { siteId } = useParams();
  const me = useMe();
  const signedIn = me.data;
  // The page's language and direction from the person's own choice, else
  // their browser's (T-139a4, D-406); `t()` reads the page's `lang`.
  const ownLanguage = signedIn?.language;
  useEffect(() => {
    if (signedIn === undefined) return;
    const language = chooseAdminLanguage(
      ownLanguage,
      typeof navigator === "undefined" ? [] : navigator.languages,
    );
    // Another language's catalog is a separate chunk (T-139b): shown once it has loaded.
    if (language === "en") applyAdminLanguage(language);
    else {
      void loadAdminCatalog(language).then(() => {
        applyAdminLanguage(language);
      });
    }
  }, [signedIn, ownLanguage]);
  const here = signedIn?.sites.find(
    (s) => s.siteId === siteId && s.organizationId === signedIn.organizationId,
  );
  // A site with a password this session hasn't entered (T-019d3): its
  // screens wait behind the password page, and nothing of it is asked for.
  const locks = useSiteLocks(signedIn !== undefined && !signedIn.systemAdmin);
  const locked =
    here !== undefined && !(signedIn?.systemAdmin ?? false)
      ? locks.data === undefined
        ? // Once the question has failed, a later try (a site change, the
          // window's focus) never hides the screens again while it runs.
          locks.isError || locks.errorUpdatedAt > 0
          ? false
          : undefined
        : locks.data.includes(here.siteId)
      : false;
  // Choosing another site asks again, so a password set since the page
  // loaded shows its page instead of screens the server refuses.
  const askedFor = useRef(siteId);
  useEffect(() => {
    if (askedFor.current === siteId) return;
    askedFor.current = siteId;
    void queries.invalidateQueries({ queryKey: SITE_LOCKS_KEY });
  }, [queries, siteId]);
  // A site locked while its screens were up (S-099: a password set or
  // changed while someone works there): the screens stay as they are,
  // hidden behind the password page, so nothing typed is lost; they come
  // back when the session unlocks the site. A locked site the person only
  // now arrives at shows nothing of its screens, as before.
  const [screensOf, setScreensOf] = useState<string>();
  // The site whose screens are up now, or were when it was locked; none
  // once the person is anywhere else (their screens are gone by then).
  const screensNow =
    here === undefined
      ? undefined
      : locked === false || screensOf === here.siteId
        ? here.siteId
        : undefined;
  // Adjusted while rendering (not in an effect), so no frame shows the wrong one.
  if (screensOf !== screensNow) setScreensOf(screensNow);
  const kept = here !== undefined && locked === true && screensNow === here.siteId;
  // Where a kept screen's own question shows while the screen is hidden.
  const [promptPlace, setPromptPlace] = useState<HTMLElement | null>(null);
  const abilities = useSiteAbilities(locked === false ? here?.siteId : undefined);
  const approval = useApprovalStep();
  // The people a site's managers chose to read its item messages (T-196c5):
  // asked only of those who don't manage the site (the managers always do).
  const messageSite =
    locked === false && abilities.data?.design === false ? here?.siteId : undefined;
  const messageReader = useQuery({
    queryKey: ["site", messageSite, "item-message-access"],
    queryFn: () =>
      api<{ read: boolean }>(
        `/api/sites/${encodeURIComponent(messageSite ?? "")}/item-message-access`,
      ),
    enabled: messageSite !== undefined,
    retry: false,
  });
  // The Site settings link for those who may change them (T-080f4): the
  // server answers the site's public access only to them.
  const siteSettings = usePublicAccess(locked === false ? here?.siteId : undefined);
  // The Design link is for those who may change the site's look: decided
  // from what the server says the person may do here (`design`, from their
  // roles; T-084a2b2), not from whether the site's theme settings loaded, so
  // it is there after a failed load and gone once the right is taken away.
  const [status, setStatus] = useState<{
    tone: "green" | "amber";
    text: string;
    retry?: () => void;
  }>();
  const [switching, setSwitching] = useState(false);
  // On a narrow screen the sidebar is a drawer, opened from the top bar's
  // Menu button and closed by choosing a place, Escape or the backdrop
  // (John, 2026-12-04: on a phone it showed first, the page far below).
  const [navOpen, setNavOpen] = useState(false);
  // Choosing a place closes it (set during render, as React advises).
  const [navPath, setNavPath] = useState(location.pathname);
  if (navPath !== location.pathname) {
    setNavPath(location.pathname);
    setNavOpen(false);
  }
  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [navOpen]);
  const ended = me.error instanceof ApiError && me.error.status === 401;
  useEffect(() => {
    // The session ended on the server: forget everything of it before the
    // next person signs in here.
    if (ended || isSessionEnded(me.error)) endSession(queries);
  }, [ended, me.error, queries]);
  const userId = me.data?.userId;
  useEffect(() => {
    // Quick capture's queue keeps only the signed-in person's entries (T-145c, D-337).
    if (userId !== undefined) void forgetOtherPeople(userId);
  }, [userId]);

  if (ended) {
    // "Connect Claude" opened before signing in (T-128): come back to it.
    rememberConnectReturn(location.pathname);
    return <Navigate to="/sign-in" replace />;
  }
  if (me.data === undefined) {
    return (
      <main className={styles.loading}>
        {me.error === null ? (
          <p role="status">{t("frame.loading")}</p>
        ) : (
          <Note tone="amber" alert>
            {problemText(me.error)}
          </Note>
        )}
      </main>
    );
  }
  const person = me.data;

  async function signOut() {
    // Signed out only when the server says so (or says there is no session
    // any more); otherwise the session is still alive, so say so and offer
    // to try again rather than pretend.
    try {
      await api("/api/sign-out", { body: {} });
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) {
        setStatus({
          tone: "amber",
          text: `You are still signed in: ${problemText(error)}`,
          retry: () => void signOut(),
        });
        return;
      }
    }
    setStatus(undefined);
    // Every other tab of this session clears its screen too (T-062, D-098).
    announceSignedOut(person.sessionMarker, "manual");
    // Signing out deletes what Quick capture kept on this phone (T-145c, D-337).
    await clearCaptureQueue();
    endSession(queries);
    await navigate("/sign-in", {
      replace: true,
      state: { notice: "You are signed out." },
    });
  }

  async function signOutOthers() {
    try {
      const reply = await api<{ ended: number }>("/api/sign-out/others", { body: {} });
      setStatus({
        tone: "green",
        text:
          reply.ended === 0
            ? "You weren't signed in anywhere else."
            : `Signed out of ${String(reply.ended)} other ${reply.ended === 1 ? "session" : "sessions"}. This one stays signed in.`,
      });
    } catch (error) {
      setStatus({ tone: "amber", text: problemText(error) });
    }
  }

  function chooseSite(site: SiteChoice) {
    if (site.organizationId === person.organizationId) {
      void navigate(`/sites/${site.siteId}`);
      return;
    }
    // Another organization: a new session there first (D-019, D-069).
    setSwitching(true);
    api("/api/organization", { body: { organizationId: site.organizationId } })
      .then(async () => {
        // Another organization: none of the old one's templates, record
        // types, lists or records may stay in the cache. The person's own
        // query is refetched in place (its reply carries the new session's
        // CSRF token too).
        forgetLists();
        queries.removeQueries({ predicate: (q) => q.queryKey[0] !== ME_KEY[0] });
        await queries.invalidateQueries({ queryKey: ME_KEY });
        await navigate(`/sites/${site.siteId}`);
      })
      .catch((error: unknown) => {
        setStatus({ tone: "amber", text: problemText(error) });
      })
      .finally(() => {
        setSwitching(false);
      });
  }

  const context: FrameContext = { me: person, chooseSite, switching };
  // Signing out after a period of no use (T-062, D-098). Without the
  // session's own limit and marker there is no timer: the server's limit
  // still holds, and nothing on screen guesses at it.
  const idleGuard =
    Number.isInteger(person.idleSeconds) &&
    (person.idleSeconds ?? 0) >= 120 &&
    isSessionMarker(person.sessionMarker) ? (
      <IdleGuard
        key={person.sessionMarker}
        idleSeconds={person.idleSeconds ?? 0}
        marker={person.sessionMarker}
      />
    ) : null;
  // T-104d (D-220): the rule no longer allows emailed codes, so someone
  // signed in by one last emailed code sets up an authenticator app before
  // anything else (a page of its own). The server refuses their other
  // requests meanwhile (S-167), except System settings for a system
  // manager, who may change the sign-in rules from here.
  if (person.twoStepMove === "required") {
    if (person.systemAdmin && location.pathname === "/settings/sign-in") {
      return (
        <>
          <main id="main" className={styles.content} tabIndex={-1}>
            <NavLink to="/">{t("frame.back_to_authenticator")}</NavLink>
            <SignInSettings />
          </main>
          {idleGuard}
        </>
      );
    }
    return (
      <>
        <MoveToAuthenticator
          required
          systemManager={person.systemAdmin}
          {...(person.sessionMarker === undefined ? {} : { sessionMarker: person.sessionMarker })}
        />
        {idleGuard}
      </>
    );
  }
  return (
    <div className={styles.frame}>
      <a className={styles.skip} href="#main">
        {t("auth.skip")}
      </a>
      {navOpen ? (
        <div
          className={styles.backdrop}
          aria-hidden="true"
          onClick={() => {
            setNavOpen(false);
          }}
        />
      ) : null}
      <nav
        id="oculus-nav"
        className={styles.sidebar}
        aria-label={t("admin.frame.frame.oculus")}
        data-open={navOpen ? "true" : "false"}
        onClick={(e) => {
          // Any link chosen, even the page already shown, closes the drawer.
          if (e.target instanceof Element && e.target.closest("a") !== null) setNavOpen(false);
        }}
      >
        <div className={styles.brand}>
          <span className={styles.wordmark}>
            <span className={styles.icon} aria-hidden="true" />
            Oculus
          </span>
          <span className={styles.organization}>{person.organizationName}</span>
        </div>
        {person.sites.length > 0 ? (
          <SiteSelector
            sites={person.sites}
            current={siteId}
            onChoose={chooseSite}
            isDisabled={switching}
          />
        ) : null}
        {here === undefined ? null : (
          <ViewPublicSite
            siteId={here.siteId}
            siteName={here.siteName}
            publicOrigin={here.publicOrigin}
            place="sidebar"
            desktopOpen={person.opensPublicSites === "desktop"}
          />
        )}
        {here === undefined || locked !== false ? null : (
          <ul className={styles.navList}>
            <li>
              <NavLink className={styles.navLink} to={`/sites/${here.siteId}`} end>
                <NavIcon id="catalog-card" />
                {t("frame.nav.items")}
              </NavLink>
            </li>
            <li>
              <NavLink className={styles.navLink} to={`/sites/${here.siteId}/shared`}>
                <NavIcon id="folder" />
                {t("frame.nav.shared")}
              </NavLink>
            </li>
            <li>
              <NavLink className={styles.navLink} to={`/sites/${here.siteId}/showings`}>
                <NavIcon id="compass" />
                {t("frame.nav.showings")}
              </NavLink>
            </li>
            {abilities.data?.view === false ? null : (
              <>
                {/* The site's fonds and collections and their trees (S-310). */}
                <li>
                  <NavLink className={styles.navLink} to={`/sites/${here.siteId}/collections`}>
                    <NavIcon id="archive-box-teal" />
                    {t("frame.nav.collections")}
                  </NavLink>
                </li>
                <li>
                  <NavLink className={styles.navLink} to={`/sites/${here.siteId}/authorities`}>
                    <NavIcon id="address-book" />
                    {t("frame.nav.authorities")}
                  </NavLink>
                </li>
                <li>
                  <NavLink className={styles.navLink} to={`/sites/${here.siteId}/reports`}>
                    <NavIcon id="ledger" />
                    {t("frame.nav.reports")}
                  </NavLink>
                </li>
                <li>
                  <NavLink className={styles.navLink} to={`/sites/${here.siteId}/sets`}>
                    <NavIcon id="catalog-card" />
                    {t("frame.nav.sets")}
                  </NavLink>
                </li>
                <li>
                  <NavLink className={styles.navLink} to={`/sites/${here.siteId}/work-stages`}>
                    <NavIcon id="ledger" />
                    {t("frame.nav.work_stages")}
                  </NavLink>
                </li>
                <li>
                  <NavLink className={styles.navLink} to={`/sites/${here.siteId}/photo-tagging`}>
                    <NavIcon id="photograph" />
                    {t("frame.nav.photo_tagging")}
                  </NavLink>
                </li>
                <li>
                  <NavLink className={styles.navLink} to={`/sites/${here.siteId}/capture`}>
                    <NavIcon id="photograph" />
                    {t("frame.nav.capture")}
                  </NavLink>
                </li>
                <li>
                  <NavLink className={styles.navLink} to={`/sites/${here.siteId}/move-by-scanning`}>
                    <NavIcon id="barcode-label" />
                    {t("scan_move.title")}
                  </NavLink>
                </li>
                <li>
                  <NavLink className={styles.navLink} to={`/sites/${here.siteId}/inventories`}>
                    <NavIcon id="barcode-label" />
                    {t("frame.nav.inventories")}
                  </NavLink>
                </li>
                {abilities.data?.createKinds.includes("object") === true ? (
                  <li>
                    <NavLink className={styles.navLink} to={`/sites/${here.siteId}/wizards`}>
                      <NavIcon id="compass" />
                      {t("frame.nav.wizards")}
                    </NavLink>
                  </li>
                ) : null}
              </>
            )}
            {abilities.data?.createKinds.includes("archival_unit") === true ? (
              <li>
                <NavLink className={styles.navLink} to={`/sites/${here.siteId}/import-ead`}>
                  <NavIcon id="archive-box" />
                  {t("frame.nav.import_ead")}
                </NavLink>
              </li>
            ) : null}
            {abilities.data?.createKinds.includes("object") === true ? (
              <li>
                <NavLink className={styles.navLink} to={`/sites/${here.siteId}/import-spreadsheet`}>
                  <NavIcon id="archive-box" />
                  {t("sheet.nav")}
                </NavLink>
              </li>
            ) : null}
            {abilities.data?.createKinds.includes("object") === true ? (
              <li>
                <NavLink className={styles.navLink} to={`/sites/${here.siteId}/import-books`}>
                  <NavIcon id="archive-box" />
                  {t("books.import_nav")}
                </NavLink>
              </li>
            ) : null}
            {abilities.data?.design === true ? (
              <li>
                <NavLink className={styles.navLink} to={`/sites/${here.siteId}/design`}>
                  <NavIcon id="brayer" />
                  {t("frame.nav.design")}
                </NavLink>
              </li>
            ) : null}
            {abilities.data?.design === true ? (
              // Its managers read what visitors sent (T-088h3a), as they change its design.
              <li>
                <NavLink className={styles.navLink} to={`/sites/${here.siteId}/submissions`}>
                  <NavIcon id="envelope" />
                  {t("frame.nav.submissions")}
                </NavLink>
              </li>
            ) : null}
            {abilities.data?.design === true ||
            (messageSite !== undefined && messageReader.data?.read === true) ? (
              // What visitors sent about an item (T-196b), for the same managers
              // and the people they chose (T-196c5).
              <li>
                <NavLink className={styles.navLink} to={`/sites/${here.siteId}/item-messages`}>
                  <NavIcon id="postcard" />
                  {t("frame.nav.item_messages")}
                </NavLink>
              </li>
            ) : null}
            {abilities.data?.design === true ? (
              // And the pages volunteers typed up (T-140d2); publishers' lists too, the server says.
              <li>
                <NavLink className={styles.navLink} to={`/sites/${here.siteId}/transcriptions`}>
                  <NavIcon id="ledger" />
                  {t("frame.nav.transcriptions")}
                </NavLink>
              </li>
            ) : null}
            {/* People who may publish; and, while changes of published records are
                reviewed, people who catalog here: their own proposed changes wait
                on that page, where they can withdraw one (S-098b). */}
            {abilities.data?.review === true ||
            (approval.data?.required === true && (abilities.data?.createKinds.length ?? 0) > 0) ? (
              <li>
                <NavLink className={styles.navLink} to={`/sites/${here.siteId}/review`}>
                  <NavIcon id="magnifier" />
                  {t("frame.nav.review")}
                </NavLink>
              </li>
            ) : null}
          </ul>
        )}
        <DonorNav />
        <LoanNav />
        <ReadingRoomNav />
        <ExhibitionNav />
        <DeaccessionNav />
        <StorageNav />
        <AdminNav systemManager={person.systemAdmin} />
      </nav>
      <div className={styles.body}>
        <header className={styles.topbar}>
          <button
            type="button"
            className={styles.menuButton}
            aria-expanded={navOpen}
            aria-controls="oculus-nav"
            onClick={() => {
              setNavOpen((open) => !open);
            }}
          >
            <span className={styles.menuBars} aria-hidden="true" />
            {t("frame.menu")}
          </button>
          <span className={styles.topbarBrand} aria-hidden="true">
            <span className={styles.icon} />
            Oculus
          </span>
          {/* Claude, for people who have it (T-107c, D-210). */}
          <ClaudeLauncher />
          {/* Settings, by the account's name (John, 2026-12-07): the site's
              for its managers, System settings for system managers. */}
          {person.systemAdmin || (here !== undefined && siteSettings.data !== undefined) ? (
            // Straight to the settings (John, 2026-12-07): System settings for
            // a system manager (each site's own are on its Sites tab), else
            // the working site's.
            <Link
              className={styles.settingsButton}
              to={person.systemAdmin ? "/settings" : `/sites/${here?.siteId ?? ""}/settings`}
              aria-label={t("frame.settings")}
              title={t("frame.settings")}
            >
              <svg className={styles.cog} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path
                  fillRule="evenodd"
                  d="M19.61 9.53 L22.26 9.75 L22.26 14.25 L19.61 14.47 L19.13 15.63 L20.84 17.66 L17.66 20.84 L15.63 19.13 L14.47 19.61 L14.25 22.26 L9.75 22.26 L9.53 19.61 L8.37 19.13 L6.34 20.84 L3.16 17.66 L4.87 15.63 L4.39 14.47 L1.74 14.25 L1.74 9.75 L4.39 9.53 L4.87 8.37 L3.16 6.34 L6.34 3.16 L8.37 4.87 L9.53 4.39 L9.75 1.74 L14.25 1.74 L14.47 4.39 L15.63 4.87 L17.66 3.16 L20.84 6.34 L19.13 8.37 Z M15.5 12 A3.5 3.5 0 1 0 8.5 12 A3.5 3.5 0 1 0 15.5 12 Z"
                />
              </svg>
            </Link>
          ) : null}
          <MenuTrigger>
            <AriaButton className={styles.account} aria-label={`Account: ${person.displayName}`}>
              <span className={styles.initials} aria-hidden="true">
                {initials(person.displayName)}
              </span>
              <span className={styles.accountName}>{person.displayName}</span>
            </AriaButton>
            <Popover className={styles.popover} placement="bottom end">
              <Menu
                className={styles.menu}
                onAction={(key) => {
                  if (key === "sign-out") void signOut();
                  if (key === "sign-out-others") void signOutOthers();
                  if (key === "two-step") void navigate("/two-step");
                  if (key === "claude-connections") void navigate("/claude-connections");
                  if (key === "language") void navigate("/language");
                }}
              >
                <MenuItem id="who" className={styles.menuInfo} isDisabled textValue={person.email}>
                  {person.email}
                </MenuItem>
                <Separator className={styles.separator} />
                {person.twoStepMove === "offered" ? (
                  // T-104d (D-220): moving from emailed codes to an app.
                  <MenuItem id="two-step" className={styles.menuItem}>
                    {t("frame.two_step_use_app")}
                  </MenuItem>
                ) : null}
                {person.twoStepMove !== "offered" && (person.twoStepSetUp?.length ?? 0) > 0 ? (
                  // S-318 (D-380): with Password only ticked, nobody is asked at sign-in.
                  <MenuItem id="two-step" className={styles.menuItem}>
                    {t("frame.two_step_set_up")}
                  </MenuItem>
                ) : null}
                <MenuItem id="claude-connections" className={styles.menuItem}>
                  {t("frame.claude_connections")}
                </MenuItem>
                <MenuItem id="language" className={styles.menuItem}>
                  {t("language.menu")}
                </MenuItem>
                <MenuItem id="sign-out" className={styles.menuItem}>
                  {t("frame.sign_out")}
                </MenuItem>
                <MenuItem id="sign-out-others" className={styles.menuItem}>
                  {t("frame.sign_out_others")}
                </MenuItem>
              </Menu>
            </Popover>
          </MenuTrigger>
        </header>
        <main id="main" className={styles.content} tabIndex={-1}>
          {/* A newer Oculus, for system managers only (T-106c). */}
          {person.systemAdmin ? <UpdateNotice /> : null}
          {/* "Check my setup", offered until a system manager finishes it (T-189b). */}
          {person.setupUnfinished === true && location.pathname !== "/settings/setup" ? (
            <Note tone="blue">
              {t("setup.offer")} <Link to="/settings/setup">{t("setup.offer_link")}</Link>
            </Note>
          ) : null}
          {person.secondStepAlerts !== undefined && person.secondStepAlerts.recent > 0 ? (
            <Note tone="amber">
              {t("frame.second_step_alert", {
                recent: person.secondStepAlerts.recent,
                last:
                  person.secondStepAlerts.lastAt === null
                    ? ""
                    : t("frame.second_step_alert_last", {
                        when: new Date(person.secondStepAlerts.lastAt).toLocaleString(),
                      }),
              })}
            </Note>
          ) : null}
          <div aria-live="polite">
            {status === undefined ? null : <Note tone={status.tone}>{status.text}</Note>}
            {status?.retry === undefined ? null : (
              <Button variant="secondary" onPress={status.retry}>
                {t("frame.try_again")}
              </Button>
            )}
          </div>
          {kept ? <div ref={setPromptPlace} className={styles.screens} /> : null}
          {here !== undefined && locked === true ? (
            <UnlockSite
              key={here.siteId}
              siteId={here.siteId}
              siteName={here.siteName}
              workKept={kept}
            />
          ) : here !== undefined && locked === undefined && !kept ? (
            <p role="status">{t("frame.loading")}</p>
          ) : null}
          {here === undefined || locked === false || kept ? (
            // Always in this wrapper, so the screens are the same ones
            // (with what was typed) before, during and after the password page.
            <div
              {...(kept ? { hidden: true, inert: true } : { className: styles.screens })}
              data-screens={kept ? "kept" : "shown"}
            >
              <KeptPromptPlace value={kept ? promptPlace : null}>
                <Outlet context={context} />
              </KeptPromptPlace>
            </div>
          ) : null}
        </main>
      </div>
      {idleGuard}
    </div>
  );
}
