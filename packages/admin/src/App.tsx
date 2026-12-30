/**
 * The admin's routes (React Router 8 as a library, D-073) and its providers:
 * TanStack Query for server data (4xx replies are not retried), and React
 * Aria's router link so its links navigate inside the app.
 */
import { useEffect, type ReactNode } from "react";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Navigate,
  Outlet,
  RouterProvider,
  createBrowserRouter,
  useHref,
  useLocation,
  useNavigate,
  useParams,
  type RouteObject,
} from "react-router";
import { RouterProvider as AriaRouterProvider } from "react-aria-components";
import { ApiError } from "./api";
import { rememberConnectReturn } from "./assistant/connectReturn";
import { endSession, isSessionEnded, isSignInPath } from "./session";
import { setSessionEnding } from "./idle/unsaved";
import { announceSignedOut } from "./idle/channel";
import { ME_KEY } from "./frame/useMe";
import type { Me } from "./types";
import { lazyScreen } from "./lazyScreen";
import { Frame } from "./frame/Frame";
import { Home } from "./frame/Home";
import { NotFound } from "./frame/NotFound";
import {
  SiteHome,
  SiteHomeScreen,
  SiteNewRecord,
  SiteBatchUpload,
  SiteAuthorities,
  SiteCollection,
  SiteCollections,
  SiteReports,
  SiteSets,
  SiteSet,
  SiteWorkStages,
  SitePhotoTagging,
  SiteBookImport,
  SiteQuickCapture,
  SiteMoveByScanning,
  SiteInventories,
  SiteInventory,
  SiteMissing,
  SiteAuthority,
  SiteDataCleaning,
  SiteLinkNames,
  SiteWizards,
  SiteAddPerson,
  SiteAddItem,
  SiteAddLoan,
  SiteAddBorrow,
  SiteLoanMove,
  SiteAddDeedForm,
  SiteAddDonation,
  SiteDeedOfGift,
  SiteReconcile,
  SiteAddObjectEntry,
  SiteAddObjectExit,
  SiteGuidedDeaccession,
  SiteGuidedMove,
  SiteAddTeamMember,
  SiteEadImport,
  SitePastPerfectImport,
  SiteSpreadsheetImport,
  SiteImportSheet,
  SiteRecord,
  SiteRapidEntry,
  SiteReview,
  SiteShared,
  SiteShowings,
  SiteSharedItem,
} from "./frame/SiteHome";
import { intakeRedirectRoutes } from "./accessions/IntakeRedirects";
import {
  AgreementWordingLazy,
  DueLoansLazy,
  LoanAgreementLazy,
  LoanReceiptLazy,
} from "./loans/lazy";
import { ReadingRoomLazy } from "./readingroom/lazy";
import { DeletedRecordsLazy } from "./deleted/lazy";
import { NotificationsLazy } from "./notifications/lazy";
import { InsuranceLazy } from "./conservation/lazy";
import { CareDueLazy } from "./bookings/lazy";
import { PageBuilderLazy } from "./builder/lazy";
import { SiteDesignLazy } from "./sitedesign/lazy";
import { ItemMessagesLazy } from "./itemmessages/lazy";
import { StatisticsLazy } from "./statistics/lazy";
import { CollectionUsesLazy } from "./uses/lazy";
import { CareScheduleLazy } from "./care/lazy";
import { EmergencyPlanLazy } from "./emergency/lazy";
import { ColleagueLazy, DirectoryLazy, EditProfileLazy } from "./colleagues/lazy";
import { ManageSitesLazy } from "./sites/lazy";
import { NewTicketLazy, TicketLazy, TicketsLazy } from "./tickets/lazy";
import { MessagesLazy, VisitorsLazy } from "./messages/lazy";
import { MyProfileLazy, SitePeopleLazy } from "./sitepeople/lazy";
import { IncidentsLazy } from "./incidents/lazy";
import { PlanningLazy } from "./planning/lazy";
import { RightsLazy } from "./rights/lazy";
import { CopyRequestsLazy } from "./reproductions/lazy";
import { SiteTranscriptionsLazy } from "./transcriptions/lazy";
import { NagpraDocumentLazy, NagpraDocumentsLazy } from "./nagpra/lazy";
import { PageTextLazy } from "./settings/PageTextLazy";
import { NewspaperImportLazy } from "./settings/NewspaperImportLazy";
import { OmekaImportLazy } from "./settings/OmekaImportLazy";
import { Code } from "./screens/Code";
import { SyncConflictsLazy } from "./settings/SyncConflictsLazy";
import { SyncLinksLazy } from "./settings/SyncLinksLazy";
import { BagsLazy } from "./settings/BagsLazy";
import { PrintedFontsLazy } from "./settings/PrintedFontsLazy";
import { ArchivematicaLazy } from "./settings/ArchivematicaLazy";
import { OffsiteLazy } from "./settings/OffsiteLazy";
import { StorageHealthLazy } from "./settings/StorageHealthLazy";
import { PreservationSettingsLazy } from "./settings/PreservationSettingsLazy";
import { NagpraSettingsLazy } from "./settings/NagpraSettingsLazy";
import { ProfilesLazy } from "./settings/ProfilesLazy";
import { SiteSetupForSiteLazy, SiteSetupLazy } from "./settings/SiteSetupLazy";
import { SignIn } from "./screens/SignIn";
// These read a one-time code out of the address and take it away at once.
import { AcceptInvitation } from "./screens/AcceptInvitation";
import { ResetComplete } from "./screens/ResetComplete";

