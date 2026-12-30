/**
 * @oculus/service: the one writer of records and their related rows
 * (T-032, D-067), checking who may do what in the same transaction (T-041,
 * D-072). No HTTP here; `packages/api` wraps it (T-042).
 */
export { createService, MAX_VERSION_PAGE, PENDING_PAGE } from "./service.js";
export type {
  RecordService,
  ServiceContext,
  ServiceOptions,
  ServiceResult,
  ServiceRefusal,
  SavedRecord,
  RecordEdit,
  PendingChangePage,
  DroppedNumber,
  CreateOptions,
  UpdateOptions,
  IdentifierOptions,
  SavedIdentifiers,
  RestoreOptions,
  DeleteOptions,
  ReadRecord,
  RecordPublicState,
  RecordScreen,
  FindingAidFile,
  FindingAidPrint,
  VersionSummary,
  VersionList,
  ReviewQueue,
  WorkflowOptions,
  WorkflowChange,
  PublicChange,
  PublicChangeRequest,
  RecordCheck,
} from "./service.js";
export { identifierTypeTag, MAX_TEMPLATE_RECORDS } from "./definitions.js";
export type {
  DefinitionOperations,
  TemplateVersion,
  TaggedIdentifierType,
  SavedTemplate,
  SavedIdentifierType,
} from "./definitions.js";
export { contextFromSession, NOT_PERMITTED_MESSAGE } from "./access.js";
export type { SessionLike } from "./access.js";
export type {
  AdminOperations,
  MyAccess,
  PathSiteOptions,
  RoleRequest,
  SitePublicPath,
} from "./admin.js";
export type { CommunityInvitationForm, CommunityRecordsView } from "./community-records.js";
export type { VisitorProvidersView } from "./visitor-providers.js";
export { ADOPT_QUIET_MS, FILE_LEASE_RENEW_MS } from "./files.js";
export { hostKey } from "./lease-lock.js";
export {
  openFileStore,
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_MAX_ORGANIZATION_BYTES,
  MAX_CAP_BYTES,
  DEFAULT_MIN_FREE_BYTES,
  DEFAULT_MIN_FREE_FRACTION,
  STORE_MARKER,
  LEASE_LOCK,
  LeaseLockBusy,
  leaseGenerations,
} from "./file-store.js";
export type { RepairStore } from "./fixity-repair.js";
export type {
  ContentOpener,
  ContentSlice,
  CopyStamp,
  PlaceCheck,
  TrashEntry,
  FileStore,
  FileStoreOptions,
  ReceivedFile,
  ReceiveOptions,
  ReceiveRefusal,
  ReceiveResult,
  StoreMarker,
} from "./file-store.js";
export {
  cappedCopySize,
  MAX_THUMBNAIL_SOURCE_BYTES,
  PLAY_TYPES,
  THUMBNAIL_RETRY_MS,
  VIEW_HEADER_BYTES,
} from "./files.js";
export { scanStalled, shownScanState } from "./files.js";
export {
  CLAMD_DEFAULT_STREAM_MAX_BYTES,
  DEFAULT_CHUNK_BYTES,
  MAX_REPLY_BYTES,
  clamdAddressProblem,
  isLoopback,
  parseClamdReply,
  pingClamd,
  scanWithClamd,
} from "./clamd.js";
export type { ClamdAddress, ClamdFailure, ClamdOptions, ClamdVerdict } from "./clamd.js";
export {
  DEFAULT_SCAN_CONCURRENCY,
  MAX_SCAN_BACKOFF_MS,
  SCAN_ACTOR,
  clamdScanner,
  fileScanQueue,
  scanBackoffMs,
} from "./file-scans.js";
export type { FileScanQueue, FileScanQueueOptions, FileScanner, ScanPass } from "./file-scans.js";
export {
  THUMBNAIL_BOXES,
  THUMBNAIL_LIMITS,
  THUMBNAIL_TYPES,
  VIEW_LIMITS,
  VIEW_TYPES,
  imageDimensions,
  viewDimensions,
  type ThumbnailSize,
} from "./thumbnail-worker.js";
export {
  IN_PROCESS_LIMITS,
  IN_PROCESS_SOURCE_MAX_BYTES,
  IN_PROCESS_TYPES,
  createChosenRenderer,
  createInProcessRenderer,
  type ChosenRendererOptions,
  type ImageWork,
  type InProcessRendererOptions,
} from "./thumbnails-in-process.js";
// The adjusted thumbnails' code (S-437b3) is loaded only when a thumbnail is
// made or a file has a recipe, never at one-request start-up.
export {
  LOGO_CELLS_SIZE,
  thumbnailAdjustKeyOf,
  type LogoMark,
  type ThumbnailMark,
} from "./file-store.js";
export type { AdjustedRenderResult } from "./adjusted-thumbnails.js";
export {
  CARD_THUMBNAIL_SIZE,
  WANTED_PER_PASS,
  makeWantedThumbnails,
  type WantedThumbnailsOptions,
  type WantedThumbnailsPass,
} from "./wanted-thumbnails.js";
export {
  createThumbnailRenderer,
  type RenderResult,
  type ThumbnailRenderer,
  type ThumbnailRendererOptions,
} from "./thumbnails.js";
export type {
  FileContent,
  FileUse,
  RecordFileUse,
  AttachCheck,
  AttachOptions,
  AttachedFile,
  DecidedFileHold,
  FileHold,
  FileOperations,
  ListedFileHold,
  RemovedFile,
  WaitingFileHold,
  FileScanState,
  FileScanStatus,
  QuarantineRelease,
  ListedFile,
  FileStoreProblem,
  FileStoreWarning,
  FileSweep,
  RemoveFileOptions,
} from "./files.js";
export {
  AUTOMATIC_PURGE_EVERY_MS,
  PURGE_ACTOR,
  PURGE_LEASE_MS,
  type PurgeOptions,
  type PurgeProblem,
  type PurgeReport,
  type PurgeResult,
  type PurgeTotals,
} from "./file-purge.js";
export type {
  PeopleOperations,
  PeopleContext,
  PeopleList,
  PeopleRights,
  PersonDetail,
  PersonSummary,
  RoleCatalogEntry,
} from "./people.js";
export type { IncomingShare, ShareOperations, ShareSummary } from "./shares.js";
export type {
  AccessionOperations,
  AccessionPage,
  DonorList,
  DonorListEntry,
  AccessionView,
  DonorContactView,
  SavedAccession,
} from "./accessions.js";
export type {
  ContainerBatchResult,
  RecordStorage,
  SheetPlaced,
  SheetPlacing,
  StorageOperations,
  StorageView,
} from "./storage.js";
export type {
  AgentMatch,
  PastPerfectImportView,
  PastPerfectOperations,
  PastPerfectStep,
} from "./pastperfect-imports.js";
export type {
  SavedSheetMapping,
  SheetUpdateStep,
  SheetUpdateSummary,
  SpreadsheetImportOperations,
} from "./spreadsheet-imports.js";
export { MAX_ROLE_HOLDINGS } from "./custom-roles.js";
export type {
  CustomRoleOperations,
  CustomRoleView,
  DeletedCustomRole,
  SavedCustomRole,
} from "./custom-roles.js";
// T-034f (D-123): the access-holds pass.
export {
  ACCESS_HOLDS_ACTOR,
  HOLD_PUBLISH_REASON,
  HOLD_WITHDRAW_REASON,
  applyAccessHolds,
} from "./access-holds.js";
export type { AccessHoldsOptions, AccessHoldsReport } from "./access-holds.js";
export {
  MAX_SUBMISSIONS_LISTED,
  MAX_SUBMISSIONS_PER_SITE_PER_DAY,
  PUBLIC_FORM_ACTOR,
} from "./site-submissions.js";
export type { SubmissionList, SubmissionOperations, SubmissionView } from "./site-submissions.js";
export type {
  DraftSaveOptions,
  FieldDisplayDraftView,
  FieldDisplayField,
  FieldDisplayTemplate,
  InstalledTheme,
  SiteDesignDraft,
  SiteFieldDisplayView,
  SiteThemeView,
  SiteThemeUnreadable,
  ThemeDraftView,
  ThemeOperations,
} from "./themes.js";
export { designDraftTag } from "./themes.js";
export type { InstalledPack, PackOperations, UnreadablePack } from "./packs.js";
export type {
  EadImportOperations,
  EadImportInput,
  EadImportDryRun,
  EadImportDone,
  EadImportEarlier,
  EadImportUnitSummary,
} from "./ead-import.js";
export { MAX_EAD_IMPORT_UNITS, MAX_EAD_JOB_UNITS } from "./ead-import.js";
export {
  CALLING_THREAD_MAX_BYTES,
  CALLING_THREAD_MAX_UNITS,
  eadOnCallingThread,
  eadReadsOnCallingThread,
} from "./ead-offthread.js";
export type { EadImportJobStarted, EadImportJobStatus, EadJobState } from "./ead-import-jobs.js";
export type {
  DeedTemplateOperations,
  DeedTemplateSummary,
  DeedTemplateView,
  StarterSummary,
  StarterWithTemplate,
} from "./deed-templates.js";
export { MAX_SITE_DEED_TEMPLATES } from "./deed-templates.js";
export type { PaperDeedForm, PaperDeedOperations } from "./paper-deed.js";
export type {
  DeedSubmissionOperations,
  DeedSubmissionSummary,
  DeedSubmissionView,
  DeedFormView,
  ReviewedDeedSubmission,
  DonorDeedCopy,
  SignedDeedFiling,
} from "./deed-submissions.js";
export {
  DEED_FORM_ACTOR,
  DEED_FORM_LINK_DAYS,
  fillMergeFields,
  isLinkToken,
  linkTokenHash,
} from "./deed-submissions.js";
export type {
  LoanDetail,
  LoanOperations,
  LoanVersion,
  KeepChoice,
  LoanView,
  RestrictedLoan,
  RestrictedLoanState,
  UnexplainedLoanMoves,
} from "./loans.js";
export type {
  AgreementWording,
  AgreementWordings,
  FilledAgreement,
  LoanDue,
  LoanPaperOperations,
  LoanReminderLine,
  LoanReminderPlan,
} from "./loan-papers.js";
export type {
  BookingKind,
  CareDue,
  RecallDue,
  RecordBooking,
  RevaluationDue,
  SpectrumCheckOperations,
} from "./spectrum-checks.js";
export { LOAN_FIELDS_FOR_MANAGERS, isRestrictedLoan } from "./loans.js";
export type { ExhibitionOperations, ExhibitionVersion, ExhibitionView } from "./exhibitions.js";
export type { IntakeOperations, IntakeVersion, IntakeView } from "./intakes.js";
export type { ExitOperations, ExitVersion, ExitView } from "./exits.js";
export type { ApiKeyOperations, MadeApiKey } from "./api-keys.js";
export type { MadeSyncKey, SyncKeyOperations } from "./sync-keys.js";
export type { SealSyncKey, SyncLinkOperations } from "./sync-links.js";
export type {
  SyncConflictHere,
  SyncConflictList,
  SyncConflictOperations,
  SyncConflictView,
  SyncFailureView,
} from "./sync-conflicts.js";
export type { PortalOperations } from "./portal-sites.js";
export type {
  SyncApplied,
  SyncReviewState,
  SyncContentBatch,
  SyncExtraFile,
  SyncFileEntry,
  SyncFilePlace,
  SyncListEntry,
  SyncListPage,
  SyncOperations,
  SyncRecordContent,
} from "./sync.js";
export type { DeaccessionOperations, DeaccessionVersion, DeaccessionView } from "./deaccessions.js";
export type { CollectionEventOperations, CollectionEventView } from "./collection-events.js";
export type {
  FormatReport,
  PreservationOperations,
  RegistryEntry,
  RiskFilesPage,
} from "./preservation.js";
export type {
  BagOperations,
  BagPassOptions,
  BagPassResult,
  BagRequestInput,
  BagView,
} from "./bags.js";
export type {
  ArchivematicaClient,
  ArchivematicaOperations,
  ArchivematicaPassOptions,
  ArchivematicaPassResult,
  ArchivematicaReply,
  ArchivematicaSettingsInput,
  ArchivematicaSettingsView,
  TransferView,
} from "./archivematica.js";
export type { PreservationScheduleOperations } from "./preservation-schedule.js";
export type {
  HealthFilesPage,
  StorageHealthOperations,
  StorageHealthReport,
} from "./storage-health.js";
export type { OffsiteOperations, OffsiteSettingsInput, OffsiteView } from "./offsite.js";
export type {
  CopyPassOptions,
  CopyPassResult,
  PreservationCopyOperations,
  PreservationCopyView,
} from "./preservation-copies.js";
export type {
  RecordingTrack,
  RecordingTrackOperations,
  RecordingTrackSummary,
} from "./recording-tracks.js";
export type {
  FileTextOperations,
  PageText,
  PageTextReading,
  PageTextSummary,
} from "./file-texts.js";
export type {
  DueMembership,
  MailingListRow,
  ReminderRecipient,
  MembershipLevelView,
  MembershipOperations,
  MembershipVersion,
  MembershipView,
} from "./memberships.js";
export type { GiftDesignationView, GiftOperations, GiftVersion, GiftView } from "./gifts.js";
export type {
  ResearcherOperations,
  ResearcherView,
  ResearcherVisitView,
  ResearcherHistoryEntry,
} from "./researchers.js";
export type {
  AuthorityList,
  AuthorityOperations,
  AuthorityUses,
  ListedAuthority,
} from "./authorities.js";
export type {
  CollectionList,
  CollectionOperations,
  CollectionParts,
  CollectionPathStep,
  CollectionUnitRow,
} from "./collections.js";
export type {
  DataCleaningOperations,
  DataCleaningReport,
  SheetMatchEntry,
  SheetMatchList,
  TermSuggestions,
} from "./data-cleaning.js";
export type { NameGroup, NameGroups, NameOperations } from "./free-text-names.js";
export { iiifCacheKey, iiifImage, iiifInformation } from "./iiif-images.js";
export type { IiifImage, IiifProblem, IiifResult, IiifSource } from "./iiif-images.js";
// Loaded when a deed is made, not at start-up (S-188e).
export {
  blankDeedPdf,
  signedDeedPdf,
  reportPdf,
  findingAidPdf,
  setPrintedFontsFilesDir,
} from "./deed-pdf-load.js";
export type { FindingAidAudience, FindingAidPdf, FindingAidPdfInput } from "./finding-aid-pdf.js";
export type { ReportPdf, ReportPdfInput } from "./report-pdf.js";
export type { SignedDeedSource } from "./signed-deed-pdf.js";
export type { DeedPdf, DeedPdfOptions, DeedPdfValues } from "./deed-pdf.js";
export type { SiteLogoContent, SiteLogoOperations, SiteLogoView } from "./site-logos.js";
export { logoMotion } from "./site-logos.js";
export type { EadImportOriginal } from "./ead-import.js";
export type { SitePublicAccessOperations } from "./site-public-access.js";
export type { SiteMediaContent, SiteMediaOperations, SiteMediaView } from "./site-media.js";
export type { SiteRedirectOperations, SiteRedirectPage } from "./site-redirects.js";
export type { SiteSearchOperations, SiteSearchView } from "./site-search.js";
export type { FooterCreditOperations, FooterCreditView } from "./site-footer-credit.js";
export type { SiteLanguageOperations, SiteLanguagesView } from "./site-languages.js";
export type { FiledIssue, NewspaperRecordOperations } from "./newspaper-records.js";
export type { AdvancedDesignOperations, AdvancedDesignView } from "./site-advanced-design.js";
export type { PageRevisionOperations, PageRevisionView } from "./site-page-revisions.js";
export type { BuilderTemplateOperations, BuilderTemplateView } from "./site-builder-templates.js";
export type { RightsChoicesOperations, RightsChoicesView } from "./site-rights-choices.js";
export type {
  RecordSiteChoice,
  RecordSitesView,
  SiteShowingOperations,
  SiteShowingsView,
  StoppedShowing,
} from "./site-showings.js";
export type {
  NewsPostView,
  SiteEventView,
  SiteNewsOperations,
  ImportableEventView,
} from "./site-news.js";
export { isAssistantRequest } from "./assistant.js";
export type { AssistantOperations, MyAssistant } from "./assistant.js";
export type { ProblemOperations } from "./problems.js";
// The Omeka details in staff notes, moved to public fields (S-183, D-281).
export {
  MAX_OMEKA_MOVE_RECORDS,
  MAX_OMEKA_PLAN_RECORDS,
  OMEKA_MOVE_REASON,
  moveOmekaDetails,
} from "./omeka-details.js";
export {
  STARTER_LINKS_DEFAULT_TEMPLATE,
  addPlaceFields,
  addStarterLinks,
} from "./omeka-details.js";
export type { PlaceLinkGroup, PlaceLinkPage, PlaceLinkRow } from "./place-links.js";
export type {
  PlaceFieldsAdded,
  PlaceFieldsPlan,
  PlaceFieldsService,
  StarterLinkOperations,
  StarterLinksAdded,
  StarterLinksPlan,
  StarterLinksService,
} from "./omeka-details.js";
export type {
  OmekaDetailOperations,
  OmekaDetailsMoved,
  OmekaDetailsPlan,
  OmekaMoveService,
  OmekaRecordMoved,
  OmekaRecordPlan,
} from "./omeka-details.js";
// The Omeka S import's lookup (T-093c, D-527); the import itself is the
// `@oculus/service/omeka-import` entry point, loaded only when used.
export { OMEKA_ID_TYPE_KEY } from "./omeka-details.js";
export type { OmekaImportOperations } from "./omeka-details.js";
export type { AssetHiddenView, HiddenAssetOperations } from "./hidden-assets.js";
export type {
  RecordPositionMap,
  RecordPositionOperations,
  RecordPositionView,
} from "./record-positions.js";
export type { ScanOrderOperations, ScanOrderResult } from "./scan-order.js";
export type { AuthorityPhoto, AuthorityPhotos, MainPictureOperations } from "./main-pictures.js";
export type {
  ExhibitGoneItem,
  PageUse,
  RecordPageUseOperations,
  RecordPageUses,
} from "./record-page-uses.js";
export type { IncidentPictures } from "./incidents.js";
export type {
  OwnPersonnelProfile,
  PersonnelOperations,
  PersonnelProfileView,
  SitePersonnelView,
} from "./personnel.js";
export type {
  DirectoryPerson,
  EditableStaffProfile,
  StaffDirectory,
  StaffDirectoryOperations,
} from "./staff-directory.js";
export type {
  StaffConversation,
  StaffConversationRead,
  StaffMessageOperations,
} from "./staff-messages.js";
export type { OpenedTicket, StaffTicket, StaffTicketOperations } from "./staff-tickets.js";
export type {
  ArchivePictureView,
  PictureUse,
  SitePictureOperations,
  SitePictures,
} from "./site-pictures.js";
export type { AskedFile, DeletionQuestion, DeletionWithFiles } from "./record-deletion.js";
export type { PartnersView, PartnerOperations } from "./partner-collections.js";
export type { HandwritingOperations, HandwritingPageView, HandwritingView } from "./handwriting.js";
export type { ManagedSites } from "./sites-managed.js";
