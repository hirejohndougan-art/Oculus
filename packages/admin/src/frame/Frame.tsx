/**
 * The admin's frame (DESIGN.md §5, T-045): the dark sidebar with the Oculus
 * wordmark, the organization's name and the site selector; the white top bar
 * with the person and signing out; the page in between. Every screen after
 * sign-in sits inside it. A skip link jumps past the sidebar.
 */
import { Suspense, useEffect, useRef, useState } from "react";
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
import { useAdminLinks } from "../people/AdminNav";
import { useDonorLinks } from "../accessions/DonorNav";
import { useLoanLinks } from "../loans/LoanNav";
import { useReadingRoomLinks } from "../readingroom/ReadingRoomNav";
import { useExhibitionLinks } from "../exhibitions/ExhibitionNav";
import { useDeaccessionLinks } from "../deaccessions/DeaccessionNav";
import { useStorageLinks } from "../storage/StorageNav";
import { AddMenu } from "./AddMenu";
import { HELP_BUTTON, HelpMenu, SettingsCog } from "./BarIcons";
import { firstStep, helpPath } from "../help/places";
import { inHelpWindow } from "../help/window";
import {
  AreaTabs,
  PinnedLinks,
  SidebarNav,
  groupOfPath,
  type NavEntry,
  type NavGroup,
} from "./SidebarNav";
import type { Me, SiteChoice } from "../types";
import styles from "./Frame.module.css";
import { FindAnything } from "./FindAnything";
import { SETTINGS_CATEGORIES } from "../settings/settingsPages";
import { SiteSelector } from "./SiteSelector";
import { ViewPublicSite } from "./ViewPublicSite";
import { useLastSiteId } from "./workingSite";
import { Avatar } from "../colleagues/Avatar";
import { ClaudeLauncher } from "../assistant/ClaudePanel";
import { SITE_LOCKS_KEY, UnlockSite, useSiteLocks } from "./SiteLock";
import { KeptPromptPlace } from "./kept";
import { usePublicAccess } from "../sitesettings/publicAccess";
import { useApprovalStep, useSiteAbilities } from "../records/queries";
import { ME_KEY, useMe } from "./useMe";
import { MessagesIcon } from "../messages/MessagesIcon";
import { NotificationBell } from "../notifications/Bell";
import { IdleGuard } from "../idle/IdleGuard";
import { announceSignedOut, isSessionMarker } from "../idle/channel";
import { hasUnsavedChanges, setSessionEnding } from "../idle/unsaved";
import { rememberConnectReturn } from "../assistant/connectReturn";
import { lazyPart, lazyScreen } from "../lazyScreen";
import { applyAdminLanguage, chooseAdminLanguage, loadAdminCatalog, t } from "../i18n";

const SettingsList = lazyPart(() =>
  import("../settings/SettingsList").then((m) => ({ default: m.SettingsList })),
);

// Seldom shown, so fetched when they are (S-552).
const AskLeaving = lazyPart(() => import("./AskLeaving"));
const SignInSettings = lazyScreen(() =>
  import("../settings/Settings").then((m) => m.SignInSettings),
);
const MoveToAuthenticator = lazyScreen(() =>
  import("../screens/MoveToAuthenticator").then((m) => m.MoveToAuthenticator),
);

/** System settings' pages, as the one search finds them (T-204g). */
const systemPages = (): NavGroup => ({
  id: "settings",
  label: t("frame.settings"),
  icon: "key",
  links: SETTINGS_CATEGORIES.flatMap((category) =>
    category.pages.map((page) => ({
      to: `/settings/${page.path}`,
      label: page.label(),
      icon: "key",
    })),
  ),
});

const HelpPanel = lazyPart(() => import("../help/HelpPanel"));

/** The wizards that do the work of a page of the menu, by the page's address (S-3700). */
const WIZARDS_OF: Readonly<Record<string, readonly string[]>> = {
  "/people": ["add-team-member"],
  "/accessions": ["add-donation"],
  "/intakes": ["add-object-entry"],
  "/exits": ["add-object-exit"],
  "/deeds": ["add-deed-form", "deed-of-gift"],
  "/deaccessions": ["deaccession"],
  "/loans": ["add-loan", "add-borrow", "loan-send", "loan-receive", "loan-return"],
  "/storage": ["move-objects"],
};