// Each screen is fetched when its route is first opened (S-552). A new route's
// screen goes here too, never in the imports above: routes.test.ts checks.
const DeedTemplateList = lazyScreen(() =>
  import("./deeds/DeedTemplates").then((m) => m.DeedTemplateList),
);
const DeedTemplateScreen = lazyScreen(() =>
  import("./deeds/DeedTemplates").then((m) => m.DeedTemplateScreen),
);
const AccessionList = lazyScreen(() =>
  import("./accessions/AccessionList").then((m) => m.AccessionList),
);
const AccessionScreen = lazyScreen(() =>
  import("./accessions/AccessionForm").then((m) => m.AccessionScreen),
);
const DeedScreen = lazyScreen(() => import("./accessions/Deeds").then((m) => m.DeedScreen));
const Deeds = lazyScreen(() => import("./accessions/Deeds").then((m) => m.Deeds));
const DonorLinks = lazyScreen(() => import("./accessions/DonorLinks").then((m) => m.DonorLinks));
const SignedForm = lazyScreen(() => import("./accessions/SignedForms").then((m) => m.SignedForm));
const SignedForms = lazyScreen(() => import("./accessions/SignedForms").then((m) => m.SignedForms));
const DonorScreen = lazyScreen(() => import("./accessions/Donors").then((m) => m.DonorScreen));
const Donors = lazyScreen(() => import("./accessions/Donors").then((m) => m.Donors));
const GivingSetup = lazyScreen(() => import("./accessions/GivingSetup").then((m) => m.GivingSetup));
const GiftLetter = lazyScreen(() => import("./accessions/GiftLetter").then((m) => m.GiftLetter));
const AccessionRegister = lazyScreen(() =>
  import("./accessions/Printouts").then((m) => m.AccessionRegister),
);
const ThankYouLetter = lazyScreen(() =>
  import("./accessions/Printouts").then((m) => m.ThankYouLetter),
);
const PartnerCollections = lazyScreen(() =>
  import("./sitesettings/PartnerCollections").then((m) => m.PartnerCollections),
);
const Handwriting = lazyScreen(() =>
  import("./transcriptions/Handwriting").then((m) => m.Handwriting),
);
const HandwritingPage = lazyScreen(() =>
  import("./transcriptions/HandwritingPage").then((m) => m.HandwritingPage),
);
const LoanScreen = lazyScreen(() => import("./loans/LoanScreen").then((m) => m.LoanScreen));
const ExhibitionList = lazyScreen(() =>
  import("./exhibitions/Exhibitions").then((m) => m.ExhibitionList),
);
const ExhibitionScreen = lazyScreen(() =>
  import("./exhibitions/ExhibitionScreen").then((m) => m.ExhibitionScreen),
);
const DeaccessionList = lazyScreen(() =>
  import("./deaccessions/Deaccessions").then((m) => m.DeaccessionList),
);
const DeaccessionScreen = lazyScreen(() =>
  import("./deaccessions/DeaccessionScreen").then((m) => m.DeaccessionScreen),
);
const StorageScreen = lazyScreen(() =>
  import("./storage/StoragePlaces").then((m) => m.StorageScreen),
);
const HelpScreen = lazyScreen(() => import("./help/HelpScreen").then((m) => m.HelpScreen));
const BoxSizesScreen = lazyScreen(() => import("./storage/Storage").then((m) => m.BoxSizesScreen));
const ContainerScreen = lazyScreen(() =>
  import("./storage/Container").then((m) => m.ContainerScreen),
);
const ShelfReportScreen = lazyScreen(() =>
  import("./storage/ShelfReport").then((m) => m.ShelfReportScreen),
);
const BoxesScreen = lazyScreen(() => import("./storage/Boxes").then((m) => m.BoxesScreen));
const LoanBook = lazyScreen(() => import("./loans/Loans").then((m) => m.LoanBook));
const OverdueLoans = lazyScreen(() => import("./loans/Loans").then((m) => m.OverdueLoans));
const UnexplainedMoves = lazyScreen(() => import("./loans/Loans").then((m) => m.UnexplainedMoves));
const MovementList = lazyScreen(() => import("./movements/Movements").then((m) => m.MovementList));
const MovementReceipt = lazyScreen(() =>
  import("./movements/Movements").then((m) => m.MovementReceipt),
);
const MovementScreen = lazyScreen(() =>
  import("./movements/Movements").then((m) => m.MovementScreen),
);
const Checkouts = lazyScreen(() => import("./readingroom/ReadingRoom").then((m) => m.Checkouts));
const ResearcherScreen = lazyScreen(() =>
  import("./readingroom/ReadingRoom").then((m) => m.ResearcherScreen),
);
const Researchers = lazyScreen(() =>
  import("./readingroom/ReadingRoom").then((m) => m.Researchers),
);
const Audit = lazyScreen(() => import("./people/Audit").then((m) => m.Audit));
const SiteSettings = lazyScreen(() =>
  import("./sitesettings/SiteSettings").then((m) => m.SiteSettings),
);
const PageEditor = lazyScreen(() => import("./sitedesign/PageEditor").then((m) => m.PageEditor));
const ExhibitWizard = lazyScreen(() =>
  import("./sitedesign/ExhibitWizard").then((m) => m.ExhibitWizard),
);
const ExhibitEditor = lazyScreen(() =>
  import("./sitedesign/ExhibitEditor").then((m) => m.ExhibitEditor),
);
const ArrangePage = lazyScreen(() => import("./sitedesign/ArrangePage").then((m) => m.ArrangePage));
const SiteSubmissions = lazyScreen(() =>
  import("./submissions/Submissions").then((m) => m.SiteSubmissions),
);
const Invite = lazyScreen(() => import("./people/Invite").then((m) => m.Invite));
const PeopleList = lazyScreen(() => import("./people/PeopleList").then((m) => m.PeopleList));
const Roles = lazyScreen(() => import("./people/Roles").then((m) => m.Roles));
/** `/people/:userId`, as links have it: the person's own page (S-3330). */
function PersonMoved() {
  return <Navigate to={`/directory/${useParams().userId ?? ""}`} replace />;
}
const Updates = lazyScreen(() => import("./settings/Updates").then((m) => m.Updates));
const FileCleanup = lazyScreen(() => import("./settings/FileCleanup").then((m) => m.FileCleanup));
const Backups = lazyScreen(() => import("./settings/Backups").then((m) => m.Backups));
const MapSettings = lazyScreen(() => import("./settings/MapSettings").then((m) => m.MapSettings));
const ApiKeys = lazyScreen(() => import("./settings/ApiKeys").then((m) => m.ApiKeys));
const PortalSettings = lazyScreen(() =>
  import("./settings/PortalSettings").then((m) => m.PortalSettings),
);
const SettingsLayout = lazyScreen(() =>
  import("./settings/Settings").then((m) => m.SettingsLayout),
);
const LostCode = lazyScreen(() => import("./screens/LostCode").then((m) => m.LostCode));
const SignInSettings = lazyScreen(() =>
  import("./settings/Settings").then((m) => m.SignInSettings),
);
const SitesSettings = lazyScreen(() => import("./settings/Settings").then((m) => m.SitesSettings));
const FileScanSettings = lazyScreen(() =>
  import("./settings/FileScans").then((m) => m.FileScanSettings),
);
const PreservationFixity = lazyScreen(() =>
  import("./settings/Fixity").then((m) => m.PreservationFixity),
);
const PreservationFormats = lazyScreen(() =>
  import("./settings/Preservation").then((m) => m.PreservationFormats),
);
const PublishingSettings = lazyScreen(() =>
  import("./settings/Publishing").then((m) => m.PublishingSettings),
);
const EadSettings = lazyScreen(() => import("./settings/EadSettings").then((m) => m.EadSettings));
const ClaudeSettings = lazyScreen(() =>
  import("./settings/ClaudeSettings").then((m) => m.ClaudeSettings),
);
const HealthPage = lazyScreen(() => import("./settings/HealthPage").then((m) => m.HealthPage));
const ConnectClaude = lazyScreen(() =>
  import("./assistant/Connections").then((m) => m.ConnectClaude),
);
const MyConnections = lazyScreen(() =>
  import("./assistant/Connections").then((m) => m.MyConnections),
);
const TimeZoneSettings = lazyScreen(() =>
  import("./settings/TimeZone").then((m) => m.TimeZoneSettings),
);
const DublinCoreScreen = lazyScreen(() =>
  import("./settings/DublinCoreEditor").then((m) => m.DublinCoreScreen),
);
const OmekaDetailsScreen = lazyScreen(() =>
  import("./settings/OmekaDetails").then((m) => m.OmekaDetailsScreen),
);
const StarterLinksScreen = lazyScreen(() =>
  import("./settings/StarterLinks").then((m) => m.StarterLinksScreen),
);
const TemplateList = lazyScreen(() =>
  import("./settings/TemplateEditor").then((m) => m.TemplateList),
);
const TemplateScreen = lazyScreen(() =>
  import("./settings/TemplateEditor").then((m) => m.TemplateScreen),
);
const IdentifierTypeList = lazyScreen(() =>
  import("./settings/IdentifierTypes").then((m) => m.IdentifierTypeList),
);
const IdentifierTypeScreen = lazyScreen(() =>
  import("./settings/IdentifierTypes").then((m) => m.IdentifierTypeScreen),
);
const RelationshipTypes = lazyScreen(() =>
  import("./settings/RelationshipTypes").then((m) => m.RelationshipTypes),
);
const StageSets = lazyScreen(() => import("./stages/StageSets").then((m) => m.StageSets));
const CustomRoleList = lazyScreen(() =>
  import("./settings/CustomRoles").then((m) => m.CustomRoleList),
);
const CustomRoleScreen = lazyScreen(() =>
  import("./settings/CustomRoles").then((m) => m.CustomRoleScreen),
);
const RecordTypeList = lazyScreen(() =>
  import("./settings/RecordTypes").then((m) => m.RecordTypeList),
);
const RecordTypeScreen = lazyScreen(() =>
  import("./settings/RecordTypes").then((m) => m.RecordTypeScreen),
);
const ResetRequest = lazyScreen(() => import("./screens/ResetRequest").then((m) => m.ResetRequest));
const SetUp = lazyScreen(() => import("./screens/SetUp").then((m) => m.SetUp));
const TwoStep = lazyScreen(() => import("./screens/TwoStep").then((m) => m.TwoStep));
const LanguageScreen = lazyScreen(() => import("./frame/Language").then((m) => m.LanguageScreen));
const Translations = lazyScreen(() =>
  import("./settings/Translations").then((m) => m.Translations),
);