export interface FrameContext {
  readonly me: Me;
  readonly chooseSite: (site: SiteChoice) => void;
  readonly switching: boolean;
  /** The site last worked in, while it is still one of theirs (S-928). */
  readonly lastSite?: SiteChoice | undefined;
  /** What the Add menu offers here (T-204f: Home's "Start something"). */
  readonly start: readonly NavEntry[];
  /** Every page the person's menus have, for help's ways to them (S-3320). */
  readonly helpPlaces: readonly NavEntry[];
}

export function Frame() {
  const navigate = useNavigate();
  const location = useLocation();
  const queries = useQueryClient();
  const { siteId } = useParams();
  const me = useMe();
  const signedIn = me.data;
  // Help with this page, beside it (S-3320): from the Help button, or F1.
  const [helpOpen, setHelpOpen] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "F1" || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey)
        return;
      // Oculus's help, not the browser's.
      event.preventDefault();
      setHelpOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);
  // The page's language and direction from the person's own choice, else
  // their browser's (T-139a4, D-406); `t()` reads the page's `lang`.
  const ownLanguage = signedIn?.language;
  const drafts = signedIn?.draftLanguages === true;
  useEffect(() => {
    if (signedIn === undefined) return;
    const language = chooseAdminLanguage(
      ownLanguage,
      typeof navigator === "undefined" ? [] : navigator.languages,
      drafts,
    );
    // Another language's catalog is a separate chunk (T-139b): shown once it has loaded.
    if (language === "en") applyAdminLanguage(language);
    else {
      void loadAdminCatalog(language).then(() => {
        applyAdminLanguage(language);
      });
    }
  }, [signedIn, ownLanguage, drafts]);
  const here = signedIn?.sites.find(
    (s) => s.siteId === siteId && s.organizationId === signedIn.organizationId,
  );
  // The site chosen stays chosen on pages with no site in their address
  // (S-928): the sidebar keeps showing it and its links there. `here` is
  // still only the site whose own page is open.
  const lastSiteId = useLastSiteId(signedIn?.userId, here?.siteId);
  const lastSite = signedIn?.sites.find((s) => s.siteId === lastSiteId);
  const working =
    siteId !== undefined
      ? here
      : lastSite?.organizationId === signedIn?.organizationId
        ? lastSite
        : undefined;
  // A site with a password this session hasn't entered (T-019d3): its
  // screens wait behind the password page, and nothing of it is asked for.
  const locks = useSiteLocks(signedIn !== undefined && !signedIn.systemAdmin);
  const lockOf = (site: SiteChoice | undefined): boolean | undefined =>
    site !== undefined && !(signedIn?.systemAdmin ?? false)
      ? locks.data === undefined
        ? // Once the question has failed, a later try (a site change, the
          // window's focus) never hides the screens again while it runs.
          locks.isError || locks.errorUpdatedAt > 0
          ? false
          : undefined
        : locks.data.includes(site.siteId)
      : false;
  const locked = lockOf(here);
  // The working site's, for the sidebar: the same as `locked` on its pages.
  const workingLocked = lockOf(working);
  const open = workingLocked === false ? working : undefined;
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
  const abilities = useSiteAbilities(open?.siteId);
  const approval = useApprovalStep();
  // The people a site's managers chose to read its item messages (T-196c5):
  // asked only of those who don't manage the site (the managers always do).
  const messageSite = abilities.data?.design === false ? open?.siteId : undefined;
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
  const siteSettings = usePublicAccess(open?.siteId);
  // Every page the person may see, by area (T-204a).
  const donorLinks = useDonorLinks();
  const loanLinks = useLoanLinks();
  const readingRoomLinks = useReadingRoomLinks();
  const exhibitionLinks = useExhibitionLinks();
  const deaccessionLinks = useDeaccessionLinks();
  const storageLinks = useStorageLinks();
  const adminLinks = useAdminLinks(signedIn?.systemAdmin === true);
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
  // Signing out, or going to another organization's site, ends this session:
  // with changes not saved it asks first, while they can still be saved. The
  // editor's own question would come after the session had ended (S-2013).
  const [leaving, setLeaving] = useState<{ readonly to: SiteChoice | "sign-out" }>();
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
    // "Connect Claude" (T-128) or an edit bar's link (S-907a) opened before signing in: come back to it.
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
        {me.error === null ? null : (
          // An app on a phone's home screen has no reload button (S-2013).
          <Button variant="secondary" isDisabled={me.isFetching} onPress={() => void me.refetch()}>
            {t("frame.try_again")}
          </Button>
        )}
      </main>
    );
  }
  const person = me.data;
  const siteLinks = open !== undefined;
  const site = working === undefined ? "" : `/sites/${working.siteId}`;
  const may = abilities.data;
  const viewer = siteLinks && may?.view !== false;
  const creates = (kind: string) => siteLinks && may?.createKinds.includes(kind) === true;
  const manager = siteLinks && may?.design === true;
  const link = (on: boolean, entry: NavEntry): NavEntry[] => (on ? [entry] : []);
  // Design and Exhibits have places of their own straight below the site
  // selector, always in view (S-636, S-2240), for the same people as before: the site's managers.
  const pinnedLinks: NavEntry[] = [
    ...link(manager, {
      to: `${site}/design`,
      label: t("frame.nav.design"),
      icon: "brayer",
    }),
    // The site's exhibits, out of Design's tabs (S-2240): the same people, at the same address.
    ...link(manager, {
      to: `${site}/design/exhibits`,
      label: t("frame.nav.site_exhibits"),
      icon: "picture-frame",
    }),
    // Someone given an exhibit of the site to edit, and not the site (T-207f).
    ...link(siteLinks && may?.exhibits === true, {
      to: `${site}/design/exhibits`,
      label: t("frame.nav.exhibits"),
      icon: "brayer",
    }),
  ];
  // With no role there too, the exhibits are all they have: no other page is offered.
  const onlyExhibits = may?.exhibits === true && (may.roles?.length ?? 0) === 0;
  // The person's own (T-204h): everyone has these, also in their menu.
  const accountLinks: NavEntry[] = [
    { to: "/profile", label: t("colleagues.mine"), icon: "address-book" },
    { to: "/my-profile", label: t("frame.my_profile"), icon: "address-book" },
    { to: "/language", label: t("language.menu"), icon: "ledger" },
    { to: "/claude-connections", label: t("frame.claude_connections"), icon: "key" },
    ...link(
      person.twoStepMove === "offered" ||
        (person.twoStepSetUp?.length ?? 0) > 0 ||
        // Its tab is there while its page is open, whatever the rules offer (S-3700).
        location.pathname === "/two-step",
      { to: "/two-step", label: t("frame.two_step_set_up"), icon: "key" },
    ),
  ];
  /** Each link with the wizards that do its area's work, so the sidebar marks that area (S-3700). */
  const withWizards = (links: readonly NavEntry[]): NavEntry[] =>
    links.map((entry) => {
      const wizards = WIZARDS_OF[entry.to];
      return wizards === undefined
        ? entry
        : { ...entry, holds: wizards.map((name) => `${site}/wizards/${name}`) };
    });
  // Deed templates are with the deeds; the other administration pages with Settings.
  const deedLinks = adminLinks.filter((entry) => entry.to === "/deed-templates");
  const peopleLinks = withWizards(adminLinks.filter((entry) => entry.to !== "/deed-templates"));
  const siteSettingsLinks = link(open !== undefined && siteSettings.data !== undefined, {
    to: `${site}/settings`,
    label: t("frame.nav.site_settings"),
    icon: "key",
    holds: [`${site}/setup`],
  });
  // One link per area in the sidebar, its pages as tabs across their top (T-204a,
  // D-980): the same pages, on the same answers from the server, as before.
  const navGroups: NavGroup[] = [
    {
      id: "home",
      label: t("frame.nav.area.home"),
      icon: "compass",
      links: link(siteLinks, {
        to: `${site}/home`,
        label: t("frame.nav.area.home"),
        icon: "compass",
      }),
    },
    {
      id: "items",
      label: t("frame.nav.area.items"),
      icon: "catalog-card",
      links: [
        // Also the way back to a site whose password isn't entered yet, from
        // a page outside it (S-928).
        ...link(siteLinks || (here === undefined && workingLocked === true), {
          to: site,
          label: t("frame.nav.items"),
          icon: "catalog-card",
          end: true,
        }),
        ...link(viewer, { to: `${site}/sets`, label: t("frame.nav.sets"), icon: "catalog-card" }),
        // People who may publish; and, while changes of published records are
        // reviewed, people who catalog here: their own proposed changes wait
        // on that page, where they can withdraw one (S-098b).
        ...link(
          siteLinks &&
            (may?.review === true ||
              (approval.data?.required === true && (may?.createKinds.length ?? 0) > 0)),
          { to: `${site}/review`, label: t("frame.nav.review"), icon: "magnifier" },
        ),
        ...link(viewer, {
          to: `${site}/photo-tagging`,
          label: t("frame.nav.photo_tagging"),
          icon: "photograph",
        }),
        // The person's own unfinished wizards (S-931b): anyone who may start one.
        ...link((viewer && creates("object")) || (siteLinks && may?.donors === true), {
          to: `${site}/wizards`,
          label: t("frame.nav.wizards"),
          icon: "compass",
          end: true,
        }),
      ],
    },
    {
      id: "collections",
      label: t("frame.nav.area.collections"),
      icon: "archive-box-teal",
      links: [
        // The site's fonds and collections and their trees (S-310).
        ...link(viewer, {
          to: `${site}/collections`,
          label: t("frame.nav.collections"),
          icon: "archive-box-teal",
        }),
      ],
    },
    {
      id: "names",
      label: t("frame.nav.area.names"),
      icon: "address-book",
      links: [
        ...link(viewer, {
          to: `${site}/authorities`,
          label: t("frame.nav.authorities"),
          icon: "address-book",
          holds: ["data-cleaning", "link-names", "wizards/add-person"].map((at) => `${site}/${at}`),
        }),
      ],
    },
    {
      id: "donors",
      label: t("frame.nav.area.donors"),
      icon: "ribbon-badge",
      links: withWizards([...donorLinks, ...deedLinks, ...deaccessionLinks]),
    },
    {
      id: "visitors",
      label: t("frame.nav.area.visitors"),
      icon: "steamer-trunk",
      links: [
        // The loan pages and the reading room's each have a row of their own.
        ...withWizards(loanLinks).map((entry) => ({
          ...entry,
          tab: t("admin.loans.loan_nav.loans"),
        })),
        ...readingRoomLinks.map((entry) => ({
          ...entry,
          tab: t("admin.readingroom.reading_room.reading_room"),
        })),
        // Research and group visits, filming and the like (S-616); the server says who reads them.
        ...link(viewer, { to: `${site}/uses`, label: t("frame.nav.uses"), icon: "compass" }),
        // Requests for pictures and copies (S-630), by the same rule.
        ...link(viewer, {
          to: `${site}/copy-requests`,
          label: t("frame.nav.copy_requests"),
          icon: "photograph",
        }),
        ...exhibitionLinks,
      ],
    },
    {
      id: "storage",
      label: t("frame.nav.area.storage"),
      icon: "archive-box",
      links: [
        ...withWizards(storageLinks),
        ...link(viewer, {
          to: `${site}/move-by-scanning`,
          label: t("scan_move.title"),
          icon: "barcode-label",
        }),
        // Inventory checks (T-148, N11), merged on main beside Move by scanning.
        ...link(viewer, {
          to: `${site}/inventories`,
          label: t("frame.nav.inventories"),
          icon: "barcode-label",
        }),
        // Recurring care (S-555); the server says who reads it.
        ...link(viewer, { to: `${site}/care`, label: t("frame.nav.care"), icon: "hourglass" }),
        // The emergency plan (S-627), by the same rule.
        ...link(viewer, {
          to: `${site}/emergency`,
          label: t("frame.nav.emergency"),
          icon: "thermometer",
        }),
        // Damage and loss (S-628), by the same rule.
        ...link(viewer, {
          to: `${site}/incidents`,
          label: t("frame.nav.incidents"),
          icon: "magnifier",
        }),
      ],
    },
    {
      id: "public",
      label: t("frame.nav.area.public"),
      icon: "envelope",
      links: [
        // What visitors sent about an item (T-196b), for the same managers
        // and the people they chose (T-196c5).
        ...link(
          siteLinks &&
            (may?.design === true ||
              (messageSite !== undefined && messageReader.data?.read === true)),
          { to: `${site}/item-messages`, label: t("frame.nav.item_messages"), icon: "postcard" },
        ),
        // Its managers read what visitors sent (T-088h3a), as they change its design.
        ...link(manager, {
          to: `${site}/submissions`,
          label: t("frame.nav.submissions"),
          icon: "envelope",
        }),
        // How the public site is used (T-151), for its managers.
        ...link(manager, {
          to: `${site}/statistics`,
          label: t("frame.nav.statistics"),
          icon: "magnifier",
        }),
        // And the pages volunteers typed up (T-140d2); publishers' lists too, the server says.
        ...link(manager, {
          to: `${site}/transcriptions`,
          label: t("frame.nav.transcriptions"),
          icon: "ledger",
        }),
        // Who the public site names (T-201).
        ...link(manager, {
          to: `${site}/people`,
          label: t("frame.nav.site_people"),
          icon: "address-book",
        }),
        ...link(siteLinks, { to: `${site}/shared`, label: t("frame.nav.shared"), icon: "folder" }),
        ...link(siteLinks, {
          to: `${site}/showings`,
          label: t("frame.nav.showings"),
          icon: "compass",
        }),
      ],
    },
    {
      id: "reports",
      label: t("frame.nav.area.reports"),
      icon: "ledger",
      links: [
        ...link(viewer, { to: `${site}/reports`, label: t("frame.nav.reports"), icon: "ledger" }),
        // Rights, permissions and licenses (S-629); the server says who reads them.
        ...link(viewer, { to: `${site}/rights`, label: t("frame.nav.rights"), icon: "ledger" }),
        ...link(viewer, {
          to: `${site}/work-stages`,
          label: t("frame.nav.work_stages"),
          icon: "ledger",
        }),
        // Documentation plans, collections reviews and audits (S-633); the server says who reads them.
        ...link(viewer, {
          to: `${site}/planning`,
          label: t("frame.nav.planning"),
          icon: "ledger",
        }),
      ],
    },
    {
      id: "settings",
      label: t("frame.settings"),
      icon: "key",
      links: [
        ...link(person.systemAdmin, {
          to: "/settings",
          label: t("frame.nav.system_settings"),
          icon: "key",
        }),
        // The working site's own, for those who may change them (T-080f4).
        ...siteSettingsLinks,
        ...peopleLinks,
        // Beside someone's own settings too, their account (T-204h).
        ...(person.systemAdmin || siteSettingsLinks.length + peopleLinks.length > 0
          ? accountLinks
          : []),
      ],
    },
    {
      id: "add",
      label: t("frame.nav.add"),
      icon: "catalog-card",
      links: [
        ...link(creates("object"), {
          to: `${site}/wizards/add-item`,
          label: t("admin.wizard.registry.catalog_an_item"),
          icon: "catalog-card",
        }),
        ...link(creates("object"), {
          to: `${site}/batch-upload`,
          label: t("admin.records.batch_upload.add_many_files"),
          icon: "photograph",
        }),
        ...link(viewer, {
          to: `${site}/capture`,
          label: t("frame.nav.capture"),
          icon: "photograph",
        }),
        ...link(creates("agent"), {
          to: `${site}/wizards/add-person`,
          label: t("admin.wizard.registry.add_a_person"),
          icon: "address-book",
        }),
        ...link(siteLinks && may?.donors === true, {
          to: `${site}/wizards/add-donation`,
          label: t("admin.wizard.registry.log_a_donation"),
          icon: "ribbon-badge",
        }),
        ...link(creates("object"), {
          to: `${site}/import-spreadsheet`,
          label: t("sheet.nav"),
          icon: "archive-box",
        }),
        ...link(creates("archival_unit"), {
          to: `${site}/import-ead`,
          label: t("frame.nav.import_ead"),
          icon: "archive-box",
        }),
        ...link(creates("object"), {
          to: `${site}/import-books`,
          label: t("books.import_nav"),
          icon: "archive-box",
        }),
        // A whole PastPerfect database (S-554): donors and valuations too.
        ...link(siteLinks && signedIn?.systemAdmin === true, {
          to: `${site}/import-pastperfect`,
          label: t("admin.pastperfect.title"),
          icon: "archive-box",
        }),
      ],
    },
  ];
  const shownGroups = onlyExhibits
    ? navGroups.filter((group) => group.id === "settings")
    : navGroups;
  const addLinks = shownGroups.find((group) => group.id === "add")?.links ?? [];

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
          text: t("admin.frame.frame.you_are_still_signed_in_problem", {
            problem: problemText(error),
          }),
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
    setSessionEnding(true);
    try {
      endSession(queries);
      await navigate("/sign-in", {
        replace: true,
        state: { notice: t("admin.frame.frame.you_are_signed_out") },
      });
    } finally {
      setSessionEnding(false);
    }
  }

  async function signOutOthers() {
    try {
      const reply = await api<{ ended: number }>("/api/sign-out/others", { body: {} });
      setStatus({
        tone: "green",
        text:
          reply.ended === 0
            ? t("admin.frame.frame.you_weren_t_signed_in_anywhere")
            : t("admin.frame.frame.signed_out_of_n_other_sessions", { ended: reply.ended }),
      });
    } catch (error) {
      setStatus({ tone: "amber", text: problemText(error) });
    }
  }

  function chooseSite(site: SiteChoice) {
    if (site.organizationId === person.organizationId) {
      void navigate(`/sites/${site.siteId}/home`);
      return;
    }
    if (hasUnsavedChanges()) setLeaving({ to: site });
    else switchTo(site);
  }

  function switchTo(site: SiteChoice) {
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
        setSessionEnding(true);
        try {
          await queries.invalidateQueries({ queryKey: ME_KEY });
          await navigate(`/sites/${site.siteId}/home`);
        } finally {
          setSessionEnding(false);
        }
      })
      .catch((error: unknown) => {
        setStatus({ tone: "amber", text: problemText(error) });
      })
      .finally(() => {
        setSwitching(false);
      });
  }

  const helpPlaces = [...pinnedLinks, ...shownGroups.flatMap((g) => g.links), ...accountLinks];
  // Help's own window has help alone (S-3320).
  const helpWindow = inHelpWindow(location.pathname);
  // The cog's: the first settings page the person may open (S-3080).
  const settingsLink = shownGroups.find((group) => group.id === "settings")?.links[0];
  // A setting's page has the settings' tabs above it (S-3080).
  const inSettings =
    groupOfPath(navGroups, location.pathname) === "settings" ||
    accountLinks.some((entry) => entry.to === location.pathname);
  const context: FrameContext = {
    me: person,
    chooseSite,
    switching,
    lastSite,
    start: addLinks,
    helpPlaces,
  };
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
    <div className={styles.frame} {...(helpWindow ? { "data-help-window": "" } : {})}>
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
            {t("admin.frame.frame.oculus")}
          </span>
          <span className={styles.organization}>{person.organizationName}</span>
        </div>
        {person.sites.length > 0 ? (
          <SiteSelector
            sites={person.sites}
            current={siteId ?? working?.siteId}
            onChoose={chooseSite}
            isDisabled={switching}
          />
        ) : null}
        {person.systemAdmin || siteSettingsLinks.length > 0 ? (
          // Its managers' (the page itself refuses anyone else, S-3340).
          <Link className={styles.publicLink} to="/manage-sites">
            {t("sites.manage")}
          </Link>
        ) : null}
        <PinnedLinks links={pinnedLinks} />
        {working === undefined ? null : (
          <ViewPublicSite
            siteId={working.siteId}
            siteName={working.siteName}
            publicOrigin={working.publicOrigin}
            place="sidebar"
            desktopOpen={person.opensPublicSites === "desktop"}
          />
        )}
        {shownGroups.some((group) => group.links.length > 0) ? (
          <SidebarNav groups={shownGroups} pinned={pinnedLinks} />
        ) : null}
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
            <span className={styles.menuWord}>{t("frame.menu")}</span>
          </button>
          <span className={styles.topbarBrand} aria-hidden="true">
            <span className={styles.icon} />
            {t("admin.frame.frame.oculus")}
          </span>
          <AddMenu links={addLinks} />
          {/* Claude, for people who have it (T-107c, D-210). */}
          <ClaudeLauncher />
          {/* Every notification in one place (T-202, D-820), for everyone. */}
          <MessagesIcon />
          <NotificationBell />
          {/* Settings and Help by the account's button (S-3080). */}
          {settingsLink === undefined ? null : (
            <SettingsCog to={settingsLink.to} current={inSettings} />
          )}
          <HelpMenu
            systemAdmin={person.systemAdmin}
            onPage={() => {
              setHelpOpen(true);
            }}
            onFull={(topic) => {
              setHelpOpen(false);
              void navigate(helpPath(topic), { state: firstStep(location) });
            }}
          />
          <MenuTrigger>
            <AriaButton
              className={styles.account}
              aria-label={t("admin.frame.frame.account_display_name", {
                displayName: person.displayName,
              })}
            >
              <Avatar person={{ ...person, photo: person.photo ?? null }} size="small" />
              <span className={styles.accountName}>{person.displayName}</span>
            </AriaButton>
            <Popover className={styles.popover} placement="bottom end">
              <Menu
                className={styles.menu}
                onAction={(key) => {
                  if (key === "sign-out") {
                    if (hasUnsavedChanges()) setLeaving({ to: "sign-out" });
                    else void signOut();
                  }
                  if (key === "sign-out-others") void signOutOthers();
                  if (key === "two-step") void navigate("/two-step");
                  if (key === "claude-connections") void navigate("/claude-connections");
                  if (key === "language") void navigate("/language");
                  if (key === "profile") void navigate("/profile");
                  if (key === "settings" && settingsLink !== undefined)
                    void navigate(settingsLink.to);
                  if (key === "directory") void navigate("/directory");
                  if (key === "my-profile") void navigate("/my-profile");
                }}
              >
                <MenuItem id="who" className={styles.menuInfo} isDisabled textValue={person.email}>
                  {person.email}
                </MenuItem>
                <Separator className={styles.separator} />
                <MenuItem id="profile" className={styles.menuItem}>
                  {t("colleagues.mine")}
                </MenuItem>
                <MenuItem id="directory" className={styles.menuItem}>
                  {t("colleagues.menu")}
                </MenuItem>
                {/* On a phone the cog has no room of its own (S-3300). */}
                {settingsLink === undefined ? null : (
                  <MenuItem id="settings" className={`${styles.menuItem} ${styles.phoneOnly}`}>
                    {t("frame.settings")}
                  </MenuItem>
                )}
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
                <MenuItem id="my-profile" className={styles.menuItem}>
                  {t("frame.my_profile")}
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
        {/* After the bar, so a narrow screen can give it a line of its own. */}
        {helpWindow ? null : (
          <FindAnything
            groups={shownGroups}
            pinned={pinnedLinks}
            settings={person.systemAdmin ? systemPages() : undefined}
            siteId={viewer ? working?.siteId : undefined}
            editsPagesOf={manager ? working?.siteId : undefined}
          />
        )}
        <main id="main" className={styles.content} tabIndex={-1}>
          {here === undefined || locked === false ? (
            <AreaTabs groups={shownGroups} pinned={pinnedLinks} />
          ) : null}
          {leaving === undefined ? null : (
            <Suspense fallback={null}>
              <AskLeaving
                signingOut={leaving.to === "sign-out"}
                onStay={() => {
                  setLeaving(undefined);
                }}
                onLeave={() => {
                  setLeaving(undefined);
                  if (leaving.to === "sign-out") void signOut();
                  else switchTo(leaving.to);
                }}
              />
            </Suspense>
          )}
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
              {...(kept
                ? { hidden: true, inert: true }
                : { className: inSettings ? styles.settingsFrame : styles.screens })}
              data-screens={kept ? "kept" : "shown"}
            >
              {inSettings ? (
                <Suspense fallback={<div className={styles.settingsWait} />}>
                  <SettingsList
                    account={accountLinks}
                    people={peopleLinks}
                    site={siteSettingsLinks}
                    systemAdmin={person.systemAdmin}
                  />
                </Suspense>
              ) : null}
              <div className={inSettings ? styles.settingsBody : styles.screens}>
                <KeptPromptPlace value={kept ? promptPlace : null}>
                  {onlyExhibits && /^\/sites\/[^/]+(?:\/home)?\/?$/.test(location.pathname) ? (
                    // The site's records and its Home are none of theirs (T-207f).
                    <Navigate to={`${site}/design/exhibits`} replace />
                  ) : (
                    <Outlet context={context} />
                  )}
                </KeptPromptPlace>
              </div>
            </div>
          ) : null}
        </main>
      </div>
      {helpOpen && location.pathname !== "/help" ? (
        <Suspense fallback={null}>
          <HelpPanel
            manager={person.systemAdmin}
            places={helpPlaces}
            onClose={() => {
              setHelpOpen(false);
              document.getElementById(HELP_BUTTON)?.focus();
            }}
          />
        </Suspense>
      ) : null}
      {idleGuard}
    </div>
  );
}