/**
 * What to do when the server says the session has ended (`401
 * unauthenticated`) on any query or mutation: set by `SessionWatch` inside
 * the router, which forgets the session (`endSession`) and goes to sign in.
 */
let onSessionEnded: (() => void) | undefined;

function sessionCheck(error: unknown): void {
  if (isSessionEnded(error)) onSessionEnded?.();
}

export function makeQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({ onError: sessionCheck }),
    mutationCache: new MutationCache({ onError: sessionCheck }),
    defaultOptions: {
      queries: {
        retry: (count, error) =>
          !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
        refetchOnWindowFocus: false,
        // Not on reconnecting either: such a refetch isn't the person doing
        // anything, and it would count as a use of the session (T-062,
        // D-098). Screens refetch when the person acts.
        refetchOnReconnect: false,
      },
    },
  });
}

/**
 * Inside the router: when any query or mutation meets `401
 * unauthenticated` on a screen that needs a session, forget the session's
 * data and go to sign in. On the sign-in screens a 401 is expected.
 */
function SessionWatch() {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const { pathname } = useLocation();
  useEffect(() => {
    if (isSignInPath(pathname)) {
      onSessionEnded = undefined;
      return undefined;
    }
    let handled = false;
    const handler = () => {
      if (handled) return;
      handled = true;
      // A link opened signed out (T-128, S-907a): this may leave the page before the frame notes it.
      rememberConnectReturn(pathname);
      // The session is gone for every tab of this browser (they share the
      // cookie): tell them (T-062, D-098).
      announceSignedOut(queries.getQueryData<Me>(ME_KEY)?.sessionMarker, "ended");
      // An editor with unsaved changes mustn't hold the way to sign in.
      setSessionEnding(true);
      void Promise.resolve(navigate("/sign-in", { replace: true })).finally(() => {
        endSession(queries);
        setSessionEnding(false);
      });
    };
    onSessionEnded = handler;
    return () => {
      if (onSessionEnded === handler) onSessionEnded = undefined;
    };
  }, [pathname, navigate, queries]);
  return null;
}

/** Lets React Aria's links use the router. */
function AriaLinks(props: { readonly children?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <AriaRouterProvider navigate={(to) => void navigate(to)} useHref={useHref}>
      <SessionWatch />
      {props.children ?? <Outlet />}
    </AriaRouterProvider>
  );
}

export const ROUTES: RouteObject[] = [
  {
    element: <AriaLinks />,
    children: [
      { path: "/sign-in", element: <SignIn /> },
      { path: "/sign-in/code", element: <Code /> },
      { path: "/sign-in/set-up", element: <SetUp /> },
      { path: "/forgot", element: <ResetRequest /> },
      { path: "/reset", element: <ResetComplete /> },
      // "Lost your code?" (S-422, D-414): the emailed link.
      {
        path: "/lost-code",
        element: <LostCode />,
      },
      { path: "/invitation", element: <AcceptInvitation /> },
      {
        path: "/",
        element: <Frame />,
        children: [
          { index: true, element: <Home /> },
          // Anything else (S-198): says so, and to system managers which site it looks like.
          { path: "*", element: <NotFound /> },
          { path: "sites/:siteId", element: <SiteHome /> },
          { path: "sites/:siteId/home", element: <SiteHomeScreen /> },
          { path: "sites/:siteId/review", element: <SiteReview /> },
          { path: "sites/:siteId/setup", element: <SiteSetupForSiteLazy /> },
          { path: "sites/:siteId/settings/partners", element: <PartnerCollections /> },
          { path: "sites/:siteId/records/new", element: <SiteNewRecord /> },
          // Import a finding aid (T-059c4).
          { path: "sites/:siteId/import-ead", element: <SiteEadImport /> },
          { path: "sites/:siteId/import-spreadsheet", element: <SiteSpreadsheetImport /> },
          { path: "sites/:siteId/import-pastperfect", element: <SitePastPerfectImport /> },
          // Add many files at once (T-114).
          { path: "sites/:siteId/batch-upload", element: <SiteBatchUpload /> },
          { path: "sites/:siteId/authorities", element: <SiteAuthorities /> },
          // The site's fonds and collections and their trees (S-310).
          { path: "sites/:siteId/collections", element: <SiteCollections /> },
          { path: "sites/:siteId/collections/:recordId", element: <SiteCollection /> },
          { path: "sites/:siteId/reports", element: <SiteReports /> },
          // Saved sets and working on them together (T-147d).
          { path: "sites/:siteId/sets", element: <SiteSets /> },
          { path: "sites/:siteId/sets/:setId", element: <SiteSet /> },
          // Working stages: counts and "Waiting for me" (T-193b).
          { path: "sites/:siteId/work-stages", element: <SiteWorkStages /> },
          // Tagging work lists (T-195c2).
          { path: "sites/:siteId/photo-tagging", element: <SitePhotoTagging /> },
          // MARC import of books (T-149c).
          { path: "sites/:siteId/import-books", element: <SiteBookImport /> },
          { path: "sites/:siteId/capture", element: <SiteQuickCapture /> },
          { path: "sites/:siteId/move-by-scanning", element: <SiteMoveByScanning /> },
          { path: "sites/:siteId/inventories", element: <SiteInventories /> },
          { path: "sites/:siteId/inventories/missing", element: <SiteMissing /> },
          { path: "sites/:siteId/inventories/:inventoryId", element: <SiteInventory /> },
          { path: "sites/:siteId/authorities/:recordId", element: <SiteAuthority /> },
          { path: "sites/:siteId/data-cleaning", element: <SiteDataCleaning /> },
          { path: "sites/:siteId/link-names", element: <SiteLinkNames /> },
          // Guided wizards, and the person's unfinished ones (T-179).
          { path: "sites/:siteId/wizards", element: <SiteWizards /> },
          { path: "sites/:siteId/wizards/add-person", element: <SiteAddPerson /> },
          { path: "sites/:siteId/wizards/add-item", element: <SiteAddItem /> },
          { path: "sites/:siteId/wizards/add-loan", element: <SiteAddLoan /> },
          { path: "sites/:siteId/wizards/loan-send", element: <SiteLoanMove stage="send" /> },
          {
            path: "sites/:siteId/wizards/loan-receive",
            element: <SiteLoanMove stage="receive" />,
          },
          { path: "sites/:siteId/wizards/loan-return", element: <SiteLoanMove stage="return" /> },
          { path: "sites/:siteId/wizards/add-borrow", element: <SiteAddBorrow /> },
          { path: "sites/:siteId/wizards/add-deed-form", element: <SiteAddDeedForm /> },
          { path: "sites/:siteId/wizards/add-donation", element: <SiteAddDonation /> },
          { path: "sites/:siteId/wizards/deed-of-gift", element: <SiteDeedOfGift /> },
          { path: "sites/:siteId/wizards/reconcile", element: <SiteReconcile /> },
          { path: "sites/:siteId/wizards/add-object-entry", element: <SiteAddObjectEntry /> },
          { path: "sites/:siteId/wizards/add-object-exit", element: <SiteAddObjectExit /> },
          { path: "sites/:siteId/wizards/import-spreadsheet", element: <SiteImportSheet /> },
          { path: "sites/:siteId/wizards/move-objects", element: <SiteGuidedMove /> },
          { path: "sites/:siteId/wizards/deaccession", element: <SiteGuidedDeaccession /> },
          { path: "sites/:siteId/wizards/add-team-member", element: <SiteAddTeamMember /> },
          { path: "sites/:siteId/records/:recordId", element: <SiteRecord /> },
          { path: "sites/:siteId/records/:recordId/rapid-entry", element: <SiteRapidEntry /> },
          // Items shared with the site (T-041e).
          { path: "sites/:siteId/shared", element: <SiteShared /> },
          { path: "sites/:siteId/shared/:shareId", element: <SiteSharedItem /> },
          // Records shown across the organization's sites (S-231, D-288).
          { path: "sites/:siteId/showings", element: <SiteShowings /> },
          { path: "sites/:siteId/settings", element: <SiteSettings /> },
          { path: "sites/:siteId/design", element: <SiteDesignLazy /> },
          { path: "sites/:siteId/design/:tab", element: <SiteDesignLazy /> },
          // Edit mode for one page, from the public site's edit bar (T-087b).
          { path: "sites/:siteId/design/pages/:pageId", element: <PageEditor /> },
          // The parts of a page Oculus draws itself (T-205f).
          { path: "sites/:siteId/design/pages/:pageKey/parts", element: <ArrangePage /> },
          // The page builder for one page (T-199, D-634).
          { path: "sites/:siteId/design/pages/:pageId/builder", element: <PageBuilderLazy /> },
          // One exhibit's own workspace, and its header in the builder (T-207d).
          // Making one, step by step (S-2950).
          { path: "sites/:siteId/design/exhibits/new", element: <ExhibitWizard /> },
          {
            path: "sites/:siteId/design/exhibits/:exhibitId/setup/:step",
            element: <ExhibitWizard />,
          },
          { path: "sites/:siteId/design/exhibits/:exhibitId", element: <ExhibitEditor /> },
          { path: "sites/:siteId/design/exhibits/:exhibitId/:tab", element: <ExhibitEditor /> },
          {
            path: "sites/:siteId/design/exhibits/:exhibitId/header/builder",
            element: <PageBuilderLazy />,
          },
          // The site's header or footer in the builder (T-131p, D-514).
          {
            path: "sites/:siteId/design/headers-footers/:part/builder",
            element: <PageBuilderLazy />,
          },
          { path: "sites/:siteId/submissions", element: <SiteSubmissions /> },
          { path: "sites/:siteId/item-messages", element: <ItemMessagesLazy /> },
          { path: "sites/:siteId/statistics", element: <StatisticsLazy /> },
          // Visitors, heatmaps and their settings (T-203), loaded when opened.
          {
            path: "sites/:siteId/statistics/visitors",
            element: <StatisticsLazy screen="visitors" />,
          },
          {
            path: "sites/:siteId/statistics/heatmaps",
            element: <StatisticsLazy screen="heatmaps" />,
          },
          {
            path: "sites/:siteId/statistics/settings",
            element: <StatisticsLazy screen="settings" />,
          },
          // Use of collections (S-616), loaded when opened.
          { path: "sites/:siteId/uses", element: <CollectionUsesLazy /> },
          // Recurring care (S-555), loaded when opened.
          { path: "sites/:siteId/care", element: <CareScheduleLazy /> },
          // The people the site names in public (T-201), loaded when opened.
          { path: "sites/:siteId/people", element: <SitePeopleLazy /> },
          // The emergency plan (S-627), loaded when opened.
          { path: "sites/:siteId/emergency", element: <EmergencyPlanLazy /> },
          // Damage and loss (S-628), loaded when opened.
          { path: "sites/:siteId/incidents", element: <IncidentsLazy /> },
          { path: "sites/:siteId/incidents/:incidentId", element: <IncidentsLazy one /> },
          // Documentation plans, collections reviews and audits (S-633), loaded when opened.
          { path: "sites/:siteId/planning", element: <PlanningLazy /> },
          // Rights records (S-629), loaded when opened.
          { path: "sites/:siteId/rights", element: <RightsLazy /> },
          { path: "sites/:siteId/rights/:rightsId", element: <RightsLazy one /> },
          // Requests for copies (S-630), loaded when opened.
          { path: "sites/:siteId/copy-requests", element: <CopyRequestsLazy /> },
          { path: "sites/:siteId/copy-requests/:requestId", element: <CopyRequestsLazy one /> },
          // Volunteers' transcriptions to review (T-140d2), loaded when opened.
          { path: "sites/:siteId/transcriptions", element: <SiteTranscriptionsLazy /> },
          // Handwriting read on another computer, to compare and approve (T-217).
          { path: "sites/:siteId/transcriptions/handwriting", element: <Handwriting /> },
          {
            path: "sites/:siteId/transcriptions/handwriting/:pageId",
            element: <HandwritingPage />,
          },
          // NAGPRA summaries and inventories (T-171c2), of every site the person may see; loaded when opened.
          { path: "nagpra/documents", element: <NagpraDocumentsLazy /> },
          { path: "nagpra/documents/:documentId", element: <NagpraDocumentLazy /> },
          // Accessions, deeds and donors, for Donor relations (T-073b).
          { path: "accessions", element: <AccessionList /> },
          { path: "accessions/new", element: <AccessionScreen isNew /> },
          // The printed register and thank-you letter (T-073c3a).
          { path: "accessions/register", element: <AccessionRegister /> },
          { path: "accessions/:accessionId", element: <AccessionScreen /> },
          { path: "accessions/:accessionId/deed", element: <DeedScreen /> },
          { path: "accessions/:accessionId/thank-you", element: <ThankYouLetter /> },
          { path: "deeds", element: <Deeds /> },
          { path: "donors", element: <Donors /> },
          // Levels, funds, campaigns and hours by year (T-142f2).
          { path: "donors/giving", element: <GivingSetup /> },
          // Insurance policies and value at risk (T-170d2).
          { path: "donors/insurance", element: <InsuranceLazy /> },
          { path: "donors/:agentId", element: <DonorScreen /> },
          // A thank-you and receipt letter for one gift (T-142g1).
          { path: "donors/:agentId/gifts/:giftId/letter", element: <GiftLetter /> },
          // Treatments and valuations due a second look (S-634).
          { path: "storage/care-due", element: <CareDueLazy /> },
          // Loans in and out (T-076b2).
          { path: "loans", element: <LoanBook /> },
          { path: "loans/overdue", element: <OverdueLoans /> },
          { path: "loans/unexplained", element: <UnexplainedMoves /> },
          { path: "loans/due", element: <DueLoansLazy /> },
          { path: "loans/agreement-wording", element: <AgreementWordingLazy /> },
          { path: "loans/:loanId", element: <LoanScreen /> },
          { path: "loans/:loanId/agreement", element: <LoanAgreementLazy /> },
          { path: "loans/:loanId/receipt", element: <LoanReceiptLazy /> },
          // The reading room: researchers and checkouts (T-198e).
          { path: "researchers", element: <Researchers /> },
          { path: "researchers/:researcherId", element: <ResearcherScreen /> },
          { path: "checkouts", element: <Checkouts /> },
          // Copies made and statistics: their own chunk (T-198e).
          { path: "copies", element: <ReadingRoomLazy screen="copies" /> },
          { path: "reading-room/statistics", element: <ReadingRoomLazy screen="statistics" /> },
          // Intake and object exit, with printable receipts (T-168c).
          { path: "intakes", element: <MovementList kind="intake" /> },
          { path: "intakes/new", element: <MovementScreen kind="intake" isNew /> },
          { path: "intakes/:movementId", element: <MovementScreen kind="intake" /> },
          { path: "intakes/:movementId/receipt", element: <MovementReceipt kind="intake" /> },
          { path: "exits", element: <MovementList kind="exit" /> },
          { path: "exits/new", element: <MovementScreen kind="exit" isNew /> },
          { path: "exits/:movementId", element: <MovementScreen kind="exit" /> },
          { path: "exits/:movementId/receipt", element: <MovementReceipt kind="exit" /> },
          { path: "exhibitions", element: <ExhibitionList /> },
          { path: "exhibitions/new", element: <ExhibitionScreen isNew /> },
          { path: "exhibitions/:exhibitionId", element: <ExhibitionScreen /> },
          { path: "deaccessions", element: <DeaccessionList /> },
          { path: "deaccessions/new", element: <DeaccessionScreen isNew /> },
          { path: "deaccessions/:deaccessionId", element: <DeaccessionScreen /> },
          { path: "storage", element: <StorageScreen /> },
          { path: "storage/shelf-report", element: <ShelfReportScreen /> },
          { path: "storage/box-sizes", element: <BoxSizesScreen /> },
          { path: "storage/containers", element: <BoxesScreen /> },
          { path: "storage/locations/:locationId", element: <ContainerScreen /> },
          // Donor links (T-067d2) and signed forms (T-067f3), moved here from Intake (S-076).
          { path: "donor-links", element: <DonorLinks /> },
          { path: "signed-forms", element: <SignedForms /> },
          { path: "signed-forms/:submissionId", element: <SignedForm /> },
          // The older Intake addresses lead to the kept screens (S-076, D-198).
          ...intakeRedirectRoutes,
          // People, roles and the audit trail (T-048).
          { path: "people", element: <PeopleList /> },
          { path: "people/invite", element: <Invite /> },
          // A person's own page has what they may do beneath their profile (S-3330).
          { path: "people/:userId", element: <PersonMoved /> },
          { path: "roles", element: <Roles /> },
          { path: "audit", element: <Audit /> },
          // The Deleted list: restore a deleted record (S-556b, D-586), its own chunk.
          { path: "deleted-records", element: <DeletedRecordsLazy /> },
          // The person's own two-step sign-in: moving to an authenticator (T-104d).
          { path: "two-step", element: <TwoStep /> },
          // A person's own language in the admin (T-139a4, D-406).
          { path: "language", element: <LanguageScreen /> },
          // The guides, whole (S-3320).
          { path: "help", element: <HelpScreen /> },
          // The sites a person manages, or every site (S-3340, S-3350).
          { path: "manage-sites", element: <ManageSitesLazy /> },
          // The people who sign in, for each other, and one's own profile (S-3170).
          { path: "tickets", element: <TicketsLazy /> },
          { path: "tickets/new", element: <NewTicketLazy /> },
          { path: "tickets/:number", element: <TicketLazy /> },
          { path: "messages", element: <MessagesLazy /> },
          { path: "messages/:conversationId", element: <MessagesLazy /> },
          // What visitors sent about items, and Junk (S-3360).
          { path: "messages/visitors", element: <VisitorsLazy box="visitors" /> },
          {
            path: "messages/visitors/:siteId/:messageId",
            element: <VisitorsLazy box="visitors" />,
          },
          { path: "messages/junk", element: <VisitorsLazy box="junk" /> },
          { path: "messages/junk/:siteId/:messageId", element: <VisitorsLazy box="junk" /> },
          { path: "directory", element: <DirectoryLazy /> },
          { path: "directory/:userId", element: <ColleagueLazy /> },
          { path: "profile", element: <EditProfileLazy /> },
          { path: "profile/:userId", element: <EditProfileLazy /> },
          { path: "my-profile", element: <MyProfileLazy /> },
          { path: "notifications", element: <NotificationsLazy /> },
          // The Claude connector's "Sign in with Oculus" and the person's connections (T-128).
          { path: "connect-claude", element: <ConnectClaude /> },
          { path: "connect-claude/:requestId", element: <ConnectClaude /> },
          { path: "claude-connections", element: <MyConnections /> },
          // Deed of gift templates (T-069e).
          { path: "deed-templates", element: <DeedTemplateList /> },
          { path: "deed-templates/:id", element: <DeedTemplateScreen /> },
          {
            path: "settings",
            element: <SettingsLayout />,
            children: [
              { index: true, element: <Navigate to="/settings/sites" replace /> },
              { path: "sites", element: <SitesSettings /> },
              { path: "templates", element: <TemplateList /> },
              { path: "templates/:key", element: <TemplateScreen /> },
              { path: "templates/:key/dublin-core", element: <DublinCoreScreen /> },
              // The Omeka details in staff notes become public fields (S-222, S-183).
              { path: "templates/:key/omeka-details", element: <OmekaDetailsScreen /> },
              { path: "templates/:key/starter-links", element: <StarterLinksScreen /> },
              { path: "new-template", element: <TemplateScreen isNew /> },
              // ID number types (T-047a).
              { path: "identifier-types", element: <IdentifierTypeList /> },
              { path: "identifier-types/:key", element: <IdentifierTypeScreen /> },
              { path: "new-identifier-type", element: <IdentifierTypeScreen isNew /> },
              // Relationship types (T-155b2, D-318).
              { path: "relationship-types", element: <RelationshipTypes /> },
              // Working stages (T-193b, D-470).
              { path: "work-stages", element: <StageSets /> },
              // The organization's own roles (T-041g1).
              { path: "roles", element: <CustomRoleList /> },
              { path: "roles/:key", element: <CustomRoleScreen /> },
              { path: "new-role", element: <CustomRoleScreen isNew /> },
              { path: "record-types", element: <RecordTypeList /> },
              { path: "record-types/:key", element: <RecordTypeScreen /> },
              { path: "new-record-type", element: <RecordTypeScreen isNew /> },
              { path: "sign-in", element: <SignInSettings /> },
              // The review step (S-085a).
              { path: "publishing", element: <PublishingSettings /> },
              // The organization's EAD settings (S-071c).
              { path: "finding-aids", element: <EadSettings /> },
              // The Claude connection (T-107c).
              { path: "claude", element: <ClaudeSettings /> },
              // "Check my setup" (T-189), what this host lets Oculus do (T-111c) and
              // the Problems list (T-107d), one page (S-3150).
              { path: "health", element: <HealthPage /> },
              { path: "setup", element: <HealthPage /> },
              { path: "problems", element: <HealthPage /> },
              { path: "maps", element: <MapSettings /> },
              // Read-only API keys (T-162b2, D-350).
              { path: "api-keys", element: <ApiKeys /> },
              // Which sites are in the install's portal (T-161b, D-489).
              { path: "portal", element: <PortalSettings /> },
              // Sync keys and links to other installs (S-495).
              { path: "sync-links", element: <SyncLinksLazy /> },
              // Sync conflicts shown and settled (T-162d, D-492).
              { path: "sync-conflicts", element: <SyncConflictsLazy /> },
              // The organization's time zone (T-034g).
              { path: "time-zone", element: <TimeZoneSettings /> },
              // Files to translate Oculus's words with (S-469, D-793).
              { path: "languages", element: <Translations /> },
              // Whether the organization offers the NAGPRA tools (T-171b3, D-602).
              { path: "nagpra", element: <NagpraSettingsLazy /> },
              // Virus scanning (S-040).
              { path: "files", element: <FileScanSettings /> },
              // Software updates (T-060).
              { path: "updates", element: <Updates /> },
              // Clean up removed files (S-052).
              { path: "removed-files", element: <FileCleanup /> },
              // File formats (T-144b1).
              { path: "preservation", element: <PreservationFormats /> },
              // Fixity checks (T-144b2).
              { path: "fixity", element: <PreservationFixity /> },
              // The text of every page image and PDF (S-619, D-721).
              { path: "page-text", element: <PageTextLazy /> },
              // BagIt bags (T-144b5, D-547).
              { path: "bags", element: <BagsLazy /> },
              // Two-way Archivematica (T-144b6, D-548).
              { path: "archivematica", element: <ArchivematicaLazy /> },
              // Schedules, cron lines, places and format rules on one page (S-597, D-784).
              { path: "preservation-settings", element: <PreservationSettingsLazy /> },
              // Storage health: how many copies, checks, formats, scans (S-595, D-782).
              { path: "storage-health", element: <StorageHealthLazy /> },
              // Off-site copies in the organization's own storage (S-594, D-781).
              { path: "offsite", element: <OffsiteLazy /> },
              // Ready-made profiles by kind of collection (T-177, D-481).
              { path: "profiles", element: <ProfilesLazy /> },
              // Site setup, step by step (T-190a, D-613).
              { path: "site-setup", element: <SiteSetupLazy /> },
              { path: "backups", element: <Backups /> },
              // Fonts for printed forms: Chinese, Japanese and Korean, downloaded (S-127d, D-840).
              { path: "printed-fonts", element: <PrintedFontsLazy /> },
              // Import from Omeka S (T-099c, D-528).
              { path: "omeka-import", element: <OmekaImportLazy /> },
              // Import newspaper batches (T-118b2, D-614).
              { path: "newspaper-import", element: <NewspaperImportLazy /> },
            ],
          },
        ],
      },
    ],
  },
];

export function App(props: { readonly client?: QueryClient }) {
  const router = createBrowserRouter(ROUTES);
  return (
    <QueryClientProvider client={props.client ?? makeQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
