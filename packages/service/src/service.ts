import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
/**
 * The service layer: the one writer of records and their related rows
 * (T-032, D-067).
 *
 * Every write of a record, of its identifiers, of its term usages, of its
 * versions and of its place in the arrangement goes through here, and the
 * database role the service connects with is the only one allowed to write
 * (`grantWriterRole`, `checkConnection`). Each operation:
 * - takes the organization and the actor from the **context**, which the
 *   caller (the HTTP layer, T-042) builds from the signed-in session, never
 *   from a request (D-019, D-063). A record, identifier set or draft that
 *   names another organization is refused (`wrong_organization`) before
 *   anything is read, and every lookup is by the context's organization, so
 *   another organization's record is `unknown_record`, exactly as one that
 *   doesn't exist;
 * - runs in **one Read Committed transaction**: the record, its version, its
 *   identifiers, its term usages and the checks all commit together or not at
 *   all. A refusal anywhere rolls the whole transaction back;
 * - runs **today's checks inside that transaction**, after locking what they
 *   check against (`recordCheckIssues`): the template and record type as they
 *   are now, the identifier checker from today's identifier types, the
 *   record link checker over the organization's own records, the record
 *   type's kind, the arrangement (parent level, loops, depth, children's
 *   levels) under the organization's arrangement lock, identifier fields
 *   against the numbers the record holds after the save, and identifier
 *   uniqueness by the database's indexes in the same transaction (D-061);
 * - returns **clean issues**, never a database error's text: refusals come
 *   back as `{ ok: false, issues }` (with `conflict` for an edit conflict,
 *   T-031), deadlocks and serialization failures are retried (`attempts`)
 *   and then returned as `retry`, and anything unexpected is
 *   `internal_error` with fixed text, the error itself going only to
 *   `onError` (for the server's log).
 *
 * The service makes every record ID (a random version 4 UUID; a draft can't
 * name one) and every timestamp: `createdAt` and `updatedAt` are now for a
 * new record, and an edit's `updatedAt` is the later of the stored one and
 * now, so a server clock behind the stored time never gets an edit refused
 * (D-063).
 *
 * **Who may do what** (T-041, D-072, `access.ts`): every operation reads
 * the actor's access in its own transaction (their user row locked first,
 * so a revocation is seen or waits) and checks core's permissions before it
 * touches the record: viewing it, then the operation's own permission at
 * the record's place in the arrangement, and, when a record moves (a unit's
 * parent, an asset's represented record), the permission at both the place
 * it leaves and the place it goes. Restore needs `records.history` as well
 * as `records.edit` (D-065). A record the actor may not view is refused
 * exactly as one that doesn't exist. Roles, sites and System settings are
 * managed through `admin.ts`, also checked here.
 *
 * **Workflow and publishing** (T-034b, D-075, D-076): `submitForReview`,
 * `returnToDraft`, `publish` and `withdraw` change a record's stored state
 * as its next version (who, when, why), under the record's row lock.
 * `publish` runs core's publish check in the same transaction, on the
 * record and everything it depends on as they are now (`publishCheckIssues`),
 * and is refused if it fails. A published record stays publishable: an
 * edit, a restore or an identifier change of a published record runs the
 * same check after writing and is refused (nothing saved) if it would fail.
 * A published record must be withdrawn before it is deleted. Publishing,
 * withdrawing, and confirming that values may become public on a published
 * record (`confirmTemplateMove`, `confirmMadePublic`) change what the public
 * sees at once, so each asks `ServiceOptions.mayChangePublicOutput` first:
 * the hook T-041's `records.publish` permission plugs into.
 *
 * **For the HTTP API** (T-042, D-079): `checkRecord` is the admin's dry
 * run (today's checks on a draft, nothing written); `searchRecords` is
 * staff search over the whole sites the person may see, under a
 * `statement_timeout`; templates and identifier types are read and saved
 * through `definitions.ts` (`catalog.definitions`, and D-076's gate for
 * changes that make values public on published records).
 *
 * **History and the approval queue** (T-043, D-082): `listVersions`,
 * `readRecordVersion` and `compareRecordVersions` need `records.history`
 * where the record is now (read-only people see no old versions, D-072),
 * and answer a version the record doesn't have only after that check;
 * `reviewQueue` lists records sent for review where the person may publish:
 * whole sites, and the units their scoped publish grants cover (T-063).
 *
 * Not here yet: loans and accessions (no tables yet; when they are stored,
 * closing a loan by an accession happens here, from the register and loan
 * book read in the same transaction, never from ones a caller hands in,
 * D-067 for T-018a and S-013).
 */
import {
  MAX_FIELD_DEPTH,
  MAX_FIELD_ENTRIES,
  MAX_KEY_LENGTH,
  MAX_RECORD_CHARS,
  MAX_STRING_LENGTH,
  IssueList,
  changesInheritance,
  compareRecords,
  droppedIdentifiers,
  holdsAnywhere,
  grantPermissions,
  identifierFieldIssues,
  isFieldKey,
  isOrganizationId,
  isPlainObject,
  isRecordId,
  filedUnder,
  isSessionId,
  exhibitsOnSite,
  isSiteId,
  holdsForWholeCatalog,
  containerTrail,
  DEFAULT_STORAGE_LEVELS,
  indexLocations,
  indexMoves,
  issue,
  newRecordId,
  readPlainData,
  templateMoveChanges,
  validateRecord,
  findingAidFromUnits,
  runReport as runReportRows,
  MAX_REPORT_ROWS,
  REPORT_EVENT_COLUMNS,
  type ReportRecord,
  isReportOtherSource,
  validateReportDefinition,
  type ReportField,
  type ReportResult,
  MAX_EAD_EXPORT_BYTES,
  valueFitsField,
  permits,
  fileNameMatchers,
  writeEad,
  withEadSettings,
  type MarcFileFormat,
  type EadExport,
  type EadExportField,
  type EadExportUnit,
  type EadVersion,
  type FindingAid,
  type CatalogRecord,
  type Issue,
  type JsonValue,
  isUserId,
  type OrganizationId,
  type Access,
  type Permission,
  type RecordId,
  type RecordKind,
  type RecordIdentifiers,
  type SessionId,
  type SiteId,
  type UserId,
  type WorkflowAction,
  type WorkflowState,
  screenFor,
} from "@oculus/core";
import {
  RecordAccess,
  NOT_PERMITTED_MESSAGE,
  actorUser,
  createPermissions,
  publishPermission,
  editPermissions,
  noSuchRecord,
  notPermitted,
  readAccess,
  readExhibitAccess,
  wholeSites,
  type Refusal,
} from "./access.js";
import { adminOperations, type AdminOperations } from "./admin.js";
import { assistantOperations, type AssistantOperations } from "./assistant.js";
import { problemOperations, type ProblemOperations } from "./problems.js";
import { definitionOperations, type DefinitionOperations } from "./definitions.js";
import type { FileStore, PlaceCheck, ReceivedFile } from "./file-store.js";
import { fileScanQueue, type FileScanner, type FileScanQueueOptions } from "./file-scans.js";
import type { ThumbnailRenderer } from "./thumbnails.js";
import {
  PLAY_TYPES,
  fileOperations,
  scanRefusalFor,
  scanStalled,
  shownScanState,
  type FileOperations,
} from "./files.js";
import {
  blockedIssues,
  dryRunOf,
  storedFileId,
  findEadImports,
  planFromInput,
  readImportInputWithMarc,
  MAX_EAD_IMPORT_UNITS,
  type CheckedImportInput,
  type EadImportDone,
  type EadImportHooks,
  type EadImportOperations,
} from "./ead-import.js";
import { createEadImportJobs } from "./ead-import-jobs.js";
import {
  MAX_FILE_NAMES,
  MAX_FILE_NAME_LENGTH,
  matchFileNames as planFileNames,
  type FileNameMatch,
  type MatchedRecord,
} from "./file-name-matches.js";
import { peopleOperations, type PeopleOperations } from "./people.js";
import { shareOperations, type ShareOperations } from "./shares.js";
import { accessionOperations, type AccessionOperations } from "./accessions.js";
import { loanOperations, type LoanOperations } from "./loans.js";
import type { ApiKeyOperations } from "./api-keys.js";
import type { SyncKeyOperations } from "./sync-keys.js";
import type { SyncLinkOperations } from "./sync-links.js";
import type { SyncConflictOperations } from "./sync-conflicts.js";
import type { PortalOperations } from "./portal-sites.js";
import type { SyncOperations } from "./sync.js";
import type { DeaccessionOperations } from "./deaccessions.js";
import type { ExhibitionOperations } from "./exhibitions.js";
import type { IntakeOperations } from "./intakes.js";
import type { HiddenAssetOperations } from "./hidden-assets.js";
import type { RecordPositionOperations } from "./record-positions.js";
import type { ImageAdjustmentOperations } from "./image-adjustments.js";
import type { ScanOrderOperations } from "./scan-order.js";
import type { ImageAdjustment } from "@oculus/core/image-adjustments";
import type { MainPictureOperations } from "./main-pictures.js";
import type { RecordPageUseOperations } from "./record-page-uses.js";
import type { ImageRightsOperations } from "./image-rights.js";
import type { SignInPictureOperations } from "./sign-in-pictures.js";
import type { SignInProviderOperations } from "./sign-in-providers.js";
import type { CulturalProtocolOperations } from "./cultural-protocols.js";
import type { CulturalLabelOperations } from "./cultural-labels.js";
import type { CommunityRecordOperations } from "./community-records.js";
import type { VisitorMemberOperations } from "./visitor-members.js";
import type { VisitorProviderOperations } from "./visitor-providers.js";
import type { NagpraOperations } from "./nagpra.js";
import type { NagpraDocumentOperations } from "./nagpra-documents.js";
import type { NagpraRequestOperations } from "./nagpra-requests.js";
import type { TranscriptionOperations } from "./transcriptions.js";
import type { ManagedSiteOperations } from "./sites-managed.js";
import type { ItemMessageOperations } from "./item-messages.js";
import type { SubmissionDraftOperations } from "./submission-drafts.js";
import type { ExitOperations } from "./exits.js";
import type { MembershipOperations } from "./memberships.js";
import type { GiftOperations } from "./gifts.js";
import type { VolunteerOperations } from "./volunteers.js";
import type { RecordSetOperations } from "./record-sets.js";
import type { InventoryOperations } from "./inventories.js";
import type { WizardDraftOperations } from "./wizard-drafts.js";
import type { NotificationOperations } from "./notifications.js";
import type { SpreadsheetImportOperations } from "./spreadsheet-imports.js";
import type { PastPerfectOperations } from "./pastperfect-imports.js";
import type { WorkStageOperations } from "./work-stages.js";
import type { OldMapOperations } from "./old-maps.js";
import type { PhotoTagOperations } from "./photo-tags.js";
import type { AssessmentOperations } from "./assessments.js";
import type { CareNeedsOperations } from "./care-needs.js";
import type { CareTaskOperations } from "./care-tasks.js";
import type { EmergencyOperations } from "./emergency.js";
import type { PersonnelOperations } from "./personnel.js";
import type { StaffDirectoryOperations } from "./staff-directory.js";
import type { StaffMessageOperations } from "./staff-messages.js";
import type { StaffTicketOperations } from "./staff-tickets.js";
import type { SitePictureOperations } from "./site-pictures.js";
import type { IncidentOperations } from "./incidents.js";
import type { RightsRecordOperations } from "./rights-records.js";
import type { ReproductionOperations } from "./reproductions.js";
import type { MovementSignatureOperations } from "./movement-signatures.js";
import type { CollectionUseOperations } from "./collection-uses.js";
import type { DocumentationOperations } from "./documentation.js";
import type { RecordSheetOperations } from "./record-sheets.js";
import type { LoanPaperOperations } from "./loan-papers.js";
import type { SpectrumCheckOperations } from "./spectrum-checks.js";
import type { ReportReplyOperations } from "./report-replies.js";
import type { ReportShareOperations } from "./report-shares.js";
import type { TreatmentOperations } from "./treatments.js";
import type { SystemSetupOperations } from "./system-setup.js";
import type { CollectionEventOperations } from "./collection-events.js";
import type { RecordingTrackOperations } from "./recording-tracks.js";
import type { FileTextOperations } from "./file-texts.js";
import type { NewspaperRecordOperations } from "./newspaper-records.js";
import type { SiteLanguageOperations } from "./site-languages.js";
import type { PreservationOperations } from "./preservation.js";
import type { FixityRepairOperations } from "./fixity-repair.js";
import type { UsageStatisticsOperations } from "./usage-statistics.js";
import type { InsightOperations } from "./insights.js";
import type { LinkCheckOperations } from "./link-checks.js";
import type { PartnerOperations } from "./partner-collections.js";
import type { HandwritingOperations } from "./handwriting.js";
import type { PreservationCopyOperations } from "./preservation-copies.js";
import type { BagOperations } from "./bags.js";
import type { ArchivematicaOperations } from "./archivematica.js";
import type { OffsiteOperations } from "./offsite.js";
import type { StorageHealthOperations } from "./storage-health.js";
import type { PreservationScheduleOperations } from "./preservation-schedule.js";
import type { ResearcherOperations } from "./researchers.js";
import type { AuthorityOperations } from "./authorities.js";
import type { CollectionOperations } from "./collections.js";
import type { DataCleaningOperations } from "./data-cleaning.js";
import type { DeletionQuestion, DeletionSteps, DeletionWithFiles } from "./record-deletion.js";
import type { NameOperations } from "./free-text-names.js";
import type { SavedReportOperations } from "./saved-reports.js";
import { storageOperations, type StorageOperations } from "./storage.js";
import type { RelationshipTypeOperations } from "./relationship-types.js";
import { themeOperations, type ThemeOperations } from "./themes.js";
import type { PackOperations } from "./packs.js";
import { deedTemplateOperations, type DeedTemplateOperations } from "./deed-templates.js";
import { paperDeedOperations, type PaperDeedOperations } from "./paper-deed.js";
import { deedSubmissionOperations, type DeedSubmissionOperations } from "./deed-submissions.js";
import {
  sitePublicAccessOperations,
  type SitePublicAccessOperations,
} from "./site-public-access.js";
import { submissionOperations, type SubmissionOperations } from "./site-submissions.js";
import { customRoleOperations, type CustomRoleOperations } from "./custom-roles.js";
import {
  omekaDetailOperations,
  omekaImportOperations,
  starterLinkOperations,
  type OmekaDetailOperations,
  type OmekaImportOperations,
  type StarterLinkOperations,
} from "./omeka-details.js";
import { siteLogoOperations, type SiteLogoOperations } from "./site-logos.js";
import { siteMediaOperations, type SiteMediaOperations } from "./site-media.js";
import { siteRedirectOperations, type SiteRedirectOperations } from "./site-redirects.js";
import { siteSearchOperations, type SiteSearchOperations } from "./site-search.js";
import { footerCreditOperations, type FooterCreditOperations } from "./site-footer-credit.js";
import type { AdvancedDesignOperations } from "./site-advanced-design.js";
import type { PageRevisionOperations } from "./site-page-revisions.js";
import type { BlueprintMoveOperations } from "./site-blueprint-move.js";
import type { BuilderTemplateOperations } from "./site-builder-templates.js";
import { rightsChoicesOperations, type RightsChoicesOperations } from "./site-rights-choices.js";
import { siteShowingOperations, type SiteShowingOperations } from "./site-showings.js";
import { siteNewsOperations, type SiteNewsOperations } from "./site-news.js";
import {
  approvalRequired,
  changeWorkflowState,
  applyingPendingChange,
  closePendingChange,
  decidePendingChange,
  insertPendingChange,
  hasPendingChange,
  listPendingChanges as listPendingChangesIn,
  MAX_PENDING_LIST,
  MAX_PENDING_REQUEST_BYTES,
  pendingRequestTooLarge,
  SYNC_REPLACED,
  syncCopyRejected,
  type PendingSyncCopy,
  readPendingChange as readPendingChangeIn,
  type PendingChange,
  checkWriterConnection,
  deleteRecord as deleteStoredRecord,
  fixedMessages,
  insertRecord,
  isActorId,
  confirmStaffOnlyReview,
  MAX_REASON_LENGTH,
  insertEadImport,
  insertSystemEvent,
  lockOrganizationFiles,
  organizationFileBytes,
  organizationHasContent,
  queueScan,
  scanState,
  readEadSettings,
  insertEadImportEvent,
  listEadImports as listEadImportsIn,
  readEadImport,
  readEadImportContent,
  readEadImportTop,
  removeEadImportOriginal as removeEadImportOriginalIn,
  sessionIsUsable,
  staffOnlyMarks,
  staffOnlyReviewPending,
  underUnconfirmedStaffOnly,
  lockArrangement,
  lockDefinition,
  linkedIds,
  lockPeopleForRead,
  lockRecord,
  publicValueSources,
  inheritedValues,
  listRecords as listStoredRecords,
  readReportRecords,
  listRecordTypes as listStoredRecordTypes,
  publishedRecordView,
  publishCheckIssues,
  lockRecordsShared,
  recordClosureIds,
  recordDependents,
  hasPublishedDependent,
  searchRecords as searchStoredRecords,
  readOrganization,
  readRecordIdentifiers,
  readRecordPlace,
  readStoredRecord,
  readTemplate,
  readIdentifierTypes,
  effectiveEntries,
  findingAidItemIds,
  findingAidUnitIds,
  MAX_STAFF_FINDING_AID_ITEMS,
  MAX_STAFF_FINDING_AID_UNITS,
  readVersion,
  readVersionSummaries,
  compareVersions,
  grantsScopedTo,
  hasRecordsBelow,
  onAgreedLoan,
  onOpenExhibition,
  accessionUses,
  childrenOffSite,
  readWorkflowState,
  heldAmong,
  organizationDay,
  recordsInState,
  beginManyRecords,
  recordCheckIssues,
  withCalculatedFields,
  refreshRecordTerms,
  restoreVersion as restoreStoredVersion,
  saveRecordIdentifiers,
  updateRecord as updateStoredRecord,
  versionConflict,
  isDatabaseTimeout,
  type Database,
  type Queryable,
  type RecordDeletion,
  type RecordPlace,
  type RecordPosition,
  type RecordVersionSummary,
  type RecordVersion,
  type SearchHit,
  type VersionComparison,
  type VersionConflict,
  type WriterRoleProblem,
  type PublicValueSource,
  type InheritedValue,
  type RecordList,
  type RecordListSort,
  type RecordTypeSummary,
  type StateListEntry,
  sql,
  MAX_AFFECTED_PUBLISHED,
  readStorage,
} from "@oculus/db";
// Loaded only when a merge is made or undone (one-request mode's start-up budget).
import type * as AuthorityMerges from "@oculus/db/authority-merges";
import type { MergeChange } from "@oculus/db/authority-merges";
import type { LinksFound } from "@oculus/db/on-demand";

/** db's authority-merges module, loaded on first use. */
/** Collection management events' types as a report shows them (T-159b3; as the record page). */
const EVENT_TYPE_LABELS: Readonly<Record<string, string>> = {
  processed: "Processed",
  rehoused: "Rehoused",
  digitized: "Digitized",
  conserved: "Conserved",
  appraised: "Appraised",
  restrictions_reviewed: "Restrictions reviewed",
  cataloged: "Cataloged",
};

function loadMerges(): Promise<typeof AuthorityMerges> {
  return import("@oculus/db/authority-merges");
}

/**
 * Who is writing, and in which organization: built by the caller from the
 * signed-in session (D-019), never from a request.
 */
/** One page of the review queue (`listPendingChanges`). */
export interface PendingChangePage {
  readonly changes: readonly PendingChange[];
  /** The `after` for the page that follows; `null` when nothing follows. */
  readonly next: string | null;
}

/** The most changes a page of the review queue shows. */
export const PENDING_PAGE = 50;
/** The most batches of the queue (`MAX_PENDING_LIST` each) one page reads. */
const PENDING_BATCHES_READ = 5;

export interface ServiceContext {
  /** The one organization the session works in. */
  readonly organizationId: OrganizationId;
  /** The signed-in person, `user:<uuid v4>`, or a job, `system:<name>` (D-063). */
  readonly actor: string;
  /**
   * The site the person is working in (D-074): new records are made there.
   * Optional (`null` or left out: no site), since a session doesn't carry it
   * yet (T-045's site selector will); the service checks that the person has
   * a role on it. Without one, only a system manager can make records (on no
   * site).
   */
  readonly siteId?: SiteId | null;
  /**
   * The session the request came through (T-019d2, D-052, D-128): the
   * person's grants then leave out every site with a password this session
   * hasn't unlocked (db `loadAccess`), in every operation. Left out for jobs
   * and commands, which no site password limits.
   */
  readonly sessionId?: SessionId | null;
  /**
   * The request is Claude's, made for the signed-in person (T-107a, D-210):
   * `true` only. The transaction runner then marks the transaction
   * (`oculus.assistant`), and db `loadAccess` cuts the person's access down
   * to their Claude level in every operation: nothing at all when the
   * connection is off or they have no level. Only a `user:` actor can have
   * it. Left out: a person's own request.
   */
  readonly assistant?: boolean;
  /**
   * With `assistant`: Claude came through the Claude connector (MCP,
   * T-128, D-240), whose own switch then decides (db `readAssistantCap`).
   * Left out: the Claude panel.
   */
  readonly assistantVia?: "connector";
}

/** The context as read: the organization, the actor, the working site and the session. */
interface Who {
  readonly organizationId: OrganizationId;
  readonly actor: string;
  readonly siteId: SiteId | null;
  readonly sessionId: SessionId | null;
  /** Claude's request for the actor (D-210); left out for one built here for someone else. */
  readonly assistant?: boolean;
  /** Which way Claude came (T-128): the connector, or left out for the panel. */
  readonly assistantVia?: "connector";
}

/** A refusal: what is wrong, and for an edit conflict what changed since (names only, T-031). */
export interface ServiceRefusal {
  readonly ok: false;
  readonly issues: readonly Issue[];
  readonly conflict?: VersionConflict;
}

/** What every operation returns. */
export type ServiceResult<T> = { readonly ok: true; readonly value: T } | ServiceRefusal;

/** A record as saved. */
/**
 * What `updateRecordWith`'s edit made of a stored record (S-423): a draft to
 * save, nothing to change, or why it can't be made.
 */
export type RecordEdit =
  { readonly draft: object } | { readonly unchanged: true } | { readonly issues: readonly Issue[] };

export interface SavedRecord {
  readonly record: CatalogRecord;
  /** The record's version now: pass it as `expectedVersion` with the next edit. */
  readonly version: number;
  /** False when the edit changed nothing, so nothing was written. */
  readonly changed: boolean;
}

/** One number a save would drop from every record: confirmed by type and value. */
export interface DroppedNumber {
  readonly type: string;
  readonly value: string;
}

export interface CreateOptions {
  /**
   * The new record's identifiers (`current`, `former`), saved in the same
   * transaction. They name no organization or record: the service fills
   * both in.
   */
  readonly identifiers?: unknown;
  /** Why, for the change log (optional). */
  readonly reason?: string;
  /**
   * The new record's ID, kept beforehand by the server for a save it may
   * have to try again (S-1463): never from a person.
   */
  readonly newId?: RecordId;
}

export interface UpdateOptions {
  /** The version the edit started from (T-031). */
  readonly expectedVersion: number;
  /** The record's whole identifier set after the edit, if it changes (as `CreateOptions`). */
  readonly identifiers?: unknown;
  /** The numbers the person confirmed may be dropped (`numbers_dropped`). */
  readonly confirmDropped?: readonly DroppedNumber[];
  /**
   * When the record moves to another template (its `templateKey` changes,
   * T-012a): the field keys the person confirmed, exactly those of the
   * `made_public` and `now_inherited` issues `templateMoveChanges` gave.
   */
  readonly confirmTemplateMove?: readonly string[];
  readonly reason?: string;
}

export interface IdentifierOptions {
  /** The version the edit started from (S-061, as `UpdateOptions`). */
  readonly expectedVersion: number;
  /** The numbers the person confirmed may be dropped (`numbers_dropped`). */
  readonly confirmDropped?: readonly DroppedNumber[];
  /** Why, for the change log (optional). */
  readonly reason?: string;
}

/** A record's identifiers after `saveIdentifiers`, and its version then. */
export interface SavedIdentifiers {
  readonly identifiers: RecordIdentifiers;
  /** The record's version: the next one when the numbers changed (S-061). */
  readonly version: number;
  /** False when the set was the same, so no version was written. */
  readonly changed: boolean;
}

export interface RestoreOptions {
  /** The version the person was looking at. */
  readonly expectedVersion: number;
  readonly reason?: string;
  /** As `restoreVersion`'s `confirmMadePublic` (D-065). */
  readonly confirmMadePublic?: readonly string[];
}

export interface DeleteOptions {
  /** The version the person was looking at. */
  readonly expectedVersion: number;
  readonly reason?: string;
  /**
   * `true` takes the record's ID numbers away with it, in the same
   * transaction (S-554: an import's undo; S-717: a person who confirmed it);
   * left out, a record that holds one isn't deleted (`holds_identifiers`).
   * Putting it back from the Deleted list gives the numbers back, if no
   * other record has taken one since (S-717).
   */
  readonly dropNumbers?: true;
  /**
   * The answer to "delete the files too?" (S-929, `askBeforeDeleting`):
   * `delete` takes the record's scans and every file with it, in the same
   * transaction, all or nothing; `keep` leaves its scans in the catalog, no
   * longer tied to it. Left out, a record with scans or files isn't deleted.
   */
  readonly files?: "delete" | "keep";
  /** With `files`: the question's own `seen`, so what changed since is noticed. */
  readonly seen?: string;
}

/** One record in the Deleted list (S-556a, D-586), as the service gives it. */
export interface DeletedRecordEntry {
  readonly recordId: RecordId;
  readonly title: string;
  readonly kind: string;
  readonly siteId: SiteId | null;
  /** The deletion version's number. */
  readonly version: number;
  /** Who deleted it: their name when known, else the stored actor. */
  readonly deletedBy: string;
  readonly reason?: string;
  readonly deletedAt: string;
  readonly restoreUntil: string;
  /** The scans and files deleted with it, which come back with it (S-929). */
  readonly scans: number;
  readonly files: number;
}

/** What the object name picker finds in Nomenclature 4.0 (S-558a, D-588). */
export interface NomenclatureSearch {
  /** How many terms are loaded (0: none yet; the picker says how to load them). */
  readonly termCount: number;
  readonly loadedAt: string | null;
  readonly matches: readonly {
    readonly id: number;
    readonly uri: string;
    readonly label: string;
    readonly level: string;
    readonly category: string | null;
    readonly className: string | null;
    readonly subClass: string | null;
  }[];
}

/** For each older object name, the 4.0 terms it most likely is (S-558c). */
export interface NomenclatureNameMatches {
  readonly termCount: number;
  readonly names: readonly {
    readonly name: string;
    readonly matches: readonly (NomenclatureSearch["matches"][number] & {
      readonly fit: "same_name" | "all_words" | "some_words";
      readonly score: number;
    })[];
  }[];
}

/** The most older names one match call takes (S-558c). */
export const MAX_NOMENCLATURE_NAMES = 50;

/** A page of the Deleted list. */
export interface DeletedRecordPage {
  readonly records: readonly DeletedRecordEntry[];
  /** The days a deletion can be undone (the System setting, 30 when not set). */
  readonly days: number;
  /** The `before` for the next page; `null` when nothing follows. */
  readonly next: string | null;
}

/** A deleted record put back (S-556a): a draft again, and what could not come back. */
export interface RestoredDeletedRecord {
  readonly recordId: RecordId;
  /** Its restore version (one past its deletion). */
  readonly version: number;
  readonly title: string;
  /** Fields whose links named records deleted since, and how many were dropped from each. */
  readonly droppedLinks: readonly { readonly field: string; readonly count: number }[];
  /** The scans and files deleted with it, back with it (S-929). */
  readonly scans: number;
  readonly files: number;
  /** Names of files deleted with it whose copies are gone from the server's disk. */
  readonly missingFiles: readonly string[];
  /**
   * `true` when `check` was asked (S-556b): the restore was tried and undone,
   * so this is what it would do; nothing was saved.
   */
  readonly checked?: true;
}

export interface WorkflowOptions {
  /** The version the person was looking at (a change of state is the record's next version). */
  readonly expectedVersion: number;
  /** Why, for the change log (optional). */
  readonly reason?: string;
  /**
   * Publish only (S-096a, D-188): `true` says the person has read this
   * record, which an EAD import marked staff-only, and means to publish it.
   * Without it such a record is refused (`staff_only_unconfirmed`); the
   * confirmation is stored with who and when, once, with the publish.
   */
  readonly confirmStaffOnlyRead?: boolean;
  /**
   * Publish only (T-141e2, D-522): `true` says the person has been warned
   * that a recording on this record has no captions (D-027: a warning, never
   * a block) and publishes anyway. Without it such a publish is refused
   * (`confirmation_required`, one issue per recording naming its file).
   */
  readonly confirm?: boolean;
}

/** A change of a record's workflow state, as stored. */
export interface WorkflowChange {
  readonly state: WorkflowState;
  /** The version the change was stored as: pass it as `expectedVersion` next. */
  readonly version: number;
  readonly actor: string;
  /** The database's clock at the change. */
  readonly recordedAt: string;
}

/**
 * What changes the public output at once, and so needs the publish
 * permission (D-036, D-076): publishing, withdrawing, and confirming that
 * values of a published record may become public (a template move's
 * `confirmTemplateMove`, a restore's `confirmMadePublic`).
 */
export type PublicChange = "publish" | "withdraw" | "confirm_made_public";

/** What `mayChangePublicOutput` is asked. */
export interface PublicChangeRequest {
  readonly organizationId: OrganizationId;
  readonly actor: string;
  readonly recordId: RecordId;
  readonly change: PublicChange;
}

/** How the service runs. */
export interface ServiceOptions {
  /** The clock (for tests). Default: now. */
  readonly now?: () => Date;
  /**
   * The most a proposed change's request may take as stored (for tests):
   * at most, and by default, the database's own cap (0121,
   * `MAX_PENDING_REQUEST_BYTES`).
   */
  readonly proposalByteLimit?: number;
  /**
   * How many times an operation runs when it meets a deadlock or a
   * serialization failure (`retry`), counting the first. Default 3; 1 to 10.
   */
  readonly attempts?: number;
  /**
   * Called with every unexpected error (and the operation's name) before it
   * is returned as `internal_error`: for the server's log, never for a
   * person. Errors thrown by it are ignored.
   */
  readonly onError?: (error: unknown, operation: string) => void;
  /**
   * Who may change what the public sees (`PublicChange`), asked in the
   * operation's transaction before the record is changed: `undefined` to
   * allow, or the refusal to return (nothing is saved). The default is
   * T-041's `publishPermission`: `records.publish` where the record is (its
   * home site and units, D-072, D-074), a record that doesn't exist or that
   * the actor can't view answered alike as `unknown_record`, otherwise
   * `not_permitted`. A replacement must look the record up itself in
   * `request.organizationId` and write nothing. Errors it throws fail the
   * operation as `internal_error`.
   */
  readonly mayChangePublicOutput?: (
    tx: Queryable,
    request: PublicChangeRequest,
  ) => Promise<ServiceRefusal | undefined>;
  /**
   * The `statement_timeout` (milliseconds) staff search runs under (D-066,
   * D-079): a search that takes longer is stopped and answered
   * `search_timeout`. Default 5,000; 1 to 30,000.
   */
  readonly searchTimeoutMs?: number;
  /**
   * The file store (M-002, D-086, `openFileStore`). Without one, attaching
   * files is refused as `files_unavailable`; listing still works.
   */
  readonly files?: FileStore;
  /**
   * Makes thumbnails (M-003, D-097, `createThumbnailRenderer`); whoever
   * passes one closes it. Default: one made when first needed, whose idle
   * worker never keeps the process alive.
   */
  readonly thumbnails?: ThumbnailRenderer;
  /**
   * Thumbnails made at once and per organization a minute (defaults
   * `THUMBNAILS_AT_ONCE`, `THUMBNAILS_PER_MINUTE`); tests change them.
   */
  readonly thumbnailLimits?: {
    readonly atOnce?: number;
    readonly perMinute?: number;
    readonly inARow?: number;
  };
  /**
   * Whether thumbnails are made at all (default `THUMBNAILS_ENABLED`, on
   * since T-072, D-097); tests turn it off.
   */
  readonly thumbnailsEnabled?: boolean;
  /**
   * The virus scanner (S-040, D-113; `clamdScanner`). With it and a file
   * store, each upload is scanned in the background and only clean files
   * are read; without it files are `not_scanned` and read as before (an
   * infected one never). Whoever builds the service stops its queue
   * (`stopFileScans`).
   */
  readonly scanner?: FileScanner;
  /** The scan queue's concurrency and backoff (tests shorten it). */
  readonly scanQueue?: Pick<FileScanQueueOptions, "concurrency" | "backoffMs" | "onInfected">;
  /**
   * The most published records a Dublin Core mapping change lists one by
   * one; past it, the change is confirmed by its count (S-039). Default
   * `MAX_AFFECTED_PUBLISHED`; tests set it low.
   */
  readonly maxListedPublished?: number;
}

/** What `checkRecord` returns: core's issues for the draft as it would be saved now. */
export interface RecordCheck {
  readonly issues: readonly Issue[];
}

/**
 * What the person may do with a record where it is now (T-046, D-083): the
 * admin shows only the actions these allow. Each answer is the same check
 * the operation itself makes, read under the same row lock; the operation
 * still decides when it runs.
 */
export interface RecordAbilities {
  /** `records.edit` (or `media.attach` for a scan): save, send for review, back to draft. */
  readonly edit: boolean;
  /** `records.history`: the history panel, compare and restore (restore also needs `edit`). */
  readonly history: boolean;
  /** `records.publish`: publish and unpublish. */
  readonly publish: boolean;
  /** `records.delete`: site managers (and system managers) only. */
  readonly delete: boolean;
}

/** A record as read (staff view: every field). */
/** An EAD export (T-059b): the file and what was left out of it. */
export interface FindingAidFile {
  readonly xml: string;
  /** A download name: the top unit's ID and the version, `….xml`. */
  readonly fileName: string;
  readonly version: EadVersion;
  /** How many units the file holds. */
  readonly units: number;
  /** Values left out (field keys and labels only) and units out of the person's sight. */
  readonly notices: readonly Issue[];
}

/** A finding aid as a staff PDF (T-152c). */
export interface FindingAidPrint {
  readonly pdf: Uint8Array;
  /** A download name: the top unit's ID, `….pdf`. */
  readonly fileName: string;
  /** Units the container list draws, and units the finding aid holds below its top. */
  readonly units: number;
  readonly unitsInAll: number;
  /** As `exportFindingAid`'s. */
  readonly notices: readonly Issue[];
}

/** A MARC export (T-135a): the file's bytes, ready to send. */
export interface MarcFile {
  readonly bytes: Uint8Array;
  readonly mediaType: string;
  /** A download name: the unit's ID, `…-marc.xml` or `…-marc.mrc`. */
  readonly fileName: string;
  readonly format: MarcFileFormat;
  readonly notices: readonly Issue[];
}

/** A report's result (T-143a): the rows, and whether it read every record of its type. */
export interface ReportRun extends ReportResult {
  /**
   * True when the report isn't whole: more records than one report reads
   * (`MAX_REPORT_SCAN`), or more rows than it gives (`rowsCut`).
   */
  readonly truncated: boolean;
}

/** How long one report may read, in milliseconds (T-143a). */
export const REPORT_TIME_LIMIT_MS = 20_000;

/** One scan or recording of a record (D-224): a digital asset whose `represents` is it. */
export interface ScanSummary {
  readonly id: RecordId;
  readonly title: string;
  readonly mediaType?: string;
  readonly state: WorkflowState;
  /** Its files are hidden from the public (T-132a), said beside its picture (S-3530); left out when not. */
  readonly hidden?: true;
  /** Its first picture, and the recipe it is shown with (S-2780); absent for a scan with none. */
  readonly picture?: { readonly fileId: string; readonly adjust?: ImageAdjustment };
}

/** The most scans `listScansOf` answers for one record. */
export const MAX_LISTED_SCANS = 200;

export interface ReadRecord {
  readonly record: CatalogRecord;
  readonly version: number;
  /** Its workflow state (D-075, D-076), read under the same row lock. */
  readonly state: WorkflowState;
  /** What the person may do with it (T-046). */
  readonly can: RecordAbilities;
  /**
   * The values it inherits now from the units above it (D-013), for fields
   * without a value of its own; none when any unit above it is out of the
   * person's sight or can't be read (T-046).
   */
  readonly inherited: readonly InheritedValue[];
  /**
   * For a record an EAD import made (S-096b, D-188), told only to
   * someone who may edit or publish it, and only while it holds: `unit`,
   * the file marked this unit staff-only and nobody has confirmed reading
   * it; `above`, a unit above it is such a unit. Either keeps it from
   * being published. Left out otherwise.
   */
  readonly staffOnlyImport?: StaffOnlyImport;
  /**
   * The simpler form chosen for the person's roles where the record is
   * (T-155e, D-318), when its template has one for them: the fields the
   * form shows first. Left out for the full form, and always for a system
   * manager. Never a permission: every save is checked in full.
   */
  readonly screen?: RecordScreen;
}

/** A screen of a record's template (T-155e): what a simpler form shows. */
export interface RecordScreen {
  readonly key: string;
  readonly label: string;
  readonly fields: readonly string[];
}

/** Where a record is on its way to its site's public pages (S-907c). */
export interface RecordPublicState {
  /** The record's home site; left out for a record on none. */
  readonly siteId?: SiteId;
  readonly state: WorkflowState;
  readonly pendingChange: boolean;
}

/** What the person may do in the working site (T-046): which buttons the admin offers. */
export interface SiteAbilities {
  /** The record kinds they may make there (all six, only `digital_asset` for a Scanner, or none). */
  readonly createKinds: readonly string[];
  /**
   * Whether they hold the edit permission somewhere on the working site
   * (S-315): the admin shows Move from this. A hint only; every save is
   * checked where the record is, as before.
   */
  readonly edit: boolean;
  /** Whether they may publish anywhere, so the approval queue answers them. */
  readonly review: boolean;
  /**
   * Whether they may change the working site's look (`site.settings` on it,
   * or a system manager): the admin's Design link is decided from this, not
   * from whether the site's theme happened to load (T-084a2b2).
   */
  readonly design: boolean;
  /**
   * Whether they see every record of the working site (`records.view` for
   * the whole site, or a system manager): what the Authorities screen lists
   * (D-293); the admin shows its link only then (S-242).
   */
  readonly view: boolean;
  /**
   * The roles they hold on the working site (T-155e), so a new record's
   * form can start on the template's screen for them; empty for a system
   * manager (always the full form) and with no working site.
   */
  readonly roles: readonly string[];
  /**
   * Whether they may change donors, accessions and deeds of gift on the
   * working site (S-931c): the admin offers those wizards from this. A hint
   * only; every save is checked as before.
   */
  readonly donors: boolean;
  /**
   * Whether they were given exhibits of the working site to edit and don't
   * manage it (T-207f): the admin shows them those, and nothing else for it.
   */
  readonly exhibits: boolean;
}

/** A page of the items list (T-046): records with their state, newest change first or by title. */
/** A batch upload's plan (T-114): what was found for each file name, in order. */
export interface FileNameMatches {
  readonly files: readonly FileNameMatch[];
}

export interface ItemList {
  readonly records: readonly ItemListEntry[];
  /** Present when there are more: pass it as `after` for the next page. */
  readonly next?: string;
  /** With `page`: how many records there are on every page together (S-3500). */
  readonly total?: number;
}

/** One record in the items list. */
export interface ItemListEntry {
  readonly recordId: RecordId;
  readonly title: string;
  readonly kind: string;
  readonly recordTypeKey: string | null;
  readonly siteId: string | null;
  readonly state: string;
  readonly version: number;
  readonly updatedAt: string;
  /** As `ReadRecord.staffOnlyImport` (S-096b2): only to those who may edit or publish it. */
  readonly staffOnlyImport?: StaffOnlyImport;
}

/** An imported staff-only unit not yet confirmed (`unit`), or a unit under one (`above`), D-188. */
export interface StaffOnlyImport {
  readonly unit: boolean;
  readonly above: boolean;
}

/** A staff search hit, with the staff-only mark as in the items list (S-096b2). */
export type StaffSearchHit = SearchHit & { readonly staffOnlyImport?: StaffOnlyImport };

/** Staff search results (D-066), each hit marked as in the items list (S-096b2). */
export interface StaffSearchResults {
  readonly hits: readonly StaffSearchHit[];
  /** Present when there are more hits: pass it as `after` for the next page. */
  readonly next?: string;
}

/**
 * One version in a record's history, without the record's content (T-043,
 * D-082): who, when, why, what changed (names only) and the action.
 */
export type VersionSummary = RecordVersionSummary;

/** A page of a record's history, oldest first. */
export interface VersionList {
  readonly versions: readonly VersionSummary[];
  /** True when there are more: ask again with `after` the last version listed. */
  readonly truncated: boolean;
}

/** A page of the approval queue: records sent for review (T-043, D-082). */
export interface ReviewQueue {
  readonly records: readonly StateListEntry[];
  /** Present when there are more: pass it as `after` for the next page. */
  readonly next?: RecordId;
}

/** At most this many versions in one page of `listVersions`. */
export const MAX_VERSION_PAGE = 100;

/** The service: every write of a record and its related rows, and who may make them. */
/** A merge of two authorities (T-138d1, D-315). */
export interface AuthorityMerge {
  readonly mergeId: string;
  readonly keptId: RecordId;
  readonly mergedId: RecordId;
  /** The records whose links moved. */
  readonly moved: number;
  readonly undone: boolean;
}

/** Merge and undo touch at most this many records. */
export const MAX_MERGED_RECORDS = 500;

/** A spreadsheet saved as drafts on a site before (T-116 part). */
export interface SpreadsheetFileSaved {
  readonly firstSavedAt: string;
  readonly lastSavedAt: string;
  /** How many times its rows were saved. */
  readonly times: number;
  /** Drafts made by the last save. */
  readonly created: number;
}

export interface RecordService
  extends
    AdminOperations,
    DefinitionOperations,
    PeopleOperations,
    ShareOperations,
    FileOperations,
    AccessionOperations,
    StorageOperations,
    RelationshipTypeOperations,
    ThemeOperations,
    PackOperations,
    SitePublicAccessOperations,
    SubmissionOperations,
    SiteLogoOperations,
    SiteNewsOperations,
    SiteSearchOperations,
    FooterCreditOperations,
    AdvancedDesignOperations,
    PageRevisionOperations,
    BlueprintMoveOperations,
    BuilderTemplateOperations,
    RightsChoicesOperations,
    SiteShowingOperations,
    SiteRedirectOperations,
    SiteMediaOperations,
    LoanOperations,
    LoanPaperOperations,
    SpectrumCheckOperations,
    ExhibitionOperations,
    IntakeOperations,
    HiddenAssetOperations,
    RecordPositionOperations,
    ImageAdjustmentOperations,
    OldMapOperations,
    ScanOrderOperations,
    MainPictureOperations,
    RecordPageUseOperations,
    ImageRightsOperations,
    SignInPictureOperations,
    SignInProviderOperations,
    CulturalProtocolOperations,
    CulturalLabelOperations,
    CommunityRecordOperations,
    VisitorMemberOperations,
    VisitorProviderOperations,
    NagpraOperations,
    NagpraDocumentOperations,
    NagpraRequestOperations,
    TranscriptionOperations,
    ItemMessageOperations,
    ManagedSiteOperations,
    SubmissionDraftOperations,
    ExitOperations,
    ApiKeyOperations,
    SyncKeyOperations,
    SyncLinkOperations,
    SyncConflictOperations,
    PortalOperations,
    SyncOperations,
    DeaccessionOperations,
    MembershipOperations,
    GiftOperations,
    VolunteerOperations,
    RecordSetOperations,
    InventoryOperations,
    WizardDraftOperations,
    NotificationOperations,
    SpreadsheetImportOperations,
    PastPerfectOperations,
    WorkStageOperations,
    PhotoTagOperations,
    AssessmentOperations,
    CareNeedsOperations,
    CareTaskOperations,
    EmergencyOperations,
    PersonnelOperations,
    StaffDirectoryOperations,
    StaffMessageOperations,
    StaffTicketOperations,
    SitePictureOperations,
    IncidentOperations,
    RightsRecordOperations,
    ReproductionOperations,
    MovementSignatureOperations,
    CollectionUseOperations,
    DocumentationOperations,
    RecordSheetOperations,
    ReportShareOperations,
    ReportReplyOperations,
    TreatmentOperations,
    SystemSetupOperations,
    CollectionEventOperations,
    RecordingTrackOperations,
    FileTextOperations,
    NewspaperRecordOperations,
    SiteLanguageOperations,
    PreservationOperations,
    FixityRepairOperations,
    UsageStatisticsOperations,
    InsightOperations,
    LinkCheckOperations,
    PartnerOperations,
    HandwritingOperations,
    PreservationCopyOperations,
    BagOperations,
    ArchivematicaOperations,
    OffsiteOperations,
    StorageHealthOperations,
    PreservationScheduleOperations,
    ResearcherOperations,
    EadImportOperations,
    CustomRoleOperations,
    OmekaDetailOperations,
    OmekaImportOperations,
    StarterLinkOperations,
    AuthorityOperations,
    CollectionOperations,
    SavedReportOperations,
    DataCleaningOperations,
    NameOperations,
    DeedTemplateOperations,
    PaperDeedOperations,
    DeedSubmissionOperations,
    AssistantOperations,
    ProblemOperations {
  /** The record as stored, for someone who may view it (`records.view`). */
  readRecord(context: ServiceContext, recordId: RecordId): Promise<ServiceResult<ReadRecord>>;
  /**
   * Where a record is on its way to its site's public pages (S-907c), for
   * someone who may view it. `pendingChange`: a change of it waits for
   * approval, told to those who may read proposed changes only.
   */
  recordPublicState(
    context: ServiceContext,
    recordId: RecordId,
  ): Promise<ServiceResult<RecordPublicState>>;
  /**
   * The scans and recordings of a record (D-224): the digital assets whose
   * `represents` is it, in the order staff set (S-878), the rest by title
   * (then oldest first), as the public pages list them, at most `MAX_LISTED_SCANS`, for
   * someone who may view the record. Each is checked as `readRecord`
   * checks it; one the person may not view is left out, never named.
   */
  listScansOf(
    context: ServiceContext,
    recordId: RecordId,
  ): Promise<ServiceResult<{ readonly scans: readonly ScanSummary[] }>>;
  /**
   * An EAD file (T-059b, D-107, D-120) of an archival unit and the units
   * below it on its site, for someone who may view it (`records.view`).
   * Units below that they may not view are left out with everything under
   * them. Staff-only values go in, each marked `audience="internal"`, and
   * the file's header says so; numbers of identifier types that aren't
   * public too. `options.version`: `ead2002` (the default, TARO's) or `ead3`.
   * Refused for a record that isn't an archival unit (`not_archival_unit`)
   * and past `MAX_STAFF_FINDING_AID_UNITS` units (`too_many_units`).
   */
  exportFindingAid(
    context: ServiceContext,
    recordId: RecordId,
    options?: { readonly version?: unknown },
  ): Promise<ServiceResult<FindingAidFile>>;
  /**
   * The same finding aid as `exportFindingAid` reads it, as a printable PDF
   * for staff (T-152c, D-358): staff-only parts drawn and marked "Staff
   * only", box and folder numbers in the container list. Drawn after the
   * read's transaction ends. Refused as `exportFindingAid` is.
   */
  printFindingAid(
    context: ServiceContext,
    recordId: RecordId,
  ): Promise<ServiceResult<FindingAidPrint>>;
  /**
   * A MARC 21 record (T-135a, D-291) of an archival unit alone, the
   * collection-level description, for someone who may view it, read as
   * `exportFindingAid` reads its top unit. Staff-only values go in as 590
   * local notes headed "Staff only". `options.format`: `marcxml` (the
   * default) or `mrc` (ISO 2709). Refused for a record that isn't an
   * archival unit and for a record too big for `.mrc` (`too_large`).
   */
  exportMarc(
    context: ServiceContext,
    recordId: RecordId,
    options?: { readonly format?: unknown },
  ): Promise<ServiceResult<MarcFile>>;
  /**
   * The record's history, oldest first, without content (T-043, D-082):
   * `records.view` and `records.history` where the record is now (D-072:
   * read-only people don't see old versions). `options`: `after` (a
   * version number) and `limit` (1 to `MAX_VERSION_PAGE`, default 50). A
   * deleted record has no row to check a place at, so it is
   * `unknown_record` here.
   */
  listVersions(
    context: ServiceContext,
    recordId: RecordId,
    options?: unknown,
  ): Promise<ServiceResult<VersionList>>;
  /** One version with its whole content, with the same permissions as `listVersions`. */
  readRecordVersion(
    context: ServiceContext,
    recordId: RecordId,
    version: number,
  ): Promise<ServiceResult<RecordVersion>>;
  /** Two versions compared field by field (D-065), with the same permissions as `listVersions`. */
  compareRecordVersions(
    context: ServiceContext,
    recordId: RecordId,
    from: number,
    to: number,
  ): Promise<ServiceResult<VersionComparison>>;
  /**
   * The approval queue (T-043, D-082): records `ready_for_review` on the
   * whole sites where the person may publish (`records.publish` granted for
   * the whole catalog there; every record for a system manager), ordered by
   * ID. `options`: `limit` (1 to 100, default 50) and `after` (the previous
   * page's `next`). Someone who may publish nowhere is `not_permitted`.
   * Scoped publish grants don't add records here yet (as search, D-079).
   */
  reviewQueue(context: ServiceContext, options?: unknown): Promise<ServiceResult<ReviewQueue>>;
  /**
   * "Duplicate this record" (T-153a): a new draft in the working site with
   * the record's kind, type, template, title, level, parent and fields, but
   * none of its identifiers (identifier fields left out, no identifier set),
   * files, history or publication. Checked as any new record: the person
   * must see the record and may create one there. Files (digital assets)
   * aren't duplicated.
   */
  duplicateRecord(context: ServiceContext, recordId: unknown): Promise<ServiceResult<SavedRecord>>;
  /** Makes a new record from `draft` (no ID: the service makes it), checked, with its version 1. */
  createRecord(
    context: ServiceContext,
    draft: unknown,
    options?: CreateOptions,
  ): Promise<ServiceResult<SavedRecord>>;
  /**
   * While the organization's approval step is on (T-035b1, D-140): proposes
   * an edit of a published record instead of saving it. The same draft and
   * options `updateRecord` takes; checked now only for who may edit the
   * record, that it is published and at `expectedVersion`, and that no
   * other change of it waits (`already_pending`). Saved as it was asked.
   */
  proposeRecordChange(
    context: ServiceContext,
    recordId: RecordId,
    draft: unknown,
    options: UpdateOptions,
  ): Promise<ServiceResult<PendingChange>>;
  /**
   * While the approval step holds the record's changes (S-086b2b, D-140):
   * proposes a restore of an old version instead of making it. The same
   * arguments `restoreVersion` takes; the restore is tried as the proposer
   * and undone, so a proposal is only what its proposer could have
   * restored. Approving runs the restore itself, at the version it was
   * proposed from.
   */
  proposeRecordRestore(
    context: ServiceContext,
    recordId: RecordId,
    version: number,
    options: RestoreOptions,
  ): Promise<ServiceResult<PendingChange>>;
  /**
   * The waiting changes of records the person may see, oldest first, a page
   * at a time (`options.after`: the `next` of the page before).
   */
  listPendingChanges(
    context: ServiceContext,
    options?: { readonly after?: string },
  ): Promise<ServiceResult<PendingChangePage>>;
  /** One proposed change, for someone who may see its record (any state). */
  readPendingChange(
    context: ServiceContext,
    changeId: string,
  ): Promise<ServiceResult<PendingChange>>;
  /**
   * Approves a waiting change: the person needs the publish permission for
   * the record (it changes what the public sees) and the edit permission;
   * the update runs then, at the version it was proposed from, through
   * every check a save makes. A refusal (the record changed since, a check
   * that fails now) changes nothing and the change keeps waiting.
   */
  approveRecordChange(
    context: ServiceContext,
    changeId: string,
    options?: { readonly reason?: string },
  ): Promise<ServiceResult<{ readonly change: PendingChange; readonly saved: SavedRecord }>>;
  /** Rejects a waiting change (the publish permission for the record). */
  rejectRecordChange(
    context: ServiceContext,
    changeId: string,
    options?: { readonly reason?: string },
  ): Promise<ServiceResult<PendingChange>>;
  /** Takes back one's own waiting change. */
  withdrawRecordChange(
    context: ServiceContext,
    changeId: string,
  ): Promise<ServiceResult<PendingChange>>;
  /**
   * Replaces the record's content with `draft` (its kind can't change; its
   * ID, organization and timestamps are the service's), checked, as its
   * next version. Moving a unit in the arrangement is an update of its
   * `parentId`.
   */
  updateRecord(
    context: ServiceContext,
    recordId: RecordId,
    draft: unknown,
    options: UpdateOptions,
  ): Promise<ServiceResult<SavedRecord>>;
  /**
   * `updateRecord` of a draft `edit` makes from the record as stored now,
   * read and saved in one transaction (S-423, D-410: a batch read each
   * record in a transaction of its own first). The draft is saved exactly
   * as `updateRecord` saves one, every check, lock and the approval step
   * included (`review_required` when it holds the record: propose the
   * draft `edit` made instead). `edit` is called only once the person is
   * known to be allowed to edit the record (`unknown_record` for one they
   * can't see, `not_permitted` for one they may only read), so nothing of
   * a record is learned from what `edit` made of it by anyone else. Without `expectedVersion`, the
   * version read here is the one saved at.
   */
  updateRecordWith(
    context: ServiceContext,
    recordId: RecordId,
    edit: (record: CatalogRecord, version: number) => RecordEdit,
    options: Omit<UpdateOptions, "expectedVersion"> & { readonly expectedVersion?: number },
  ): Promise<ServiceResult<SavedRecord>>;
  /**
   * Replaces the record's identifiers (`current`, `former`), checked against
   * its identifier fields. The record must still be at `expectedVersion`
   * (`version_conflict` otherwise, as for an update); a change is written as
   * its next version (S-061), so History shows it.
   */
  saveIdentifiers(
    context: ServiceContext,
    recordId: RecordId,
    identifiers: unknown,
    options: IdentifierOptions,
  ): Promise<ServiceResult<SavedIdentifiers>>;
  /** Restores an old version as the record's next one (D-065), with its term usages. */
  restoreVersion(
    context: ServiceContext,
    recordId: RecordId,
    version: number,
    options: RestoreOptions,
  ): Promise<ServiceResult<RecordVersion>>;
  /**
   * Merges the authority `mergedId` into `keptId` (T-138d1, D-315): both
   * agents, places or events of the same kind, at the versions given. In one
   * transaction every record of the organization linking to the merged one
   * links to the kept one instead (each a new version, in the change log);
   * the merged one's title and variant names become the kept one's variant
   * names (agents with a `variant_names` field); the merged one gets a note
   * (a `maintenance_notes` field) and stays, for a person to delete or keep.
   * Refused, without naming any, when a linking record is one the person
   * may not change (S-241), and when the approval step would hold a change.
   */
  mergeAuthorities(context: ServiceContext, input: unknown): Promise<ServiceResult<AuthorityMerge>>;
  /**
   * Undoes a merge while every record it wrote is still at the version it
   * made (`changed_since` otherwise): each goes back to its version before,
   * as a new version.
   */
  undoAuthorityMerge(
    context: ServiceContext,
    mergeId: string,
  ): Promise<ServiceResult<AuthorityMerge>>;
  /**
   * Deletes the record, leaving its history and a deletion version (D-067),
   * and does as `files` says to its scans and files (S-929, D-930).
   */
  deleteRecord(
    context: ServiceContext,
    recordId: RecordId,
    options: DeleteOptions,
  ): Promise<ServiceResult<DeletionWithFiles>>;
  /**
   * What deleting the record would take (S-929): its scans and their files,
   * for someone who may delete it, to answer `deleteRecord`'s `files`.
   */
  askBeforeDeleting(
    context: ServiceContext,
    recordId: RecordId,
  ): Promise<ServiceResult<DeletionQuestion>>;
  /**
   * Nomenclature 4.0's terms whose label holds every word of `query`, with
   * their category, class and sub-class (S-558a, D-588), for anyone who may
   * view records somewhere. `options`: `{ limit? }` (1 to 50).
   */
  searchNomenclature(
    context: ServiceContext,
    query: string,
    options?: unknown,
  ): Promise<ServiceResult<NomenclatureSearch>>;
  /**
   * The Nomenclature 4.0 terms older (2.0 or 3.0) object names most likely
   * are (S-558c, D-588), for anyone who may view records somewhere: `names`
   * is up to 50 of `{ name, category? }` (the older record's category or
   * class helps a little). `options`: `{ limit? }` (1 to 10 a name, 5).
   */
  matchNomenclature(
    context: ServiceContext,
    names: unknown,
    options?: unknown,
  ): Promise<ServiceResult<NomenclatureNameMatches>>;
  /**
   * The Deleted list (S-556a, D-586): deleted records the person may
   * restore, newest first, within the days a deletion can be undone.
   * `options`: `{ before?, limit? }`.
   */
  listDeletedRecords(
    context: ServiceContext,
    options?: unknown,
  ): Promise<ServiceResult<DeletedRecordPage>>;
  /**
   * Puts a deleted record back as a draft (S-556a, D-586): a system manager,
   * or someone who may view, edit and delete the whole catalog of its home
   * site. `options`: `{ reason?, check? }`; with `check: true` the restore
   * is tried and undone, and the answer says what it would do (S-556b).
   */
  restoreDeletedRecord(
    context: ServiceContext,
    recordId: RecordId,
    options?: unknown,
  ): Promise<ServiceResult<RestoredDeletedRecord>>;
  /** Sends a draft (or withdrawn) record for review (D-075). */
  submitForReview(
    context: ServiceContext,
    recordId: RecordId,
    options: WorkflowOptions,
  ): Promise<ServiceResult<WorkflowChange>>;
  /** Returns a record in review (or withdrawn) to draft (D-075). */
  returnToDraft(
    context: ServiceContext,
    recordId: RecordId,
    options: WorkflowOptions,
  ): Promise<ServiceResult<WorkflowChange>>;
  /**
   * Publishes a draft, ready or withdrawn record, after core's publish check
   * on it as it is now; needs `mayChangePublicOutput` (D-076).
   */
  publish(
    context: ServiceContext,
    recordId: RecordId,
    options: WorkflowOptions,
  ): Promise<ServiceResult<WorkflowChange>>;
  /** Takes a published record off the public sites ("Unpublish"); needs `mayChangePublicOutput`. */
  withdraw(
    context: ServiceContext,
    recordId: RecordId,
    options: WorkflowOptions,
  ): Promise<ServiceResult<WorkflowChange>>;
  /**
   * A dry run (D-073, D-079): the issues a create (no `recordId`) or an
   * update of `recordId` with `draft` would meet in today's checks, with
   * nothing written. Refused as the save would be when the person may not
   * make or edit the record (a record they can't view as `unknown_record`).
   * A new parent, represented record or site goes through the save's own
   * visibility and permission step first (out of sight = missing). Not
   * checked here: identifier numbers and the publish check of a published
   * record; the save checks those.
   */
  checkRecord(
    context: ServiceContext,
    draft: unknown,
    options?: unknown,
  ): Promise<ServiceResult<RecordCheck>>;
  /**
   * Staff search (D-066) over the records the person may see on whole
   * sites (D-074, D-079), under `searchTimeoutMs`. `options`: `limit`
   * (1 to 200) and `after` (the previous page's `next`).
   */
  searchRecords(
    context: ServiceContext,
    query: unknown,
    options?: unknown,
  ): Promise<ServiceResult<StaffSearchResults>>;
  /**
   * The items list (T-046, D-083) of the working site: with `query`, staff
   * search narrowed by the filters (best match first); without, every
   * record of the site, last changed first or by title. Only records of
   * whole sites the person may see every record of (as `searchRecords`),
   * and of the working site when one is given. `options`: `query`,
   * `state`, `recordType`, `kinds`, `sort` (`updated`, `title`, `kind` or
   * `state`) and `descending`, `limit` (1 to 100), and `after` (the previous
   * page's `next`) or `page` (from 1, S-3500: the reply then says the
   * `total`, and a search may be sorted too).
   */
  listItems(context: ServiceContext, options?: unknown): Promise<ServiceResult<ItemList>>;
  /**
   * Which records a batch upload's files belong to (T-114, D-233), by the ID
   * numbers in their names (`identifierCandidates`), looked up as staff
   * search's identifier lookup on the records of the working site the
   * person may see (as `listItems`). Up to `MAX_FILE_NAMES` names; reads
   * only, never writes. Needs a working site and `records.create` there.
   */
  matchFileNames(
    context: ServiceContext,
    fileNames: unknown,
  ): Promise<ServiceResult<FileNameMatches>>;
  /**
   * A spreadsheet already saved as drafts on the working site, found by its
   * SHA-256 (T-116 part, migration 0626): when, how often and how many
   * drafts; null when never. Needs a working site and `records.create` there.
   */
  spreadsheetFileSaved(
    context: ServiceContext,
    sha256: unknown,
  ): Promise<ServiceResult<SpreadsheetFileSaved | null>>;
  /**
   * Says that a file's rows are about to be saved as drafts on the working
   * site (S-1461), before the first one is: a save the host stops partway,
   * or one asked for twice at once, is never begun again unawares. `started`
   * false: with `saved`, it was saved before (say `again` to mean it); with
   * null, it is being saved now, or was stopped before its first draft within
   * the last ten minutes.
   */
  startSpreadsheetFile(
    context: ServiceContext,
    sha256: unknown,
    again: boolean,
  ): Promise<
    ServiceResult<{ readonly started: boolean; readonly saved: SpreadsheetFileSaved | null }>
  >;
  /**
   * Notes how many drafts a started file has made so far: as it goes and at
   * its end, so the count stands wherever it stops. 0 at the end: nothing was
   * made, and the file may be saved at once.
   */
  noteSpreadsheetFile(
    context: ServiceContext,
    sha256: unknown,
    created: unknown,
  ): Promise<ServiceResult<SpreadsheetFileSaved>>;
  /**
   * A custom report (T-143a, D-296) over the records of one record type on
   * the whole sites the person may see every record of (as `listItems`;
   * the working site only, when one is given): each record's own stored
   * values, staff-only fields included as the record screen shows them,
   * filtered, sorted and grouped by `runReport`. Reads at most
   * `MAX_REPORT_SCAN` records under `REPORT_TIME_LIMIT_MS`; `truncated`
   * says it stopped short. Columns come from the templates those records
   * use.
   */
  runReport(context: ServiceContext, definition: unknown): Promise<ServiceResult<ReportRun>>;
  /** The organization's record types (T-046), for anyone who may read templates. */
  listRecordTypes(context: ServiceContext): Promise<ServiceResult<readonly RecordTypeSummary[]>>;
  /** What the person may do in the working site (T-046): see `SiteAbilities`. */
  siteAbilities(context: ServiceContext): Promise<ServiceResult<SiteAbilities>>;
  /**
   * What is wrong with the connection's database role for writing (empty
   * when fit). `allowHostCreate`: a shared host's own CREATE grants are
   * allowed (D-226), as at startup.
   */
  checkConnection(options?: {
    readonly allowHostCreate?: boolean;
  }): Promise<readonly WriterRoleProblem[]>;
}

// ---------------------------------------------------------------------------

function refusal(
  path: readonly (string | number)[],
  code: string,
  message: string,
): ServiceRefusal {
  return { ok: false, issues: [issue(path, code, message)] };
}

/** A version number (`min` and up, below 2^31 - 1). */
function isWholeNumber(value: unknown, min: number): value is number {
  return (
    typeof value === "number" && Number.isInteger(value) && value >= min && value < 2 ** 31 - 1
  );
}

/** A version the record doesn't have (asked only once the person may read its history). */
function noSuchVersion(path: readonly (string | number)[]): ServiceRefusal {
  return refusal(path, "unknown_version", "The record has no such version.");
}

/** A stored version that no longer reads as valid: a repair job, never the person's text. */
function unreadableHistory(): ServiceRefusal {
  return refusal(
    ["recordId"],
    "unreadable_record",
    "A stored version no longer reads as a valid record; it needs repair.",
  );
}

/**
 * The units a person's scoped grants of `permission` cover, with each
 * grant's site (`null`: every site), for lists filtered in SQL (T-063).
 * None for a system manager, whose lists are the whole organization's.
 */
function scopedGrants(
  access: Access,
  permission: Permission,
): readonly { readonly siteId: SiteId | null; readonly unit: RecordId }[] {
  if (access.systemManager) return [];
  return access.grants.flatMap((g) =>
    g.scope !== null && grantPermissions(g).includes(permission)
      ? [{ siteId: g.siteId, unit: g.scope }]
      : [],
  );
}

/** Thrown inside a transaction to roll it back and return the refusal. */
class Refused extends Error {
  constructor(readonly result: ServiceRefusal) {
    super("refused");
  }
}

/** The draft keys a person edits. */
const CONTENT_KEYS: ReadonlySet<string> = new Set([
  "kind",
  "siteId",
  "title",
  "templateKey",
  "recordTypeKey",
  "fields",
  "level",
  "parentId",
  "mediaType",
  "represents",
  "agentType",
  "coordinates",
]);

/** The keys the service owns; an update's draft may carry them (as read), a new one may not. */
const SERVICE_KEYS: ReadonlySet<string> = new Set([
  "id",
  "organizationId",
  "createdAt",
  "updatedAt",
]);

const DRAFT_LIMITS = {
  maxDepth: MAX_FIELD_DEPTH + 1,
  maxValues: MAX_FIELD_ENTRIES,
  maxStringLength: MAX_STRING_LENGTH,
  maxKeyLength: MAX_KEY_LENGTH,
  maxTotalChars: MAX_RECORD_CHARS,
} as const;

const IDENTIFIER_LIMITS = {
  maxDepth: 4,
  maxValues: 100_000,
  maxStringLength: 10_000,
  maxKeyLength: 64,
  maxTotalChars: 2_000_000,
} as const;

type Plain = Readonly<Record<string, JsonValue>>;

/** A frozen plain copy of an untrusted object, or the issues. */
function plainCopy(
  input: unknown,
  limits: typeof DRAFT_LIMITS | typeof IDENTIFIER_LIMITS,
  what: string,
): ServiceResult<Plain> {
  const issues = new IssueList();
  let copy: JsonValue | undefined;
  try {
    copy = readPlainData(input, [], limits, issues);
  } catch {
    return refusal([], "unreadable", `The ${what} could not be read as plain data.`);
  }
  if (copy === undefined || !isPlainObject(copy)) {
    return issues.items.length > 0
      ? { ok: false, issues: issues.items }
      : refusal([], "not_an_object", `The ${what} must be a plain object.`);
  }
  return { ok: true, value: copy };
}

/** What restoring a deleted record needs on its home site (S-556a, D-586). */
const RESTORE_PERMISSIONS = ["records.view", "records.edit", "records.delete"] as const;

/**
 * Whether `access` may restore a deleted record whose home site is `siteId`
 * (D-586): a system manager, or someone holding view, edit and delete for
 * the whole catalog of that site. A record on no site: system managers only.
 */
function mayRestoreOn(access: Access, siteId: SiteId | null): boolean {
  if (access.systemManager) return true;
  if (siteId === null) return false;
  return RESTORE_PERMISSIONS.every((p) => holdsForWholeCatalog(access, p, siteId));
}

/** The home sites whose deleted records `access` may restore, or `"all"` for a system manager. */
async function restoreSites(
  tx: Queryable,
  organizationId: OrganizationId,
  access: Access,
): Promise<readonly SiteId[] | "all"> {
  if (access.systemManager) return "all";
  if (!access.grants.some((g) => g.scope === null)) return [];
  const rows = await tx.rows<{ id: SiteId }>(sql`
    SELECT id::text AS id FROM public.sites WHERE organization_id = ${organizationId}::uuid
    ORDER BY id`);
  return rows.map((r) => r.id).filter((id) => mayRestoreOn(access, id));
}

function own(copy: Plain, key: string): JsonValue | undefined {
  return Object.hasOwn(copy, key) ? copy[key] : undefined;
}

/** An own data property of an untrusted object, never through a getter or a proxy's trap. */
function ownValue(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  try {
    const slot = Object.getOwnPropertyDescriptor(value, key);
    return slot !== undefined && "value" in slot ? (slot.value as unknown) : undefined;
  } catch {
    return undefined;
  }
}

/** The first own key not in `allowed` (or one that can't be read), if any. */
function keyBeyond(value: unknown, allowed: ReadonlySet<string>): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null) return "(not an object)";
  try {
    const key = Reflect.ownKeys(value).find((k) => typeof k !== "string" || !allowed.has(k));
    return key === undefined ? undefined : String(key);
  } catch {
    return "(unreadable)";
  }
}

const WRONG_ORGANIZATION = "This names another organization than the one you are working in.";

/** The context, read safely: the organization, actor and working site, or a refusal. */
function readContext(context: unknown): ServiceResult<Who> {
  const extra = keyBeyond(
    context,
    new Set(["organizationId", "actor", "siteId", "sessionId", "assistant", "assistantVia"]),
  );
  if (extra !== undefined) {
    return refusal(
      ["context", extra],
      "unknown_property",
      "The context is organizationId, actor, siteId, sessionId, assistant and assistantVia.",
    );
  }
  const organizationId = ownValue(context, "organizationId");
  const actor = ownValue(context, "actor");
  const siteId = ownValue(context, "siteId") ?? null;
  if (!isOrganizationId(organizationId)) {
    return refusal(
      ["context", "organizationId"],
      "invalid_organization",
      "The session's organization must be a lowercase version 4 UUID.",
    );
  }
  if (!isActorId(actor)) {
    return refusal(
      ["context", "actor"],
      "invalid_actor",
      "The actor is user:<uuid v4> or system:<name>.",
    );
  }
  if (siteId !== null && !isSiteId(siteId)) {
    return refusal(
      ["context", "siteId"],
      "invalid_site",
      "The working site must be a lowercase version 4 UUID, or null.",
    );
  }
  const sessionId = ownValue(context, "sessionId") ?? null;
  if (sessionId !== null && !isSessionId(sessionId)) {
    return refusal(
      ["context", "sessionId"],
      "invalid_session",
      "The session must be a lowercase version 4 UUID, or null.",
    );
  }
  const assistant = ownValue(context, "assistant");
  if (assistant !== undefined && (assistant !== true || !actor.startsWith("user:"))) {
    return refusal(
      ["context", "assistant"],
      "invalid_assistant",
      "assistant is true, for a person's request only, or left out.",
    );
  }
  const assistantVia = ownValue(context, "assistantVia");
  if (assistantVia !== undefined && (assistantVia !== "connector" || assistant !== true)) {
    return refusal(
      ["context", "assistantVia"],
      "invalid_assistant",
      'assistantVia is "connector", with assistant, or left out.',
    );
  }
  return {
    ok: true,
    value: {
      organizationId,
      actor,
      siteId,
      sessionId,
      ...(assistant ? { assistant } : {}),
      ...(assistantVia === "connector" ? { assistantVia } : {}),
    },
  };
}

/** Options read safely: only `allowed` keys, own data properties. */
function readOptions(options: unknown, allowed: readonly string[]): ServiceResult<Plain> {
  if (options === undefined) return { ok: true, value: Object.freeze({}) };
  const extra = keyBeyond(options, new Set(allowed));
  if (extra !== undefined) {
    return refusal(
      ["options", extra],
      "unknown_property",
      `The options are only ${allowed.join(", ")}.`,
    );
  }
  return plainCopy(options, IDENTIFIER_LIMITS, "options");
}

/** Added to the publish's reason when it confirms an imported staff-only unit (S-096a). */
const STAFF_ONLY_CONFIRMED_NOTE =
  "Confirmed: read this unit, which the file it was imported from marked staff-only.";

/** At most this many confirmed field keys (no template has more fields). */
const MAX_CONFIRMED_KEYS = 1_000;

function readConfirmTemplateMove(options: Plain): ServiceResult<ReadonlySet<string> | undefined> {
  const confirm = own(options, "confirmTemplateMove");
  if (confirm === undefined) return { ok: true, value: undefined };
  if (
    !Array.isArray(confirm) ||
    confirm.length > MAX_CONFIRMED_KEYS ||
    !confirm.every((key) => isFieldKey(key))
  ) {
    return refusal(
      ["options", "confirmTemplateMove"],
      "invalid_option",
      "This is the list of field keys the person confirmed.",
    );
  }
  return { ok: true, value: new Set(confirm) };
}

/**
 * A record moving to another template (T-012a, D-029): what its stored
 * values become under the new one (`templateMoveChanges`). Values stored as
 * staff that the new template publishes, or makes inherited, are refused
 * until `confirmTemplateMove` lists exactly those field keys. The new
 * template is locked and read by `recordCheckIssues` already; the old one
 * is locked here too, so neither changes before COMMIT.
 */
async function templateMoveIssues(
  tx: Queryable,
  before: CatalogRecord,
  after: CatalogRecord,
  confirmed: ReadonlySet<string> | undefined,
): Promise<Issue[]> {
  const org = after.organizationId;
  const unreadable = [
    issue(["templateKey"], "unknown_template", "The record's templates can't be read."),
  ];
  const toKey = after.templateKey;
  const fromKey = before.templateKey;
  await lockDefinition(tx, org, "template", fromKey);
  const [from, to] = [await readTemplate(tx, org, fromKey), await readTemplate(tx, org, toKey)];
  if (!from?.ok || !to?.ok) return unreadable;
  const changes = templateMoveChanges(before, after, from.value.template, to.value.template);
  if (!changes.ok) return unreadable;
  const needed = changes.value.changes.filter((c) => c.needsConfirmation);
  if (needed.length === 0) return [];
  const keys = new Set(needed.map((c) => c.key));
  if (confirmed?.size === keys.size && [...keys].every((k) => confirmed.has(k))) {
    return [];
  }
  return needed.map((c) => issue(["fields", c.key], c.code, c.message));
}

function readExpectedVersion(options: Plain): ServiceResult<number> {
  const expected = own(options, "expectedVersion");
  if (
    typeof expected !== "number" ||
    !Number.isInteger(expected) ||
    expected < 1 ||
    expected >= 2 ** 31 - 1
  ) {
    return refusal(
      ["options", "expectedVersion"],
      "invalid_version",
      "Name the version the edit started from: a whole number from 1.",
    );
  }
  return { ok: true, value: expected };
}

/** The reason, if given (checked again by the change log's own rules). */
function readReason(options: Plain): ServiceResult<string | undefined> {
  const reason = own(options, "reason");
  if (reason === undefined) return { ok: true, value: undefined };
  if (typeof reason !== "string") {
    return refusal(["options", "reason"], "invalid_reason", "The reason is text.");
  }
  return { ok: true, value: reason };
}

/** `confirmDropped`, as a set of `type\0value`. */
function readConfirmDropped(options: Plain): ServiceResult<ReadonlySet<string>> {
  const list = own(options, "confirmDropped");
  if (list === undefined) return { ok: true, value: new Set() };
  const bad = refusal(
    ["options", "confirmDropped"],
    "invalid_option",
    "confirmDropped lists the dropped numbers as { type, value }.",
  );
  if (!Array.isArray(list) || list.length > 10_000) return bad;
  const keys = new Set<string>();
  for (const item of list as readonly JsonValue[]) {
    if (!isPlainObject(item)) return bad;
    const entry = item as Plain;
    const type = own(entry, "type");
    const value = own(entry, "value");
    if (typeof type !== "string" || typeof value !== "string") return bad;
    keys.add(`${type}\u0000${value}`);
  }
  return { ok: true, value: keys };
}

/**
 * A record's fields with every link to `from` (a `record_link` value's or a
 * place's `recordId`, anywhere in a value) pointing at `to` instead; labels
 * are kept (T-138d1). A moved entry of a list that now says exactly what
 * another one does is left out: a list may not hold a value twice, so a
 * record naming both with one label couldn't be saved (S-1670).
 */
function replaceLinks(
  fields: Readonly<Record<string, JsonValue>>,
  from: RecordId,
  to: RecordId,
): Record<string, JsonValue> {
  const walk = (v: JsonValue): JsonValue => {
    if (Array.isArray(v)) {
      const list = (v as readonly JsonValue[]).map((item) => {
        const moved = walk(item);
        const said = JSON.stringify(moved);
        return { moved, said, changed: said !== JSON.stringify(item) };
      });
      const held = new Set(list.filter((x) => !x.changed).map((x) => x.said));
      return list
        .filter((x) => {
          if (!x.changed) return true;
          if (held.has(x.said)) return false;
          held.add(x.said);
          return true;
        })
        .map((x) => x.moved);
    }
    if (typeof v === "object" && v !== null) {
      const out: Record<string, JsonValue> = {};
      for (const [k, x] of Object.entries(v))
        out[k] = k === "recordId" && x === from ? to : walk(x);
      return out;
    }
    return v;
  };
  const out: Record<string, JsonValue> = {};
  for (const [k, v] of Object.entries(fields)) out[k] = walk(v);
  return out;
}

/**
 * A record's fields without any link to `to`: list entries dropped, and a
 * lone value or a list left empty removed (an empty list isn't a value, S-1670).
 */
function withoutLinks(
  fields: Readonly<Record<string, JsonValue>>,
  to: RecordId,
): Record<string, JsonValue> {
  const links = (v: JsonValue): boolean =>
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    (v as Readonly<Record<string, JsonValue>>).recordId === to;
  const out: Record<string, JsonValue> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (Array.isArray(v)) {
      const left = (v as readonly JsonValue[]).filter((x) => !links(x));
      if (left.length > 0 || v.length === 0) out[k] = left;
    } else if (!links(v)) out[k] = v;
  }
  return out;
}

/** A draft's content, with the organization it names (if any) checked against the session's. */
function readDraft(
  draft: unknown,
  organizationId: OrganizationId,
  mode: "create" | "update",
): ServiceResult<Plain> {
  const copied = plainCopy(draft, DRAFT_LIMITS, "record");
  if (!copied.ok) return copied;
  const copy = copied.value;
  const named = own(copy, "organizationId");
  if (named !== undefined && named !== organizationId) {
    return refusal(["organizationId"], "wrong_organization", WRONG_ORGANIZATION);
  }
  for (const key of Object.keys(copy)) {
    if (CONTENT_KEYS.has(key)) continue;
    if (SERVICE_KEYS.has(key)) {
      if (mode === "create" && key !== "organizationId") {
        return refusal(
          [key],
          "not_allowed",
          key === "id"
            ? "The service makes every record ID; a new record names none."
            : "The service sets a record's timestamps.",
        );
      }
      continue;
    }
    if (key === "version") continue;
    return refusal([key], "unknown_property", "A record has no such property.");
  }
  return { ok: true, value: copy };
}

/** The content keys of a draft, copied. */
function contentOf(draft: Plain): Record<string, JsonValue> {
  const content: Record<string, JsonValue> = {};
  for (const key of CONTENT_KEYS) {
    const value = own(draft, key);
    if (value !== undefined) content[key] = value;
  }
  return content;
}

/** An identifier set's draft, with the organization and record filled in by the service. */
function readIdentifierDraft(
  input: unknown,
  organizationId: OrganizationId,
  recordId: RecordId,
): ServiceResult<Record<string, unknown>> {
  const copied = plainCopy(input, IDENTIFIER_LIMITS, "identifier set");
  if (!copied.ok) return { ok: false, issues: copied.issues.map(underIdentifiers) };
  const copy = copied.value;
  const named = own(copy, "organizationId");
  if (named !== undefined && named !== organizationId) {
    return refusal(["identifiers", "organizationId"], "wrong_organization", WRONG_ORGANIZATION);
  }
  const record = own(copy, "recordId");
  if (record !== undefined && record !== recordId) {
    return refusal(
      ["identifiers", "recordId"],
      "wrong_record",
      "These identifiers name another record.",
    );
  }
  return { ok: true, value: { ...copy, organizationId, recordId } };
}

/** A saved identifier set, and whether it differs from the one before. */
interface IdentifierSave {
  readonly set: RecordIdentifiers;
  readonly changed: boolean;
}

/** The same numbers, in the same order, with the same flags, dates and notes. */
/**
 * Whether two sets of identifiers are the same as a version records them:
 * type by type, in their order within the type (S-061 review: the order
 * across types isn't part of a version, so reordering only that is no
 * change). `sort` is stable, so each type's own order is kept.
 */
function sameIdentifiers(first: RecordIdentifiers, second: RecordIdentifiers): boolean {
  const byType = <T extends { readonly type: string }>(list: readonly T[]): T[] =>
    [...list].sort((p, q) => (p.type < q.type ? -1 : p.type > q.type ? 1 : 0));
  const a = { current: byType(first.current), former: byType(first.former) };
  const b = { current: byType(second.current), former: byType(second.former) };
  return (
    a.current.length === b.current.length &&
    a.former.length === b.former.length &&
    a.current.every((x, i) => {
      const y = b.current[i];
      return x.type === y?.type && x.value === y.value && x.primary === y.primary;
    }) &&
    a.former.every((x, i) => {
      const y = b.former[i];
      return (
        x.type === y?.type &&
        x.value === y.value &&
        x.retiredAt === y.retiredAt &&
        x.note === y.note
      );
    })
  );
}

function underIdentifiers(i: Issue): Issue {
  return issue(["identifiers", ...i.path], i.code, i.message);
}

/** The later of two times in core's form. */
function later(a: string, b: string): string {
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

const RETRY = "40P01";
const SERIALIZATION = "40001";
const OUT_OF_LOCKS = "53200";

function sqlState(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  try {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : undefined;
  } catch {
    return undefined;
  }
}

/** `isDatabaseTimeout`, never throwing (a hostile getter), so `cleanError` never throws. */
function poolWaitRanOut(error: unknown): boolean {
  try {
    return isDatabaseTimeout(error);
  } catch {
    return false;
  }
}

/** The database was busy (S-063): a lock or a connection wasn't free in time. */
function busyRefusal(): ServiceRefusal {
  return refusal([], "timeout", "The database was busy and nothing was done. Try again.");
}

/**
 * A thrown error as a clean refusal: fixed text by SQLSTATE class, never the
 * error's own message (which names tables, constraints and values).
 */
function cleanError(error: unknown): ServiceRefusal {
  // No free pooled connection within the staff pool's wait (S-063): busy,
  // nothing was saved, try again.
  if (sqlState(error) === undefined && poolWaitRanOut(error)) return busyRefusal();
  const state = sqlState(error);
  switch (state) {
    case RETRY:
    case SERIALIZATION:
    case OUT_OF_LOCKS:
      return refusal([], "retry", "Other changes were being saved at the same moment. Try again.");
    case "23503":
      return refusal(
        [],
        "missing_reference",
        "Something this points at was removed while it was being saved. Read it again.",
      );
    case "23505":
    case "23000":
    case "23514":
    case "23502":
    case "23P01":
      return refusal(
        [],
        "refused_by_database",
        "The database refused this change as it doesn't fit the stored data. Read it again.",
      );
    case "OC061":
      return refusal(
        [],
        "read_committed_required",
        "This change must run in a Read Committed transaction.",
      );
    case "42501":
      return refusal(
        [],
        "writer_role_refused",
        "The service's database role may not make this change. Check its grants.",
      );
    case "57014":
      return refusal([], "timeout", "The change took too long and was stopped. Nothing was saved.");
    // A lock wait past the staff pool's `lock_timeout` (S-063).
    case "55P03":
      return busyRefusal();
    default:
      return refusal([], "internal_error", "Something went wrong; nothing was saved.");
  }
}

/** Where a record sits, for permissions: its home site, and its parent (a unit) or what it represents (an asset). */
interface Placed {
  readonly kind: string;
  readonly parentId?: RecordId | null;
  readonly represents?: RecordId | null;
  readonly siteId?: SiteId | null;
}

function positionOf(record: Placed): RecordPosition {
  return {
    kind: record.kind,
    // A unit's parent or the collection an item is filed in (D-373).
    parentId:
      record.kind === "archival_unit" || record.kind === "object"
        ? (record.parentId ?? null)
        : null,
    represents: record.kind === "digital_asset" ? (record.represents ?? null) : null,
    siteId: record.siteId ?? null,
  };
}

/**
 * A record moving from `before`'s place to `after`'s (a unit's parent, an
 * asset's represented record, its home site): the person needs the edit
 * permission at the place it leaves and at the place it goes (T-041,
 * D-074). Leaving a place they can't change is `not_permitted` (they can
 * see the record, and so its parent); going to a place they can't see is
 * refused as a missing parent or represented record would be, and to a
 * site they have no role on as a site that doesn't exist.
 *
 * S-380 (D-535): `leavingHold`, asked when a unit or item changes parent
 * after the permission checks above pass, refuses taking a published one
 * out of a unit an accession holds back without `records.publish`.
 */
async function moveIssues(
  tx: Queryable,
  checker: RecordAccess,
  recordId: RecordId,
  before: Placed,
  after: CatalogRecord,
  leavingHold?: (from: RecordId, to: RecordId | null) => Promise<Refusal | undefined>,
): Promise<Refusal | undefined> {
  const from = positionOf(before);
  const to = positionOf(after);
  const siteChange = from.siteId !== to.siteId;
  if (from.parentId === to.parentId && from.represents === to.represents && !siteChange) {
    return undefined;
  }
  const permissions = editPermissions(after.kind);
  if (siteChange && to.siteId != null && !(await checker.worksOn(to.siteId))) {
    return unknownSite(["siteId"]);
  }
  if (await checker.intoPlace(from, permissions, true)) return notPermitted();
  const into = await checker.intoPlace(to, permissions, true);
  if (into) return into;
  // Out from under a cultural protocol (T-172b, D-506): a record filed below
  // a record under a protocol that can hide, or a scan of one, is hidden by
  // it; taking it out could show it and what is below it again, so it takes
  // permission to publish where it leaves, as taking a protocol off does.
  if (from.parentId !== to.parentId || from.represents !== to.represents) {
    const org = after.organizationId;
    // Loaded only for a move, never at one-request start-up (D-273).
    const { hidingProtocolsAbove, readRecordProtocol } = await import("@oculus/db/on-demand");
    const before = await hidingProtocolsAbove(
      tx,
      org,
      from.parentId ?? null,
      from.represents ?? null,
    );
    if (before.length > 0) {
      // Still covered where it goes, or by the same protocol on itself.
      const kept = new Set(
        await hidingProtocolsAbove(tx, org, to.parentId ?? null, to.represents ?? null),
      );
      const own = await readRecordProtocol(tx, org, recordId);
      if (own !== undefined) kept.add(own.protocolId);
      if (
        before.some((id) => !kept.has(id)) &&
        (await checker.intoPlace(from, ["records.publish"], true))
      ) {
        return refusal(
          [from.represents !== to.represents ? "represents" : "parentId"],
          "not_permitted",
          "A cultural protocol keeps this record from the public where it is. Moving it out takes permission to publish there.",
        );
      }
    }
  }
  if (leavingHold !== undefined && from.parentId != null && from.parentId !== to.parentId) {
    const held = await leavingHold(from.parentId, to.parentId ?? null);
    if (held) return held;
  }
  if (siteChange) {
    const org = after.organizationId;
    // Grants scoped to a unit on the site it leaves would follow it nowhere
    // (D-074 review): refused, for everyone, until they are changed. Grants
    // on every site still hold after the move.
    if (
      after.kind === "archival_unit" &&
      from.siteId != null &&
      (await grantsScopedTo(tx, org, recordId, { onSite: from.siteId })) > 0
    ) {
      return refusal(
        ["siteId"],
        "has_role_grants",
        "Roles on its site are granted for this unit. Change those grants first.",
      );
    }
    // A record an agreed loan names keeps its site, for everyone (Stage 2
    // review of T-018b): a loan shows only to people who may view every
    // record it names, so moving its lender or an item to another site took
    // an overdue loan off its own site's lists with nothing in its history.
    if (await onAgreedLoan(tx, org, recordId)) {
      return refusal(
        ["siteId"],
        "on_agreed_loan",
        "An agreed loan names this record, so it stays on its site until the loan is closed.",
      );
    }
    // A record a planned or installed exhibition names keeps its site too
    // (D-316): an exhibition shows only to people who may view every record
    // it names, so moving one would take it off its own site's lists.
    if (await onOpenExhibition(tx, org, recordId)) {
      return refusal(
        ["siteId"],
        "in_open_exhibition",
        "A planned or installed exhibition names this record, so it stays on its site until the exhibition closes.",
      );
    }
    // A record an accession names (as produced, or as its source) or an
    // agent with contact details carries that accession or contact into the
    // other site's donor register (S-059a, D-148): moving it takes
    // `donors.edit` on the site it leaves and on the one it goes to.
    if (!checker.access.systemManager) {
      const uses = await accessionUses(tx, org, recordId);
      const holds = (site: SiteId | null | undefined) =>
        site != null && holdsForWholeCatalog(checker.access, "donors.edit", site);
      if ((uses.produced || uses.source) && !(holds(from.siteId) && holds(to.siteId))) {
        return refusal(
          ["siteId"],
          "in_donor_register",
          "An accession or a donor's contact details name it. Someone who works with donors on both sites can move it.",
        );
      }
    }
    // Units filed under it and scans of it stay on its site: only a system
    // manager leaves them behind (items belong to one site).
    if (!checker.access.systemManager && (await hasRecordsBelow(tx, org, recordId))) {
      return refusal(
        ["siteId"],
        "in_use_below",
        "Units or scans below it stay on its site. A system manager can move them.",
      );
    }
  }
  return undefined;
}

/**
 * The refusals of a deletion that count what still needs the record (units
 * filed under it, scans of it, links to it, role grants on it), for anyone
 * but a system manager: those may be on sites the person can't see, so they
 * become one fixed `in_use`, with no count and no kind (D-074).
 */
const HIDDEN_USES: ReadonlySet<string> = new Set([
  "has_children",
  "represented",
  "linked_from",
  "has_role_grants",
]);

function withoutHiddenUses<T extends { readonly ok: false; readonly issues: readonly Issue[] }>(
  refused: T,
): T {
  if (!refused.issues.some((i) => HIDDEN_USES.has(i.code))) return refused;
  return {
    ...refused,
    issues: [
      issue(
        ["recordId"],
        "in_use",
        "Other records or role grants still need this record. Remove those first.",
      ),
      ...refused.issues.filter((i) => !HIDDEN_USES.has(i.code)),
    ],
  };
}

/**
 * Operations only some staff screens use, loaded with `import()` on their
 * first call, never at one-request start-up (S-188's budget, D-273): each
 * named method loads the module once and calls through. `names` must list
 * every method of `T` (the service's own tests call each one). A load that
 * failed (too many files open for a moment, a module replaced by an update)
 * is tried again by the next call, never remembered (S-1673).
 */
export function onDemand<T extends object>(
  load: () => Promise<T>,
  names: readonly (keyof T & string)[],
): T {
  let loaded: Promise<T> | undefined;
  const out: Record<string, unknown> = {};
  for (const name of names) {
    out[name] = async (...args: unknown[]): Promise<unknown> => {
      const loading = (loaded ??= load());
      let operations: T;
      try {
        operations = await loading;
      } catch (error) {
        if (loaded === loading) loaded = undefined;
        throw error;
      }
      const method = operations[name] as (...a: unknown[]) => Promise<unknown>;
      return method.apply(operations, args);
    };
  }
  return out as T;
}

/** A site the person has no role on, answered as one that doesn't exist. */
function unknownSite(path: readonly (string | number)[]): ServiceRefusal {
  return refusal(path, "unknown_site", "There is no such site.");
}

/**
 * Whether writing `after` over a record now at `place` moves it in the
 * arrangement: a unit's parent or level, or what a digital asset
 * represents. Such a write takes the organization's arrangement lock
 * (exclusive) before the record's row lock (D-065), so nobody whose
 * permissions depend on where records sit (scoped grants, which hold the
 * same lock while they check and write) sees it half done.
 */
function movesInArrangement(
  place: RecordPlace,
  draft: CatalogRecord | Readonly<Record<string, unknown>>,
): boolean {
  const after = draft as {
    readonly parentId?: unknown;
    readonly level?: unknown;
    readonly represents?: unknown;
    readonly siteId?: unknown;
  };
  // A draft or version without a home site keeps the record's (D-074); a
  // change of home site is a move too (D-074 review: links checked by
  // `hiddenAmong` must not see it half done).
  const siteAfter = (after.siteId as SiteId | undefined) ?? place.siteId;
  if (siteAfter !== place.siteId) return true;
  if (place.kind === "archival_unit") {
    return (after.parentId ?? null) !== place.parentId || (after.level ?? null) !== place.level;
  }
  // Filing an item in a collection or taking it out (D-373).
  if (place.kind === "object") return (after.parentId ?? null) !== place.parentId;
  if (place.kind === "digital_asset") return (after.represents ?? null) !== place.represents;
  return false;
}

/** The refusal that runs the operation again from the start (`run`). */
function retryRefusal(): ServiceRefusal {
  return refusal([], "retry", "Other changes were being saved at the same moment. Try again.");
}

/**
 * Whether a unit's parent is one the actor may not view (a system manager
 * filed it across sites): its checks then answer as for a missing parent.
 */
async function parentHidden(checker: RecordAccess, record: CatalogRecord): Promise<boolean> {
  const parentId = filedUnder(record);
  if (parentId === undefined) return false;
  return (await checker.hiddenAmong([parentId])).size > 0;
}

/**
 * A unit whose level or parent changes while units filed under it are ones
 * the actor may not view (a system manager filed them on another site):
 * the arrangement checks would read their levels and depth and name them
 * ("This unit holds a file now…"), so for anyone but a system manager the
 * change is refused with one fixed `in_use_below`, no level, count or kind
 * (third T-042 review; one of D-074's accepted one-bit signals, like
 * `in_use_below` for a change of site).
 */
async function hiddenChildrenIssue(
  tx: Queryable,
  checker: RecordAccess,
  before: { readonly kind: string; readonly level?: unknown; readonly parentId?: unknown },
  after: CatalogRecord,
  siteId: SiteId | null,
): Promise<ServiceRefusal | undefined> {
  if (after.kind !== "archival_unit" || checker.access.systemManager) return undefined;
  if (
    before.kind === "archival_unit" &&
    (before.level ?? null) === after.level &&
    (before.parentId ?? null) === (after.parentId ?? null)
  ) {
    return undefined;
  }
  const off = await childrenOffSite(tx, after.organizationId, after.id, siteId);
  if (off.length === 0) return undefined;
  if ((await checker.hiddenAmong(off)).size === 0) return undefined;
  return refusal(
    ["level"],
    "in_use_below",
    "Units below it are on sites you can't see, so only a system manager can change its level or move it.",
  );
}

/** The links `after` adds that `before` (if any) doesn't hold. */
function addedLinks(after: CatalogRecord, before?: CatalogRecord): RecordId[] {
  const kept = new Set(before === undefined ? [] : linkedIds(before));
  return linkedIds(after).filter((id) => !kept.has(id));
}

const RETRYABLE_STATES: ReadonlySet<string> = new Set([RETRY, SERIALIZATION]);

/**
 * A write of a published record that would leave it failing the publish
 * check: refused, with the check's issues after an explanation.
 */
function stillPublishable(found: readonly Issue[]): ServiceRefusal | undefined {
  if (found.length === 0) return undefined;
  return {
    ok: false,
    issues: [
      issue(
        ["workflowState"],
        "published_record_check",
        "This record is published, and after this change it could no longer be published. Fix what is listed, or unpublish it first.",
      ),
      ...found,
    ],
  };
}

/** The records `record` is filed under or represents (S-020). */
function placeIds(record: CatalogRecord): RecordId[] {
  const parentId = filedUnder(record);
  if (parentId !== undefined) return [parentId];
  if (record.kind === "digital_asset" && record.represents !== undefined) {
    return [record.represents];
  }
  return [];
}

/**
 * The most published records below an edited record whose public output an
 * edit by anyone but a system manager compares before and after (S-020).
 * Only edits that can change what they inherit are compared, so only those
 * meet the cap (S-028).
 */
const MAX_WATCHED_DEPENDENTS = 500;

/** `watchDependents`'s answer when nothing below needs comparing (S-028). */
const NOTHING_WATCHED = { ok: true, watched: undefined } as const;

/** A (field, source) pair as one comparable string (S-020). */
function pairKey(pair: PublicValueSource): string {
  return `${pair.field}\u0000${pair.source}`;
}

/** The refusal for a write that would put out values from records the actor can't see (S-020). */
function inheritsFromHidden(): ServiceRefusal {
  return refusal(
    ["workflowState"],
    "inherits_from_hidden",
    "Some values a published record would show come from records you can't see, so this change can't be made here. Ask someone who can see the records it is filed under.",
  );
}

/** Makes the service over `db`, a pool connected as the writer role. */

/** How long a staff EAD export may take, each statement and in all (T-059b's review). */
export const EAD_EXPORT_TIME_LIMIT_MS = 60_000;

function exportTimeout(): ServiceResult<never> {
  return refusal([], "timeout", "The finding aid took too long to read; export a unit lower down.");
}

/** The working site where the person may make records, for the same-file guard (T-116 part). */
async function sheetSite(
  tx: Queryable,
  who: { organizationId: OrganizationId; actor: string; siteId: SiteId | null },
  sha256: unknown,
): Promise<{ ok: true; siteId: SiteId; userId: UserId } | ServiceRefusal> {
  if (typeof sha256 !== "string" || !/^[0-9a-f]{64}$/u.test(sha256)) {
    return refusal(["sha256"], "invalid_hash", "A file's SHA-256, as 64 lowercase hex digits.");
  }
  const access = await readAccess(tx, who.organizationId, who.actor);
  if (!access.ok) return access;
  if (who.siteId === null) {
    return refusal(["context", "siteId"], "site_required", "Choose a site to work in first.");
  }
  const checker = new RecordAccess(tx, who.organizationId, access.value, "read");
  if (!(await checker.worksOn(who.siteId))) return unknownSite(["context", "siteId"]);
  if (!permits(access.value, "records.create", { on: "catalog", site: who.siteId })) {
    return notPermitted();
  }
  return { ok: true, siteId: who.siteId, userId: access.userId };
}

async function readSheetFile(
  tx: Queryable,
  organizationId: OrganizationId,
  siteId: SiteId,
  sha256: string,
): Promise<SpreadsheetFileSaved | null> {
  const [row] = await tx.rows<{
    first_saved_at: string;
    last_saved_at: string;
    times: number;
    created: number;
  }>(sql`
    SELECT to_char(first_saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS first_saved_at,
           to_char(last_saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS last_saved_at,
           times, created
    FROM public.spreadsheet_import_files
    WHERE organization_id = ${organizationId}::uuid AND site_id = ${siteId}::uuid
      AND sha256 = ${sha256}`);
  return row === undefined
    ? null
    : Object.freeze({
        firstSavedAt: row.first_saved_at,
        lastSavedAt: row.last_saved_at,
        times: row.times,
        created: row.created,
      });
}

export function createService(db: Database, options: ServiceOptions = {}): RecordService {
  const clock = options.now ?? (() => new Date());
  const attempts = options.attempts ?? 3;
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 10) {
    throw new RangeError("attempts is a whole number from 1 to 10.");
  }
  const proposalByteLimit = options.proposalByteLimit ?? MAX_PENDING_REQUEST_BYTES;
  if (
    !Number.isInteger(proposalByteLimit) ||
    proposalByteLimit < 1 ||
    proposalByteLimit > MAX_PENDING_REQUEST_BYTES
  ) {
    throw new RangeError("proposalByteLimit is a whole number up to MAX_PENDING_REQUEST_BYTES.");
  }
  const onError = options.onError;
  if (
    options.maxListedPublished !== undefined &&
    (!Number.isInteger(options.maxListedPublished) ||
      options.maxListedPublished < 1 ||
      options.maxListedPublished > MAX_AFFECTED_PUBLISHED)
  ) {
    throw new RangeError(
      `maxListedPublished is a whole number from 1 to ${String(MAX_AFFECTED_PUBLISHED)}.`,
    );
  }
  const searchTimeoutMs = options.searchTimeoutMs ?? 5_000;
  if (!Number.isInteger(searchTimeoutMs) || searchTimeoutMs < 1 || searchTimeoutMs > 30_000) {
    throw new RangeError("searchTimeoutMs is a whole number from 1 to 30,000.");
  }
  const mayChangePublicOutput = options.mayChangePublicOutput ?? publishPermission;
  /** A deployment's own rule for who publishes (S-086 item 9): it decides approvals too. */
  const publishHookGiven = options.mayChangePublicOutput !== undefined;
  if (typeof mayChangePublicOutput !== "function") {
    throw new TypeError("mayChangePublicOutput is a function.");
  }

  /** The hook's answer for one change; `undefined` allows it. */
  async function publicChangeRefused(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: RecordId,
    change: PublicChange,
  ): Promise<ServiceRefusal | undefined> {
    const answer = await mayChangePublicOutput(tx, {
      organizationId: who.organizationId,
      actor: who.actor,
      recordId,
      change,
    });
    if (answer === undefined) return undefined;
    // Read as untrusted: a hook is the deployment's code.
    const given: unknown = answer;
    const issues = ownValue(given, "issues");
    if (ownValue(given, "ok") === false && Array.isArray(issues) && issues.length > 0) {
      return answer;
    }
    // Anything else from the hook is a refusal too (fail closed).
    return refusal([], "not_permitted", "You don't have permission to do this.");
  }

  /**
   * S-380 (D-535; John, 2026-12-14 03:58 CT): taking a published unit or
   * item out of a unit an accession holds back (to another parent that
   * isn't held, or to none) lifts that hold, so it needs the publish
   * permission where the record is (the hook's "publish" question, asked
   * before the move is written); without it the move is refused. A draft,
   * in review or withdrawn record moves as before: it goes through the
   * publish check when it is published.
   */
  function leavingHoldCheck(
    tx: Queryable,
    who: { organizationId: OrganizationId; actor: string },
    recordId: RecordId,
  ): (from: RecordId, to: RecordId | null) => Promise<ServiceRefusal | undefined> {
    return async (from, to) => {
      const state = await readWorkflowState(tx, who.organizationId, recordId);
      if (state?.state !== "published") return undefined;
      const today = (await organizationDay(tx, who.organizationId)) ?? "";
      const held = await heldAmong(
        tx,
        who.organizationId,
        to === null ? [from] : [from, to],
        today,
      );
      if (!held.has(from) || (to !== null && held.has(to))) return undefined;
      const denied = await publicChangeRefused(tx, who, recordId, "publish");
      if (denied === undefined) return undefined;
      return refusal(
        ["parentId"],
        "leaves_held_unit",
        "This record is published and the collection it is in is held back by an accession. Taking it out lifts that hold, so it needs permission to publish.",
      );
    };
  }

  /**
   * After a write of a record in this transaction: if it is published, it
   * must still pass the publish check (D-076), with the templates and types
   * it read locked until COMMIT.
   */
  async function publishedStillPasses(
    tx: Queryable,
    organizationId: OrganizationId,
    recordId: RecordId,
    messages: "own" | "fixed",
  ): Promise<ServiceRefusal | undefined> {
    const state = await readWorkflowState(tx, organizationId, recordId);
    if (state?.state !== "published") return undefined;
    const found = await publishCheckIssues(tx, organizationId, recordId, { lock: true });
    return stillPublishable(messages === "own" ? found : fixedMessages(found, []));
  }

  /**
   * The values a unit inherits, for its reader (T-046 review), failing
   * closed. Every record above it is locked `FOR SHARE` first (after the
   * record's own row lock and any arrangement lock, as `lockAbove`), and the
   * set read again, so nothing above can move, change or be deleted between
   * reading the values and checking who may see their sources; then nothing
   * is shown when the set changed meanwhile, when the effective record names
   * a record above that isn't among those locked (gone, or moved in), or
   * when any of them is out of the person's sight (a system manager filed it
   * across sites): its values, and even that it lets a value through, are
   * not theirs to see.
   */
  async function visibleInherited(
    tx: Queryable,
    organizationId: OrganizationId,
    recordId: RecordId,
    checker: RecordAccess,
  ): Promise<readonly InheritedValue[]> {
    const above = await recordClosureIds(tx, organizationId, [recordId]);
    if (above === undefined) return [];
    const locked = new Set(await lockRecordsShared(tx, organizationId, above));
    const again = await recordClosureIds(tx, organizationId, [recordId]);
    if (again?.length !== above.length || !again.every((id) => locked.has(id))) return [];
    const found = await inheritedValues(tx, organizationId, recordId);
    if (found === undefined) return [];
    if (!found.chain.every((id) => locked.has(id))) return [];
    if (!found.values.every((v) => locked.has(v.from))) return [];
    if ((await checker.hiddenAmong(found.chain)).size > 0) return [];
    return found.values;
  }

  /**
   * S-020: locks every record above `ids` (their parents, represented
   * records and so on up, `ids` included) `FOR SHARE`, in ID order, and reads
   * the set again: if it changed meanwhile, the operation starts again
   * (`retry`). Afterwards no record whose values can flow into theirs can
   * change, move or be published or withdrawn before COMMIT, and an edit of
   * one of them waits for this transaction (it takes `FOR NO KEY UPDATE`).
   * Always taken upward: after the record's own row lock and the
   * arrangement lock, never before them.
   */
  async function lockAbove(
    tx: Queryable,
    organizationId: OrganizationId,
    ids: readonly RecordId[],
  ): Promise<ServiceRefusal | undefined> {
    const first = await recordClosureIds(tx, organizationId, ids);
    // Too many to read: the publish check refuses such a record anyway.
    if (first === undefined) return undefined;
    await lockRecordsShared(tx, organizationId, first);
    const again = await recordClosureIds(tx, organizationId, ids);
    return again?.join() === first.join() ? undefined : retryRefusal();
  }

  /**
   * S-020: refused unless the actor may view the source of every (field,
   * source) pair the record's public output takes from other records
   * (`publicValueSources`: public values inherited from ancestors and
   * represented records, and the record a digital asset represents), or with
   * `before`, of every pair not already among `before`. Publishing, or a
   * write that changes a published record's output, must not put out what
   * the actor can't see. The record's whole chain is locked first
   * (`lockAbove`), so the pairs read stay true until COMMIT. A system manager
   * sees every record and is never refused.
   */
  async function hiddenSourcesRefusal(
    tx: Queryable,
    checker: RecordAccess,
    organizationId: OrganizationId,
    recordId: RecordId,
    before: readonly PublicValueSource[] = [],
  ): Promise<ServiceRefusal | undefined> {
    if (checker.access.systemManager) return undefined;
    const locked = await lockAbove(tx, organizationId, [recordId]);
    if (locked) return locked;
    const known = new Set(before.map(pairKey));
    const pairs = await publicValueSources(tx, organizationId, recordId, { lock: true });
    // Unreadable: the publish check, run with it, refuses the record anyway.
    if (pairs === undefined) return undefined;
    const sources = [
      ...new Set(pairs.filter((p) => !known.has(pairKey(p))).map((p) => p.source)),
    ].sort();
    if (sources.length === 0) return undefined;
    if ((await checker.hiddenAmong(sources)).size === 0) return undefined;
    return inheritsFromHidden();
  }

  /**
   * S-028: whether an edit or restore of `recordId` must lock the records
   * below it (`lockBelow`) and compare the published ones
   * (`watchDependents`), decided before the record's row lock from a look
   * that locks no row (so it can't take a lock out of the below, record,
   * above order). False for a system manager; false when the look says the
   * write will be refused anyway (no such record, not at the version the
   * person saw, or the actor may not make it there: `all` and `any` as for
   * `onRecord`, `allowsUnlocked`), since then nothing is written; otherwise
   * whether going from the stored record to `after(stored)` changes
   * inheritance (`changesInheritance`), or always with `always` (numbers
   * saved with the edit). What it can't read (the stored record, or one
   * saved since the look) counts as a change, so the locks are taken as
   * before. Every answer holds only at that version: under the row lock the
   * operation refuses another version (or starts again), works out whether
   * it changes inheritance again, and starts again (`retry`) if it needs the
   * locks and didn't take them.
   */
  async function belowAtStake(
    tx: Queryable,
    checker: RecordAccess,
    organizationId: OrganizationId,
    recordId: RecordId,
    expectedVersion: number,
    permissions: { readonly all: readonly Permission[]; readonly any: readonly Permission[] },
    after: ((stored: CatalogRecord) => unknown) | undefined,
    always = false,
  ): Promise<boolean> {
    if (checker.access.systemManager) return false;
    const look = await checker.allowsUnlocked(recordId, permissions.all, permissions.any);
    // Refused below either way: no such record, a version conflict (or a
    // retry), or not permitted.
    if (look?.version !== expectedVersion || !look.allowed) return false;
    // Nothing to write (an unknown or unreadable version to restore).
    if (after === undefined) return false;
    if (always) return true;
    const stored = await readStoredRecord(tx, organizationId, recordId);
    if (stored === undefined || !stored.ok || stored.value.version !== look.version) return true;
    return changesInheritance(stored.value.record, after(stored.value.record));
  }

  /**
   * Before an edit or restore of `recordId` locks the record's row (S-020):
   * locks every record below it and every scan of them `FOR SHARE`, so none
   * can be published, withdrawn or changed until COMMIT (publishing one
   * takes `FOR NO KEY UPDATE` on it, then locks its chain, this record
   * included). Lower records first, then the record, then the records
   * above it (`lockAbove`): the order every edit and publication follows.
   * Not for a system manager, who sees every record, and (S-028) only when
   * `belowAtStake` says the edit can go ahead and change what they inherit.
   * Returns what it locked.
   */
  async function lockBelow(
    tx: Queryable,
    checker: RecordAccess,
    organizationId: OrganizationId,
    recordId: RecordId,
  ): Promise<ReadonlySet<RecordId> | undefined> {
    if (checker.access.systemManager) return undefined;
    const below = await recordDependents(tx, organizationId, recordId);
    return new Set(
      await lockRecordsShared(
        tx,
        organizationId,
        below.map((d) => d.id),
      ),
    );
  }

  /**
   * After the record's row lock, before the write (S-020): the published
   * records below it and scans of them, with their (field, source) pairs
   * now, to compare after the write with `dependentsRefusal`. The set is
   * read again: a record moved below it since `lockBelow` (so not locked)
   * starts the operation again (`retry`). Nothing to compare (`watched`
   * undefined) for a system manager, with no published dependents, or with
   * no record the actor can't see among those any new source could be (the
   * record, every record above it now and after the write, and every record
   * below it). More than `MAX_WATCHED_DEPENDENTS` published ones with a
   * hidden record involved is refused (`too_many_published_below`): a
   * system manager makes that change. `after` is the IDs the record will be
   * filed under or represent.
   */
  async function watchDependents(
    tx: Queryable,
    checker: RecordAccess,
    organizationId: OrganizationId,
    recordId: RecordId,
    after: readonly RecordId[],
    lockedBelow: ReadonlySet<RecordId> | undefined,
  ): Promise<
    | {
        readonly ok: true;
        readonly watched: ReadonlyMap<RecordId, readonly PublicValueSource[]> | undefined;
      }
    | ServiceRefusal
  > {
    const none = { ok: true, watched: undefined } as const;
    if (checker.access.systemManager) return none;
    const dependents = await recordDependents(tx, organizationId, recordId);
    if (dependents.some((d) => !(lockedBelow?.has(d.id) ?? false))) return retryRefusal();
    const published = dependents.filter((d) => d.published).map((d) => d.id);
    if (published.length === 0) return none;
    const above = await recordClosureIds(tx, organizationId, [recordId, ...after]);
    // Too many to list: compare every published dependent.
    if (above !== undefined) {
      const hidden = await checker.hiddenAmong([...above, ...dependents.map((d) => d.id)]);
      if (hidden.size === 0) return none;
    }
    if (published.length > MAX_WATCHED_DEPENDENTS) {
      return refusal(
        [],
        "too_many_published_below",
        "Too many published records are below this record, and some of what they show comes from records you can't see; ask a system manager to make this change.",
      );
    }
    const before = new Map<RecordId, readonly PublicValueSource[]>();
    for (const id of published) {
      before.set(id, (await publicValueSources(tx, organizationId, id)) ?? []);
    }
    return { ok: true, watched: before };
  }

  /** After the write: `hiddenSourcesRefusal` for every dependent `watchDependents` listed. */
  async function dependentsRefusal(
    tx: Queryable,
    checker: RecordAccess,
    organizationId: OrganizationId,
    watched: ReadonlyMap<RecordId, readonly PublicValueSource[]> | undefined,
  ): Promise<ServiceRefusal | undefined> {
    if (watched === undefined) return undefined;
    for (const [id, before] of watched) {
      const refused = await hiddenSourcesRefusal(tx, checker, organizationId, id, before);
      if (refused) return refused;
    }
    return undefined;
  }

  /** One of the four workflow actions (D-075), as the record's next version. */
  function workflowAction(action: WorkflowAction) {
    return (context: unknown, recordId: RecordId, workflowOptions: unknown) =>
      run(action, context, async (tx, who): Promise<ServiceResult<WorkflowChange>> => {
        const org = who.organizationId;
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const opts = readOptions(
          workflowOptions,
          action === "publish"
            ? ["expectedVersion", "reason", "confirmStaffOnlyRead", "confirm"]
            : ["expectedVersion", "reason"],
        );
        if (!opts.ok) return opts;
        const confirmed = own(opts.value, "confirmStaffOnlyRead");
        if (confirmed !== undefined && typeof confirmed !== "boolean") {
          return refusal(
            ["options", "confirmStaffOnlyRead"],
            "invalid_option",
            "confirmStaffOnlyRead is true or false.",
          );
        }
        const warnedOk = own(opts.value, "confirm");
        if (warnedOk !== undefined && typeof warnedOk !== "boolean") {
          return refusal(["options", "confirm"], "invalid_option", "confirm is true or false.");
        }
        const expected = readExpectedVersion(opts.value);
        if (!expected.ok) return expected;
        const reason = readReason(opts.value);
        if (!reason.ok) return reason;
        // Publishing and withdrawing change what the public sees (D-075):
        // `records.publish` (mayChangePublicOutput). Sending for review and
        // back to draft change the record: whoever may edit it (T-041).
        let publisher: RecordAccess | undefined;
        if (action === "publish" || action === "withdraw") {
          if (action === "publish") {
            // The actor's access for the S-020 check below, read (and its
            // arrangement lock taken) before the hook locks the row.
            const allowed = await accessFor(tx, who);
            if (!allowed.ok) return allowed;
            publisher = allowed.value;
          }
          const denied = await publicChangeRefused(tx, who, recordId, action);
          if (denied) return denied;
        } else {
          const allowed = await mayChange(tx, who, recordId, "no_key_update", [], editPermissions);
          if (!allowed.ok) return allowed;
        }
        let historyReason = reason.value;
        if (action === "publish" && (await staffOnlyReviewPending(tx, org, recordId))) {
          // An imported staff-only unit (S-096a, D-188): asked only after
          // the person was found allowed to publish this record, so nobody
          // else learns of the mark. The confirmation is stored in this
          // transaction: kept only if the publish goes through. The
          // database refuses the publish without it, whoever writes.
          if (confirmed !== true) {
            return refusal(
              ["options", "confirmStaffOnlyRead"],
              "staff_only_unconfirmed",
              "The file this record was imported from marked it staff-only. Read it, then confirm to publish it.",
            );
          }
          if (!who.actor.startsWith("user:")) {
            return refusal(
              [],
              "staff_only_unconfirmed",
              "Only a person confirms a staff-only unit.",
            );
          }
          await confirmStaffOnlyReview(tx, org, recordId, who.actor);
          // In the record's own history too: the publish's version says so.
          const noted =
            reason.value === undefined
              ? STAFF_ONLY_CONFIRMED_NOTE
              : `${reason.value} (${STAFF_ONLY_CONFIRMED_NOTE})`;
          if (noted.length > MAX_REASON_LENGTH) {
            return refusal(
              ["options", "reason"],
              "invalid_reason",
              `With the confirmation's note after it, the reason must still be at most ${String(MAX_REASON_LENGTH)} characters.`,
            );
          }
          historyReason = noted;
        }
        if (action === "publish" && (await underUnconfirmedStaffOnly(tx, org, recordId))) {
          // A unit above it is a staff-only unit nobody has confirmed: this
          // record's public output would carry that unit's inherited values.
          return refusal(
            [],
            "staff_only_above_unconfirmed",
            "A unit above this one was marked staff-only in the file it was imported from. Publish that unit first, confirming you have read it.",
          );
        }
        const changed = await changeWorkflowState(tx, org, recordId, action, {
          expectedVersion: expected.value,
          actor: who.actor,
          ...(historyReason === undefined ? {} : { reason: historyReason }),
        });
        if (!changed.ok) return changed;
        if (action === "publish") {
          // On the record as it is now, under its row lock (taken above);
          // a refusal rolls the change of state back.
          const found = await publishCheckIssues(tx, org, recordId, { lock: true });
          if (found.length > 0) return { ok: false, issues: found };
          if (publisher !== undefined) {
            const hidden = await hiddenSourcesRefusal(tx, publisher, org, recordId);
            if (hidden) return hidden;
          }
          // A recording without captions (T-141e2, D-027, D-522): a warning
          // the person confirms, never a block. Asked last, once the publish
          // would otherwise go through; the refusal rolls the change back.
          if (warnedOk !== true) {
            const { recordingsWithoutCaptions } = await import("@oculus/db/on-demand");
            const uncaptioned = await recordingsWithoutCaptions(tx, org, recordId, [...PLAY_TYPES]);
            if (uncaptioned.length > 0) {
              return {
                ok: false,
                issues: uncaptioned.map((file) =>
                  issue(
                    ["files", file.fileId],
                    "confirmation_required",
                    `The recording "${file.name}" has no captions, so people who can't hear it can't follow it. Add captions, or confirm to publish it anyway.`,
                  ),
                ),
              };
            }
          }
        }
        if (action === "publish" || action === "return_to_draft") {
          // Whoever sent it for review hears what became of it (T-202, D-820).
          const { tellSubmitter } = await import("@oculus/db/on-demand");
          const told = action === "publish" ? "records_published" : "record_sent_back";
          await tellSubmitter(tx, org, recordId, told, who.actor);
        }
        const version = changed.value;
        return {
          ok: true,
          value: Object.freeze({
            state: version.workflowState,
            version: version.version,
            actor: version.actor,
            recordedAt: version.recordedAt,
          }),
        };
      });
  }

  /** The current time in core's form, whole milliseconds. */
  function now(): ServiceResult<string> {
    const time = clock();
    if (!(time instanceof Date) || Number.isNaN(time.getTime())) {
      return refusal([], "invalid_time", "The server's clock gave an invalid time.");
    }
    return { ok: true, value: time.toISOString() };
  }

  /**
   * Runs `work` in one transaction: committed if it succeeds, rolled back on
   * any refusal or error. Deadlocks and serialization failures run it again.
   */
  async function run<T>(
    operation: string,
    context: unknown,
    work: (tx: Queryable, who: Who) => Promise<ServiceResult<T>>,
  ): Promise<ServiceResult<T>> {
    const who = readContext(context);
    if (!who.ok) return who;
    let last: ServiceRefusal = refusal([], "retry", "Try again.");
    for (let attempt = 1; attempt <= attempts; attempt++) {
      try {
        return await db.transaction(async (tx) => {
          const organization = await readOrganization(tx, who.value.organizationId);
          if (!organization?.ok) {
            throw new Refused(
              refusal(
                ["context", "organizationId"],
                "unknown_organization",
                "There is no such organization.",
              ),
            );
          }
          // One round trip for the four transaction-local settings (S-423,
          // D-410: every service call paid four):
          // - `oculus.actor`: who the definition change log names
          //   (migration 0058, D-117); its triggers read this for the rest
          //   of the transaction only.
          // - `oculus.session`: the session whose site unlocks the person's
          //   grants follow (db loadAccess, T-019d2); empty for a job, which
          //   nothing locks.
          // - `oculus.assistant`, `oculus.assistant_via`: Claude's request
          //   for the person (T-107a, D-210): db loadAccess cuts their access
          //   down to their level for the rest of the transaction. Always
          //   set, so nothing carries over on a reused connection
          //   (set_config's `true` is transaction-local anyway).
          await tx.rows(
            sql`SELECT pg_catalog.set_config('oculus.actor', ${who.value.actor}, true),
              pg_catalog.set_config('oculus.session', ${who.value.sessionId ?? ""}, true),
              pg_catalog.set_config('oculus.assistant', ${
                who.value.assistant === true ? who.value.actor.slice("user:".length) : ""
              }, true),
              pg_catalog.set_config('oculus.assistant_via', ${
                who.value.assistant === true && who.value.assistantVia === "connector"
                  ? "connector"
                  : ""
              }, true)`,
          );
          const result = await work(tx, who.value);
          if (!result.ok) throw new Refused(result);
          return result;
        });
      } catch (error) {
        if (error instanceof Refused) {
          last = error.result;
          if (error.result.issues.some((i) => i.code === "retry") && attempt < attempts) continue;
          return error.result;
        }
        const state = sqlState(error);
        if (state !== undefined && RETRYABLE_STATES.has(state) && attempt < attempts) {
          last = cleanError(error);
          continue;
        }
        try {
          onError?.(error, operation);
        } catch {
          // The log's own failure changes nothing.
        }
        return cleanError(error);
      }
    }
    return last;
  }

  /**
   * Runs `work` that opens transactions of its own (a read in a snapshot of
   * its own, `sharedItemViews`) with `run`'s handling: deadlocks and
   * serialization failures run it again, and any other error is logged with
   * `onError` and answered as a clean refusal, never thrown.
   */
  async function outside<T>(
    operation: string,
    work: () => Promise<ServiceResult<T>>,
  ): Promise<ServiceResult<T>> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await work();
      } catch (error) {
        const state = sqlState(error);
        if (state !== undefined && RETRYABLE_STATES.has(state) && attempt < attempts) continue;
        try {
          onError?.(error, operation);
        } catch {
          // The log's own failure changes nothing.
        }
        return cleanError(error);
      }
    }
  }

  /**
   * After a record and its identifiers are written: every identifier field
   * shows a number the record now holds (D-038).
   */
  async function identifierFieldProblems(
    tx: Queryable,
    record: CatalogRecord,
  ): Promise<readonly Issue[]> {
    const template = await readTemplate(tx, record.organizationId, record.templateKey);
    if (!template?.ok) {
      return [issue(["templateKey"], "unknown_template", "The record's template can't be read.")];
    }
    // No value in such a field, nothing to hold (S-122).
    const shows = template.value.template.fields.some(
      (f) => f.kind === "identifier" && Object.hasOwn(record.fields, f.key),
    );
    if (!shows) return [];
    const held = await readRecordIdentifiers(tx, record.organizationId, record.id);
    if (held === undefined) {
      return [issue(["recordId"], "unknown_record", "The organization has no such record.")];
    }
    if (!held.ok) return held.issues.map(underIdentifiers);
    return identifierFieldIssues(record, template.value.template, held.value);
  }

  /**
   * Saves a record's identifier set in the transaction, refusing numbers
   * dropped from every record unless confirmed (D-061), and says whether it
   * changed (S-061: a change is written as the record's next version).
   */
  async function saveIdentifierSet(
    tx: Queryable,
    organizationId: OrganizationId,
    recordId: RecordId,
    input: unknown,
    confirmed: ReadonlySet<string>,
    /** A record being made in this transaction, which holds none yet. */
    fresh = false,
  ): Promise<ServiceResult<IdentifierSave>> {
    const draft = readIdentifierDraft(input, organizationId, recordId);
    if (!draft.ok) return draft;
    const before = fresh
      ? { ok: true as const, value: { organizationId, recordId, current: [], former: [] } }
      : await readRecordIdentifiers(tx, organizationId, recordId);
    if (before === undefined) {
      return refusal(["recordId"], "unknown_record", "The organization has no such record.");
    }
    if (!before.ok) return { ok: false, issues: before.issues.map(underIdentifiers) };
    const saved = await saveRecordIdentifiers(tx, draft.value);
    if (!saved.ok) return { ok: false, issues: saved.issues.map(underIdentifiers) };
    const dropped = droppedIdentifiers(before.value, saved.value).filter(
      (d) => d.lost === "identifier",
    );
    const keys = new Set(dropped.map((d) => `${d.type}\u0000${d.value}`));
    const same = keys.size === confirmed.size && [...keys].every((key) => confirmed.has(key));
    if (!same) {
      return {
        ok: false,
        issues: dropped.map((d) =>
          issue(
            ["identifiers", d.type],
            "numbers_dropped",
            `${d.value} would no longer be held by this record, as a current or former number. Confirm it (confirmDropped), or keep it as a former number.`,
          ),
        ),
      };
    }
    return {
      ok: true,
      value: { set: saved.value, changed: !sameIdentifiers(before.value, saved.value) },
    };
  }

  /** The terms index for the record, in the same transaction (D-062). */
  async function refreshTerms(
    tx: Queryable,
    organizationId: OrganizationId,
    recordId: RecordId,
  ): Promise<ServiceRefusal | undefined> {
    const refreshed = await refreshRecordTerms(tx, organizationId, recordId);
    return refreshed.ok ? undefined : { ok: false, issues: refreshed.issues };
  }

  /** The actor's access, as a `RecordAccess` for this transaction. */
  async function accessFor(
    tx: Queryable,
    who: Who,
    mode: "write" | "read" = "write",
    standing = false,
  ): Promise<ServiceResult<RecordAccess>> {
    const access = await readAccess(tx, who.organizationId, who.actor, { standing });
    if (!access.ok) return access;
    const checker = new RecordAccess(tx, who.organizationId, access.value, mode);
    // Before any record's place is read (D-065's lock order).
    await checker.settle();
    return { ok: true, value: checker };
  }

  /**
   * Locks the record's row first, then reads its place: what is checked is
   * where the record is and stays until COMMIT (nothing can move it while
   * the row is locked). `undefined` if there is no such record.
   */
  async function lockedPlace(
    tx: Queryable,
    organizationId: OrganizationId,
    recordId: RecordId,
    mode: "no_key_update" | "update" | "share",
  ): Promise<RecordPlace | undefined> {
    if ((await lockRecord(tx, organizationId, recordId, mode)) === undefined) return undefined;
    return readRecordPlace(tx, organizationId, recordId);
  }

  /**
   * A page of a list with the staff-only mark (S-096b2, D-188) added to
   * each record that is an unconfirmed imported staff-only unit or sits
   * under one, told only where the person may edit or publish that record
   * (as `readRecord`): a read-only person learns nothing. Marked records
   * are rare, so each one's place and the person's rights there are read
   * only for those. Places are read without row locks: a list is a view
   * at one moment, and publishing checks again for itself.
   */
  async function withStaffOnlyMarks<T extends { readonly recordId: RecordId }>(
    tx: Queryable,
    who: Who,
    access: Access,
    entries: readonly T[],
  ): Promise<readonly (T & { readonly staffOnlyImport?: StaffOnlyImport })[]> {
    const marks = await staffOnlyMarks(
      tx,
      who.organizationId,
      entries.map((e) => e.recordId),
    );
    if (marks.size === 0) return Object.freeze(entries);
    const checker = new RecordAccess(tx, who.organizationId, access, "read");
    const told = new Map<RecordId, StaffOnlyImport>();
    for (const [recordId, mark] of marks) {
      const place = await readRecordPlace(tx, who.organizationId, recordId);
      if (place === undefined) continue;
      const target = await checker.target({
        kind: place.kind,
        id: recordId,
        parentId: place.parentId,
        represents: place.represents,
        siteId: place.siteId,
      });
      if (
        checker.allows(editPermissions(place.kind), target) ||
        checker.allows(["records.publish"], target)
      ) {
        told.set(recordId, mark);
      }
    }
    if (told.size === 0) return Object.freeze(entries);
    return Object.freeze(
      entries.map((e) => {
        const mark = told.get(e.recordId);
        return mark === undefined ? e : Object.freeze({ ...e, staffOnlyImport: mark });
      }),
    );
  }

  /**
   * The actor's access, and the record's place read under its row lock
   * (`lockedPlace`), refused unless the actor may view it and holds every
   * one of `all` and any one of `any` there.
   */
  async function mayChange(
    tx: Queryable,
    who: Who,
    recordId: RecordId,
    rowLock: "no_key_update" | "update" | "share",
    all: readonly Permission[],
    any: (kind: string) => readonly Permission[] = () => [],
  ): Promise<
    { readonly ok: true; readonly place: RecordPlace; readonly checker: RecordAccess } | Refusal
  > {
    const allowed = await accessFor(tx, who, rowLock === "share" ? "read" : "write");
    if (!allowed.ok) return allowed;
    const place = await lockedPlace(tx, who.organizationId, recordId, rowLock);
    if (place === undefined) return noSuchRecord();
    const denied = await allowed.value.onRecord(
      {
        kind: place.kind,
        id: recordId,
        parentId: place.parentId,
        represents: place.represents,
        siteId: place.siteId,
      },
      all,
      any(place.kind),
    );
    return denied ?? { ok: true, place, checker: allowed.value };
  }

  /**
   * One record's deletion inside a transaction the caller opened, holding
   * its row `FOR UPDATE`, the person's right to delete it checked: with its
   * numbers when `dropNumbers`, and visitors' files on its messages.
   */
  async function deleteOneRecord(
    tx: Queryable,
    who: Who,
    recordId: RecordId,
    checker: RecordAccess,
    how: {
      readonly expectedVersion: number;
      readonly reason?: string;
      readonly dropNumbers: boolean;
      readonly links?: LinksFound;
    },
  ): Promise<ServiceResult<RecordDeletion>> {
    // Visitors' files on its messages go with it (S-485, D-610): each
    // removal logged, with its copy's time, so the purge frees the copy.
    // The row lock above keeps new messages off the record meanwhile.
    const messages = await import("@oculus/db/on-demand");
    let files = await messages.readItemMessageFilesOfRecord(tx, who.organizationId, recordId);
    if (files.length > 0) {
      await lockOrganizationFiles(tx, who.organizationId);
      files = await messages.readItemMessageFilesOfRecord(tx, who.organizationId, recordId);
    }
    if (how.dropNumbers) {
      // Its numbers with it (S-554): a refusal of the deletion puts them back.
      const none = readIdentifierDraft({ current: [], former: [] }, who.organizationId, recordId);
      if (!none.ok) return none;
      const dropped = await saveRecordIdentifiers(tx, none.value);
      if (!dropped.ok) return { ok: false, issues: dropped.issues.map(underIdentifiers) };
    }
    // Whether it was open for transcription, and what volunteers sent for it,
    // go with its row and come back with it (S-953). One still waiting for
    // review would be lost from the queue without a word, so it is reviewed first.
    const waiting = await messages.unreviewedPagesOfRecord(tx, who.organizationId, recordId);
    await messages.keepRecordParts(tx, who.organizationId, recordId);
    const deleted = await deleteStoredRecord(
      tx,
      who.organizationId,
      recordId,
      {
        expectedVersion: how.expectedVersion,
        actor: who.actor,
        ...(how.reason === undefined ? {} : { reason: how.reason }),
      },
      how.links,
    );
    if (deleted.ok) {
      for (const file of files) {
        const stamp = await options.files?.copyStamp(who.organizationId, file.sha256);
        const mtime = stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined;
        await messages.insertItemMessageFileEvent(
          tx,
          who.organizationId,
          "removed",
          file,
          who.actor,
          mtime,
        );
      }
    }
    if (deleted.ok && waiting > 0) {
      const { VOLUNTEERS_WAIT } = await import("./record-deletion.js");
      return refusal(["recordId"], "waiting_transcriptions", VOLUNTEERS_WAIT);
    }
    if (deleted.ok || checker.access.systemManager) return deleted;
    return withoutHiddenUses(deleted);
  }

  /** What record-deletion.ts asks of the service, each step as the person (S-929). */
  function deletionSteps(
    tx: Queryable,
    who: Who,
    access: Access,
    deleteOne: DeletionSteps["deleteOne"],
  ): DeletionSteps {
    return {
      store: options.files,
      scanning: scanQueue !== undefined,
      mayRead: (id) => mayChange(tx, who, id, "share", []),
      mayDelete: (id) => mayChange(tx, who, id, "update", ["records.delete"]),
      deleteOne,
      save: async (id, draft, version, reason) => {
        const saved = await updateRecordIn(tx, who, id, draft, {
          expectedVersion: version,
          reason,
        });
        if (!saved.ok) return saved;
        const held = await heldForReview(tx, who.organizationId, id);
        return held ?? saved;
      },
      refreshTerms: (id) => refreshTerms(tx, who.organizationId, id),
      mayRestoreOn: (siteId) => mayRestoreOn(access, siteId),
    };
  }

  /**
   * A restore inside a transaction the caller opened (`restoreVersion`'s
   * work, without the approval step's hold): also what proposing a restore
   * tries and what approving one runs (S-086b2b, D-140), so a restore
   * becomes public only through every check a restore makes.
   */
  async function restoreVersionIn(
    tx: Queryable,
    who: Who,
    recordId: RecordId,
    version: number,
    restoreOptions: unknown,
  ): Promise<ServiceResult<RecordVersion>> {
    const org = who.organizationId;
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
    const opts = readOptions(restoreOptions, ["expectedVersion", "reason", "confirmMadePublic"]);
    if (!opts.ok) return opts;
    const expected = readExpectedVersion(opts.value);
    if (!expected.ok) return expected;
    const reason = readReason(opts.value);
    if (!reason.ok) return reason;
    // Restoring reveals the old version and writes it: history and edit
    // (D-065), where the record is and wherever the old version puts it.
    const allowed = await accessFor(tx, who);
    if (!allowed.ok) return allowed;
    const checker = allowed.value;
    // A first look, to decide whether the restore moves the record and
    // so needs the arrangement lock before the row's (D-065).
    const seen = await readRecordPlace(tx, org, recordId);
    if (seen === undefined) return noSuchRecord();
    // Before the old version is read (T-043 review B1): a record the
    // person can't view is answered at once, as a missing one, without
    // reading its version (whose size would show in the time taken) or
    // taking any lock; one they may not restore reads no version either
    // and is refused by the full check under the row lock below. This
    // look locks no row; the full check under the lock stays as it is.
    let mayLook = true;
    if (!checker.access.systemManager) {
      const look = await checker.allowsUnlocked(
        recordId,
        ["records.history"],
        editPermissions(seen.kind),
      );
      if (look === undefined) return noSuchRecord();
      if (!look.allowed) {
        const viewing = await checker.allowsUnlocked(recordId, []);
        if (!viewing?.allowed) return noSuchRecord();
        mayLook = false;
      }
    }
    const wanted =
      mayLook && Number.isInteger(version) && version >= 1 && version < 2 ** 31 - 1
        ? await readVersion(tx, org, recordId, version)
        : undefined;
    // A version without a home site keeps the record's (D-074).
    const stored = wanted?.ok ? wanted.value.record : undefined;
    const old =
      stored !== undefined && stored.siteId === undefined && seen.siteId !== null
        ? ({ ...stored, siteId: seen.siteId } as CatalogRecord)
        : stored;
    if (old !== undefined && movesInArrangement(seen, old)) await lockArrangement(tx, org);
    // The records below it first, so none is published meanwhile
    // (S-020), when the restore may go ahead and can change what they
    // inherit (S-028). As the database's restore builds it: the old
    // version, keeping the home site when it names none.
    const restoredFrom = (current: CatalogRecord): unknown => ({
      ...stored,
      ...(stored?.siteId === undefined && current.siteId !== undefined
        ? { siteId: current.siteId }
        : {}),
      updatedAt: current.updatedAt,
    });
    const atStake = await belowAtStake(
      tx,
      checker,
      org,
      recordId,
      expected.value,
      { all: ["records.history"], any: editPermissions(seen.kind) },
      stored === undefined ? undefined : restoredFrom,
    );
    const lockedBelow = atStake ? await lockBelow(tx, checker, org, recordId) : undefined;
    // Then the row, and the place it is checked at, as it stays until COMMIT.
    const place = await lockedPlace(tx, org, recordId, "no_key_update");
    if (place === undefined) return noSuchRecord();
    const mayRestore = await checker.onRecord(
      {
        kind: place.kind,
        id: recordId,
        parentId: place.parentId,
        represents: place.represents,
        siteId: place.siteId,
      },
      ["records.history"],
      editPermissions(place.kind),
    );
    if (mayRestore) return mayRestore;
    // Allowed now though the first look said not (a grant meanwhile):
    // nothing was decided from the old version, so start again.
    if (!mayLook) return retryRefusal();
    // Then the records above it (S-020), so what it inherits holds still.
    if (!checker.access.systemManager) {
      const above = await lockAbove(tx, org, [recordId]);
      if (above) return above;
    }
    // What a published record's public output shows from other records
    // now (S-020): a restore may add sources only the person can see.
    const sourcesBefore =
      (await readWorkflowState(tx, org, recordId))?.state === "published"
        ? ((await publicValueSources(tx, org, recordId)) ?? [])
        : undefined;
    // Saved between the first look and the lock (and still at the
    // version the person saw): the lock decision may be stale.
    if (place.version === expected.value && seen.version !== place.version) {
      return retryRefusal();
    }
    let hiddenLinks: ReadonlySet<RecordId> = new Set();
    let hiddenParent = false;
    // The record as it stays until COMMIT (its row is locked).
    const current =
      old === undefined || checker.access.systemManager
        ? undefined
        : await readStoredRecord(tx, org, recordId);
    // What the published records below it show from other records now
    // (S-020), if the restore can change what they inherit (S-028): the
    // same answer `belowAtStake` gave, now under the row lock. Not when
    // the restore is refused anyway (another version than the person
    // saw: the database's restore refuses it).
    const watching =
      old !== undefined &&
      !checker.access.systemManager &&
      place.version === expected.value &&
      (current === undefined ||
        !current.ok ||
        changesInheritance(current.value.record, restoredFrom(current.value.record)));
    if (watching && lockedBelow === undefined) return retryRefusal();
    const watch = watching
      ? await watchDependents(tx, checker, org, recordId, placeIds(old), lockedBelow)
      : NOTHING_WATCHED;
    if (!watch.ok) return watch;
    const dependentsBefore = watch.watched;
    if (old !== undefined) {
      const moved = await moveIssues(
        tx,
        checker,
        recordId,
        place,
        old,
        leavingHoldCheck(tx, who, recordId),
      );
      if (moved) return moved;
      hiddenParent = await parentHidden(checker, old);
      const below = await hiddenChildrenIssue(tx, checker, place, old, place.siteId);
      if (below) return below;
      if (!checker.access.systemManager) {
        hiddenLinks = await checker.hiddenAmong(
          addedLinks(old, current?.ok ? current.value.record : undefined),
        );
      }
    }
    const stamp = clock();
    const confirm = own(opts.value, "confirmMadePublic");
    const restored = await restoreStoredVersion(
      tx,
      org,
      recordId,
      version,
      {
        expectedVersion: expected.value,
        actor: who.actor,
        ...(reason.value === undefined ? {} : { reason: reason.value }),
      },
      {
        now: stamp,
        hiddenLinks,
        ...(hiddenParent ? { hiddenParent: true } : {}),
        ...(confirm === undefined ? {} : { confirmMadePublic: confirm as readonly string[] }),
      },
    );
    if (!restored.ok) return restored;
    // The row is locked now (the restore wrote it), so its state holds.
    const state = await readWorkflowState(tx, org, recordId);
    if (
      state?.state === "published" &&
      Array.isArray(confirm) &&
      (confirm as readonly unknown[]).length > 0
    ) {
      const denied = await publicChangeRefused(tx, who, recordId, "confirm_made_public");
      if (denied) return denied;
    }
    const terms = await refreshTerms(tx, org, recordId);
    if (terms) return terms;
    // Fixed messages: a restore's refusal must not quote old values (D-065).
    const unpublishable = await publishedStillPasses(tx, org, recordId, "fixed");
    if (unpublishable) return unpublishable;
    if (sourcesBefore !== undefined) {
      const hidden = await hiddenSourcesRefusal(tx, checker, org, recordId, sourcesBefore);
      if (hidden) return hidden;
    }
    const below = await dependentsRefusal(tx, checker, org, dependentsBefore);
    if (below) return below;
    return restored;
  }

  /**
   * The update a save makes (updateRecord's), in a transaction already
   * open: also what approving a proposed change runs (T-035b1, D-140), so a
   * change becomes public only through every check a save makes.
   */
  async function updateRecordIn(
    tx: Queryable,
    who: Who,
    recordId: RecordId,
    draftInput: unknown,
    updateOptions: unknown,
  ): Promise<ServiceResult<SavedRecord>> {
    const org = who.organizationId;
    if (!isRecordId(recordId)) {
      return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
    }
    const opts = readOptions(updateOptions, [
      "expectedVersion",
      "identifiers",
      "confirmDropped",
      "confirmTemplateMove",
      "reason",
    ]);
    if (!opts.ok) return opts;
    const expected = readExpectedVersion(opts.value);
    if (!expected.ok) return expected;
    const reason = readReason(opts.value);
    if (!reason.ok) return reason;
    const confirmed = readConfirmDropped(opts.value);
    if (!confirmed.ok) return confirmed;
    const confirmedMove = readConfirmTemplateMove(opts.value);
    if (!confirmedMove.ok) return confirmedMove;
    const draft = readDraft(draftInput, org, "update");
    if (!draft.ok) return draft;
    const namedId = own(draft.value, "id");
    if (namedId !== undefined && namedId !== recordId) {
      return refusal(["id"], "wrong_record", "The draft is of another record.");
    }
    const content = contentOf(draft.value);

    const allowed = await accessFor(tx, who);
    if (!allowed.ok) return allowed;
    const checker = allowed.value;
    // Decide from the row as committed whether the edit moves the record
    // (a unit's parent or level, an asset's represented record), and if
    // so take the arrangement lock before the row's lock (D-065). A
    // person with scoped grants holds it already (RecordAccess).
    const seen = await readRecordPlace(tx, org, recordId);
    if (seen === undefined) return noSuchRecord();
    if (movesInArrangement(seen, content)) await lockArrangement(tx, org);
    const identifiers = own(opts.value, "identifiers");
    // The records below it first, so none is published meanwhile
    // (S-020), when the edit may go ahead and can change what they
    // inherit (S-028).
    const atStake = await belowAtStake(
      tx,
      checker,
      org,
      recordId,
      expected.value,
      { all: [], any: editPermissions(seen.kind) },
      (stored) => ({
        fields: {},
        ...(stored.siteId === undefined ? {} : { siteId: stored.siteId }),
        ...content,
        kind: stored.kind,
        id: stored.id,
        organizationId: org,
        createdAt: stored.createdAt,
        updatedAt: stored.updatedAt,
      }),
      identifiers !== undefined,
    );
    const lockedBelow = atStake ? await lockBelow(tx, checker, org, recordId) : undefined;
    // Then the row, and its place as it stays until COMMIT: that is what
    // the permissions are checked against.
    const place = await lockedPlace(tx, org, recordId, "no_key_update");
    if (place === undefined) return noSuchRecord();
    const mayEdit = await checker.onRecord(
      {
        kind: place.kind,
        id: recordId,
        parentId: place.parentId,
        represents: place.represents,
        siteId: place.siteId,
      },
      [],
      editPermissions(place.kind),
    );
    if (mayEdit) return mayEdit;
    // Then the records above it (S-020), so what it inherits holds still.
    if (!checker.access.systemManager) {
      const above = await lockAbove(tx, org, [recordId]);
      if (above) return above;
    }
    if (content.kind !== undefined && content.kind !== place.kind) {
      return refusal(
        ["kind"],
        "kind_changed",
        "A record's kind never changes; make a new record instead.",
      );
    }
    if (place.version !== expected.value) {
      const conflict = await versionConflict(tx, org, recordId, expected.value);
      return {
        ok: false,
        issues: [
          issue(
            ["options", "expectedVersion"],
            "version_conflict",
            `The record was saved by someone else since version ${String(expected.value)}; it is now at version ${String(place.version)}. Read it again.`,
          ),
        ],
        ...(conflict === undefined ? {} : { conflict }),
      };
    }
    // Saved between the first look and the lock: the lock decision may
    // be stale, so start again.
    if (seen.version !== place.version) return retryRefusal();
    const stored = await readStoredRecord(tx, org, recordId);
    if (stored === undefined) {
      return refusal(["recordId"], "unknown_record", "The organization has no such record.");
    }
    if (!stored.ok) {
      return refusal(
        ["recordId"],
        "unreadable_record",
        "The stored record no longer reads as a valid record; it needs repair.",
      );
    }
    const before = stored.value.record;
    // Confirming that a published record's values may become public
    // changes the public output at once (D-076).
    // (The row is locked, so its state holds.)
    const state = await readWorkflowState(tx, org, recordId);
    if (state?.state === "published" && (confirmedMove.value?.size ?? 0) > 0) {
      const denied = await publicChangeRefused(tx, who, recordId, "confirm_made_public");
      if (denied) return denied;
    }
    // What its public output shows from other records now (S-020): an
    // edit may add sources only the editor can see.
    const sourcesBefore =
      state?.state === "published"
        ? ((await publicValueSources(tx, org, recordId)) ?? [])
        : undefined;
    const stamp = now();
    if (!stamp.ok) return stamp;
    const valid = validateRecord({
      fields: {},
      // A draft that leaves out the home site keeps it (D-074): a record
      // leaves its site only by naming another.
      ...(before.siteId === undefined ? {} : { siteId: before.siteId }),
      ...content,
      kind: before.kind,
      id: before.id,
      organizationId: org,
      createdAt: before.createdAt,
      updatedAt: later(before.updatedAt, stamp.value),
    });
    if (!valid.ok) return valid;
    // Calculated fields fill themselves (T-194, D-612).
    const record = await withCalculatedFields(tx, valid.value);
    // Moving it (another parent, another represented record) needs the
    // permission where it leaves and where it goes.
    const moved = await moveIssues(
      tx,
      checker,
      recordId,
      before,
      record,
      leavingHoldCheck(tx, who, recordId),
    );
    if (moved) return moved;
    // What the published records below it (and scans of them) show from
    // other records now (S-020), if the edit can change what they
    // inherit (S-028): the same answer `belowAtStake` gave, now under
    // the row lock (the record is still at the version it read).
    const watching =
      !checker.access.systemManager &&
      (identifiers !== undefined || changesInheritance(before, record));
    if (watching && lockedBelow === undefined) return retryRefusal();
    const watch = watching
      ? await watchDependents(tx, checker, org, recordId, placeIds(record), lockedBelow)
      : NOTHING_WATCHED;
    if (!watch.ok) return watch;
    const dependentsBefore = watch.watched;
    const compared = compareRecords(before, record);
    if (!compared.ok) return compared;
    if (compared.value.differences.length === 0 && identifiers === undefined) {
      return {
        ok: true,
        value: Object.freeze({ record: before, version: stored.value.version, changed: false }),
      };
    }
    const contentChanged = compared.value.differences.length > 0;
    if (contentChanged) {
      const below = await hiddenChildrenIssue(tx, checker, before, record, before.siteId ?? null);
      if (below) return below;
      const hiddenLinks = await checker.hiddenAmong(addedLinks(record, before));
      const problems = await recordCheckIssues(tx, record, before, {
        messages: "own",
        identifierFields: false,
        hiddenLinks,
        hiddenParent: await parentHidden(checker, record),
      });
      if (problems.length > 0) return { ok: false, issues: problems };
      if (before.templateKey !== record.templateKey) {
        const moved = await templateMoveIssues(tx, before, record, confirmedMove.value);
        if (moved.length > 0) return { ok: false, issues: moved };
      }
    }
    // The identifiers first, then the version, which holds them (S-061):
    // changing only the numbers is a change too, written as the record's
    // next version, so History shows it and a stale save is refused.
    let identifiersChanged = false;
    if (identifiers !== undefined) {
      // The template's versions can't change before COMMIT (the checks
      // above took this lock when the record itself changed).
      await lockDefinition(tx, org, "template", record.templateKey);
      const set = await saveIdentifierSet(tx, org, recordId, identifiers, confirmed.value);
      if (!set.ok) return set;
      identifiersChanged = set.value.changed;
    }
    let version = stored.value.version;
    let saved = before;
    if (contentChanged || identifiersChanged) {
      const updated = await updateStoredRecord(tx, record, {
        expectedVersion: expected.value,
        actor: who.actor,
        ...(reason.value === undefined ? {} : { reason: reason.value }),
      });
      if (!updated.ok) return updated;
      version = updated.value.version;
      saved = record;
    }
    const fieldProblems = await identifierFieldProblems(tx, saved);
    if (fieldProblems.length > 0) return { ok: false, issues: fieldProblems };
    const terms = await refreshTerms(tx, org, recordId);
    if (terms) return terms;
    const unpublishable = await publishedStillPasses(tx, org, recordId, "own");
    if (unpublishable) return unpublishable;
    if (sourcesBefore !== undefined) {
      const hidden = await hiddenSourcesRefusal(tx, checker, org, recordId, sourcesBefore);
      if (hidden) return hidden;
    }
    const below = await dependentsRefusal(tx, checker, org, dependentsBefore);
    if (below) return below;
    return {
      ok: true,
      value: Object.freeze({
        record: saved,
        version,
        changed: contentChanged || identifiersChanged,
      }),
    };
  }

  const unknownChange = (): ServiceRefusal =>
    refusal(["changeId"], "unknown_change", "There is no such proposed change here.");
  const notPending = (): ServiceRefusal =>
    refusal(
      ["changeId"],
      "not_pending",
      "This change was already approved, rejected, withdrawn or closed.",
    );

  /** A decision's optional reason: 1 to 2,000 characters. */
  function decisionReason(options: unknown): ServiceResult<string | undefined> {
    const opts = readOptions(options, ["reason"]);
    if (!opts.ok) return opts;
    const reason = readReason(opts.value);
    if (!reason.ok) return reason;
    if (reason.value !== undefined && (reason.value.length < 1 || reason.value.length > 2000)) {
      return refusal(["options", "reason"], "invalid_reason", "A reason is 1 to 2,000 characters.");
    }
    return reason;
  }

  /**
   * Whether the approval step holds changes of the record (T-035b1, D-140):
   * the step is on (T-035a, D-137), and the record is published or a
   * published record depends on it (one filed below it, or a scan of it or
   * of one below). A published record shows values it inherits from records
   * above it that aren't published themselves (D-016, D-076), so an edit of
   * such a record changes public output as surely as an edit of a published
   * one (the Stage 2 review's finding).
   */
  async function reviewHolds(
    tx: Queryable,
    org: OrganizationId,
    recordId: RecordId,
  ): Promise<boolean> {
    if (!(await approvalRequired(tx, org))) return false;
    const state = await readWorkflowState(tx, org, recordId);
    if (state?.state === "published") return true;
    return hasPublishedDependent(tx, org, recordId);
  }

  /**
   * While the approval step holds the record's changes (`reviewHolds`), it
   * isn't changed directly: its edits are proposed for review. Asked at the
   * end of a write, under the row lock the write took, so it can't race a
   * publish of the record; the refusal rolls the write back.
   */
  async function heldForReview(
    tx: Queryable,
    org: OrganizationId,
    recordId: RecordId,
  ): Promise<ServiceRefusal | undefined> {
    if (!(await reviewHolds(tx, org, recordId))) return undefined;
    return refusal(
      ["recordId"],
      "review_required",
      "This organization reviews changes that reach the public: propose this change for review instead.",
    );
  }

  /**
   * What a decision on a proposed change checks before it locks any record
   * row (so the update that follows takes its locks in D-065's order, and
   * no shared lock is raised to an exclusive one): the actor's access for a
   * write, and the record's place as committed. `unknown_change` unless the
   * actor may view the record and edit or publish it; `not_permitted`
   * without the publish permission there, unless the deployment gave its own
   * `mayChangePublicOutput`, which then decides (S-086 item 9). The checks that count are made again under the row
   * lock (`publicChangeRefused`, and `updateRecordIn`'s own).
   */
  async function mayDecide(
    tx: Queryable,
    who: Who,
    recordId: RecordId,
  ): Promise<ServiceRefusal | undefined> {
    const allowed = await accessFor(tx, who);
    if (!allowed.ok) return allowed;
    const place = await readRecordPlace(tx, who.organizationId, recordId);
    if (place === undefined) return unknownChange();
    const target = {
      kind: place.kind,
      id: recordId,
      parentId: place.parentId,
      represents: place.represents,
      siteId: place.siteId,
    };
    if (await allowed.value.onRecord(target, [])) return unknownChange();
    if ((await allowed.value.onRecord(target, ["records.publish"])) === undefined) {
      return undefined;
    }
    // Someone who may edit the record may read its proposals, so may know
    // this one exists; to anyone else it is as unknown as a missing one.
    if ((await allowed.value.onRecord(target, [], editPermissions(place.kind))) !== undefined) {
      return unknownChange();
    }
    // S-086 item 9: a deployment's `mayChangePublicOutput` may let more
    // people publish than the roles do; then it, not `records.publish`,
    // decides (asked under the row lock, `publicChangeRefused`).
    return publishHookGiven ? undefined : refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
  }

  /** A proposal over the stored request's cap (S-086 item 6; 0121's CHECK). */
  const proposalTooLarge = (path: readonly string[]): ServiceRefusal =>
    refusal(
      path,
      "proposal_too_large",
      `This change is too large to wait for review: a proposal may take at most ${proposalByteLimit % 1_048_576 === 0 ? `${String(proposalByteLimit / 1_048_576)} MiB` : `${String(proposalByteLimit)} bytes`} as stored.`,
    );

  /**
   * What a proposal's proposer must still hold on its record besides one
   * of the kind's edit permissions (S-086a): for a proposed restore
   * (S-086b2b), the history permission a restore asks of whoever makes it.
   */
  const proposerMustHold = (change: PendingChange): readonly Permission[] =>
    change.request.restore === undefined ? [] : ["records.history"];

  /** An approval refused because the proposer may no longer edit the record (S-086a). */
  const proposerLostRights = (): ServiceRefusal =>
    refusal(
      [],
      "proposer_not_permitted",
      "The person who proposed this change may no longer edit this record, so it can't be approved. Reject it; if the change is right, propose it again yourself.",
    );

  /** Who reads a proposed change: someone who may edit the record or publish it. */
  const proposalReaders = (kind: string): readonly Permission[] => [
    ...editPermissions(kind),
    "records.publish",
  ];

  /**
   * Stores a proposal. If another change of the record is waiting, it
   * stays in the way (`undefined`) unless its proposer may no longer edit
   * the record (S-086b2b): such a change can never be applied, since
   * approval asks its proposer's rights again, so it is closed
   * (`proposer_lost_access`) and this one takes the place. A waiting change
   * whose record changed or was deleted is closed by the database itself
   * (migration 0148). The caller holds the record's row.
   */
  async function storeProposal(
    tx: Queryable,
    who: Who,
    change: Parameters<typeof insertPendingChange>[1],
  ): Promise<PendingChange | undefined> {
    const stored = await insertPendingChange(tx, change);
    if (stored !== undefined) return stored;
    const org = who.organizationId;
    const [waiting] = await listPendingChangesIn(tx, org, { recordId: change.recordId });
    if (waiting === undefined) return insertPendingChange(tx, change);
    const locked = await readPendingChangeIn(tx, org, waiting.id, { lock: true });
    if (locked?.state !== "pending") return insertPendingChange(tx, change);
    const proposer: Who = {
      organizationId: org,
      actor: `user:${locked.proposedBy}`,
      siteId: null,
      sessionId: null,
    };
    // The proposer's rights as an approval would ask them (S-086a): their
    // standing rights (nobody's session unlocks a site for them here), one
    // of the kind's edit permissions where the record is, and for a
    // proposed restore the history permission too. Anything less certain
    // than "an approval would refuse it" leaves the change waiting.
    const rights = await accessFor(tx, proposer, "read", true);
    const place = await lockedPlace(tx, org, change.recordId as RecordId, "share");
    if (place === undefined) return undefined;
    if (rights.ok) {
      const refused = await rights.value.onRecord(
        {
          kind: place.kind,
          id: change.recordId as RecordId,
          parentId: place.parentId,
          represents: place.represents,
          siteId: place.siteId,
        },
        proposerMustHold(locked),
        editPermissions(place.kind),
      );
      if (refused === undefined) return undefined;
    }
    await closePendingChange(tx, org, locked.id, "proposer_lost_access");
    return insertPendingChange(tx, change);
  }

  /**
   * Proposes a sync's copy the approval step held (S-497, D-750). The caller
   * tried the save as the proposer and undid it, which let go of its locks:
   * the row again, at the version tried, as `proposeRecordChange` does.
   */
  async function proposeSyncCopy(
    tx: Queryable,
    given: { readonly organizationId: OrganizationId; readonly actor: string },
    recordId: RecordId,
    copy: {
      readonly draft: unknown;
      readonly baseVersion: number;
      readonly reason: string;
      readonly sync: PendingSyncCopy;
    },
  ): Promise<ServiceResult<"waiting" | "rejected" | "busy">> {
    const who: Who = { ...given, siteId: null, sessionId: null };
    const org = who.organizationId;
    const user = actorUser(who.actor);
    if (user === undefined) return refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
    const place = await lockedPlace(tx, org, recordId, "share");
    if (place === undefined) return noSuchRecord();
    if (place.version !== copy.baseVersion) {
      return refusal(
        ["copy", "version"],
        "version_conflict",
        "The record changed here since the plan was made: plan again.",
      );
    }
    const [waiting] = await listPendingChangesIn(tx, org, { recordId });
    const earlier = waiting?.request.sync;
    if (waiting !== undefined && earlier !== undefined) {
      const same = earlier.setId === copy.sync.setId && earlier.from === copy.sync.from;
      if (same && earlier.hash === copy.sync.hash) return { ok: true, value: "waiting" };
      // The other install's version moved on: its older copy is taken back.
      if (same && waiting.proposedBy === user) {
        await decidePendingChange(tx, org, waiting.id, {
          state: "withdrawn",
          decidedBy: user,
          reason: SYNC_REPLACED,
        });
      }
    }
    if (await syncCopyRejected(tx, org, recordId, copy.baseVersion, copy.sync.hash)) {
      return { ok: true, value: "rejected" };
    }
    if (await pendingRequestTooLarge(tx, copy.draft, {}, proposalByteLimit, undefined, copy.sync)) {
      return proposalTooLarge(["copy", "content"]);
    }
    const saved = await storeProposal(tx, who, {
      organizationId: org,
      id: randomUUID(),
      recordId,
      baseVersion: copy.baseVersion,
      draft: copy.draft,
      options: {},
      reason: copy.reason,
      proposedBy: user,
      sync: copy.sync,
    });
    return { ok: true, value: saved === undefined ? "busy" : "waiting" };
  }

  /**
   * `run` for a write of a record that the approval step may hold
   * (`heldForReview`); one that says it changed nothing is never held.
   */
  function heldRun<T extends object>(
    operation: string,
    context: unknown,
    recordId: RecordId,
    work: (tx: Queryable, who: Who) => Promise<ServiceResult<T>>,
  ): Promise<ServiceResult<T>> {
    return run(operation, context, async (tx, who) => {
      const result = await work(tx, who);
      if (!result.ok || ownValue(result.value, "changed") === false) return result;
      return (await heldForReview(tx, who.organizationId, recordId)) ?? result;
    });
  }
  // One scan queue for every kind of file (S-040): assets', accessions' and logos'.
  const scanQueue =
    options.scanner === undefined || options.files === undefined
      ? undefined
      : fileScanQueue(db, options.files, options.scanner, {
          ...options.scanQueue,
          ...(onError === undefined ? {} : { onError }),
        });
  const fileWarning = (code: string): void => {
    onError?.(Object.assign(new Error(code), { code }), "files");
  };

  /**
   * An EAD original's virus scan before it is kept (S-074, D-142): with no
   * scanner set up, `not_scanned` (as every file stored then, D-113);
   * otherwise clean, or refused: too large for the scanner, infected (never
   * stored), or no answer (try again).
   */
  async function scanOriginal(
    content: Uint8Array,
  ): Promise<
    ServiceResult<
      { readonly state: "clean"; readonly at: Date } | { readonly state: "not_scanned" }
    >
  > {
    const scanner = options.scanner;
    if (scanner === undefined) return { ok: true, value: { state: "not_scanned" } };
    if (content.byteLength > scanner.maxBytes) {
      return refusal(
        ["content"],
        "too_large_to_scan",
        "This file is larger than the virus scanner takes, so it can't be imported.",
      );
    }
    let verdict: Awaited<ReturnType<typeof scanner.scan>>;
    try {
      verdict = await scanner.scan(
        Readable.from([Buffer.from(content.buffer, content.byteOffset, content.byteLength)]),
        content.byteLength,
      );
    } catch {
      verdict = { ok: false, failure: "unavailable" };
    }
    if (!verdict.ok) {
      return refusal(
        ["content"],
        "scan_failed",
        "The file couldn't be scanned for viruses just now, so nothing was imported. Try again.",
      );
    }
    if (verdict.verdict === "infected") {
      return refusal(
        ["content"],
        "infected_file",
        "The virus scanner found a virus in this file, so nothing was imported and the file wasn't kept.",
      );
    }
    return { ok: true, value: { state: "clean", at: clock() } };
  }

  /** An EAD original received into the files store, waiting to be placed (S-075). */
  interface ReceivedOriginal {
    readonly store: FileStore;
    readonly file: ReceivedFile;
    readonly prior: PlaceCheck | undefined;
  }

  /**
   * Receives an EAD original into the files store's temporary folder, when
   * a store is set up (S-075, D-142): hashed and counted there as any
   * upload, and inspected before the import's transaction so nothing is
   * hashed under the organization's file lock. Undefined with no store.
   * The caller discards the temporary file when the import is over.
   */
  async function receiveOriginal(
    organizationId: OrganizationId,
    content: Uint8Array,
  ): Promise<ServiceResult<ReceivedOriginal | undefined>> {
    const store = options.files;
    if (store === undefined) return { ok: true, value: undefined };
    const got = await store.receive(
      organizationId,
      Readable.from([Buffer.from(content.buffer, content.byteOffset, content.byteLength)]),
      { declaredBytes: content.byteLength },
    );
    if (!got.ok) {
      switch (got.code) {
        case "disk_full":
          return refusal(["content"], "disk_full", "The server is running out of disk space.");
        case "quota_exceeded":
          return refusal(
            ["content"],
            "quota_exceeded",
            "Your organization has used all its space for files.",
          );
        default:
          return refusal(
            ["content"],
            "file_too_large",
            "The file is larger than this server keeps.",
          );
      }
    }
    const prior = await store.inspect(got.file).catch(() => undefined);
    return { ok: true, value: { store, file: got.file, prior } };
  }

  /**
   * Places an EAD import's original in the files store, in the import's
   * transaction (S-075, D-142), as an upload is placed (`attachFile`):
   * under the organization's file lock, a copy the purge had trashed
   * brought back (logged), the organization's total checked when the
   * content is new, its scan queued as any upload's, and the bytes placed
   * last. The import's row (`in_store`) then names the content for good,
   * so the purge never takes it. A refusal rolls the import back.
   */
  async function keepInStore(
    tx: Queryable,
    who: Who,
    original: ReceivedOriginal,
  ): Promise<ServiceRefusal | undefined> {
    const { store, file, prior } = original;
    if (file.organizationId !== who.organizationId) {
      return refusal(
        ["content"],
        "wrong_organization",
        "The file was received for another organization.",
      );
    }
    await lockOrganizationFiles(tx, who.organizationId);
    const back = await store.restoreFromTrash(who.organizationId, file.sha256);
    if (back !== "none") {
      const user = who.actor.startsWith("user:") ? who.actor.slice(5) : "";
      await insertSystemEvent(tx, {
        actorId: isUserId(user) ? user : null,
        kind: "files_restored",
        files: 1,
        bytes: file.size,
      });
    }
    if (!(await organizationHasContent(tx, who.organizationId, file.sha256))) {
      const used = await organizationFileBytes(tx, who.organizationId);
      if (used + file.size > store.maxOrganizationBytes) {
        return refusal(
          ["content"],
          "quota_exceeded",
          "Your organization has used all its space for files.",
        );
      }
    }
    if (scanQueue !== undefined) await queueScan(tx, who.organizationId, file.sha256);
    await store.place(file, prior);
    await store.touch(who.organizationId, file.sha256);
    return undefined;
  }

  /** Whether the actor may make a top-level archival unit at the working site (an import's top). */
  async function mayImportHere(access: RecordAccess, who: Who): Promise<Refusal | undefined> {
    if (who.siteId !== null && !(await access.worksOn(who.siteId))) {
      return unknownSite(["context", "siteId"]);
    }
    return access.intoPlace(
      positionOf({ kind: "archival_unit", parentId: null, siteId: who.siteId }),
      createPermissions("archival_unit"),
      false,
    );
  }

  /** S-097c: an import's original that a system manager removed. */
  function originalRemoved(): ServiceRefusal {
    return refusal(
      ["importId"],
      "original_removed",
      "A system manager removed this import's original file. The import is still recorded.",
    );
  }

  /** Refused (`not_permitted`) unless the actor is an active system manager. */
  async function onlySystemManagers(tx: Queryable, who: Who): Promise<ServiceRefusal | undefined> {
    const access = await readAccess(tx, who.organizationId, who.actor);
    if (!access.ok) return access;
    return access.value.systemManager
      ? undefined
      : refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
  }

  /**
   * `createRecord`'s work in the caller's transaction: makes the record from
   * `draftInput` with its identifiers, under every check `createRecord`
   * makes (T-059c2's import makes each unit this way). `allowed` is the
   * actor's access when the caller already read it in this transaction.
   */
  async function createOne(
    tx: Queryable,
    who: Who,
    draftInput: unknown,
    identifiers: unknown,
    reason: string | undefined,
    access?: RecordAccess,
    /**
     * The new record's ID, given only by a copy from another install
     * (T-162c2b2, D-365): the record of that ID there, or by a save that
     * may be tried again (S-1463). Never from a person.
     */
    givenId?: RecordId,
  ): Promise<ServiceResult<SavedRecord>> {
    const draft = readDraft(draftInput, who.organizationId, "create");
    if (!draft.ok) return draft;
    // A new record joins the site the person is working in (D-074); a
    // draft may name that site, never another.
    const namedSite = own(draft.value, "siteId");
    if (namedSite !== undefined && namedSite !== who.siteId) {
      return refusal(["siteId"], "wrong_site", "A new record joins the site you are working in.");
    }
    const stamp = now();
    if (!stamp.ok) return stamp;
    const valid = validateRecord({
      fields: {},
      ...contentOf(draft.value),
      ...(who.siteId === null ? {} : { siteId: who.siteId }),
      id: givenId ?? newRecordId(),
      organizationId: who.organizationId,
      createdAt: stamp.value,
      updatedAt: stamp.value,
    });
    if (!valid.ok) return valid;
    // Calculated fields fill themselves (T-194, D-612).
    const record = await withCalculatedFields(tx, valid.value);
    // Who may make it, where it goes (T-041), before any record is locked.
    const allowed: ServiceResult<RecordAccess> =
      access === undefined ? await accessFor(tx, who) : { ok: true, value: access };
    if (!allowed.ok) return allowed;
    // The working site must be one they have a role on (D-074): any
    // other is answered as a site that doesn't exist.
    if (who.siteId !== null && !(await allowed.value.worksOn(who.siteId))) {
      return unknownSite(["context", "siteId"]);
    }
    // The arrangement lock before the parent is locked and checked (D-065);
    // an item filed in a collection too (D-373).
    if (filedUnder(record) !== undefined) {
      await lockArrangement(tx, who.organizationId);
    }
    const denied = await allowed.value.intoPlace(
      positionOf(record),
      createPermissions(record.kind),
      false,
    );
    if (denied) return denied;
    // Links to records the actor can't view: as links to none (D-072).
    const hiddenLinks = await allowed.value.hiddenAmong(addedLinks(record));
    const problems = await recordCheckIssues(tx, record, undefined, {
      messages: "own",
      identifierFields: false,
      hiddenLinks,
    });
    if (problems.length > 0) return { ok: false, issues: problems };
    // Its identifiers are saved before version 1 is written, so the
    // version holds them (S-061).
    const inserted = await insertRecord(
      tx,
      record,
      {
        actor: who.actor,
        ...(reason === undefined ? {} : { reason }),
      },
      identifiers === undefined
        ? undefined
        : () => saveIdentifierSet(tx, who.organizationId, record.id, identifiers, new Set(), true),
    );
    if (!inserted.ok) return inserted;
    const fieldProblems = await identifierFieldProblems(tx, record);
    if (fieldProblems.length > 0) return { ok: false, issues: fieldProblems };
    const terms = await refreshTerms(tx, who.organizationId, record.id);
    if (terms) return terms;
    return { ok: true, value: Object.freeze({ record, version: 1, changed: true }) };
  }

  // T-067f1 files signed deeds through the accession file steps.
  const files = fileOperations(
    db,
    run,
    (tx, who, recordId, rowLock, all, any) =>
      mayChange(tx, { ...who, siteId: null, sessionId: null }, recordId, rowLock, all, any),
    options.files,
    clock,
    options.thumbnails,
    options.thumbnailLimits,
    options.thumbnailsEnabled,
    scanQueue,
    fileWarning,
    // Deciding a held file change changes what the public sees (S-082).
    (tx, who, recordId) => publicChangeRefused(tx, who, recordId, "publish"),
  );
  const eadJobs = createEadImportJobs({ clock });

  /** How often (in units) an import checks that its session is still live. */
  const EAD_SESSION_CHECK_EVERY = 250;

  /**
   * The import (see importEad), with hooks for the background job (S-097b,
   * D-197): its stage, its progress, a cancel checked between units, and
   * the cap on units.
   */
  /** A background import; whoever started it hears how it ended, unless they stopped it (T-202d). */
  async function importEadAndTell(
    context: unknown,
    checked: CheckedImportInput,
    hooks: EadImportHooks,
  ): Promise<ServiceResult<EadImportDone>> {
    const done = await importEadChecked(context, checked, hooks);
    if (done.ok || !done.issues.some((i) => i.code === "cancelled")) {
      await composed.noteImport(context, {
        what: "ead",
        ok: done.ok,
        ...(done.ok ? { made: done.value.created } : {}),
      });
    }
    return done;
  }

  async function importEadChecked(
    context: unknown,
    checked: CheckedImportInput,
    hooks: EadImportHooks = {},
  ): Promise<ServiceResult<EadImportDone>> {
    // Who may import, and with a live session, before the scanner is
    // asked anything (S-074); both are checked again in the import's own
    // transaction below.
    const may = await run("mayImportEad", context, async (tx, who) => {
      const allowed = await accessFor(tx, who, "read");
      if (!allowed.ok) return allowed;
      if (checked.sessionId !== undefined) {
        const user = who.actor.startsWith("user:") ? who.actor.slice(5) : undefined;
        if (user === undefined || !(await sessionIsUsable(tx, checked.sessionId, user))) {
          return refusal([], "no_session", "Sign in again.");
        }
      }
      const denied = await mayImportHere(allowed.value, who);
      return denied ?? { ok: true as const, value: who.organizationId };
    });
    if (!may.ok) return may;
    // The original is kept, so it is scanned first, outside any
    // transaction (S-074, D-142): infected or unanswered, nothing is
    // imported and nothing stored.
    hooks.stage?.("scanning");
    const scan = await scanOriginal(checked.content);
    if (!scan.ok) return scan;
    // With a files store, the original also goes there (S-075): received
    // into a temporary file now, placed last in the import's transaction.
    const received = await receiveOriginal(may.value, checked.content);
    if (!received.ok) return received;
    const original = received.value;
    hooks.stage?.("planning");
    /** Whether the session the import was started from is still this person's and live. */
    const sessionLive = async (tx: Queryable, who: Who): Promise<boolean> => {
      if (checked.sessionId === undefined) return true;
      const user = who.actor.startsWith("user:") ? who.actor.slice(5) : undefined;
      return user !== undefined && (await sessionIsUsable(tx, checked.sessionId, user));
    };
    const imported = await run("importEad", context, async (tx, who) => {
      const allowed = await accessFor(tx, who);
      if (!allowed.ok) return allowed;
      // The upload may have taken minutes: still this person's live
      // session (S-060b, as attachFile; the person's row is held by now).
      if (checked.sessionId !== undefined) {
        const user = who.actor.startsWith("user:") ? who.actor.slice(5) : undefined;
        if (user === undefined || !(await sessionIsUsable(tx, checked.sessionId, user))) {
          return refusal([], "no_session", "Sign in again.");
        }
      }
      const denied = await mayImportHere(allowed.value, who);
      if (denied) return denied;
      // Read and planned before the lock is taken: it costs a second or two
      // for a large file, and everyone else's arrangement work waits on the lock.
      const planned = await planFromInput(
        tx,
        who.organizationId,
        checked,
        hooks.maxUnits ?? MAX_EAD_IMPORT_UNITS,
      );
      if (!planned.ok) return planned;
      // One import at a time per organization, so "imported before?" holds
      // until COMMIT; units are made under it anyway (D-065).
      await lockArrangement(tx, who.organizationId);
      const earlier = await findEadImports(tx, who.organizationId, checked.sha256);
      if (earlier.length > 0 && checked.asCopy !== true) {
        // S-097c: say so when every earlier import's units were deleted since.
        return refusal(
          ["content"],
          "already_imported",
          earlier.every((e) => e.topRecordId === null)
            ? "This file was imported before, and the units it made have been deleted since. Import it as a new copy to make them again."
            : "This file was imported before. Import it as a new copy to make its units again.",
        );
      }
      const plan = planned.value.plan;
      if (plan.report.blocked) return { ok: false, issues: blockedIssues(plan) };
      // From here on this transaction only makes units of this template, and
      // any refusal rolls it back whole (S-122, D-841).
      await beginManyRecords(tx, who.organizationId, planned.value.template.key);
      hooks.stage?.("making");
      hooks.progress?.(0, plan.units.length);
      const ids: RecordId[] = [];
      const staffOnlyRecordIds: RecordId[] = [];
      for (const [index, unit] of plan.units.entries()) {
        // A person's cancel rolls the whole import back (all or nothing).
        if (hooks.cancelled?.() === true) {
          return refusal([], "cancelled", "The import was stopped, and nothing was made.");
        }
        // A background import runs for minutes after its request was
        // answered: the session that started it must still be live, or it
        // rolls back (MT1, with S-060b's rule for uploads).
        if (index > 0 && index % EAD_SESSION_CHECK_EVERY === 0 && !(await sessionLive(tx, who))) {
          return refusal([], "no_session", "Sign in again.");
        }
        const parentId = unit.parent === null ? undefined : ids[unit.parent];
        if (unit.parent !== null && parentId === undefined) {
          return refusal(["units", index], "unreadable", "The file's arrangement can't be read.");
        }
        const draft = {
          kind: "archival_unit",
          templateKey: planned.value.template.key,
          level: unit.level,
          title: unit.title,
          fields: unit.fields,
          ...(parentId === undefined ? {} : { parentId }),
        };
        const identifiers =
          unit.identifiers.length === 0
            ? undefined
            : {
                current: unit.identifiers.map((id, i) => ({ ...id, primary: i === 0 })),
                former: [],
              };
        const made = await createOne(tx, who, draft, identifiers, "EAD import", allowed.value);
        if (!made.ok) {
          return {
            ok: false,
            issues: made.issues.map((i) => issue(["units", index, ...i.path], i.code, i.message)),
          };
        }
        ids.push(made.value.record.id);
        hooks.progress?.(ids.length, plan.units.length);
        if (unit.staffOnly) staffOnlyRecordIds.push(made.value.record.id);
      }
      const [topRecordId] = ids;
      if (topRecordId === undefined) {
        return refusal(["content"], "unreadable", "The file holds no units.");
      }
      // The original into the files store first (S-075): its total is
      // checked before the import's row names the content.
      // And once more before anything is kept.
      if (!(await sessionLive(tx, who))) return refusal([], "no_session", "Sign in again.");
      hooks.stage?.("keeping");
      if (original !== undefined) {
        const kept = await keepInStore(tx, who, original);
        if (kept) return kept;
      }
      const importId = await insertEadImport(tx, {
        organizationId: who.organizationId,
        fileId: storedFileId(plan.report.fileId),
        sha256: checked.sha256,
        content: checked.content,
        originalName: checked.fileName,
        unitCount: ids.length,
        topRecordId,
        staffOnlyRecordIds,
        asCopy: checked.asCopy === true,
        createdBy: who.actor,
        scan: scan.value,
        inStore: original !== undefined,
      });
      return {
        ok: true,
        value: Object.freeze({
          importId,
          topRecordId,
          created: ids.length,
          staffOnly: staffOnlyRecordIds.length,
        }),
      };
    }).finally(() => original?.store.discard(original.file).catch(() => undefined));
    if (imported.ok && original !== undefined) scanQueue?.kick();
    return imported;
  }

  /**
   * The staff finding aid of an archival unit and the units below it the
   * person may view (T-059b), as `findingAidFromUnits` makes it for staff:
   * what the EAD export writes, and with `topOnly` the top unit alone, what
   * the MARC export writes (T-135a). The caller turns a statement timeout
   * (57014) into `exportTimeout()`.
   */
  async function staffFindingAid(
    tx: Queryable,
    who: Who,
    recordId: RecordId,
    topOnly: boolean,
  ): Promise<ServiceResult<{ made: EadExport; units: number; notices: Issue[] }>> {
    // Bounded like search (T-059b's review): every statement, and the
    // whole read, stop after EAD_EXPORT_TIME_LIMIT_MS.
    await tx.rows(
      sql`SELECT set_config('statement_timeout', ${String(EAD_EXPORT_TIME_LIMIT_MS)}, true)`,
    );
    const until = Date.now() + EAD_EXPORT_TIME_LIMIT_MS;
    const allowed = await mayChange(tx, who, recordId, "share", []);
    if (!allowed.ok) return allowed;
    if (allowed.place.kind !== "archival_unit") {
      return refusal(
        ["recordId"],
        "not_archival_unit",
        topOnly
          ? "Only an archival unit (a fonds, series, collection, file or item) can be exported as MARC."
          : "Only an archival unit (a fonds, series, collection, file or item) can be exported as EAD.",
      );
    }
    const unitTree = await findingAidUnitIds(tx, who.organizationId, recordId);
    // The MARC record describes the top unit alone (T-135a).
    const unitRows = topOnly ? unitTree.filter((r) => r.id === recordId) : unitTree;
    // Items filed in the units: the first MAX_STAFF_FINDING_AID_ITEMS, the
    // rest left out with a note (S-379); units are always kept.
    const itemList =
      topOnly || unitRows.length > MAX_STAFF_FINDING_AID_UNITS
        ? { items: [], leftOut: false }
        : await findingAidItemIds(tx, who.organizationId, unitRows, MAX_STAFF_FINDING_AID_ITEMS);
    const rows = [...unitRows, ...itemList.items].sort(
      (a, b) => a.depth - b.depth || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    if (unitRows.length > MAX_STAFF_FINDING_AID_UNITS) {
      return refusal(
        ["recordId"],
        "too_many_units",
        `A finding aid holds at most ${String(MAX_STAFF_FINDING_AID_UNITS)} units; export a unit lower down.`,
      );
    }
    const types = await readIdentifierTypes(tx, who.organizationId);
    const publicTypes = new Set(
      types.ok ? types.value.filter((t) => t.public === true).map((t) => t.key) : [],
    );
    const templates = new Map<string, Awaited<ReturnType<typeof readTemplate>>>();
    const units: EadExportUnit[] = [];
    const notices: Issue[] = [];
    if (itemList.leftOut) {
      notices.push(
        issue(
          [],
          "items_left_out",
          `Only the first ${String(MAX_STAFF_FINDING_AID_ITEMS)} filed items are listed; the rest were left out.`,
        ),
      );
    }
    // Where each unit is (T-133e1, D-290): staff-only, so only in this
    // staff file, and only for units whose storage the person may see.
    const seesStorage =
      allowed.checker.access.systemManager ||
      allowed.checker.access.grants.some(
        (g) => g.scope === null && grantPermissions(g).includes("records.view"),
      );
    const storage = seesStorage
      ? await readStorage(tx, who.organizationId, { lock: false })
      : { levels: undefined, locations: [], moves: [], profiles: [] };
    const storageIndex = indexLocations(
      storage.levels?.definition ?? {
        organizationId: who.organizationId,
        levels: [...DEFAULT_STORAGE_LEVELS],
      },
      storage.locations.map((l) => l.definition),
      storage.profiles.map((p) => p.definition),
    );
    const storageLog = storageIndex.ok
      ? indexMoves(storageIndex.value, storage.moves)
      : storageIndex;
    if (seesStorage && !storageLog.ok) {
      notices.push(
        issue(
          [],
          "storage_unreadable",
          "Where the units are couldn't be read, so no containers were written.",
        ),
      );
    }
    // Each unit's TK and BC Labels and Notices (S-611), as the public
    // finding aid carries them (T-173b); loaded on first use.
    const { readRecordLabels } = await import("@oculus/db/on-demand");
    const { culturalLabelRightsLines } = await import("@oculus/core/cultural-labels");
    const seen = new Set<string>();
    for (const row of rows) {
      if (Date.now() > until) return exportTimeout();
      // Below a unit left out, nothing is placed (findingAidFromUnits).
      if (row.parentId !== undefined && !seen.has(row.parentId)) continue;
      const stored = await readStoredRecord(tx, who.organizationId, row.id);
      // Units, and the items (objects) filed in them below the top, written
      // as item-level components (S-373d, D-373).
      const storedKind = stored?.ok === true ? stored.value.record.kind : undefined;
      if (
        stored?.ok !== true ||
        !(storedKind === "archival_unit" || (storedKind === "object" && row.id !== recordId))
      ) {
        notices.push(
          issue(
            [],
            "unit_unreadable",
            "A unit that can't be read as stored was left out, with everything below it; it needs repair.",
          ),
        );
        continue;
      }
      // A unit, or an item filed below the top (checked just above).
      const record = stored.value.record as Extract<
        CatalogRecord,
        { kind: "archival_unit" | "object" }
      >;
      if (row.id !== recordId) {
        const target = await allowed.checker.target({
          kind: record.kind,
          id: record.id,
          parentId: record.parentId ?? null,
          represents: null,
          siteId: record.siteId ?? null,
        });
        if (!allowed.checker.allows(["records.view"], target)) {
          notices.push(
            issue(
              [],
              "unit_not_visible",
              "A unit you may not view was left out, with everything below it.",
            ),
          );
          continue;
        }
      }
      const key = record.templateKey;
      if (!templates.has(key)) templates.set(key, await readTemplate(tx, who.organizationId, key));
      const template = templates.get(key);
      const defs = new Map(
        template?.ok === true ? template.value.template.fields.map((d) => [d.key, d]) : [],
      );
      const fields: EadExportField[] = [];
      // Each value as core's effective record and public view see it
      // (effective.ts): staff-only unless the public view of this unit
      // holds it as core publishes it. Over-marking is safe; under-marking never.
      // The top unit's inherited values too, only from units the person
      // may view: visibleInherited locks the chain (FOR SHARE) and checks
      // it first, so the entries read next come from that same chain.
      const visible =
        row.id === recordId && record.parentId !== undefined
          ? await visibleInherited(tx, who.organizationId, recordId, allowed.checker)
          : [];
      const visibleFrom = new Set(visible.map((v) => `${v.key}\u0000${v.from}`));
      const entries = await effectiveEntries(tx, who.organizationId, record.id);
      if (entries === undefined) {
        // Can't be checked: its own values go in marked staff-only, nothing inherited.
        notices.push(
          issue(
            [record.id],
            "unit_unchecked",
            "This unit's values couldn't be checked, so its own values are marked staff-only and nothing it inherits is included.",
          ),
        );
      }
      const all: [string, JsonValue, boolean][] =
        entries === undefined
          ? Object.entries(record.fields).map(([k, v]): [string, JsonValue, boolean] => [
              k,
              v,
              false,
            ])
          : entries
              .filter((e) => e.own || visibleFrom.has(`${e.key}\u0000${e.from}`))
              .map((e): [string, JsonValue, boolean] => [
                e.key,
                e.value as JsonValue,
                e.visibility === "public",
              ]);
      for (const [fieldKey, value, publicEffective] of all) {
        const def = defs.get(fieldKey);
        const shown = publicEffective && def?.visibility === "public" && valueFitsField(value, def);
        // S-238 (D-482): a link to agent records in a public field, written as
        // creators named by each record's own kind. Record links are never
        // "public" in the effective view (D-045), so each link is checked
        // here: only an agent the public can see goes into origination.
        const agentLinks =
          def?.kind === "record_link" &&
          def.visibility === "public" &&
          (def.recordKinds ?? []).length > 0 &&
          (def.recordKinds ?? []).every((k) => k === "agent") &&
          valueFitsField(value, def)
            ? await agentLinksOf(tx, who.organizationId, value)
            : [];
        fields.push({
          key: fieldKey,
          label: def?.label ?? fieldKey,
          kind: def?.kind ?? "text",
          value,
          staffOnly: agentLinks.length > 0 ? false : !shown,
          ...(def?.options === undefined ? {} : { options: def.options }),
          ...(def?.subfields === undefined ? {} : { subfields: def.subfields }),
          ...(agentLinks.length === 0 ? {} : { agentLinks }),
        });
      }
      seen.add(record.id);
      const labelLines = culturalLabelRightsLines(
        (await readRecordLabels(tx, who.organizationId, record.id)).labels,
      );
      units.push({
        id: record.id,
        ...(row.id === recordId || record.parentId === undefined
          ? {}
          : { parentId: record.parentId }),
        level: record.kind === "archival_unit" ? record.level : "item",
        title: record.title,
        fields,
        ...(labelLines.length === 0 ? {} : { culturalLabelLines: labelLines }),
        ...(storageLog.ok &&
        (allowed.checker.access.systemManager ||
          (record.siteId !== undefined &&
            holdsForWholeCatalog(allowed.checker.access, "records.view", record.siteId)))
          ? { containers: containerTrail(storageLog.value, record.id) }
          : {}),
      });
    }
    const made = findingAidFromUnits(recordId, units, {
      audience: "staff",
      publicIdentifierTypes: publicTypes,
    });
    if (!made.ok) return made;
    // What was left out is said in the file itself, too (S-379).
    const note = itemList.leftOut
      ? notices.find((n) => n.code === "items_left_out")?.message
      : undefined;
    const noted: EadExport =
      note === undefined
        ? made.value
        : {
            ...made.value,
            findingAid: {
              ...made.value.findingAid,
              header: {
                ...made.value.findingAid.header,
                notes: [...made.value.findingAid.header.notes, note],
              },
            },
          };
    return { ok: true, value: { made: noted, units: units.length, notices } };
  }

  /**
   * What keeps a record from the public and wouldn't come with a copy of it
   * (S-1674): the NAGPRA mark, a cultural protocol of its own, and an import's
   * staff-only mark nobody has confirmed. A copy holds the same words and
   * could be published, so such a record isn't duplicated. Said in words only
   * to someone who may see the mark (D-602, D-188).
   */
  async function copyWouldUnguard(
    tx: Queryable,
    who: Who,
    recordId: RecordId,
    allowed: { readonly place: RecordPlace; readonly checker: RecordAccess },
  ): Promise<ServiceRefusal | undefined> {
    const org = who.organizationId;
    const { hidingProtocolsAbove, readNagpraMark, readRecordProtocol } =
      await import("@oculus/db/on-demand");
    const marked = (await readNagpraMark(tx, org, recordId)) !== undefined;
    const imported = await staffOnlyReviewPending(tx, org, recordId);
    const protocol = await readRecordProtocol(tx, org, recordId);
    const hides =
      protocol !== undefined &&
      (await hidingProtocolsAbove(tx, org, recordId, null)).includes(protocol.protocolId);
    if (!marked && !imported && !hides) return undefined;
    const target = await allowed.checker.target({ ...allowed.place, id: recordId });
    const may = (any: readonly Permission[]) => allowed.checker.allows(any, target);
    const no = (message: string) => refusal(["recordId"], "not_duplicable", message);
    if (hides) {
      return no(
        "A cultural protocol keeps this record from the public, and a copy wouldn't be under it. Make a new record instead, and set the protocol on it first.",
      );
    }
    if (imported && may([...editPermissions(allowed.place.kind), "records.publish"])) {
      return no(
        "The file this record was imported from marked it staff-only, and a copy wouldn't carry that mark. Make a new record instead.",
      );
    }
    if (marked && may(["nagpra.view"])) {
      return no(
        "This record is marked as possibly NAGPRA-related, and a copy wouldn't carry that mark. Make a new record instead, and mark it first.",
      );
    }
    return no("This record can't be duplicated. Ask a system manager.");
  }

  // The composed service, for the operations that read through others'
  // (a report over accessions, donors or loans, T-143d): set just below.
  const composed: RecordService = Object.freeze({
    async duplicateRecord(context, recordId) {
      return run("duplicateRecord", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        // Read as readRecord reads it: one the person can't see answers like a missing one.
        const allowed = await mayChange(tx, who, recordId, "share", []);
        if (!allowed.ok) return allowed;
        const stored = await readStoredRecord(tx, who.organizationId, recordId);
        if (stored === undefined) return noSuchRecord();
        if (!stored.ok) {
          return refusal(
            ["recordId"],
            "unreadable_record",
            "The stored record no longer reads as a valid record; it needs repair.",
          );
        }
        const record = stored.value.record;
        if (record.kind === "digital_asset") {
          return refusal(
            ["recordId"],
            "not_duplicable",
            "A file's record isn't duplicated: its file is what it is. Upload the file again instead.",
          );
        }
        const guarded = await copyWouldUnguard(tx, who, recordId, allowed);
        if (guarded) return guarded;
        const template = await readTemplate(tx, who.organizationId, record.templateKey);
        if (template?.ok !== true) {
          return refusal(
            ["recordId"],
            "unreadable_template",
            "This record's template can't be read now.",
          );
        }
        // Identifiers must stay unique: none is copied.
        const identifierKeys = new Set(
          template.value.template.fields.filter((f) => f.kind === "identifier").map((f) => f.key),
        );
        const fields = Object.fromEntries(
          Object.entries(record.fields).filter(([key]) => !identifierKeys.has(key)),
        );
        const draft: Record<string, unknown> = {
          kind: record.kind,
          title: record.title,
          templateKey: record.templateKey,
          fields,
        };
        if (record.recordTypeKey !== undefined) draft.recordTypeKey = record.recordTypeKey;
        if (record.kind === "archival_unit") {
          draft.level = record.level;
          if (record.parentId !== undefined) draft.parentId = record.parentId;
        }
        // A copy of an item is filed in the same collection (D-373).
        if (record.kind === "object" && record.parentId !== undefined) {
          draft.parentId = record.parentId;
        }
        if (record.kind === "agent") draft.agentType = record.agentType;
        if (record.kind === "place" && record.coordinates !== undefined) {
          draft.coordinates = record.coordinates;
        }
        return createOne(tx, who, draft, undefined, undefined);
      });
    },

    async createRecord(context, draftInput, createOptions) {
      return run("createRecord", context, async (tx, who) => {
        const opts = readOptions(createOptions, ["identifiers", "reason", "newId"]);
        if (!opts.ok) return opts;
        const reason = readReason(opts.value);
        if (!reason.ok) return reason;
        const newId = own(opts.value, "newId");
        return createOne(
          tx,
          who,
          draftInput,
          own(opts.value, "identifiers"),
          reason.value,
          undefined,
          isRecordId(newId) ? newId : undefined,
        );
      });
    },

    async updateRecord(context, recordId, draftInput, updateOptions) {
      return run("updateRecord", context, async (tx, who) => {
        const result = await updateRecordIn(tx, who, recordId, draftInput, updateOptions);
        if (!result.ok) return result;
        // A save that wrote nothing has nothing to hold for review (S-086b1):
        // it answers `changed: false` as it does with the step off, one that
        // sent the numbers the record already has too (S-1672).
        if (!result.value.changed) return result;
        return (await heldForReview(tx, who.organizationId, recordId)) ?? result;
      });
    },

    async updateRecordWith(context, recordId, edit, updateOptions) {
      return run("updateRecordWith", context, async (tx, who) => {
        const org = who.organizationId;
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        if (!isPlainObject(updateOptions)) {
          return refusal(["options"], "invalid_options", "The options are an object.");
        }
        const opts = readOptions(updateOptions, [
          "expectedVersion",
          "identifiers",
          "confirmDropped",
          "confirmTemplateMove",
          "reason",
        ]);
        if (!opts.ok) return opts;
        const named = own(opts.value, "expectedVersion") !== undefined;
        const expected: ServiceResult<number | undefined> = named
          ? readExpectedVersion(opts.value)
          : { ok: true, value: undefined };
        if (!expected.ok) return expected;
        // Who may edit it, first: nothing of the record is read into an
        // edit, or answered, for anyone else (the independent review of
        // S-423: a draft's own limits, refused before `updateRecordIn`'s
        // permission check, would otherwise tell what a hidden record
        // holds). `updateRecordIn` checks again under its locks.
        const allowed = await accessFor(tx, who);
        if (!allowed.ok) return allowed;
        const place = await readRecordPlace(tx, org, recordId);
        if (place === undefined) return noSuchRecord();
        const denied = await allowed.value.onRecord(
          {
            kind: place.kind,
            id: recordId,
            parentId: place.parentId,
            represents: place.represents,
            siteId: place.siteId,
          },
          [],
          editPermissions(place.kind),
        );
        if (denied) return denied;
        // Read without a lock: `updateRecordIn` locks the row and refuses
        // the save unless it is still at `expectedVersion`, so a draft made
        // from an older version is never saved.
        const stored = await readStoredRecord(tx, org, recordId);
        if (stored === undefined) return noSuchRecord();
        if (!stored.ok) {
          return refusal(
            ["recordId"],
            "unreadable_record",
            "The stored record no longer reads as a valid record; it needs repair.",
          );
        }
        if (expected.value !== undefined && stored.value.version !== expected.value) {
          return refusal(
            ["options", "expectedVersion"],
            "version_conflict",
            `The record was saved by someone else since version ${String(expected.value)}; it is now at version ${String(stored.value.version)}. Read it again.`,
          );
        }
        // Without a version named, the one just read (as a read, then a
        // save at the version read, would be).
        const options = named
          ? updateOptions
          : { ...updateOptions, expectedVersion: stored.value.version };
        const made = edit(stored.value.record, stored.value.version);
        if ("issues" in made) return { ok: false, issues: made.issues };
        if (!("draft" in made)) {
          return {
            ok: true,
            value: Object.freeze({
              record: stored.value.record,
              version: stored.value.version,
              changed: false,
            }),
          };
        }
        const result = await updateRecordIn(tx, who, recordId, made.draft, options);
        if (!result.ok) return result;
        // As `updateRecord` (S-086b1): nothing written, nothing to hold.
        if (!result.value.changed) return result;
        return (await heldForReview(tx, org, recordId)) ?? result;
      });
    },

    async proposeRecordChange(context, recordId, draftInput, proposeOptions) {
      return run(
        "proposeRecordChange",
        context,
        async (tx, who): Promise<ServiceResult<PendingChange>> => {
          const org = who.organizationId;
          if (!isRecordId(recordId)) {
            return refusal(
              ["recordId"],
              "invalid_id",
              "A record ID is a lowercase version 4 UUID.",
            );
          }
          const opts = readOptions(proposeOptions, [
            "expectedVersion",
            "identifiers",
            "confirmDropped",
            "confirmTemplateMove",
            "reason",
          ]);
          if (!opts.ok) return opts;
          const expected = readExpectedVersion(opts.value);
          if (!expected.ok) return expected;
          const reason = readReason(opts.value);
          if (!reason.ok) return reason;
          if (
            reason.value !== undefined &&
            (reason.value.length < 1 || reason.value.length > 2000)
          ) {
            return refusal(
              ["options", "reason"],
              "invalid_reason",
              "A reason is 1 to 2,000 characters.",
            );
          }
          const draft = readDraft(draftInput, org, "update");
          if (!draft.ok) return draft;
          const options: Record<string, unknown> = {};
          for (const key of ["identifiers", "confirmDropped", "confirmTemplateMove"]) {
            const value = own(opts.value, key);
            if (value !== undefined) options[key] = value;
          }
          // S-086 item 6: the stored request's cap (0121), said plainly
          // rather than met as the database's refusal.
          if (await pendingRequestTooLarge(tx, draft.value, options, proposalByteLimit)) {
            return proposalTooLarge(["draft"]);
          }
          if (!(await approvalRequired(tx, org))) {
            return refusal(
              [],
              "no_review_step",
              "This organization doesn't review changes before they are published: save it directly.",
            );
          }
          // The save itself, tried as the proposer and undone: a proposal is
          // only what its proposer could have saved (the edit permission, the
          // version, every check of the draft, and the moves, links and
          // inherited values a person may make only where they can see,
          // S-020). Approval runs it again as the approver, under its own
          // locks: that is the check that counts.
          await tx.execute(sql`SAVEPOINT oculus_proposal`);
          const tried = await updateRecordIn(tx, who, recordId, draft.value, {
            ...opts.value,
          });
          await tx.execute(sql`ROLLBACK TO SAVEPOINT oculus_proposal`);
          await tx.execute(sql`RELEASE SAVEPOINT oculus_proposal`);
          if (!tried.ok) return tried;
          if (!tried.value.changed) {
            return refusal([], "no_change", "This draft changes nothing in the record.");
          }
          // Rolling back to the savepoint let go of the locks the try took.
          // The row again, so the record is at the version tried, and in
          // the state read below, when the proposal is stored.
          const held = await lockedPlace(tx, org, recordId, "share");
          if (held === undefined) return noSuchRecord();
          if (held.version !== expected.value) return retryRefusal();
          if (!(await reviewHolds(tx, org, recordId))) {
            return refusal(
              ["recordId"],
              "not_published",
              "Only changes that reach the public are reviewed: save this one directly.",
            );
          }
          const user = actorUser(who.actor);
          if (user === undefined) return refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
          const saved = await storeProposal(tx, who, {
            organizationId: org,
            id: randomUUID(),
            recordId,
            baseVersion: expected.value,
            draft: draft.value,
            options,
            reason: reason.value ?? null,
            proposedBy: user,
          });
          if (saved === undefined) {
            return refusal(
              ["recordId"],
              "already_pending",
              "Another change of this record is waiting for review: it must be approved, rejected or withdrawn first.",
            );
          }
          return { ok: true, value: saved };
        },
      );
    },

    async proposeRecordRestore(context, recordId, version, restoreOptions) {
      return run(
        "proposeRecordRestore",
        context,
        async (tx, who): Promise<ServiceResult<PendingChange>> => {
          const org = who.organizationId;
          if (!isRecordId(recordId)) {
            return refusal(
              ["recordId"],
              "invalid_id",
              "A record ID is a lowercase version 4 UUID.",
            );
          }
          const opts = readOptions(restoreOptions, [
            "expectedVersion",
            "reason",
            "confirmMadePublic",
          ]);
          if (!opts.ok) return opts;
          const expected = readExpectedVersion(opts.value);
          if (!expected.ok) return expected;
          const reason = readReason(opts.value);
          if (!reason.ok) return reason;
          if (
            reason.value !== undefined &&
            (reason.value.length < 1 || reason.value.length > 2000)
          ) {
            return refusal(
              ["options", "reason"],
              "invalid_reason",
              "A reason is 1 to 2,000 characters.",
            );
          }
          if (!(await approvalRequired(tx, org))) {
            return refusal(
              [],
              "no_review_step",
              "This organization doesn't review changes before they are published: restore it directly.",
            );
          }
          // The restore itself, tried as the proposer and undone, as a
          // proposed edit is: the history and edit permissions, the version,
          // and every check a restore makes (what it would move, link to or
          // make public, D-065). What the record would then hold is kept as
          // the proposal's draft, for its readers to compare; approving runs
          // the restore again, as the approver.
          await tx.execute(sql`SAVEPOINT oculus_proposal`);
          const tried = await restoreVersionIn(tx, who, recordId, version, { ...opts.value });
          const restored = tried.ok ? await readStoredRecord(tx, org, recordId) : undefined;
          await tx.execute(sql`ROLLBACK TO SAVEPOINT oculus_proposal`);
          await tx.execute(sql`RELEASE SAVEPOINT oculus_proposal`);
          if (!tried.ok) return tried;
          const held = await lockedPlace(tx, org, recordId, "share");
          if (held === undefined) return noSuchRecord();
          if (held.version !== expected.value) return retryRefusal();
          if (!(await reviewHolds(tx, org, recordId))) {
            return refusal(
              ["recordId"],
              "not_published",
              "Only changes that reach the public are reviewed: restore this one directly.",
            );
          }
          const user = actorUser(who.actor);
          if (user === undefined) return refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
          const confirm = own(opts.value, "confirmMadePublic");
          const restoredDraft = restored?.ok ? restored.value.record : null;
          const options: Record<string, unknown> =
            confirm === undefined ? {} : { confirmMadePublic: confirm };
          // S-086 item 6, for a restore too: the stored request's cap, said
          // plainly. Measured here and not first, as an edit's is: what is
          // stored is the record the restore would leave, known only once
          // the restore was tried (and so only to someone who may make it).
          if (
            await pendingRequestTooLarge(tx, restoredDraft, options, proposalByteLimit, version)
          ) {
            return proposalTooLarge(["version"]);
          }
          const saved = await storeProposal(tx, who, {
            organizationId: org,
            id: randomUUID(),
            recordId,
            baseVersion: expected.value,
            draft: restoredDraft,
            options,
            reason: reason.value ?? null,
            proposedBy: user,
            restoreVersion: version,
          });
          if (saved === undefined) {
            return refusal(
              ["recordId"],
              "already_pending",
              "Another change of this record is waiting for review: it must be approved, rejected or withdrawn first.",
            );
          }
          return { ok: true, value: saved };
        },
      );
    },

    async listPendingChanges(context, listOptions = {}) {
      return run("listPendingChanges", context, async (tx, who) => {
        const after = (listOptions as { readonly after?: unknown } | null)?.after;
        if (after !== undefined && (typeof after !== "string" || !isRecordId(after))) {
          return refusal(
            ["after"],
            "invalid_after",
            "`after` is a change ID from the page before.",
          );
        }
        const allowed = await accessFor(tx, who, "read");
        if (!allowed.ok) return allowed;
        // S-086 item 2: read the queue a batch at a time after the cursor and
        // keep the changes of records the person may edit or publish (a
        // proposal is a whole draft of the record), each batch checked at
        // once with no record locked, until a page is full or the reading
        // stops; `next` goes on where it stopped. Opening a change checks
        // again (`readPendingChange`).
        const shown: PendingChange[] = [];
        let cursor: string | undefined = after;
        let next: string | null = null;
        for (let batch = 0; batch < PENDING_BATCHES_READ; batch += 1) {
          const read = await listPendingChangesIn(tx, who.organizationId, {
            ...(cursor === undefined ? {} : { after: cursor }),
          });
          const visible = await allowed.value.allowedAmongUnlocked(
            [...new Set(read.map((change) => change.recordId as RecordId))],
            [],
            proposalReaders,
          );
          let full = false;
          for (const change of read) {
            cursor = change.id;
            if (!visible.has(change.recordId as RecordId)) continue;
            shown.push(change);
            if (shown.length === PENDING_PAGE) {
              full = true;
              break;
            }
          }
          // More may follow a full page, or a batch that wasn't the queue's last.
          next = full || read.length === MAX_PENDING_LIST ? (cursor ?? null) : null;
          if (full || read.length < MAX_PENDING_LIST) break;
        }
        // A full page whose last change was the queue's last says "more" once
        // more and the page after is empty: cheaper than reading ahead.
        return { ok: true, value: Object.freeze({ changes: Object.freeze(shown), next }) };
      });
    },

    async readPendingChange(context, changeId) {
      return run("readPendingChange", context, async (tx, who) => {
        const change = await readPendingChangeIn(tx, who.organizationId, changeId);
        if (change === undefined) return unknownChange();
        const seen = await mayChange(
          tx,
          who,
          change.recordId as RecordId,
          "share",
          [],
          proposalReaders,
        );
        if (!seen.ok) return unknownChange();
        return { ok: true, value: change };
      });
    },

    async approveRecordChange(context, changeId, decideOptions = {}) {
      return run(
        "approveRecordChange",
        context,
        async (
          tx,
          who,
        ): Promise<
          ServiceResult<{ readonly change: PendingChange; readonly saved: SavedRecord }>
        > => {
          const org = who.organizationId;
          const reason = decisionReason(decideOptions);
          if (!reason.ok) return reason;
          const change = await readPendingChangeIn(tx, org, changeId, { lock: true });
          if (change === undefined) return unknownChange();
          const recordId = change.recordId as RecordId;
          const user = actorUser(who.actor);
          if (user === undefined) return refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
          // Two people's rights are read below, the approver's and the
          // proposer's (S-086a): both user rows first, in ID order, before
          // the arrangement lock or any record row (D-065, D-072), so this
          // can't deadlock with a role change naming the two.
          await lockPeopleForRead(tx, [user, change.proposedBy]);
          // Approving changes what the public sees: the publish permission,
          // looked at first without a row lock (`mayDecide`).
          const early = await mayDecide(tx, who, recordId);
          if (early) return early;
          // Closed because its record changed since it was proposed
          // (S-086b2b, migration 0148): the answer S-086b1 gives an approval
          // of such a change, `version_conflict` with what changed since,
          // as the update itself refused it before changes closed
          // themselves. Nothing is tried or written: the change is decided.
          if (change.state === "closed" && change.decisionReason === "record_changed") {
            const conflict = await versionConflict(tx, org, recordId, change.baseVersion);
            return {
              ok: false,
              issues: [
                issue(
                  ["changeId"],
                  "version_conflict",
                  `The record changed since this change was proposed (from version ${String(change.baseVersion)}), so it can't be applied and was closed. Propose it again from the record as it is now.`,
                ),
              ],
              ...(conflict === undefined ? {} : { conflict }),
            };
          }
          if (change.state !== "pending") return notPending();
          // The proposer's rights as they are now: read here, before any
          // record row is locked ("write", since the update below may take
          // the arrangement lock exclusively), and asked about the record
          // once the update holds its row. Standing rights: the approver's
          // session has unlocked the record's site for the approver, not
          // for the proposer.
          const proposer: Who = {
            organizationId: org,
            actor: `user:${change.proposedBy}`,
            siteId: null,
            sessionId: null,
          };
          const proposerAccess = await accessFor(tx, proposer, "write", true);
          if (!proposerAccess.ok) return proposerLostRights();
          // Where the record is before the change (it may move it). Read
          // without a lock: the update below succeeds only at the version
          // proposed from, so a place read at that version is the place it
          // leaves.
          const from = await readRecordPlace(tx, org, recordId);
          if (from === undefined) return unknownChange();
          // A sync's copy names the other install in the change log whatever
          // the approver writes (S-497).
          const why =
            change.request.sync !== undefined &&
            change.reason !== null &&
            reason.value !== undefined
              ? `${change.reason}. ${reason.value}`.slice(0, 2000)
              : (reason.value ?? change.reason ?? undefined);
          const applied = {
            ...change.request.options,
            expectedVersion: change.baseVersion,
            ...(why === undefined ? {} : { reason: why }),
          };
          // This write is the change's own (migration 0148): any other
          // write of the record would close its waiting change.
          await applyingPendingChange(tx, change.id);
          let saved: ServiceResult<SavedRecord>;
          if (change.request.restore === undefined) {
            saved = await updateRecordIn(tx, who, recordId, change.request.draft, applied);
          } else {
            // A proposed restore (S-086b2b): the restore itself, as the approver.
            const restored = await restoreVersionIn(
              tx,
              who,
              recordId,
              change.request.restore.version,
              applied,
            );
            saved = restored.ok
              ? {
                  ok: true,
                  value: Object.freeze({
                    record: restored.value.record,
                    version: restored.value.version,
                    changed: true,
                  }),
                }
              : restored;
          }
          if (!saved.ok) return saved;
          // The stored terms a sync's copy brought, as when one is saved (D-491).
          if (change.request.sync !== undefined && change.request.sync.terms.length > 0) {
            const { addProposedTerms } = await import("./sync.js");
            await addProposedTerms(tx, org, recordId, change.request.sync.terms);
          }
          // And again under the row lock the update took (a refusal here
          // rolls the update back).
          const denied = await publicChangeRefused(tx, who, recordId, "publish");
          if (denied) return denied;
          // A proposal is only what its proposer could have saved, and still
          // could: someone whose edit rights on this record ended since
          // (a role taken away, the account disabled, the record moved out
          // of their reach) doesn't change it through an approver who
          // wasn't told. The approver can make the change as their own.
          // Asked at the place the record left and the place it is now, as
          // a move asks of whoever makes it (`moveIssues`).
          if (from.version !== change.baseVersion) return retryRefusal();
          const to = await readRecordPlace(tx, org, recordId);
          if (to === undefined) return proposerLostRights();
          for (const place of [from, to]) {
            const refused = await proposerAccess.value.onRecord(
              {
                kind: place.kind,
                id: recordId,
                parentId: place.parentId,
                represents: place.represents,
                siteId: place.siteId,
              },
              proposerMustHold(change),
              editPermissions(to.kind),
            );
            if (refused !== undefined) return proposerLostRights();
          }
          if (
            !(await decidePendingChange(tx, org, change.id, {
              state: "approved",
              decidedBy: user,
              reason: reason.value ?? null,
              appliedVersion: saved.value.version,
            }))
          ) {
            return notPending();
          }
          await applyingPendingChange(tx, "");
          const after = await readPendingChangeIn(tx, org, change.id);
          if (after === undefined) return unknownChange();
          return { ok: true, value: Object.freeze({ change: after, saved: saved.value }) };
        },
      );
    },

    async rejectRecordChange(context, changeId, decideOptions = {}) {
      return run(
        "rejectRecordChange",
        context,
        async (tx, who): Promise<ServiceResult<PendingChange>> => {
          const org = who.organizationId;
          const reason = decisionReason(decideOptions);
          if (!reason.ok) return reason;
          const change = await readPendingChangeIn(tx, org, changeId, { lock: true });
          if (change === undefined) return unknownChange();
          const recordId = change.recordId as RecordId;
          const early = await mayDecide(tx, who, recordId);
          if (early) return early;
          if (change.state !== "pending") return notPending();
          const denied = await publicChangeRefused(tx, who, recordId, "publish");
          if (denied) return denied;
          const user = actorUser(who.actor);
          if (user === undefined) return refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
          if (
            !(await decidePendingChange(tx, org, change.id, {
              state: "rejected",
              decidedBy: user,
              reason: reason.value ?? null,
            }))
          ) {
            return notPending();
          }
          const after = await readPendingChangeIn(tx, org, change.id);
          return after === undefined ? unknownChange() : { ok: true, value: after };
        },
      );
    },

    async withdrawRecordChange(context, changeId) {
      return run(
        "withdrawRecordChange",
        context,
        async (tx, who): Promise<ServiceResult<PendingChange>> => {
          const org = who.organizationId;
          const change = await readPendingChangeIn(tx, org, changeId, { lock: true });
          if (change === undefined) return unknownChange();
          const seen = await mayChange(
            tx,
            who,
            change.recordId as RecordId,
            "share",
            [],
            proposalReaders,
          );
          if (!seen.ok) return unknownChange();
          const user = actorUser(who.actor);
          // Only the person who proposed it takes it back (asked before
          // its state, which is the proposer's and the readers' to know).
          if (user === undefined || user !== change.proposedBy) {
            return refusal([], "not_permitted", NOT_PERMITTED_MESSAGE);
          }
          if (change.state !== "pending") return notPending();
          if (
            !(await decidePendingChange(tx, org, change.id, {
              state: "withdrawn",
              decidedBy: user,
              reason: null,
            }))
          ) {
            return notPending();
          }
          const after = await readPendingChangeIn(tx, org, change.id);
          return after === undefined ? unknownChange() : { ok: true, value: after };
        },
      );
    },

    async saveIdentifiers(context, recordId, identifiers, identifierOptions) {
      return heldRun("saveIdentifiers", context, recordId, async (tx, who) => {
        const org = who.organizationId;
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const opts = readOptions(identifierOptions, [
          "expectedVersion",
          "confirmDropped",
          "reason",
        ]);
        if (!opts.ok) return opts;
        const expected = readExpectedVersion(opts.value);
        if (!expected.ok) return expected;
        const reason = readReason(opts.value);
        if (!reason.ok) return reason;
        const confirmed = readConfirmDropped(opts.value);
        if (!confirmed.ok) return confirmed;
        // The record's row first, as an update does: its place is checked
        // as it stays until COMMIT, and its identifier fields are checked
        // against the new set below and can't change meanwhile. Whoever may
        // change the record may change its numbers: for a digital asset,
        // that includes Scanners (media.attach), as when they make or edit
        // one with its identifiers.
        const allowed = await mayChange(tx, who, recordId, "no_key_update", [], editPermissions);
        if (!allowed.ok) return allowed;
        const stored = await readStoredRecord(tx, org, recordId);
        if (!stored?.ok) {
          return refusal(
            ["recordId"],
            "unreadable_record",
            "The stored record no longer reads as a valid record; it needs repair.",
          );
        }
        // Saved from a stale copy: refused, as an update is (S-061), so an
        // old set of numbers can't silently replace a newer one.
        if (stored.value.version !== expected.value) {
          const conflict = await versionConflict(tx, org, recordId, expected.value);
          return {
            ok: false,
            issues: [
              issue(
                ["options", "expectedVersion"],
                "version_conflict",
                `The record was saved by someone else since version ${String(expected.value)}; it is now at version ${String(stored.value.version)}. Read it again.`,
              ),
            ],
            ...(conflict === undefined ? {} : { conflict }),
          };
        }
        // Its template's versions can't change before COMMIT (0008).
        await lockDefinition(tx, org, "template", stored.value.record.templateKey);
        const saved = await saveIdentifierSet(tx, org, recordId, identifiers, confirmed.value);
        if (!saved.ok) return saved;
        const fieldProblems = await identifierFieldProblems(tx, stored.value.record);
        if (fieldProblems.length > 0) return { ok: false, issues: fieldProblems };
        const unpublishable = await publishedStillPasses(tx, org, recordId, "own");
        if (unpublishable) return unpublishable;
        if (!saved.value.changed) {
          return {
            ok: true,
            value: Object.freeze<SavedIdentifiers>({
              identifiers: saved.value.set,
              version: stored.value.version,
              changed: false,
            }),
          };
        }
        // A change of numbers is the record's next version, holding them
        // (S-061): History shows who changed them and when.
        const stamp = now();
        if (!stamp.ok) return stamp;
        const record = stored.value.record;
        const updated = await updateStoredRecord(
          tx,
          { ...record, updatedAt: later(record.updatedAt, stamp.value) },
          {
            expectedVersion: expected.value,
            actor: who.actor,
            ...(reason.value === undefined ? {} : { reason: reason.value }),
          },
        );
        if (!updated.ok) return updated;
        return {
          ok: true,
          value: Object.freeze<SavedIdentifiers>({
            identifiers: saved.value.set,
            version: updated.value.version,
            changed: true,
          }),
        };
      });
    },

    async restoreVersion(context, recordId, version, restoreOptions) {
      return heldRun("restoreVersion", context, recordId, (tx, who) =>
        restoreVersionIn(tx, who, recordId, version, restoreOptions),
      );
    },

    async mergeAuthorities(context, input) {
      return run(
        "mergeAuthorities",
        context,
        async (tx, who): Promise<ServiceResult<AuthorityMerge>> => {
          const org = who.organizationId;
          const user = actorUser(who.actor);
          if (user === undefined) return notPermitted();
          const opts = readOptions(input, ["keptId", "mergedId", "keptVersion", "mergedVersion"]);
          if (!opts.ok) return opts;
          const keptId = opts.value.keptId;
          const mergedId = opts.value.mergedId;
          if (!isRecordId(keptId) || !isRecordId(mergedId)) {
            return refusal(["keptId"], "invalid_id", "Both records are record IDs.");
          }
          if (keptId === mergedId) {
            return refusal(["mergedId"], "same_record", "A record can't be merged into itself.");
          }
          const versions: number[] = [];
          for (const key of ["keptVersion", "mergedVersion"] as const) {
            const v = opts.value[key];
            if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v >= 2 ** 31 - 1) {
              return refusal([key], "invalid_version", "Name the version you saw of each record.");
            }
            versions.push(v);
          }
          // Both readable, editable authorities of one kind.
          const kept = await mayChange(tx, who, keptId, "no_key_update", ["records.edit"]);
          if (!kept.ok) return kept;
          const merged = await mayChange(tx, who, mergedId, "no_key_update", ["records.edit"]);
          if (!merged.ok) return merged;
          const kinds = ["agent", "place", "event"];
          if (!kinds.includes(kept.place.kind) || kept.place.kind !== merged.place.kind) {
            return refusal(
              ["mergedId"],
              "not_same_kind",
              "Only two people, families or organizations, two places or two events are merged.",
            );
          }

          // An exhibition names its curators by record ID, not as a link in a
          // field (D-316), so the merge can't move them (S-275): refused while
          // one names the merged record, naming no exhibition.
          const curates: ServiceResult<AuthorityMerge> = refusal(
            ["mergedId"],
            "exhibition_curator",
            "An exhibition names it as a curator. Name the kept record there instead first (an exhibition you can't open: ask someone who can), then merge.",
          );
          if (await (await loadMerges()).namedAsCurator(tx, org, mergedId)) return curates;
          // Nor can it move what other tables name by ID (S-341): a loan, an
          // accession's source, a membership, gift, pledge, volunteer log, a
          // collection event, a storage place, an intake, an exit, a
          // deaccession or a use of the collection (S-616). Refused while any does, naming none of them (some
          // are donor or money records the person may not see).
          const namedElsewhere: ServiceResult<AuthorityMerge> = refusal(
            ["mergedId"],
            "named_by_id",
            "A loan, accession, donor's contact details, condition check, scan, membership, gift, pledge, volunteer record, collection event, storage place, intake, exit, deaccession, use of the collection, rights record, request for copies, copy's details or person tagged in a photo names it. Name the kept record there instead first (one you can't open: ask someone who can), then merge.",
          );
          if (await (await loadMerges()).namedOutsideFields(tx, org, mergedId)) {
            return namedElsewhere;
          }

          // The two as the person saw them, before anything is written.
          const keptStored = await readStoredRecord(tx, org, keptId);
          const mergedStored = await readStoredRecord(tx, org, mergedId);
          if (keptStored === undefined || !keptStored.ok || !mergedStored?.ok) {
            return noSuchRecord();
          }
          const conflict = (path: string): ServiceResult<AuthorityMerge> =>
            refusal([path], "version_conflict", "It was changed since you looked: look again.");
          if (keptStored.value.version !== (versions[0] ?? 0)) return conflict("keptVersion");
          if (mergedStored.value.version !== (versions[1] ?? 0)) return conflict("mergedVersion");
          // Every record of the organization that links to the merged one (S-241).
          const linkers = await (
            await loadMerges()
          ).recordsLinkingAnywhere(tx, org, mergedId, keptId);
          if (linkers.length > MAX_MERGED_RECORDS) {
            return refusal(
              ["mergedId"],
              "too_many_links",
              `More than ${String(MAX_MERGED_RECORDS)} records link to it: too many to merge at once.`,
            );
          }
          const reason = "Authority merge: a link moved to the kept record.";
          const held: ServiceResult<AuthorityMerge> = refusal(
            ["mergedId"],
            "review_required",
            "Published records would change, and this organization reviews changes that reach the public: merge it when the step is off, or change those links one by one for review.",
          );
          const changes: MergeChange[] = [];
          const hidden: ServiceResult<AuthorityMerge> = refusal(
            ["mergedId"],
            "links_you_cannot_change",
            "Other records you can't change link to it, so it can't be merged here. Ask a system manager.",
          );
          for (const id of linkers) {
            const stored = await readStoredRecord(tx, org, id);
            if (!stored?.ok) return hidden;
            const fields = replaceLinks(stored.value.record.fields, mergedId, keptId);
            const saved = await updateRecordIn(
              tx,
              who,
              id,
              { ...stored.value.record, fields },
              { expectedVersion: stored.value.version, reason },
            );
            if (!saved.ok) {
              const codes = saved.issues.map((i) => i.code);
              // What the person may not see or change stays unnamed (D-074).
              if (codes.some((c) => c === "unknown_record" || c === "not_permitted")) return hidden;
              return saved;
            }
            if (await reviewHolds(tx, org, id)) {
              return refusal(
                ["mergedId"],
                "review_required",
                "Published records link to it, and this organization reviews changes that reach the public: merge it when the step is off, or change those links one by one for review.",
              );
            }
            changes.push({ recordId: id, version: saved.value.version });
          }
          const keptTemplate = await readTemplate(tx, org, keptStored.value.record.templateKey);
          const hasField = (
            template: typeof keptTemplate,
            key: string,
            kind: string,
            repeatable: boolean,
          ) =>
            template?.ok === true &&
            template.value.template.fields.some(
              (f) => f.key === key && f.kind === kind && f.repeatable === repeatable,
            );
          {
            // Its own links to the merged record go (they'd link to itself),
            // and the merged one's names become variants where it has a list for them.
            const k = keptStored.value.record;
            const m = mergedStored.value.record;
            const fields = withoutLinks(k.fields, mergedId);
            if (hasField(keptTemplate, "variant_names", "text", true)) {
              const list = (v: unknown): string[] =>
                (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]).filter(
                  (x): x is string => typeof x === "string",
                );
              const names = [...list(k.fields.variant_names)];
              for (const n of [m.title, ...list(m.fields.variant_names)]) {
                if (n !== k.title && !names.includes(n)) names.push(n);
              }
              fields.variant_names = names;
            }
            const saved = await updateRecordIn(
              tx,
              who,
              keptId,
              { ...k, fields },
              {
                expectedVersion: keptStored.value.version,
                reason: "Authority merge: names kept as variants.",
              },
            );
            if (!saved.ok) return saved;
            if (await reviewHolds(tx, org, keptId)) return held;
            if (saved.value.changed)
              changes.push({ recordId: keptId, version: saved.value.version });
          }
          const time = now();
          if (!time.ok) return time;
          // The organization's own day (D-103), as every other date staff read.
          const today = (await organizationDay(tx, org)) ?? time.value.slice(0, 10);
          const mergedTemplate = await readTemplate(tx, org, mergedStored.value.record.templateKey);
          if (hasField(mergedTemplate, "maintenance_notes", "long_text", false)) {
            const m = mergedStored.value.record;
            const before =
              typeof m.fields.maintenance_notes === "string" ? m.fields.maintenance_notes : "";
            const note = `Merged into ${keptStored.value.record.title} (${keptId}) on ${today}.`;
            const saved = await updateRecordIn(
              tx,
              who,
              mergedId,
              {
                ...m,
                fields: {
                  ...m.fields,
                  maintenance_notes: before === "" ? note : `${before}\n\n${note}`,
                },
              },
              {
                expectedVersion: mergedStored.value.version,
                reason: "Authority merge: merged into another record.",
              },
            );
            if (!saved.ok) return saved;
            if (await reviewHolds(tx, org, mergedId)) return held;
            if (saved.value.changed)
              changes.push({ recordId: mergedId, version: saved.value.version });
          }
          // Every link moved, including any written meanwhile or nested
          // where the kept record's own fields couldn't drop it.
          if ((await (await loadMerges()).recordsLinkingAnywhere(tx, org, mergedId)).length > 0) {
            return refusal(
              ["mergedId"],
              "links_left",
              "Some links to it couldn't be moved (one was added meanwhile, or sits inside another value): look again and merge again.",
            );
          }
          // Checked again once every record is written: one named meanwhile.
          if (await (await loadMerges()).namedAsCurator(tx, org, mergedId)) return curates;
          if (await (await loadMerges()).namedOutsideFields(tx, org, mergedId)) {
            return namedElsewhere;
          }
          if (changes.length === 0) {
            return refusal(
              ["mergedId"],
              "nothing_to_merge",
              "Nothing links to it and nothing would change.",
            );
          }
          const mergeId = randomUUID();
          await (
            await loadMerges()
          ).insertMerge(tx, {
            organizationId: org,
            id: mergeId,
            keptId,
            mergedId,
            mergedBy: user,
            changes,
          });
          return {
            ok: true,
            value: Object.freeze({
              mergeId,
              keptId,
              mergedId,
              moved: linkers.length,
              undone: false,
            }),
          };
        },
      );
    },

    async undoAuthorityMerge(context, mergeId) {
      return run(
        "undoAuthorityMerge",
        context,
        async (tx, who): Promise<ServiceResult<AuthorityMerge>> => {
          const org = who.organizationId;
          const user = actorUser(who.actor);
          if (user === undefined) return notPermitted();
          const missing: ServiceResult<AuthorityMerge> = refusal(
            ["mergeId"],
            "unknown_merge",
            "There is no such merge.",
          );
          const merge = await (
            await loadMerges()
          ).readMerge(tx, org, typeof mergeId === "string" ? mergeId : "", {
            lock: true,
          });
          if (merge === undefined) return missing;
          // Someone who may change both records may undo it.
          for (const id of [merge.keptId, merge.mergedId]) {
            const may = await mayChange(tx, who, id, "no_key_update", ["records.edit"]);
            if (!may.ok) return missing;
          }
          if (merge.undoneAt !== null) {
            return refusal(["mergeId"], "already_undone", "This merge was undone already.");
          }
          // Each record it changed: one the person may change, before anything
          // is said about it (D-074).
          for (const change of merge.changes) {
            const may = await mayChange(tx, who, change.recordId, "no_key_update", [
              "records.edit",
            ]);
            if (!may.ok) {
              return refusal(
                ["mergeId"],
                "links_you_cannot_change",
                "Other records you can't change were part of the merge, so it can't be undone here. Ask a system manager.",
              );
            }
          }
          for (const change of merge.changes) {
            const stored = await readStoredRecord(tx, org, change.recordId);
            if (stored === undefined || !stored.ok || stored.value.version !== change.version) {
              return refusal(
                ["mergeId"],
                "changed_since",
                "Records the merge changed have been changed again since, so it can't be undone here. Change the links back by hand.",
              );
            }
          }
          for (const change of merge.changes) {
            // The record as it was just before the merge, written as its next
            // version with every check an edit gets.
            const prior = await readVersion(tx, org, change.recordId, change.version - 1);
            if (!prior?.ok) return missing;
            const restored = await updateRecordIn(tx, who, change.recordId, prior.value.record, {
              expectedVersion: change.version,
              reason: "Authority merge undone.",
            });
            if (!restored.ok) {
              const codes = restored.issues.map((i) => i.code);
              if (codes.some((c) => c === "unknown_record" || c === "not_permitted")) {
                return refusal(
                  ["mergeId"],
                  "links_you_cannot_change",
                  "Other records you can't change were part of the merge, so it can't be undone here. Ask a system manager.",
                );
              }
              return restored;
            }
            if (await reviewHolds(tx, org, change.recordId)) {
              return refusal(
                ["mergeId"],
                "review_required",
                "This organization reviews changes that reach the public, and undoing this merge would change published records.",
              );
            }
          }
          await (await loadMerges()).markMergeUndone(tx, org, merge.id, user);
          return {
            ok: true,
            value: Object.freeze({
              mergeId: merge.id,
              keptId: merge.keptId,
              mergedId: merge.mergedId,
              moved: merge.changes.filter(
                (c) => c.recordId !== merge.keptId && c.recordId !== merge.mergedId,
              ).length,
              undone: true,
            }),
          };
        },
      );
    },

    async deleteRecord(context, recordId, deleteOptions) {
      return run("deleteRecord", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const opts = readOptions(deleteOptions, [
          "expectedVersion",
          "reason",
          "dropNumbers",
          "files",
          "seen",
        ]);
        if (!opts.ok) return opts;
        const dropNumbers = own(opts.value, "dropNumbers");
        if (dropNumbers !== undefined && dropNumbers !== true) {
          return refusal(["dropNumbers"], "invalid_option", "dropNumbers is true, or left out.");
        }
        const files = own(opts.value, "files");
        const seen = own(opts.value, "seen");
        if (files !== undefined && files !== "delete" && files !== "keep") {
          return refusal(["files"], "invalid_option", "files is delete or keep, or left out.");
        }
        if (
          (files === undefined) !== (seen === undefined) ||
          (seen !== undefined && typeof seen !== "string")
        ) {
          return refusal(
            ["seen"],
            "invalid_option",
            "seen goes with files: what the question about them said.",
          );
        }
        const expected = readExpectedVersion(opts.value);
        if (!expected.ok) return expected;
        const reason = readReason(opts.value);
        if (!reason.ok) return reason;
        // Untying scans moves them in the arrangement, whose lock comes
        // before any row's (D-065).
        if (files !== undefined) await lockArrangement(tx, who.organizationId);
        // The row first (FOR UPDATE, as the deletion itself takes it), then
        // the check at its place as it stays until COMMIT.
        const allowed = await mayChange(tx, who, recordId, "update", ["records.delete"]);
        if (!allowed.ok) return allowed;
        const one = (id: RecordId, version: number, why: string | undefined, links?: LinksFound) =>
          deleteOneRecord(tx, who, id, allowed.checker, {
            expectedVersion: version,
            dropNumbers: dropNumbers === true,
            ...(links === undefined ? {} : { links }),
            ...(why === undefined ? {} : { reason: why }),
          });
        // Its own version and state said first: the deletion below refuses.
        const state = await readWorkflowState(tx, who.organizationId, recordId);
        if (
          files === undefined ||
          seen === undefined ||
          allowed.place.version !== expected.value ||
          state?.state === "published"
        ) {
          // Marked as possibly NAGPRA-related: refused as with files (S-953),
          // once nothing else is in the way.
          const { markedRefusal } = await import("./record-deletion.js");
          const marked = await markedRefusal(tx, who, recordId, allowed);
          const done = await one(recordId, expected.value, reason.value);
          return done.ok && marked !== undefined ? marked : done;
        }
        const deletion = await import("./record-deletion.js");
        const taken = await deletion.takeWithDeletion(
          tx,
          who,
          recordId,
          allowed,
          { files, seen, ...(reason.value === undefined ? {} : { reason: reason.value }) },
          deletionSteps(tx, who, allowed.checker.access, one),
        );
        if (!taken.ok) return taken;
        const deleted = await one(recordId, expected.value, reason.value);
        if (!deleted.ok) return deleted;
        return {
          ok: true,
          value: await deletion.finishDeletion(tx, who, deleted.value, taken.value),
        };
      });
    },

    async askBeforeDeleting(context, recordId) {
      return run("askBeforeDeleting", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const allowed = await mayChange(tx, who, recordId, "share", ["records.delete"]);
        if (!allowed.ok) return allowed;
        const { readQuestion } = await import("./record-deletion.js");
        return {
          ok: true,
          value: await readQuestion(tx, who, recordId, allowed, {
            mayRead: (id) => mayChange(tx, who, id, "share", []),
          }),
        };
      });
    },

    async searchNomenclature(context, query, searchOptions) {
      return run("searchNomenclature", context, async (tx, who) => {
        const opts = readOptions(searchOptions, ["limit"]);
        if (!opts.ok) return opts;
        const limitValue = own(opts.value, "limit") ?? 25;
        if (
          typeof limitValue !== "number" ||
          !Number.isInteger(limitValue) ||
          limitValue < 1 ||
          limitValue > 50
        ) {
          return refusal(["limit"], "invalid_limit", "The limit is a whole number from 1 to 50.");
        }
        // The database can't be sent a zero character.
        if (typeof query !== "string" || query.length > 200 || query.includes("\0")) {
          return refusal(["q"], "invalid_query", "The search is text of up to 200 characters.");
        }
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!holdsAnywhere(access.value, "records.view")) return notPermitted();
        const { nomenclatureStatus, searchNomenclature } = await import("@oculus/db/on-demand");
        const status = await nomenclatureStatus(tx);
        const matches =
          status.termCount === 0 ? [] : await searchNomenclature(tx, query, limitValue);
        return {
          ok: true,
          value: Object.freeze({
            termCount: status.termCount,
            loadedAt: status.loadedAt,
            matches: Object.freeze(matches),
          }),
        };
      });
    },

    async matchNomenclature(context, names, matchOptions) {
      return run("matchNomenclature", context, async (tx, who) => {
        const opts = readOptions(matchOptions, ["limit"]);
        if (!opts.ok) return opts;
        const limitValue = own(opts.value, "limit") ?? 5;
        if (
          typeof limitValue !== "number" ||
          !Number.isInteger(limitValue) ||
          limitValue < 1 ||
          limitValue > 10
        ) {
          return refusal(["limit"], "invalid_limit", "The limit is a whole number from 1 to 10.");
        }
        if (!Array.isArray(names) || names.length === 0 || names.length > MAX_NOMENCLATURE_NAMES) {
          return refusal(
            ["names"],
            "invalid_names",
            `names is a list of 1 to ${String(MAX_NOMENCLATURE_NAMES)} names.`,
          );
        }
        const asked: { name: string; category?: string }[] = [];
        for (const [index, item] of (names as unknown[]).entries()) {
          const entry =
            typeof item === "string" ? { name: item } : (item as Record<string, unknown> | null);
          const name = entry === null || typeof entry !== "object" ? undefined : entry.name;
          const category = entry === null || typeof entry !== "object" ? undefined : entry.category;
          const keys = entry === null || typeof entry !== "object" ? [] : Object.keys(entry);
          if (
            typeof name !== "string" ||
            name.length > 200 ||
            name.includes("\0") ||
            (category !== undefined &&
              (typeof category !== "string" || category.length > 200 || category.includes("\0"))) ||
            keys.some((k) => k !== "name" && k !== "category")
          ) {
            return refusal(
              ["names", index],
              "invalid_name",
              "Each name is text of up to 200 characters, or { name, category? }.",
            );
          }
          asked.push(category === undefined ? { name } : { name, category });
        }
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        if (!holdsAnywhere(access.value, "records.view")) return notPermitted();
        const { matchNomenclatureName, nomenclatureStatus } = await import("@oculus/db/on-demand");
        const status = await nomenclatureStatus(tx);
        const answered = [];
        for (const a of asked) {
          answered.push(
            Object.freeze({
              name: a.name,
              matches:
                status.termCount === 0
                  ? Object.freeze([])
                  : await matchNomenclatureName(tx, a.name, a.category, limitValue),
            }),
          );
        }
        return {
          ok: true,
          value: Object.freeze({ termCount: status.termCount, names: Object.freeze(answered) }),
        };
      });
    },

    async listDeletedRecords(context, listOptions) {
      return run("listDeletedRecords", context, async (tx, who) => {
        const opts = readOptions(listOptions, ["before", "limit"]);
        if (!opts.ok) return opts;
        const limitValue = own(opts.value, "limit") ?? 50;
        if (
          typeof limitValue !== "number" ||
          !Number.isInteger(limitValue) ||
          limitValue < 1 ||
          limitValue > 200
        ) {
          return refusal(["limit"], "invalid_limit", "The limit is a whole number from 1 to 200.");
        }
        const beforeValue = own(opts.value, "before");
        let before: { deletedAt: string; recordId: RecordId } | undefined;
        if (beforeValue !== undefined) {
          const [at, id] = typeof beforeValue === "string" ? beforeValue.split("|") : [];
          if (
            at === undefined ||
            !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(at) ||
            Number.isNaN(Date.parse(at)) ||
            !isRecordId(id)
          ) {
            return refusal(
              ["before"],
              "invalid_after",
              "This is the next value of the page before.",
            );
          }
          before = { deletedAt: at, recordId: id };
        }
        const allowed = await accessFor(tx, who, "read");
        if (!allowed.ok) return allowed;
        const sites = await restoreSites(tx, who.organizationId, allowed.value.access);
        const { deletedRecordDays, listDeletedRecords } = await import("@oculus/db/on-demand");
        const rows = await listDeletedRecords(tx, who.organizationId, {
          sites,
          limit: limitValue + 1,
          ...(before === undefined ? {} : { before }),
        });
        const page = rows.slice(0, limitValue);
        const userIds = [
          ...new Set(
            page
              .map((r) => (r.actor.startsWith("user:") ? r.actor.slice(5) : undefined))
              .filter((id): id is string => id !== undefined),
          ),
        ];
        const names = new Map(
          (
            await tx.rows<{ id: string; display_name: string }>(sql`
              SELECT id::text AS id, display_name FROM public.users
              WHERE id = ANY (${userIds}::uuid[])`)
          ).map((u) => [u.id, u.display_name]),
        );
        const last = page[page.length - 1];
        return {
          ok: true,
          value: Object.freeze({
            records: Object.freeze(
              page.map((r) =>
                Object.freeze({
                  recordId: r.recordId,
                  title: r.title,
                  kind: r.kind,
                  siteId: r.siteId,
                  version: r.version,
                  deletedBy:
                    (r.actor.startsWith("user:") ? names.get(r.actor.slice(5)) : undefined) ??
                    r.actor,
                  ...(r.reason === undefined ? {} : { reason: r.reason }),
                  deletedAt: r.deletedAt,
                  restoreUntil: r.restoreUntil,
                  scans: r.scans,
                  files: r.files,
                }),
              ),
            ),
            days: await deletedRecordDays(tx),
            next:
              rows.length > limitValue && last !== undefined
                ? `${last.deletedAt}|${last.recordId}`
                : null,
          }),
        };
      });
    },

    async restoreDeletedRecord(context, recordId, restoreOptions) {
      const done = await run("restoreDeletedRecord", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const opts = readOptions(restoreOptions, ["reason", "check"]);
        if (!opts.ok) return opts;
        const reason = readReason(opts.value);
        if (!reason.ok) return reason;
        const checkOption = own(opts.value, "check");
        if (checkOption !== undefined && typeof checkOption !== "boolean") {
          return refusal(["check"], "invalid_check", "check is true or false.");
        }
        const check = checkOption === true;
        const allowed = await accessFor(tx, who);
        if (!allowed.ok) return allowed;
        const access = allowed.value.access;
        const { readDeletion, restoreDeletedRecord } = await import("@oculus/db/on-demand");
        // Who may (D-586): a record the person may not restore is answered
        // as one not in the list, so the list's contents never show.
        const deletion = await readDeletion(tx, who.organizationId, recordId);
        if (!deletion.ok && deletion.code === "too_late" && mayRestoreOn(access, deletion.siteId)) {
          return refusal(
            ["recordId"],
            "too_late",
            "This record was deleted longer ago than the days a deletion can be undone; it is gone for good.",
          );
        }
        if (!deletion.ok || !mayRestoreOn(access, deletion.siteId)) {
          return refusal(
            ["recordId"],
            "not_deleted",
            "This record is not in the Deleted list (restored already, or never deleted). Read the list again.",
          );
        }
        // A check (S-556b) tries the restore and undoes it, so what it says
        // (the links it would drop, a refusal) is the restore's own answer.
        if (check) await tx.execute(sql`SAVEPOINT oculus_restore_check`);
        const restored = await restoreDeletedRecord(tx, who.organizationId, recordId, {
          actor: who.actor,
          ...(reason.value === undefined ? {} : { reason: reason.value }),
        });
        if (!restored.ok) return restored;
        // The site it came back to is the one checked above (the deletion's,
        // read again under the arrangement lock by the restore).
        if (!mayRestoreOn(access, restored.value.record.siteId ?? null)) {
          throw new Error("A restored record's site changed under the restore.");
        }
        const terms = await refreshTerms(tx, who.organizationId, recordId);
        if (terms) return terms;
        // The scans and files its deletion took, tied to it as they were
        // (S-929): a refusal of any of them refuses the whole restore.
        const { restoreWithDeleted } = await import("./record-deletion.js");
        const withIt = await restoreWithDeleted(
          tx,
          who,
          { recordId, deletedVersion: restored.value.deletedVersion },
          { check, ...(reason.value === undefined ? {} : { reason: reason.value }) },
          deletionSteps(tx, who, access, () => {
            throw new Error("A restore deletes nothing.");
          }),
        );
        if (!withIt.ok) return withIt;
        if (check) {
          // Everything the restore does, its terms too, undone (S-556b).
          await tx.execute(sql`ROLLBACK TO SAVEPOINT oculus_restore_check`);
          await tx.execute(sql`RELEASE SAVEPOINT oculus_restore_check`);
        }
        return {
          ok: true,
          value: Object.freeze({
            recordId,
            version: restored.value.version,
            title: restored.value.record.title,
            droppedLinks: Object.freeze([
              ...restored.value.droppedLinks,
              ...withIt.value.droppedLinks,
            ]),
            scans: withIt.value.scans,
            files: withIt.value.files,
            missingFiles: withIt.value.missingFiles,
            ...(check ? { checked: true as const } : {}),
          }),
        };
      });
      if (done.ok && done.value.checked !== true && done.value.files > 0) scanQueue?.kick();
      return done;
    },

    async listScansOf(context, recordId) {
      return run("listScansOf", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const allowed = await mayChange(tx, who, recordId, "share", []);
        if (!allowed.ok) return allowed;
        // In the order staff set (S-878, D-950), then the rest by title, as
        // the public pages list them (public-scans.ts).
        const rows = await tx.rows<{
          id: RecordId;
          title: string;
          media_type: string;
          state: WorkflowState;
          file_id: string | null;
          recipe: unknown;
          hidden: boolean;
        }>(sql`
          SELECT r.id::text AS id, r.title, r.media_type, r.workflow_state AS state,
                 f.id::text AS file_id, a.recipe,
                 EXISTS (SELECT 1 FROM public.hidden_assets x
                         WHERE x.organization_id = r.organization_id
                           AND x.record_id = r.id) AS hidden
          FROM public.records r
          -- Its first picture (S-2780), so a page of many scans asks once.
          LEFT JOIN LATERAL (
            SELECT p.id FROM public.stored_files p
            WHERE p.organization_id = r.organization_id AND p.record_id = r.id
              AND p.media_type IN ('image/jpeg', 'image/png', 'image/gif', 'image/webp')
              AND NOT EXISTS (SELECT 1 FROM public.stored_file_holds h
                              WHERE h.organization_id = p.organization_id AND h.file_id = p.id
                                AND h.change = 'attach' AND h.state <> 'approved')
            ORDER BY p.created_at, p.id
            LIMIT 1) f ON true
          LEFT JOIN public.image_adjustments a
            ON a.organization_id = r.organization_id AND a.file_id = f.id
          LEFT JOIN public.scan_order o
            ON o.organization_id = r.organization_id AND o.scan_id = r.id
               AND o.item_id = r.represents_id
          WHERE r.organization_id = ${who.organizationId}::uuid
            AND r.represents_id = ${recordId}::uuid
            AND r.kind = 'digital_asset'
          ORDER BY o.position NULLS LAST, r.title COLLATE "C", r.created_at, r.id
          LIMIT ${MAX_LISTED_SCANS}`);
        // One the person may not view is left out, all of them asked at once
        // (S-1432): asking about each took some 1,400 queries for 200 scans.
        const seen = await allowed.checker.allowedAmongUnlocked(
          rows.map((r) => r.id),
          [],
        );
        // Core's recipe reader, loaded only when a picture has one.
        const parse = rows.some((r) => r.recipe !== null)
          ? (await import("@oculus/core/image-adjustments")).parseImageAdjustment
          : undefined;
        const pictureOf = (fileId: string, recipe: unknown) => {
          const read = recipe === null ? undefined : parse?.(recipe);
          return Object.freeze({ fileId, ...(read?.ok === true ? { adjust: read.value } : {}) });
        };
        const scans = rows
          .filter((r) => seen.has(r.id))
          .map((r): ScanSummary =>
            Object.freeze({
              id: r.id,
              title: r.title,
              mediaType: r.media_type,
              state: r.state,
              ...(r.hidden ? { hidden: true as const } : {}),
              ...(r.file_id === null ? {} : { picture: pictureOf(r.file_id, r.recipe) }),
            }),
          );
        return { ok: true, value: Object.freeze({ scans: Object.freeze(scans) }) };
      });
    },

    async readRecord(context, recordId) {
      return run("readRecord", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        // A read: the arrangement lock (for scoped grants) is shared, so
        // reads run side by side but never see a move half done, and the
        // row is locked FOR SHARE, so it stays where it was checked.
        const allowed = await mayChange(tx, who, recordId, "share", []);
        if (!allowed.ok) return allowed;
        const stored = await readStoredRecord(tx, who.organizationId, recordId);
        if (stored === undefined) return noSuchRecord();
        if (!stored.ok) {
          return refusal(
            ["recordId"],
            "unreadable_record",
            "The stored record no longer reads as a valid record; it needs repair.",
          );
        }
        // The row is locked FOR SHARE, so the state is the record's as read.
        const state = await readWorkflowState(tx, who.organizationId, recordId);
        if (state === undefined) return noSuchRecord();
        // What the person may do here: the operations' own checks, at the
        // place just checked (T-046). Changes count at the home site only.
        const place = allowed.place;
        const target = await allowed.checker.target({
          kind: place.kind,
          id: recordId,
          parentId: place.parentId,
          represents: place.represents,
          siteId: place.siteId,
        });
        const can: RecordAbilities = Object.freeze({
          edit: allowed.checker.allows(editPermissions(place.kind), target),
          history: allowed.checker.allows(["records.history"], target),
          publish: allowed.checker.allows(["records.publish"], target),
          delete: allowed.checker.allows(["records.delete"], target),
        });
        const record = stored.value.record;
        let inherited: readonly InheritedValue[] = [];
        if (record.kind === "archival_unit" && record.parentId !== undefined) {
          inherited = await visibleInherited(tx, who.organizationId, recordId, allowed.checker);
        }
        // An imported unit the file marked staff-only, or one under such a
        // unit, that nobody has confirmed reading (S-096b, D-188): told to
        // those who may change or publish it, so the editor can say so
        // before they try; never while it is published (nothing is asked then).
        let staffOnlyImport: ReadRecord["staffOnlyImport"];
        if (can.edit || can.publish) {
          const unit = await staffOnlyReviewPending(tx, who.organizationId, recordId);
          const above = await underUnconfirmedStaffOnly(tx, who.organizationId, recordId);
          if (unit || above) staffOnlyImport = Object.freeze({ unit, above });
        }
        // The screen for the roles the person holds at the record's home
        // site (T-155e). Only someone who may edit needs a form; a system
        // manager always gets the full one.
        let screen: RecordScreen | undefined;
        const access = allowed.checker.access;
        if (can.edit && !access.systemManager) {
          const roles = [
            ...new Set(
              access.grants
                .filter((g) => g.siteId === null || g.siteId === place.siteId)
                .map((g) => g.role),
            ),
          ];
          const template = await readTemplate(tx, who.organizationId, record.templateKey);
          const chosen =
            template?.ok === true ? screenFor(template.value.template, roles) : undefined;
          if (chosen !== undefined) {
            screen = Object.freeze({
              key: chosen.key,
              label: chosen.label,
              fields: Object.freeze([...chosen.fields]),
            });
          }
        }
        return {
          ok: true,
          value: Object.freeze({
            record,
            version: stored.value.version,
            state: state.state,
            can,
            inherited,
            ...(staffOnlyImport === undefined ? {} : { staffOnlyImport }),
            ...(screen === undefined ? {} : { screen }),
          }),
        };
      });
    },

    async recordPublicState(context, recordId) {
      return run(
        "recordPublicState",
        context,
        async (tx, who): Promise<ServiceResult<RecordPublicState>> => {
          if (!isRecordId(recordId)) {
            return refusal(
              ["recordId"],
              "invalid_id",
              "A record ID is a lowercase version 4 UUID.",
            );
          }
          const allowed = await mayChange(tx, who, recordId, "share", []);
          if (!allowed.ok) return allowed;
          const state = await readWorkflowState(tx, who.organizationId, recordId);
          if (state === undefined) return noSuchRecord();
          const place = allowed.place;
          const target = await allowed.checker.target({
            kind: place.kind,
            id: recordId,
            parentId: place.parentId,
            represents: place.represents,
            siteId: place.siteId,
          });
          const reads = allowed.checker.allows(proposalReaders(place.kind), target);
          return {
            ok: true,
            value: Object.freeze({
              ...(place.siteId === null ? {} : { siteId: place.siteId }),
              state: state.state,
              pendingChange: reads && (await hasPendingChange(tx, who.organizationId, recordId)),
            }),
          };
        },
      );
    },

    async exportFindingAid(context, recordId, exportOptions) {
      return run(
        "exportFindingAid",
        context,
        async (tx, who): Promise<ServiceResult<FindingAidFile>> => {
          if (!isRecordId(recordId)) {
            return refusal(
              ["recordId"],
              "invalid_id",
              "A record ID is a lowercase version 4 UUID.",
            );
          }
          const asked: unknown = isPlainObject(exportOptions) ? exportOptions.version : undefined;
          if (asked !== undefined && asked !== "ead2002" && asked !== "ead3") {
            return refusal(
              ["version"],
              "invalid_ead_version",
              'The version is "ead2002" or "ead3".',
            );
          }
          const version: EadVersion = asked ?? "ead2002";
          // Bounded like search (T-059b's review), in staffFindingAid.
          try {
            const read = await staffFindingAid(tx, who, recordId, false);
            if (!read.ok) return read;
            const { made, notices } = read.value;
            const time = now();
            if (!time.ok) return time;
            // The organization's EAD settings and how the file was made (S-071b).
            const stored = await readEadSettings(tx, who.organizationId);
            const written = writeEad(
              withEadSettings(made.findingAid, stored?.settings ?? {}, time.value),
              { version, generatedAt: time.value },
            );
            if (!written.ok) return written;
            if (Buffer.byteLength(written.value.xml, "utf8") > MAX_EAD_EXPORT_BYTES) {
              return refusal(
                ["recordId"],
                "too_large",
                "This finding aid is too big for one file; export a unit lower down.",
              );
            }
            return {
              ok: true,
              value: Object.freeze({
                xml: written.value.xml,
                fileName: `${recordId}-${version}.xml`,
                version,
                units: read.value.units,
                notices: [...notices, ...made.notices, ...written.value.warnings],
              }),
            };
          } catch (error) {
            if (sqlState(error) === "57014") return exportTimeout();
            throw error;
          }
        },
      );
    },

    async printFindingAid(context, recordId) {
      const read = await run(
        "printFindingAid",
        context,
        async (
          tx,
          who,
        ): Promise<
          ServiceResult<{ findingAid: FindingAid; madeAt: string; notices: readonly Issue[] }>
        > => {
          if (!isRecordId(recordId)) {
            return refusal(
              ["recordId"],
              "invalid_id",
              "A record ID is a lowercase version 4 UUID.",
            );
          }
          try {
            const found = await staffFindingAid(tx, who, recordId, false);
            if (!found.ok) return found;
            const time = now();
            if (!time.ok) return time;
            const stored = await readEadSettings(tx, who.organizationId);
            return {
              ok: true,
              value: {
                findingAid: withEadSettings(
                  found.value.made.findingAid,
                  stored?.settings ?? {},
                  time.value,
                ),
                madeAt: time.value,
                notices: [...found.value.notices, ...found.value.made.notices],
              },
            };
          } catch (error) {
            if (sqlState(error) === "57014") return exportTimeout();
            throw error;
          }
        },
      );
      if (!read.ok) return read;
      // Drawn outside the transaction, so no connection waits on it (D-358 bounds it).
      let made: Awaited<ReturnType<typeof import("./deed-pdf-load.js").findingAidPdf>>;
      try {
        const { findingAidPdf } = await import("./deed-pdf-load.js");
        made = await findingAidPdf({
          findingAid: read.value.findingAid,
          audience: "staff",
          madeAt: new Date(read.value.madeAt),
        });
      } catch (error) {
        // Logged, and answered cleanly, as an error inside a transaction is (review of T-152c).
        try {
          onError?.(error, "printFindingAid");
        } catch {
          // The log's own failure changes nothing.
        }
        return cleanError(error);
      }
      if (made.pdf.byteLength > MAX_EAD_EXPORT_BYTES) {
        return refusal(
          ["recordId"],
          "too_large",
          "This finding aid is too big for one file; print a unit lower down.",
        );
      }
      return {
        ok: true,
        value: Object.freeze({
          pdf: made.pdf,
          fileName: `${String(recordId)}-finding-aid.pdf`,
          units: made.units,
          unitsInAll: made.unitsInAll,
          notices: read.value.notices,
        }),
      };
    },

    async exportMarc(context, recordId, exportOptions) {
      return run("exportMarc", context, async (tx, who): Promise<ServiceResult<MarcFile>> => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const asked: unknown = isPlainObject(exportOptions) ? exportOptions.format : undefined;
        if (asked !== undefined && asked !== "marcxml" && asked !== "mrc") {
          return refusal(["format"], "invalid_marc_format", 'The format is "marcxml" or "mrc".');
        }
        const format: MarcFileFormat = asked ?? "marcxml";
        try {
          const read = await staffFindingAid(tx, who, recordId, true);
          if (!read.ok) return read;
          const time = now();
          if (!time.ok) return time;
          const stored = await readEadSettings(tx, who.organizationId);
          const agencyCode = stored?.settings.agencyCode;
          // Loaded here, not at start-up (S-188b).
          const marc = await import("@oculus/core/marc");
          const made = marc.marcFromFindingAid(read.value.made.findingAid, {
            audience: "staff",
            recordId,
            generatedAt: time.value,
            ...(agencyCode === undefined ? {} : { agencyCode }),
          });
          if (!made.ok) return made;
          const written = marc.writeMarc(made.value.record, format);
          if (!written.ok) return written;
          return {
            ok: true,
            value: Object.freeze({
              bytes: written.value.bytes,
              mediaType: written.value.mediaType,
              fileName: `${recordId}-marc.${written.value.extension}`,
              format,
              notices: [...read.value.notices, ...read.value.made.notices, ...made.value.notices],
            }),
          };
        } catch (error) {
          if (sqlState(error) === "57014") return exportTimeout();
          throw error;
        }
      });
    },

    async listVersions(context, recordId, listOptions) {
      return run("listVersions", context, async (tx, who): Promise<ServiceResult<VersionList>> => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const opts = readOptions(listOptions, ["after", "limit"]);
        if (!opts.ok) return opts;
        const after = own(opts.value, "after") ?? 0;
        const limit = own(opts.value, "limit") ?? 50;
        if (!isWholeNumber(after, 0)) {
          return refusal(["after"], "invalid_version", "A version is a whole number from 1.");
        }
        if (!isWholeNumber(limit, 1) || limit > MAX_VERSION_PAGE) {
          return refusal(
            ["limit"],
            "invalid_limit",
            `The limit is a whole number from 1 to ${String(MAX_VERSION_PAGE)}.`,
          );
        }
        const allowed = await mayChange(tx, who, recordId, "share", ["records.history"]);
        if (!allowed.ok) return allowed;
        // Summaries only (T-043 review B2): no snapshot is read or validated.
        const read = await readVersionSummaries(tx, who.organizationId, recordId, {
          after,
          limit,
        });
        if (!read.ok) return unreadableHistory();
        return read;
      });
    },

    async readRecordVersion(context, recordId, version) {
      return run("readRecordVersion", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const allowed = await mayChange(tx, who, recordId, "share", ["records.history"]);
        if (!allowed.ok) return allowed;
        if (!isWholeNumber(version, 1)) return noSuchVersion(["version"]);
        const read = await readVersion(tx, who.organizationId, recordId, version);
        if (read === undefined) return noSuchVersion(["version"]);
        if (!read.ok) return unreadableHistory();
        return read;
      });
    },

    async compareRecordVersions(context, recordId, from, to) {
      return run("compareRecordVersions", context, async (tx, who) => {
        if (!isRecordId(recordId)) {
          return refusal(["recordId"], "invalid_id", "A record ID is a lowercase version 4 UUID.");
        }
        const allowed = await mayChange(tx, who, recordId, "share", ["records.history"]);
        if (!allowed.ok) return allowed;
        if (!isWholeNumber(from, 1)) return noSuchVersion(["from"]);
        if (!isWholeNumber(to, 1)) return noSuchVersion(["to"]);
        const compared = await compareVersions(tx, who.organizationId, recordId, from, to);
        if (compared.ok) return compared;
        const missing = compared.issues.find((i) => i.code === "unknown_version");
        if (missing !== undefined) return noSuchVersion(missing.path);
        return unreadableHistory();
      });
    },

    async reviewQueue(context, queueOptions) {
      return run("reviewQueue", context, async (tx, who): Promise<ServiceResult<ReviewQueue>> => {
        const org = who.organizationId;
        const opts = readOptions(queueOptions, ["limit", "after"]);
        if (!opts.ok) return opts;
        const limit = own(opts.value, "limit") ?? 50;
        if (!isWholeNumber(limit, 1) || limit > 100) {
          return refusal(["limit"], "invalid_limit", "The limit is a whole number from 1 to 100.");
        }
        const after = own(opts.value, "after");
        if (after !== undefined && !isRecordId(after)) {
          return refusal(["after"], "invalid_after", "after is the previous page's next.");
        }
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!holdsAnywhere(access.value, "records.publish")) return notPermitted();
        const sites = await wholeSites(tx, org, access.value, "records.publish");
        // As search (D-066, D-079): a statement_timeout for the list's own
        // statement, so a slow one stops instead of holding a connection.
        await tx.rows(
          sql`SELECT set_config('statement_timeout', ${String(searchTimeoutMs)}, true)`,
        );
        let listed: Awaited<ReturnType<typeof recordsInState>>;
        try {
          listed = await recordsInState(tx, org, "ready_for_review", {
            sites: sites as "all" | readonly SiteId[],
            // Reviewers who cover part of a site see that part (T-063, Q-7).
            scopes: scopedGrants(access.value, "records.publish"),
            limit,
            ...(after === undefined ? {} : { after }),
          });
        } catch (error) {
          if (sqlState(error) === "57014") {
            return refusal([], "timeout", "Listing the records took too long and was stopped.");
          }
          throw error;
        }
        if (!listed.ok) return listed;
        const last = listed.value.records.at(-1);
        return {
          ok: true,
          value: Object.freeze({
            records: listed.value.records,
            ...(listed.value.truncated && last !== undefined ? { next: last.id } : {}),
          }),
        };
      });
    },

    async checkRecord(context, draftInput, checkOptions) {
      return run("checkRecord", context, async (tx, who): Promise<ServiceResult<RecordCheck>> => {
        const org = who.organizationId;
        const found = (issues: readonly Issue[]): ServiceResult<RecordCheck> => ({
          ok: true,
          value: Object.freeze({ issues: Object.freeze([...issues]) }),
        });
        const opts = readOptions(checkOptions, ["recordId"]);
        if (!opts.ok) return opts;
        const recordId = own(opts.value, "recordId");
        if (recordId !== undefined && !isRecordId(recordId)) return noSuchRecord();
        if (recordId === undefined) {
          // As createRecord: who may make it where, then today's checks.
          const allowed = await accessFor(tx, who, "read");
          if (!allowed.ok) return allowed;
          if (who.siteId !== null && !(await allowed.value.worksOn(who.siteId))) {
            return unknownSite(["context", "siteId"]);
          }
          const draft = readDraft(draftInput, org, "create");
          if (!draft.ok) return found(draft.issues);
          const namedSite = own(draft.value, "siteId");
          if (namedSite !== undefined && namedSite !== who.siteId) {
            return found([
              issue(["siteId"], "wrong_site", "A new record joins the site you are working in."),
            ]);
          }
          const stamp = now();
          if (!stamp.ok) return stamp;
          const valid = validateRecord({
            fields: {},
            ...contentOf(draft.value),
            ...(who.siteId === null ? {} : { siteId: who.siteId }),
            id: newRecordId(),
            organizationId: org,
            createdAt: stamp.value,
            updatedAt: stamp.value,
          });
          if (!valid.ok) return found(valid.issues);
          // Calculated fields fill themselves (T-194, D-612).
          const record = await withCalculatedFields(tx, valid.value);
          const denied = await allowed.value.intoPlace(
            positionOf(record),
            createPermissions(record.kind),
            false,
          );
          if (denied) {
            // Not allowed at all: refused as the save is. A parent or scan
            // target that is missing (or out of sight) is an issue of the draft.
            if (denied.issues.every((i) => i.code === "not_permitted")) return denied;
            return found(denied.issues);
          }
          const hiddenLinks = await allowed.value.hiddenAmong(addedLinks(record));
          return found(
            await recordCheckIssues(tx, record, undefined, {
              messages: "own",
              identifierFields: false,
              hiddenLinks,
            }),
          );
        }
        // As updateRecord: the record must be one the person may edit.
        const allowed = await mayChange(tx, who, recordId, "share", [], editPermissions);
        if (!allowed.ok) return allowed;
        const stored = await readStoredRecord(tx, org, recordId);
        if (stored === undefined) return noSuchRecord();
        if (!stored.ok) {
          return refusal(
            ["recordId"],
            "unreadable_record",
            "The stored record no longer reads as a valid record; it needs repair.",
          );
        }
        const before = stored.value.record;
        const draft = readDraft(draftInput, org, "update");
        if (!draft.ok) return found(draft.issues);
        const namedId = own(draft.value, "id");
        if (namedId !== undefined && namedId !== recordId) {
          return found([issue(["id"], "wrong_record", "The draft is of another record.")]);
        }
        const content = contentOf(draft.value);
        if (content.kind !== undefined && content.kind !== before.kind) {
          return found([
            issue(
              ["kind"],
              "kind_changed",
              "A record's kind never changes; make a new record instead.",
            ),
          ]);
        }
        const valid = validateRecord({
          fields: {},
          ...(before.siteId === undefined ? {} : { siteId: before.siteId }),
          ...content,
          kind: before.kind,
          id: before.id,
          organizationId: org,
          createdAt: before.createdAt,
          updatedAt: before.updatedAt,
        });
        if (!valid.ok) return found(valid.issues);
        // Calculated fields fill themselves (T-194, D-612).
        const record = await withCalculatedFields(tx, valid.value);
        // A new parent, represented record or home site: the same visibility
        // and permission step the save takes (moveIssues), before any check
        // reads the place, so a parent or record out of sight is answered
        // exactly as a missing one (D-072, D-074), never checked for its level.
        const moved = await moveIssues(
          tx,
          allowed.checker,
          recordId,
          before,
          record,
          leavingHoldCheck(tx, who, recordId),
        );
        if (moved) {
          if (moved.issues.every((i) => i.code === "not_permitted")) return moved;
          return found(moved.issues);
        }
        const below = await hiddenChildrenIssue(
          tx,
          allowed.checker,
          before,
          record,
          before.siteId ?? null,
        );
        if (below) return found(below.issues);
        const hiddenLinks = await allowed.checker.hiddenAmong(addedLinks(record, before));
        return found(
          await recordCheckIssues(tx, record, before, {
            messages: "own",
            identifierFields: false,
            hiddenLinks,
            hiddenParent: await parentHidden(allowed.checker, record),
          }),
        );
      });
    },

    async searchRecords(context, query, searchOptions) {
      return run("searchRecords", context, async (tx, who) => {
        const org = who.organizationId;
        const opts = readOptions(searchOptions, ["limit", "after"]);
        if (!opts.ok) return opts;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!holdsAnywhere(access.value, "records.view")) return notPermitted();
        // Only whole sites the person sees every record of (D-074, D-079).
        const sites = await wholeSites(tx, org, access.value, "records.view");
        // D-066: a statement_timeout for the search's own statement, so a
        // costly query stops instead of holding a connection. SET LOCAL
        // ends with this transaction.
        await tx.rows(
          sql`SELECT set_config('statement_timeout', ${String(searchTimeoutMs)}, true)`,
        );
        try {
          const limit = own(opts.value, "limit");
          const after = own(opts.value, "after");
          const found = await searchStoredRecords(tx, org, query as string, {
            ...(limit === undefined ? {} : { limit: limit as number }),
            ...(after === undefined ? {} : { after: after as string }),
            sites,
            // Marked records' page text only where nagpra.view is held (T-171b3b, D-605).
            markedTextSites: await wholeSites(tx, org, access.value, "nagpra.view"),
          });
          if (!found.ok) return found;
          const hits = await withStaffOnlyMarks(tx, who, access.value, found.value.hits);
          return {
            ok: true,
            value: Object.freeze({
              hits,
              ...(found.value.next === undefined ? {} : { next: found.value.next }),
            }),
          };
        } catch (error) {
          if (sqlState(error) === "57014") {
            return refusal(
              ["query"],
              "search_timeout",
              "The search took too long and was stopped. Try more specific words.",
            );
          }
          throw error;
        }
      });
    },

    async listItems(context, listOptions) {
      return run("listItems", context, async (tx, who): Promise<ServiceResult<ItemList>> => {
        const org = who.organizationId;
        const opts = readOptions(listOptions, [
          "query",
          "state",
          "recordType",
          "kinds",
          "sort",
          "descending",
          "after",
          "page",
          "limit",
        ]);
        if (!opts.ok) return opts;
        const query = own(opts.value, "query");
        const page = own(opts.value, "page");
        const descending = own(opts.value, "descending");
        const state = own(opts.value, "state");
        const recordType = own(opts.value, "recordType");
        const kinds = own(opts.value, "kinds");
        const sort = own(opts.value, "sort");
        const after = own(opts.value, "after");
        const limit = own(opts.value, "limit") ?? 50;
        if (!isWholeNumber(limit, 1) || limit > 100) {
          return refusal(["limit"], "invalid_limit", "The limit is a whole number from 1 to 100.");
        }
        if (after !== undefined && typeof after !== "string") {
          return refusal(["after"], "invalid_after", "after is the previous page's next.");
        }
        if (page !== undefined && (!isWholeNumber(page, 1) || after !== undefined)) {
          return refusal(["page"], "invalid_page", "page is a whole number from 1, without after.");
        }
        if (descending !== undefined && typeof descending !== "boolean") {
          return refusal(["descending"], "invalid_sort", "descending is true or false.");
        }
        // A cursor only knows where a best-match page ended.
        if (query !== undefined && sort !== undefined && page === undefined) {
          return refusal(
            ["sort"],
            "invalid_sort",
            "Search results come best match first unless a page is asked for by number.",
          );
        }
        const ordered = {
          ...(sort === undefined ? {} : { sort: sort as RecordListSort }),
          ...(descending === undefined ? {} : { descending }),
          ...(page === undefined ? {} : { count: true }),
        };
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!holdsAnywhere(access.value, "records.view")) return notPermitted();
        // Only whole sites the person sees every record of (D-074, D-079),
        // and of those only the working site when one is given.
        const whole = await wholeSites(tx, org, access.value, "records.view");
        let sites: "all" | readonly SiteId[];
        if (who.siteId === null) {
          sites = whole as "all" | readonly SiteId[];
        } else {
          const checker = new RecordAccess(tx, org, access.value, "read");
          if (!(await checker.worksOn(who.siteId))) return unknownSite(["context", "siteId"]);
          sites = whole === "all" || whole.includes(who.siteId) ? [who.siteId] : [];
        }
        const filters = {
          ...(state === undefined ? {} : { state: state as WorkflowState }),
          ...(recordType === undefined ? {} : { recordType: recordType as string }),
          ...(kinds === undefined ? {} : { kinds: kinds as readonly RecordKind[] }),
        };
        await tx.rows(
          sql`SELECT set_config('statement_timeout', ${String(searchTimeoutMs)}, true)`,
        );
        try {
          if (query !== undefined) {
            const found = await searchStoredRecords(tx, org, query as string, {
              limit,
              ...(after === undefined ? {} : { after }),
              ...(page === undefined ? {} : { offset: (page - 1) * limit }),
              ...ordered,
              sites,
              ...filters,
              // Marked records' page text only where nagpra.view is held (T-171b3b, D-605).
              markedTextSites: await wholeSites(tx, org, access.value, "nagpra.view"),
            });
            if (!found.ok) return found;
            return {
              ok: true,
              value: Object.freeze({
                records: await withStaffOnlyMarks(
                  tx,
                  who,
                  access.value,
                  found.value.hits.map((h) =>
                    Object.freeze({
                      recordId: h.recordId,
                      title: h.title,
                      kind: h.kind,
                      recordTypeKey: h.recordTypeKey,
                      siteId: h.siteId,
                      state: h.state,
                      version: h.version,
                      updatedAt: h.updatedAt,
                    }),
                  ),
                ),
                ...(found.value.next === undefined ? {} : { next: found.value.next }),
                ...(found.value.total === undefined ? {} : { total: found.value.total }),
              }),
            };
          }
          let offset = page === undefined ? 0 : (page - 1) * limit;
          if (after !== undefined) {
            if (!/^(0|[1-9][0-9]{0,6})$/.test(after)) {
              return refusal(["after"], "invalid_after", "after is the previous page's next.");
            }
            offset = Number(after);
          }
          const listed: { ok: true; value: RecordList } | { ok: false; issues: readonly Issue[] } =
            await listStoredRecords(tx, org, {
              sites,
              offset,
              limit,
              ...ordered,
              ...filters,
            });
          if (!listed.ok) return { ok: false, issues: listed.issues };
          return {
            ok: true,
            value: Object.freeze({
              records: await withStaffOnlyMarks(tx, who, access.value, listed.value.records),
              ...(listed.value.next === undefined ? {} : { next: String(listed.value.next) }),
              ...(listed.value.total === undefined ? {} : { total: listed.value.total }),
            }),
          };
        } catch (error) {
          if (sqlState(error) === "57014") {
            return refusal(
              ["query"],
              "search_timeout",
              "The list took too long and was stopped. Try more specific words or a filter.",
            );
          }
          throw error;
        }
      });
    },

    async runReport(context, definitionInput) {
      const checked = validateReportDefinition(definitionInput);
      if (checked.ok && isReportOtherSource(checked.value.source)) {
        // Accessions, donors or loans (T-143d, D-465): the screens' own
        // reads, as the person, so each keeps its permission and what it hides.
        const source = checked.value.source;
        const { runSourceReport } = await import("./report-sources.js");
        return runSourceReport(composed, context, { ...checked.value, source });
      }
      return run("runReport", context, async (tx, who): Promise<ServiceResult<ReportRun>> => {
        const org = who.organizationId;
        const definition = validateReportDefinition(definitionInput);
        if (!definition.ok) return definition;
        const access = await readAccess(tx, org, who.actor);
        if (!access.ok) return access;
        if (!holdsAnywhere(access.value, "records.view")) return notPermitted();
        // As listItems: only whole sites the person sees every record of
        // (D-074, D-079), and of those only the working site when one is given.
        const whole = await wholeSites(tx, org, access.value, "records.view");
        let sites: "all" | readonly SiteId[];
        if (who.siteId === null) {
          sites = whole as "all" | readonly SiteId[];
        } else {
          const checker = new RecordAccess(tx, org, access.value, "read");
          if (!(await checker.worksOn(who.siteId))) return unknownSite(["context", "siteId"]);
          sites = whole === "all" || whole.includes(who.siteId) ? [who.siteId] : [];
        }
        await tx.rows(
          sql`SELECT set_config('statement_timeout', ${String(REPORT_TIME_LIMIT_MS)}, true)`,
        );
        try {
          const types = await listStoredRecordTypes(tx, org);
          const type = types.find((t) => t.key === definition.value.recordType);
          if (type === undefined) {
            return refusal(["recordType"], "unknown_record_type", "There is no such record type.");
          }
          const d = definition.value;
          const fieldKeys = [
            ...new Set(
              [
                ...d.columns,
                ...d.filters.map((f) => f.column),
                ...(d.sort === undefined ? [] : [d.sort.column]),
                ...(d.groupBy === undefined ? [] : [d.groupBy]),
              ].filter(
                (c) =>
                  c !== "title" &&
                  c !== "state" &&
                  c !== "updated" &&
                  !(
                    d.source === "events" && (REPORT_EVENT_COLUMNS as readonly string[]).includes(c)
                  ),
              ),
            ),
          ];
          const read =
            sites !== "all" && sites.length === 0
              ? { ok: true as const, value: { records: [], more: false } }
              : await readReportRecords(tx, org, {
                  sites,
                  recordType: definition.value.recordType,
                  fieldKeys,
                  ...(definition.value.state === undefined
                    ? {}
                    : { state: definition.value.state }),
                });
          if (!read.ok) return read;
          // The columns: every field of the templates these records use, and
          // of the record type's default template (first label wins).
          const keys = [
            type.defaultTemplateKey,
            ...new Set(read.value.records.map((r) => r.templateKey)),
          ];
          const fields = new Map<string, ReportField>();
          for (const key of [...new Set(keys)]) {
            const template = await readTemplate(tx, org, key);
            if (template?.ok !== true) continue;
            for (const d of template.value.template.fields) {
              if (fields.has(d.key)) continue;
              fields.set(d.key, {
                key: d.key,
                label: d.label,
                kind: d.kind,
                ...(d.options === undefined ? {} : { options: d.options }),
              });
            }
          }
          let rows: readonly ReportRecord[] = read.value.records;
          let eventsCut = false;
          if (d.source === "events") {
            // One row per collection management event of these records
            // (T-159b3), read as the records were: only those the person
            // may view; who it names only when on a site the report reads.
            const byId = new Map(read.value.records.map((r) => [r.recordId as string, r]));
            const { readReportEvents } = await import("@oculus/db/on-demand");
            const found = await readReportEvents(tx, org, [...byId.keys()], sites, MAX_REPORT_ROWS);
            eventsCut = found.more;
            rows = found.events.flatMap((e): ReportRecord[] => {
              const record = byId.get(e.recordId);
              const raw: unknown = e.definition;
              if (record === undefined || typeof raw !== "object" || raw === null) return [];
              const ev = raw as Record<string, unknown>;
              const text = (v: unknown) => (typeof v === "string" ? v : "");
              const type = text(ev.type);
              return [
                {
                  title: record.title,
                  state: record.state,
                  updatedAt: record.updatedAt,
                  fields: {
                    ...record.fields,
                    event_type:
                      type === "other"
                        ? text(ev.label) || "Other"
                        : (EVENT_TYPE_LABELS[type] ?? type),
                    event_on: text(ev.on),
                    event_by: text(ev.by) || (e.agentTitle ?? ""),
                    event_outcome: text(ev.outcome),
                  },
                },
              ];
            });
          }
          const result = runReportRows(definition.value, [...fields.values()], rows);
          if (!result.ok) return result;
          return {
            ok: true,
            value: Object.freeze({
              ...result.value,
              truncated: read.value.more || eventsCut || result.value.rowsCut,
            }),
          };
        } catch (error) {
          if (sqlState(error) === "57014") {
            return refusal(
              [],
              "report_timeout",
              "The report took too long and was stopped. Narrow it with a state or a smaller site.",
            );
          }
          throw error;
        }
      });
    },

    async spreadsheetFileSaved(context, sha256) {
      return run("spreadsheetFileSaved", context, async (tx, who) => {
        const site = await sheetSite(tx, who, sha256);
        if (!site.ok) return site;
        const saved = await readSheetFile(tx, who.organizationId, site.siteId, sha256 as string);
        // Begun and nothing made yet: not saved before.
        return { ok: true, value: saved === null || saved.created === 0 ? null : saved };
      });
    },

    async startSpreadsheetFile(context, sha256, again) {
      return run("startSpreadsheetFile", context, async (tx, who) => {
        const site = await sheetSite(tx, who, sha256);
        if (!site.ok) return site;
        const begun = await tx.rows(sql`
          INSERT INTO public.spreadsheet_import_files AS f
            (organization_id, site_id, sha256, created, first_saved_by)
          VALUES (${who.organizationId}::uuid, ${site.siteId}::uuid, ${sha256}, 0,
                  ${site.userId}::uuid)
          ON CONFLICT (organization_id, site_id, sha256) DO UPDATE
            SET times = CASE WHEN f.created = 0 THEN f.times ELSE f.times + 1 END,
                last_saved_at = clock_timestamp()
            WHERE (f.created > 0 AND ${again}::boolean)
               OR (f.created = 0 AND f.last_saved_at < clock_timestamp() - interval '10 minutes')
          RETURNING 1 AS one`);
        const saved = await readSheetFile(tx, who.organizationId, site.siteId, sha256 as string);
        return {
          ok: true,
          value: Object.freeze({
            started: begun.length > 0,
            saved: saved === null || saved.created === 0 ? null : saved,
          }),
        };
      });
    },

    async noteSpreadsheetFile(context, sha256, created) {
      return run("noteSpreadsheetFile", context, async (tx, who) => {
        if (typeof created !== "number" || !Number.isInteger(created) || created < 0) {
          return refusal(
            ["created"],
            "invalid_count",
            "How many drafts were made: a whole number.",
          );
        }
        const site = await sheetSite(tx, who, sha256);
        if (!site.ok) return site;
        // Nothing made: free to be saved again at once, and an earlier count stands.
        await tx.execute(sql`
          UPDATE public.spreadsheet_import_files
          SET created = CASE WHEN ${created}::int = 0 THEN created ELSE ${created}::int END,
              last_saved_at = CASE WHEN ${created}::int = 0 AND created = 0
                                   THEN clock_timestamp() - interval '1 day'
                                   ELSE clock_timestamp() END
          WHERE organization_id = ${who.organizationId}::uuid AND site_id = ${site.siteId}::uuid
            AND sha256 = ${sha256}`);
        const saved = await readSheetFile(tx, who.organizationId, site.siteId, sha256 as string);
        if (saved === null) return refusal([], "not_saved", "The file couldn't be noted.");
        return { ok: true, value: saved };
      });
    },

    async matchFileNames(context, fileNames) {
      return run(
        "matchFileNames",
        context,
        async (tx, who): Promise<ServiceResult<FileNameMatches>> => {
          const org = who.organizationId;
          if (
            !Array.isArray(fileNames) ||
            fileNames.length === 0 ||
            fileNames.length > MAX_FILE_NAMES ||
            !fileNames.every(
              (n): n is string =>
                typeof n === "string" && n.length > 0 && n.length <= MAX_FILE_NAME_LENGTH,
            )
          ) {
            return refusal(
              ["fileNames"],
              "invalid_file_names",
              `Give from 1 to ${String(MAX_FILE_NAMES)} file names, each at most ${String(MAX_FILE_NAME_LENGTH)} characters.`,
            );
          }
          const access = await readAccess(tx, org, who.actor);
          if (!access.ok) return access;
          if (who.siteId === null) {
            return refusal(
              ["context", "siteId"],
              "site_required",
              "Choose a site to work in first: a batch upload adds to one site.",
            );
          }
          const checker = new RecordAccess(tx, org, access.value, "read");
          if (!(await checker.worksOn(who.siteId))) return unknownSite(["context", "siteId"]);
          // Making drafts here is what the plan is for: someone who can't
          // gets no list of which numbers this site's records hold.
          if (!permits(access.value, "records.create", { on: "catalog", site: who.siteId })) {
            return notPermitted();
          }
          // As the items list (D-074, D-079): only records of the working site,
          // and only if the person sees every record of it.
          const whole = await wholeSites(tx, org, access.value, "records.view");
          const sites: readonly SiteId[] =
            whole === "all" || whole.includes(who.siteId) ? [who.siteId] : [];
          const types = await readIdentifierTypes(tx, org);
          if (!types.ok) return { ok: false, issues: types.issues };
          await tx.rows(
            sql`SELECT set_config('statement_timeout', ${String(searchTimeoutMs)}, true)`,
          );
          try {
            const files = await planFileNames(
              fileNames,
              fileNameMatchers(types.value),
              async (value): Promise<readonly MatchedRecord[]> => {
                if (sites.length === 0) return [];
                const found = await searchStoredRecords(tx, org, value, { limit: 3, sites });
                if (!found.ok) return [];
                return found.value.hits
                  .filter((h) => h.matchedBy.includes("identifier"))
                  .map((h) =>
                    Object.freeze({
                      recordId: h.recordId,
                      title: h.title,
                      kind: h.kind,
                      state: h.state,
                      version: h.version,
                    }),
                  );
              },
            );
            return { ok: true, value: Object.freeze({ files }) };
          } catch (error) {
            if (sqlState(error) === "57014") {
              return refusal(
                ["fileNames"],
                "search_timeout",
                "Looking up the numbers took too long and was stopped. Try fewer files at a time.",
              );
            }
            throw error;
          }
        },
      );
    },

    async listRecordTypes(context) {
      return run("listRecordTypes", context, async (tx, who) => {
        const access = await readAccess(tx, who.organizationId, who.actor);
        if (!access.ok) return access;
        // As templates (D-079): anyone who may view records anywhere.
        if (
          !holdsAnywhere(access.value, "records.view") &&
          !holdsAnywhere(access.value, "catalog.definitions")
        ) {
          return notPermitted();
        }
        return { ok: true, value: await listStoredRecordTypes(tx, who.organizationId) };
      });
    },

    async siteAbilities(context) {
      return run(
        "siteAbilities",
        context,
        async (tx, who): Promise<ServiceResult<SiteAbilities>> => {
          const access = await readExhibitAccess(tx, who.organizationId, who.actor);
          if (!access.ok) return access;
          const given = who.siteId !== null && exhibitsOnSite(access.value, who.siteId).size > 0;
          const checker = new RecordAccess(tx, who.organizationId, access.value, "read");
          if (who.siteId !== null && !given && !(await checker.worksOn(who.siteId))) {
            return unknownSite(["context", "siteId"]);
          }
          const site = who.siteId;
          // Making a record needs the create permission somewhere on the
          // working site (a scoped grant counts: its holder files under its
          // unit); the save checks the place itself.
          const onSite = (permission: Permission): boolean =>
            access.value.systemManager ||
            access.value.grants.some(
              (g) =>
                (g.siteId === null || g.siteId === site) &&
                grantPermissions(g).includes(permission),
            );
          const kinds =
            site === null && !access.value.systemManager
              ? []
              : onSite("records.create")
                ? ["object", "archival_unit", "digital_asset", "agent", "place", "event"]
                : onSite("media.attach")
                  ? ["digital_asset"]
                  : [];
          return {
            ok: true,
            value: Object.freeze({
              createKinds: Object.freeze(kinds),
              edit: (site !== null || access.value.systemManager) && onSite("records.edit"),
              donors: (site !== null || access.value.systemManager) && onSite("donors.edit"),
              review: holdsAnywhere(access.value, "records.publish"),
              exhibits:
                given &&
                site !== null &&
                !permits(access.value, "site.settings", { on: "site", siteId: site }),
              design:
                site !== null &&
                permits(access.value, "site.settings", { on: "site", siteId: site }),
              view:
                access.value.systemManager ||
                (site !== null &&
                  access.value.grants.some(
                    (g) =>
                      (g.siteId === null || g.siteId === site) &&
                      g.scope === null &&
                      grantPermissions(g).includes("records.view"),
                  )),
              roles: Object.freeze(
                site === null || access.value.systemManager
                  ? []
                  : [
                      ...new Set(
                        access.value.grants
                          .filter((g) => g.siteId === null || g.siteId === site)
                          .map((g) => g.role),
                      ),
                    ],
              ),
            }),
          };
        },
      );
    },

    ...adminOperations(run),
    ...assistantOperations(run),
    ...problemOperations(run),
    ...definitionOperations(run, { maxListedPublished: options.maxListedPublished }),
    ...peopleOperations(db, run, onError, searchTimeoutMs),
    ...files,
    // A site's logo (T-079c, D-138): a file of its own, through the same queue.
    ...siteLogoOperations(run, options.files, scanQueue, fileWarning),
    ...siteMediaOperations(run, options.files, scanQueue, fileWarning),
    // A site's redirects from old links (T-088a, D-167).
    ...siteRedirectOperations(run),
    ...siteNewsOperations(run),
    ...shareOperations(db, run, outside),
    ...accessionOperations(run, searchTimeoutMs),
    ...storageOperations(run),
    // Relationship types (T-155b1, D-318): loaded when first used, not by
    // every request in one-request mode (D-273's start-up budget).
    listRelationshipTypes: async (context) =>
      (await import("./relationship-types.js"))
        .relationshipTypeOperations(run)
        .listRelationshipTypes(context),
    saveRelationshipType: async (context, key, type, options) =>
      (await import("./relationship-types.js"))
        .relationshipTypeOperations(run)
        .saveRelationshipType(context, key, type, options),
    // Packs (T-123b, D-283): loaded when first used, not at start-up (D-273).
    listPacks: async (context) =>
      (await import("./packs.js")).packOperations(run).listPacks(context),
    installPack: async (context, file, options) =>
      (await import("./packs.js")).packOperations(run).installPack(context, file, options),
    sitePacks: async (context, siteId) =>
      (await import("./packs.js")).packOperations(run).sitePacks(context, siteId),
    offerSitePacks: async (context, siteId, keys) =>
      (await import("./packs.js")).packOperations(run).offerSitePacks(context, siteId, keys),
    removePack: async (context, packKey, options) =>
      (await import("./packs.js")).packOperations(run).removePack(context, packKey, options),
    ...themeOperations(run),
    ...sitePublicAccessOperations(run),
    ...deedTemplateOperations(run),
    // An approved template as a paper form, filled from an accession (T-073c3b, D-214).
    ...paperDeedOperations(run),
    ...deedSubmissionOperations(run, {
      store: options.files,
      mayAttach: (context, accessionId, check) =>
        files.mayAttachAccessionFile(context, accessionId, check),
      attach: (context, accessionId, received, attachOptions) =>
        files.attachAccessionFile(context, accessionId, received, attachOptions),
    }),
    // A site's search and sharing settings (T-088c1, D-169).
    ...siteSearchOperations(run),
    // "Powered by Oculus" in a site's footer (T-108, D-218).
    ...footerCreditOperations(run),
    // A site's Advanced design setting (T-131f): its own screen only, loaded when used (T-131t).
    ...onDemand<AdvancedDesignOperations>(
      async () => (await import("./site-advanced-design.js")).advancedDesignOperations(run),
      ["readAdvancedDesign", "saveAdvancedDesign"],
    ),
    // Builder pages' revisions (T-131c2) and the page builder's library
    // (T-131l, D-511): staff screens only, loaded when used (T-131t).
    ...onDemand<PageRevisionOperations>(
      async () => (await import("./site-page-revisions.js")).pageRevisionOperations(run),
      ["listPageRevisions", "readPageRevision", "restorePageRevision"],
    ),
    // Moving a site to Blueprint's page format (T-199d).
    ...onDemand<BlueprintMoveOperations>(
      async () => (await import("./site-blueprint-move.js")).blueprintMoveOperations(run),
      ["moveSiteToBlueprint"],
    ),
    ...onDemand<BuilderTemplateOperations>(
      async () => (await import("./site-builder-templates.js")).builderTemplateOperations(run),
      ["listBuilderTemplates", "saveBuilderTemplate", "deleteBuilderTemplate"],
    ),
    ...rightsChoicesOperations(run),
    ...siteShowingOperations(run, mayChangePublicOutput),
    // A digital asset's files hidden from the public (T-132a, D-391).
    // A record's own position on a map (S-493, D-637): its panel only, loaded when used.
    ...onDemand<RecordPositionOperations>(
      async () =>
        (await import("./record-positions.js")).recordPositionOperations(
          run,
          mayChangePublicOutput,
        ),
      ["recordPosition", "recordPositionMap", "newPlaceMap", "setRecordPosition"],
    ),
    ...onDemand<HiddenAssetOperations>(
      async () =>
        (await import("./hidden-assets.js")).hiddenAssetOperations(run, mayChangePublicOutput),
      ["assetHidden", "setAssetHidden", "itemMediaHidden"],
    ),
    // A digital asset's image files' adjustments (S-437b, D-430).
    ...onDemand<ImageAdjustmentOperations>(
      async () =>
        (await import("./image-adjustments.js")).imageAdjustmentOperations(
          run,
          mayChangePublicOutput,
          options.files,
        ),
      ["imageAdjustments", "setImageAdjustments"],
    ),
    // Old maps laid over today's (T-215, D-1465).
    ...onDemand<OldMapOperations>(
      async () =>
        (await import("./old-maps.js")).oldMapOperations(run, options.files, mayChangePublicOutput),
      ["oldMaps", "saveOldMap", "removeOldMap"],
    ),
    // An item's scans in their own order (S-878, D-950).
    ...onDemand<ScanOrderOperations>(
      async () => (await import("./scan-order.js")).scanOrderOperations(run, mayChangePublicOutput),
      ["setScanOrder"],
    ),
    // The pictures of a person, place or event, and the main one (S-2880, D-1440).
    ...onDemand<MainPictureOperations>(
      async () =>
        (await import("./main-pictures.js")).mainPictureOperations(run, mayChangePublicOutput),
      ["authorityPhotos", "setMainPicture"],
    ),
    // Which pages and exhibits use a record, and what left an exhibit (T-207i).
    ...onDemand<RecordPageUseOperations>(
      async () => (await import("./record-page-uses.js")).recordPageUseOperations(run),
      ["recordPageUses", "exhibitGoneItems"],
    ),
    // Image rights: a largest public side and a watermark (T-158b, D-432).
    ...onDemand<ImageRightsOperations>(
      async () => (await import("./image-rights.js")).imageRightsOperations(run),
      ["imageRights", "setImageRights"],
    ),
    // A public submission becomes a draft record (T-165, D-505): made by
    // createRecord's own work, every check of it, in this transaction.
    ...onDemand<SubmissionDraftOperations>(
      async () =>
        (await import("./submission-drafts.js")).submissionDraftOperations(
          run,
          (tx, who, draft, reason) => createOne(tx, who as Who, draft, undefined, reason),
        ),
      ["draftFromSubmission", "submissionRecords"],
    ),
    // Volunteer transcription (T-140a, D-504).
    ...onDemand<TranscriptionOperations>(
      async () => (await import("./transcriptions.js")).transcriptionOperations(run, clock),
      [
        "transcriptionOpening",
        "setTranscriptionOpening",
        "receiveTranscription",
        "eraseTranscriptionEmail",
        "listTranscriptions",
        "transcriptionQueue",
        "approveTranscription",
        "rejectTranscription",
        "transcriptionCredits",
        "transcriptionProgress",
        "transcriptionTables",
        "transcriptionTarget",
        "transcriptionOpenHere",
      ],
    ),
    // The Sites screen, and asking for a site to be deleted (S-3340, S-3350).
    ...onDemand<ManagedSiteOperations>(
      async () => (await import("./sites-managed.js")).managedSiteOperations(run),
      [
        "managedSites",
        "siteDeletionBlocks",
        "askSiteDeletion",
        "answerSiteDeletion",
        "cancelSiteDeletion",
        "restoreSite",
      ],
    ),
    // Messages from the public about an item (T-196a).
    ...onDemand<ItemMessageOperations>(
      async () =>
        (await import("./item-messages.js")).itemMessageOperations(
          run,
          clock,
          options.files,
          scanQueue,
          fileWarning,
        ),
      [
        "itemMessageTarget",
        "receiveItemMessage",
        "confirmItemMessage",
        "anotherItemMessageCode",
        "visitorMessages",
        "replyToItemMessage",
        "mayAttachItemMessageFile",
        "receiveItemMessageWithFile",
        "itemMessageFileContent",
        "listItemMessages",
        "readItemMessage",
        "updateItemMessage",
        "deleteItemMessage",
        "itemMessageCount",
        "itemMessageAccess",
        "listItemMessageReaders",
        "addItemMessageReader",
        "removeItemMessageReader",
        "itemMessageAlertSetting",
        "setItemMessageAlertSetting",
      ],
    ),
    // Visitor groups and cultural protocols (T-172a, D-502).
    ...onDemand<CulturalProtocolOperations>(
      async () =>
        (await import("./cultural-protocols.js")).culturalProtocolOperations(
          run,
          // Through publicChangeRefused: the deployment's answer read as untrusted.
          (tx, request) =>
            publicChangeRefused(
              tx,
              { organizationId: request.organizationId, actor: request.actor },
              request.recordId,
              request.change,
            ),
        ),
      [
        "listVisitorGroups",
        "saveVisitorGroup",
        "removeVisitorGroup",
        "listCulturalProtocols",
        "saveCulturalProtocol",
        "removeCulturalProtocol",
        "recordProtocol",
        "setRecordProtocol",
      ],
    ),
    // The public's sign-in and visitor groups' members (T-172c, D-658).
    ...onDemand<VisitorMemberOperations>(
      async () => (await import("./visitor-members.js")).visitorMemberOperations(run),
      [
        "visitorSignIn",
        "setVisitorSignIn",
        "listVisitorGroupMembers",
        "addVisitorGroupMember",
        "changeVisitorGroupMember",
        "removeVisitorGroupMember",
      ],
    ),
    // Visitors' sign-in with a Google or Microsoft account (S-655, D-801).
    ...onDemand<VisitorProviderOperations>(
      async () => (await import("./visitor-providers.js")).visitorProviderOperations(run),
      [
        "visitorProviders",
        "setSiteVisitorProvider",
        "saveVisitorProvider",
        "removeVisitorProvider",
      ],
    ),
    // TK and BC Labels and Notices on records (T-173a).
    ...onDemand<CulturalLabelOperations>(
      async () =>
        (await import("./cultural-labels.js")).culturalLabelOperations(
          run,
          // Through publicChangeRefused: the deployment's answer read as untrusted.
          (tx, request) =>
            publicChangeRefused(
              tx,
              { organizationId: request.organizationId, actor: request.actor },
              request.recordId,
              request.change,
            ),
        ),
      ["recordLabels", "setRecordLabels", "recordLabelHistory"],
    ),
    // Community records and their invitations (T-174, D-661).
    ...onDemand<CommunityRecordOperations>(
      async () =>
        (await import("./community-records.js")).communityRecordOperations(
          run,
          // Through publicChangeRefused: the deployment's answer read as untrusted.
          (tx, request) =>
            publicChangeRefused(
              tx,
              { organizationId: request.organizationId, actor: request.actor },
              request.recordId,
              request.change,
            ),
        ),
      [
        "communityRecords",
        "saveCommunityRecord",
        "moveCommunityRecord",
        "setCommunityRecordProtocol",
        "removeCommunityRecord",
        "communityRecordHistory",
        "waitingCommunityRecords",
        "inviteCommunityRecord",
        "withdrawCommunityInvitation",
        "communityInvitationForLink",
        "receiveCommunityRecord",
      ],
    ),
    // The NAGPRA switch and mark (T-171b1, D-602).
    ...onDemand<NagpraOperations>(
      async () => (await import("./nagpra.js")).nagpraOperations(run),
      [
        "nagpraSettings",
        "setNagpraSettings",
        "nagpraMark",
        "setNagpraMark",
        "nagpraHistory",
        "nagpraHandling",
        "nagpraConsents",
        "recordNagpraConsent",
        "withdrawNagpraConsent",
      ],
    ),
    // NAGPRA summaries and inventories (T-171c1, D-607).
    ...onDemand<NagpraDocumentOperations>(
      async () => (await import("./nagpra-documents.js")).nagpraDocumentOperations(run),
      [
        "listNagpraDocuments",
        "readNagpraDocument",
        "createNagpraDocument",
        "updateNagpraDocument",
        "saveNagpraDocumentItem",
        "removeNagpraDocumentItem",
        "requestNagpraExtension",
        "decideNagpraExtension",
        "saveNagpraParty",
        "removeNagpraParty",
        "recordNagpraConsultation",
        "updateNagpraConsultation",
        "nagpraDocumentHistory",
      ],
    ),
    // NAGPRA repatriation requests (T-171e, D-655).
    ...onDemand<NagpraRequestOperations>(
      async () => (await import("./nagpra-requests.js")).nagpraRequestOperations(run),
      [
        "setNagpraNotice",
        "recordNagpraRequest",
        "updateNagpraRequest",
        "recordNagpraStep",
        "takeBackNagpraStep",
        "recordNagpraTransfer",
      ],
    ),
    // An organization's own sign-in pictures (T-124k, D-409).
    ...onDemand<SignInPictureOperations>(
      async () => (await import("./sign-in-pictures.js")).signInPictureOperations(run),
      ["listSignInPictures", "setSignInPicture", "removeSignInPicture"],
    ),
    // Single sign-on providers (T-156a, D-417).
    ...onDemand<SignInProviderOperations>(
      async () => (await import("./sign-in-providers.js")).signInProviderOperations(run),
      [
        "listSignInProviders",
        "addSignInProvider",
        "changeSignInProvider",
        "removeSignInProvider",
        "listPersonProviderAccounts",
        "untiePersonProviderAccount",
      ],
    ),
    // What visitors send through a site's forms (T-088h1, D-173).
    ...submissionOperations(run, clock),
    ...loanOperations(run),
    // Physical exhibitions (T-154a, D-316).
    // Intake, or object entry (T-168a, D-351).
    ...onDemand<IntakeOperations>(
      async () => (await import("./intakes.js")).intakeOperations(run),
      ["listIntakes", "readIntake", "saveIntake", "intakeHistory", "recordIntakes"],
    ),
    // Object exit (T-168b1, D-354).
    ...onDemand<ExitOperations>(
      async () => (await import("./exits.js")).exitOperations(run),
      ["listExits", "readExit", "saveExit", "exitHistory", "recordExits", "recordExitMove"],
    ),
    // Read-only API keys (T-162b1, D-350).
    ...onDemand<ApiKeyOperations>(
      async () => (await import("./api-keys.js")).apiKeyOperations(run),
      ["listApiKeys", "makeApiKey", "revokeApiKey"],
    ),
    // Sync keys between installs (T-162c2a, D-361).
    ...onDemand<SyncKeyOperations>(
      async () => (await import("./sync-keys.js")).syncKeyOperations(run),
      ["listSyncKeys", "makeSyncKey", "revokeSyncKey"],
    ),
    // Links to other installs that the background job syncs with (T-162c3, D-488).
    ...onDemand<SyncLinkOperations>(
      async () => (await import("./sync-links.js")).syncLinkOperations(run),
      ["listSyncLinks", "makeSyncLink", "changeSyncLink", "removeSyncLink"],
    ),
    // Sync conflicts shown to a person and settled by one (T-162d, D-492).
    ...onDemand<SyncConflictOperations>(
      async () => (await import("./sync-conflicts.js")).syncConflictOperations(run),
      ["listSyncConflicts", "readSyncConflict", "settleSyncConflict", "retrySyncCopy"],
    ),
    // The install's portal: which sites an organization puts in it (T-161, D-489).
    ...onDemand<PortalOperations>(
      async () => (await import("./portal-sites.js")).portalOperations(run),
      ["portalChoices", "setPortalSite"],
    ),
    // Reading a set for sync (T-162c2b1, D-361).
    ...onDemand<SyncOperations>(
      async () =>
        (await import("./sync.js")).syncOperations(run, {
          // Applying a copy (T-162c2b2, D-365): the ordinary save, every
          // check of it included, as the key's maker in this transaction.
          create: (tx, who, draft, reason, id) =>
            createOne(tx, { ...who, sessionId: null }, draft, undefined, reason, undefined, id),
          update: (tx, who, recordId, draft, options) =>
            updateRecordIn(tx, { ...who, sessionId: null }, recordId, draft, options),
          heldForReview,
          propose: proposeSyncCopy,
          // Carrying a restore across (S-583, D-590): the record put back
          // here as the Deleted list would, its terms rebuilt. Only for a
          // record of the key's set, whose maker `setOf` has checked is a
          // system manager, who may restore any record (D-586).
          restore: async (tx, who, recordId, reason) => {
            const { restoreDeletedRecord } = await import("@oculus/db/on-demand");
            const restored = await restoreDeletedRecord(tx, who.organizationId, recordId, {
              actor: who.actor,
              reason,
            });
            if (!restored.ok) return restored;
            const terms = await refreshTerms(tx, who.organizationId, recordId);
            return terms ?? { ok: true, value: { version: restored.value.version } };
          },
        }),
      [
        "syncSetRecords",
        "syncRecordContent",
        "syncRecordContents",
        "syncApplyCopy",
        "syncLeaveSet",
        "syncFilePlace",
      ],
    ),
    // Deaccessioning (T-146a, D-339).
    ...onDemand<DeaccessionOperations>(
      async () => (await import("./deaccessions.js")).deaccessionOperations(run),
      [
        "listDeaccessions",
        "readDeaccession",
        "saveDeaccession",
        "deaccessionHistory",
        "deaccessionReport",
        "recordDeaccessions",
      ],
    ),
    ...onDemand<ExhibitionOperations>(
      async () => (await import("./exhibitions.js")).exhibitionOperations(run),
      [
        "listExhibitions",
        "readExhibition",
        "saveExhibition",
        "exhibitionHistory",
        "recordExhibitions",
        "installExhibition",
        "closeExhibition",
      ],
    ),
    // Membership levels and memberships (T-142b, D-338).
    ...onDemand<MembershipOperations>(
      async () => (await import("./memberships.js")).membershipOperations(run),
      [
        "listMembershipLevels",
        "saveMembershipLevel",
        "listMemberships",
        "saveMembership",
        "membershipHistory",
        "membershipsDue",
        "reminderRecipients",
        "mailingList",
        "recordReminders",
        "reminderBatches",
        "memberRoster",
      ],
    ),
    // Gifts, funds and campaigns (T-142c, D-338).
    ...onDemand<GiftOperations>(
      async () => (await import("./gifts.js")).giftOperations(run),
      [
        "listGiftDesignations",
        "saveGiftDesignation",
        "listGifts",
        "saveGift",
        "giftHistory",
        "listPledges",
        "savePledge",
        "pledgeHistory",
        "giftsByYear",
      ],
    ),
    // Saved sets of records (T-147a, D-353).
    ...onDemand<RecordSetOperations>(
      async () => (await import("./record-sets.js")).recordSetOperations(run),
      ["listRecordSets", "readRecordSet", "saveRecordSet", "deleteRecordSet"],
    ),
    // Inventory checks (T-148a, D-501).
    ...onDemand<InventoryOperations>(
      async () => (await import("./inventories.js")).inventoryOperations(run),
      [
        "listInventories",
        "readInventory",
        "startInventory",
        "markInventoryRecord",
        "finishInventory",
        "missingRecords",
        "missingDetails",
        "recordMissing",
        "markMissing",
      ],
    ),
    // System setup's facts (T-189, D-407).
    ...onDemand<SystemSetupOperations>(
      async () => (await import("./system-setup.js")).systemSetupOperations(run),
      ["systemSetupFacts", "saveOrganizationContact", "finishSystemSetup"],
    ),
    // Collection assessments (T-134, D-405).
    ...onDemand<AssessmentOperations>(
      async () => (await import("./assessments.js")).assessmentOperations(run),
      ["assessments", "addAssessment", "assessmentReport"],
    ),
    // Recurring care (S-555, D-670).
    ...onDemand<CareTaskOperations>(
      async () => (await import("./care-tasks.js")).careTaskOperations(run),
      [
        "listCareTasks",
        "readCareTask",
        "addCareTask",
        "changeCareTask",
        "careTaskDone",
        "careStaff",
        "careReminderPlan",
        "recordCareReminders",
      ],
    ),
    // What records need, and their planned condition checks (S-632, D-671).
    ...onDemand<CareNeedsOperations>(
      async () => (await import("./care-needs.js")).careNeedsOperations(run),
      ["careNeeds", "saveCareNeeds", "plannedChecks"],
    ),
    // The media browser (S-2810).
    ...onDemand<SitePictureOperations>(
      async () => (await import("./site-pictures.js")).sitePictureOperations(run),
      [
        "sitePictures",
        "saveMediaFolder",
        "removeMediaFolder",
        "fileMediaPicture",
        "keepArchivePicture",
        "dropArchivePicture",
      ],
    ),
    // The people a site names in public (T-201, D-730).
    ...onDemand<PersonnelOperations>(
      async () => (await import("./personnel.js")).personnelOperations(run),
      [
        "sitePersonnel",
        "savePersonnelProfile",
        "removePersonnelProfile",
        "savePersonnelTypes",
        "orderPersonnel",
        "myPersonnelProfiles",
        "saveMyPersonnelProfile",
      ],
    ),
    // The people who sign in, for each other (S-3170, D-1500).
    ...onDemand<StaffDirectoryOperations>(
      async () => (await import("./staff-directory.js")).staffDirectoryOperations(run),
      [
        "staffDirectory",
        "staffPerson",
        "staffPhoto",
        "staffProfileToEdit",
        "saveStaffProfileOf",
        "saveStaffPhotoOf",
      ],
    ),
    // Messages between them (S-3300, D-1501).
    ...onDemand<StaffMessageOperations>(
      async () => (await import("./staff-messages.js")).staffMessageOperations(run),
      [
        "staffConversations",
        "staffConversation",
        "startStaffConversation",
        "sendStaffMessage",
        "readStaffConversation",
        "unreadStaffMessages",
        "chooseStaffMail",
        "addStaffFile",
        "staffFile",
      ],
    ),
    // Tickets (S-3310, D-1502).
    ...onDemand<StaffTicketOperations>(
      async () => (await import("./staff-tickets.js")).staffTicketOperations(run),
      [
        "staffTickets",
        "similarTickets",
        "sendTicket",
        "staffTicket",
        "answerTicket",
        "changeTicketOf",
        "joinTicket",
      ],
    ),
    // Emergency plans and what is saved first (S-627, D-672).
    ...onDemand<EmergencyOperations>(
      async () => (await import("./emergency.js")).emergencyOperations(run),
      [
        "emergencyPlan",
        "saveEmergencyPlan",
        "emergencyListPdf",
        "salvagePriority",
        "setSalvagePriority",
      ],
    ),
    // Damage and loss (S-628, D-673).
    ...onDemand<IncidentOperations>(
      async () => (await import("./incidents.js")).incidentOperations(run),
      [
        "listIncidents",
        "readIncident",
        "addIncident",
        "changeIncident",
        "addIncidentReport",
        "objectDescription",
        "objectDescriptionPdf",
        "incidentPdf",
      ],
    ),
    // Documentation plans, collections reviews and audits (S-633, D-680).
    ...onDemand<DocumentationOperations>(
      async () => (await import("./documentation.js")).documentationOperations(run),
      [
        "documentationPlans",
        "saveDocumentationPlan",
        "saveDocumentationProject",
        "documentationStaff",
        "collectionReviews",
        "readCollectionReview",
        "saveCollectionReview",
        "addReviewResult",
        "collectionAudits",
        "readCollectionAudit",
        "startCollectionAudit",
        "checkAuditRecord",
        "fixAuditRecord",
        "finishCollectionAudit",
      ],
    ),
    // Records printed as sheets, cards or a list (S-557).
    ...onDemand<RecordSheetOperations>(
      async () => (await import("./record-sheets.js")).recordSheetOperations(run, () => composed),
      ["printRecords"],
    ),
    // Links to one report for someone without an account (T-176b2, D-681).
    ...onDemand<ReportShareOperations & ReportReplyOperations>(
      async () =>
        (await import("./report-shares.js")).reportShareOperations(db, run, () => composed, {
          store: options.files,
          scans: scanQueue,
          warn: fileWarning,
        }),
      [
        "reportShares",
        "shareReport",
        "revokeReportShare",
        "openSharedReport",
        "sharedReportFile",
        "sharedReportPhoto",
        "reportReplies",
        "mayReplyToReport",
        "replyToReport",
        "reportReplyPhoto",
        "acceptReportReply",
        "dismissReportReply",
      ],
    ),
    // Rights records (S-629, D-710).
    ...onDemand<RightsRecordOperations>(
      async () => (await import("./rights-records.js")).rightsRecordOperations(run),
      [
        "listRightsRecords",
        "readRightsRecord",
        "addRightsRecord",
        "changeRightsRecord",
        "rightsReminderPlan",
        "recordRightsReminders",
      ],
    ),
    // Reproductions (S-630, D-711).
    ...onDemand<ReproductionOperations>(
      async () => (await import("./reproductions.js")).reproductionOperations(run),
      [
        "listReproductionRequests",
        "readReproductionRequest",
        "addReproductionRequest",
        "changeReproductionRequest",
        "reproduction",
        "saveReproduction",
      ],
    ),
    // Entry terms and signatures, and what is due back (S-631, D-712).
    ...onDemand<MovementSignatureOperations>(
      async () => (await import("./movement-signatures.js")).movementSignatureOperations(run),
      [
        "entryTerms",
        "saveEntryTerms",
        "movementSignatures",
        "signMovement",
        "returnsDue",
        "returnReminderPlan",
        "recordReturnReminders",
      ],
    ),
    // Uses of the collection (S-616, D-649).
    ...onDemand<CollectionUseOperations>(
      async () => (await import("./collection-uses.js")).collectionUseOperations(run),
      [
        "listCollectionUses",
        "readCollectionUse",
        "addCollectionUse",
        "changeCollectionUse",
        "bookVisitFromRequest",
        "useOfRequest",
        "collectionUseCounts",
      ],
    ),
    // People tagged in a photo (T-195, D-471).
    ...onDemand<PhotoTagOperations>(
      async () => (await import("./photo-tags.js")).photoTagOperations(run),
      [
        "listPhotoTags",
        "savePhotoTag",
        "deletePhotoTag",
        "photosWithUnidentified",
        "peopleWithoutPhotos",
      ],
    ),
    // Custom working stages beside the publishing states (T-193, D-470).
    ...onDemand<WorkStageOperations>(
      async () => (await import("./work-stages.js")).workStageOperations(run),
      [
        "listStageSets",
        "saveStageSet",
        "deleteStageSet",
        "recordStage",
        "moveRecordStage",
        "stageQueue",
        "batchMoveStage",
      ],
    ),
    // Conservation treatments (T-170a, D-466).
    ...onDemand<TreatmentOperations>(
      async () => (await import("./treatments.js")).treatmentOperations(run),
      [
        "treatments",
        "readTreatment",
        "treatmentHistory",
        "saveTreatment",
        "valuations",
        "addValuation",
        "listPolicies",
        "policiesDue",
        "policyHistory",
        "savePolicy",
        "policyReminderPlan",
        "recordPolicyReminders",
        "policyReminderBatches",
        "valueAtRisk",
      ],
    ),
    // Loan agreements from a template, loans due back and their reminders (S-472, D-690).
    ...onDemand<LoanPaperOperations>(
      async () => (await import("./loan-papers.js")).loanPaperOperations(run),
      [
        "loanAgreementWordings",
        "saveLoanAgreementWording",
        "loanAgreement",
        "loansDue",
        "loanReminderPlan",
        "recordLoanReminders",
      ],
    ),
    // What is due a second look, and what an object is booked for (S-634, D-694).
    ...onDemand<SpectrumCheckOperations>(
      async () => (await import("./spectrum-checks.js")).spectrumCheckOperations(run),
      ["careDue", "recordBookings"],
    ),
    // Unfinished wizards (T-179, D-385).
    ...onDemand<WizardDraftOperations>(
      async () => (await import("./wizard-drafts.js")).wizardDraftOperations(run),
      ["listWizardDrafts", "readWizardDraft", "saveWizardDraft", "deleteWizardDraft"],
    ),
    // Staff notifications (T-202, D-820): read through the composed operations' own checks.
    ...onDemand<NotificationOperations>(
      async () =>
        (await import("./notifications.js")).notificationOperations(run, () => composed, clock),
      [
        "notificationCount",
        "listNotifications",
        "changeNotifications",
        "chooseNotifications",
        "noteImport",
      ],
    ),
    // Spreadsheet import's saved columns and its updates (T-116, D-646).
    ...onDemand<SpreadsheetImportOperations>(
      async () => (await import("./spreadsheet-imports.js")).spreadsheetImportOperations(run),
      [
        "listSheetMappings",
        "saveSheetMapping",
        "deleteSheetMapping",
        "listSheetUpdates",
        "readSheetUpdate",
        "noteSheetUpdate",
        "noteSheetUndone",
      ],
    ),
    // PastPerfect imports and what each made (S-554, D-720).
    ...onDemand<PastPerfectOperations>(
      async () => (await import("./pastperfect-imports.js")).pastPerfectOperations(run),
      [
        "listPastPerfectImports",
        "openPastPerfectImport",
        "notePastPerfectStep",
        "openPastPerfectUndo",
        "notePastPerfectUndone",
        "pastPerfectAgents",
      ],
    ),
    // Volunteers and their hours (T-142e, D-338).
    ...onDemand<VolunteerOperations>(
      async () => (await import("./volunteers.js")).volunteerOperations(run),
      ["readVolunteer", "saveVolunteer", "saveVolunteerHours", "volunteerTotals"],
    ),
    ...customRoleOperations(run),
    // The Omeka details in staff notes, moved to public fields (S-183, D-281).
    ...omekaDetailOperations(run),
    // The Omeka S import's identifier lookup (T-093c, D-527).
    ...omekaImportOperations(run),
    ...starterLinkOperations(run),
    // The Authorities screen (T-138a, D-293).
    // Collection management events (T-159a, D-331).
    ...onDemand<CollectionEventOperations>(
      async () => (await import("./collection-events.js")).collectionEventOperations(run),
      ["collectionEvents", "addCollectionEvent"],
    ),
    // A recording's captions, subtitles, descriptions and chapters (T-141c, D-363).
    ...onDemand<RecordingTrackOperations>(
      async () =>
        (await import("./recording-tracks.js")).recordingTrackOperations(
          run,
          // Deciding a held track change changes what the public sees (S-523).
          (tx, who, recordId) => publicChangeRefused(tx, who, recordId, "publish"),
        ),
      [
        "recordingTracks",
        "recordingTrack",
        "saveRecordingTrack",
        "removeRecordingTrack",
        "listTrackHolds",
        "trackHoldText",
        "approveTrackHold",
        "rejectTrackHold",
        "withdrawTrackHold",
      ],
    ),
    // Digital preservation (T-144b, D-542): the Formats report (T-144b1,
    // D-543), the Fixity report (T-144b2, D-544) and a file's preservation
    // history (T-144b3, D-545).
    ...onDemand<PreservationOperations>(
      async () =>
        (await import("./preservation.js")).preservationOperations(
          run,
          (tx, who, recordId, rowLock, all, any) =>
            mayChange(tx, { ...who, siteId: null, sessionId: null }, recordId, rowLock, all, any),
        ),
      [
        "formatReport",
        "identifyFormatsAgain",
        "formatRegistry",
        "setFormatRisk",
        "filesAtRisk",
        "setNormalizationRule",
        "fixityReport",
        "markFixityFailuresSeen",
        "fileHistory",
        "fileHistoryPremis",
        "fileTechnicalMetadata",
      ],
    ),
    // Putting a damaged copy back from the other copy (S-542, D-623).
    ...onDemand<FixityRepairOperations>(
      async () =>
        (await import("./fixity-repair.js")).fixityRepairOperations(db, run, options.files),
      ["repairFixityCopy"],
    ),
    // Usage statistics (T-151, D-631): a site's counts, for its managers.
    ...onDemand<UsageStatisticsOperations>(
      async () => (await import("./usage-statistics.js")).usageStatisticsOperations(run),
      ["usageStatistics"],
    ),
    // A site's broken links (T-209c), for its managers.
    ...onDemand<LinkCheckOperations>(
      async () => (await import("./link-checks.js")).linkCheckOperations(run),
      ["siteBrokenLinks", "checkSiteLinks", "siteMissedAddresses", "ignoreSiteAddress"],
    ),
    // Partner collections (T-216, D-1470), for a site's managers.
    ...onDemand<PartnerOperations>(
      async () => (await import("./partner-collections.js")).partnerOperations(run),
      [
        "sitePartners",
        "addPartner",
        "changePartner",
        "turnPartner",
        "collectPartner",
        "removePartner",
      ],
    ),
    // Handwriting read on another computer and checked by a person (T-217, D-1475).
    ...onDemand<HandwritingOperations>(
      async () => (await import("./handwriting.js")).handwritingOperations(run, () => composed),
      [
        "siteHandwriting",
        "handwritingPage",
        "addHandwritingPages",
        "removeHandwritingPage",
        "handwritingSet",
        "handwritingPicture",
        "takeHandwritingReading",
        "saveHandwritingLines",
        "approveHandwriting",
        "rejectHandwriting",
      ],
    ),
    // Visitor analytics, heatmaps and Google Analytics (T-203, D-970), for a site's managers.
    ...onDemand<InsightOperations>(
      async () => (await import("./insights.js")).insightOperations(run),
      [
        "siteInsights",
        "siteHeatmaps",
        "siteHeatmap",
        "insightSettings",
        "saveInsightSettings",
        "eraseSiteInsights",
        "setSharedGoogleAnalytics",
      ],
    ),
    // Preservation copies (T-144b4, D-546): the background pass, and a file's copy.
    ...onDemand<PreservationCopyOperations>(
      async () =>
        (await import("./preservation-copies.js")).preservationCopyOperations(
          db,
          run,
          (tx, who, recordId, rowLock, all, any) =>
            mayChange(tx, { ...who, siteId: null, sessionId: null }, recordId, rowLock, all, any),
          options.files,
          scanQueue,
          fileWarning,
          options.thumbnails,
        ),
      ["makePreservationCopies", "preservationCopy", "preservationCopyContent"],
    ),
    // BagIt export (T-144b5, D-547): the setting, bags asked for, and the background pass.
    ...onDemand<BagOperations>(
      async () =>
        (await import("./bags.js")).bagOperations(
          db,
          run,
          options.files,
          scanQueue,
          fileWarning,
          // A full collection bag's finding aid (S-539): what the person who asked may export.
          async (organizationId, actor, recordId) => {
            const made = await composed.exportFindingAid({ organizationId, actor }, recordId, {
              version: "ead2002",
            });
            if (made.ok) return { ok: true, xml: made.value.xml };
            const code = made.issues[0]?.code ?? "not_available";
            // The record is there (it was just read): this person may not see it.
            return { ok: false, code: code === "unknown_record" ? "not_permitted" : code };
          },
        ),
      [
        "bagSettings",
        "saveBagSettings",
        "askForBag",
        "listBags",
        "bagToDownload",
        "buildBags",
        "askToCheckBag",
        "checkBags",
      ],
    ),
    // Two-way Archivematica (T-144b6, D-548): the settings, bags sent, and the background pass.
    ...onDemand<ArchivematicaOperations>(
      async () => (await import("./archivematica.js")).archivematicaOperations(db, run),
      [
        "archivematicaSettings",
        "saveArchivematicaSettings",
        "sendBagToArchivematica",
        "listArchivematicaTransfers",
        "listBagsSentBefore",
        "runArchivematica",
      ],
    ),
    // Off-site copies in the organization's own storage (S-594, D-781): its settings screen only.
    ...onDemand<OffsiteOperations>(
      async () => (await import("./offsite.js")).offsiteOperations(db, run),
      ["offsiteCopies", "saveOffsiteSettings", "offsiteConnection", "removeOffsiteCopies"],
    ),
    // The storage health screen (S-595, D-782).
    ...onDemand<StorageHealthOperations>(
      async () => (await import("./storage-health.js")).storageHealthOperations(db, run),
      ["storageHealth", "storageHealthFiles"],
    ),
    // The preservation settings page's schedule (S-597, D-784).
    ...onDemand<PreservationScheduleOperations>(
      async () => (await import("./preservation-schedule.js")).preservationScheduleOperations(run),
      ["preservationSchedule", "savePreservationSchedule"],
    ),
    // A public site's languages (T-139a4b, D-611): its settings screen only.
    ...onDemand<SiteLanguageOperations>(
      async () => (await import("./site-languages.js")).siteLanguageOperations(run),
      ["readSiteLanguages", "saveSiteLanguages"],
    ),
    // The text on a file's pages (T-117a, D-384).
    ...onDemand<FileTextOperations>(
      async () => (await import("./file-texts.js")).fileTextOperations(run),
      [
        "fileTexts",
        "fileText",
        "saveFileText",
        "saveImportedPageText",
        "fileTextReading",
        "readFileTextAgain",
        "recordTextStates",
        "readRecordTexts",
        "textBacklog",
        "readEveryText",
        "siteOcrLanguages",
        "setSiteOcrLanguages",
      ],
    ),
    // What the newspaper batch import looks up (T-118b2, D-614).
    ...onDemand<NewspaperRecordOperations>(
      async () => (await import("./newspaper-records.js")).newspaperRecordOperations(run),
      ["findNewspaperTitles", "newspaperIssuesOf"],
    ),
    // Reading-room researchers and their visits (T-198a, D-344).
    ...onDemand<ResearcherOperations>(
      async () => (await import("./researchers.js")).researcherOperations(run),
      [
        "researchers",
        "researcher",
        "addResearcher",
        "updateResearcher",
        "deleteResearcher",
        "addResearcherVisit",
        "removeResearcherVisit",
        "researcherHistory",
        "checkouts",
        "requestItem",
        "checkOut",
        "checkIn",
        "cancelRequest",
        "recordInReadingRoom",
        "copies",
        "recordCopy",
        "readingRoomRetention",
        "setReadingRoomRetention",
        "readingRoomStatistics",
      ],
    ),
    ...onDemand<AuthorityOperations>(
      async () => (await import("./authorities.js")).authorityOperations(run, searchTimeoutMs),
      ["listAuthorities", "authorityUses", "agentFunctions", "eventsNamed"],
    ),
    // The Collections screen (S-310, D-341).
    ...onDemand<CollectionOperations>(
      async () => (await import("./collections.js")).collectionOperations(run, searchTimeoutMs),
      ["listCollections", "collectionParts"],
    ),
    // Saved reports (T-143b) load their module on first use.
    ...onDemand<SavedReportOperations>(
      async () => (await import("./saved-reports.js")).savedReportOperations(run),
      ["listSavedReports", "readSavedReport", "saveReport", "addStarterReport", "deleteReport"],
    ),
    // The Data Cleaning screen (T-138e1, D-298).
    ...onDemand<DataCleaningOperations>(
      async () => (await import("./data-cleaning.js")).dataCleaningOperations(run, searchTimeoutMs),
      ["dataCleaning", "termSuggestions", "nextNumber", "sheetMatches"],
    ),
    // Reconciling free-text names (T-138e2, D-318).
    ...onDemand<NameOperations>(
      async () => (await import("./free-text-names.js")).nameOperations(run, searchTimeoutMs),
      ["nameGroups"],
    ),
    submitForReview: workflowAction("submit_for_review"),
    returnToDraft: workflowAction("return_to_draft"),
    publish: workflowAction("publish"),
    withdraw: workflowAction("withdraw"),

    async mayImportEad(context) {
      return run("mayImportEad", context, async (tx, who) => {
        const allowed = await accessFor(tx, who, "read");
        if (!allowed.ok) return allowed;
        const denied = await mayImportHere(allowed.value, who);
        return denied ?? { ok: true, value: true as const };
      });
    },

    async planEadImport(context, input) {
      const checked = await readImportInputWithMarc(input);
      if (!checked.ok) return checked;
      return run("planEadImport", context, async (tx, who) => {
        const allowed = await accessFor(tx, who, "read");
        if (!allowed.ok) return allowed;
        const denied = await mayImportHere(allowed.value, who);
        if (denied) return denied;
        const planned = await planFromInput(tx, who.organizationId, checked.value);
        if (!planned.ok) return planned;
        const earlier = await findEadImports(tx, who.organizationId, checked.value.sha256);
        // An earlier import at a site this person can't see is told (the
        // import itself would be refused), without its record or who made it.
        const tops = earlier.flatMap((e) => (e.topRecordId === null ? [] : [e.topRecordId]));
        const hidden = await allowed.value.hiddenAmong(tops);
        const dry = dryRunOf(planned.value.plan, earlier, hidden);
        return {
          ok: true,
          value:
            checked.value.marcNotices === undefined
              ? dry
              : Object.freeze({ ...dry, marcNotices: checked.value.marcNotices }),
        };
      });
    },

    async importEad(context, input) {
      const checked = await readImportInputWithMarc(input);
      if (!checked.ok) return checked;
      return importEadChecked(context, checked.value);
    },

    async runKeptEadImport(context, input, hooks) {
      const checked = await readImportInputWithMarc(input);
      if (!checked.ok) return checked;
      return importEadAndTell(context, checked.value, hooks);
    },

    async startEadImportJob(context, input, options) {
      const checked = await readImportInputWithMarc(input);
      if (!checked.ok) return checked;
      const who = await run("startEadImportJob", context, async (tx, w) => {
        const allowed = await accessFor(tx, w, "read");
        if (!allowed.ok) return allowed;
        if (checked.value.sessionId !== undefined) {
          const user = w.actor.startsWith("user:") ? w.actor.slice(5) : undefined;
          if (user === undefined || !(await sessionIsUsable(tx, checked.value.sessionId, user))) {
            return refusal([], "no_session", "Sign in again.");
          }
        }
        const denied = await mayImportHere(allowed.value, w);
        return (
          denied ?? {
            ok: true as const,
            value: { organizationId: w.organizationId, actor: w.actor, siteId: w.siteId },
          }
        );
      });
      if (!who.ok) return who;
      const RUNNING = refusal(
        [],
        "import_running",
        "An import is already running for this organization. Wait for it to finish, or stop it.",
      );
      const kept = await run("startEadImportJob", context, async (tx, w) => {
        const { keepEadImport, keptEadWaits } = await import("./ead-import-kept.js");
        if (options?.later !== true) {
          return (await keptEadWaits(tx, w.organizationId))
            ? RUNNING
            : { ok: true as const, value: undefined };
        }
        const jobId = await keepEadImport(tx, w, checked.value);
        return jobId === undefined ? RUNNING : { ok: true as const, value: jobId };
      });
      if (!kept.ok) return kept;
      if (kept.value !== undefined) {
        return { ok: true, value: Object.freeze({ jobId: kept.value }) };
      }
      return eadJobs.start(
        who.value,
        { siteId: who.value.siteId, fileName: checked.value.fileName },
        (hooks) => importEadAndTell(context, checked.value, hooks),
      );
    },

    async eadImportJobs(context) {
      return run("eadImportJobs", context, async (tx, w) => {
        const { keptEadImports } = await import("./ead-import-kept.js");
        const all = [...eadJobs.list(w), ...(await keptEadImports(tx, w))];
        return {
          ok: true as const,
          value: Object.freeze(all.sort((a, b) => b.startedAt.localeCompare(a.startedAt))),
        };
      });
    },

    async eadImportJob(context, jobId) {
      return run("eadImportJob", context, async (tx, w) => {
        const { keptEadImports } = await import("./ead-import-kept.js");
        const kept = (await keptEadImports(tx, w)).find((j) => j.jobId === jobId);
        return kept === undefined ? eadJobs.status(w, jobId) : { ok: true as const, value: kept };
      });
    },

    async cancelEadImportJob(context, jobId) {
      return run("cancelEadImportJob", context, async (tx, w) => {
        const { stopKeptEadImport } = await import("./ead-import-kept.js");
        const kept = await stopKeptEadImport(tx, w, jobId);
        return kept === undefined ? eadJobs.cancel(w, jobId) : { ok: true as const, value: kept };
      });
    },

    async eadImportOriginal(context, importId) {
      const unknown = refusal(["importId"], "unknown_import", "There is no such import.");
      return run("eadImportOriginal", context, async (tx, who) => {
        if (typeof importId !== "string") return unknown;
        // The right to have the file first; its bytes (up to 50 MiB) only then.
        const found = await readEadImportTop(tx, who.organizationId, importId);
        if (found?.topRecordId === undefined || found.topRecordId === null) return unknown;
        const allowed = await mayChange(tx, who, found.topRecordId, "share", ["records.edit"]);
        if (!allowed.ok) return unknown;
        // Removed by a system manager (S-097c): said so, to whoever may have had it.
        if (found.originalRemoved) return originalRemoved();
        // Kept in the files store (S-075): its scan decides, as any upload's
        // (D-113), only after the person may have the file. An original
        // found infected later is never handed out.
        if (found.inStore) {
          const scanning = scanQueue !== undefined;
          const stored = await scanState(tx, who.organizationId, found.sha256);
          const unscanned = scanRefusalFor(
            shownScanState(scanning, stored),
            scanStalled(scanning, stored),
            ["importId"],
          );
          if (unscanned !== undefined) return unscanned;
        }
        const content = await readEadImportContent(tx, who.organizationId, importId);
        if (content === undefined) return originalRemoved();
        return { ok: true, value: Object.freeze({ name: found.name, content }) };
      });
    },

    async listEadImports(context, listOptions = {}) {
      return run("listEadImports", context, async (tx, who) => {
        const before = (listOptions as { readonly before?: unknown } | null)?.before;
        if (before !== undefined && (typeof before !== "string" || !isRecordId(before))) {
          return refusal(
            ["before"],
            "invalid_before",
            "`before` is an import ID from the page before.",
          );
        }
        const denied = await onlySystemManagers(tx, who);
        if (denied) return denied;
        const listed = await listEadImportsIn(
          tx,
          who.organizationId,
          before === undefined ? {} : { before },
        );
        return { ok: true, value: listed };
      });
    },

    async removeEadImportOriginal(context, importId, removeOptions = {}) {
      const unknown = refusal(["importId"], "unknown_import", "There is no such import.");
      return run("removeEadImportOriginal", context, async (tx, who) => {
        if (typeof importId !== "string") return unknown;
        const opts = readOptions(removeOptions, ["reason"]);
        if (!opts.ok) return opts;
        const reason = readReason(opts.value);
        if (!reason.ok) return reason;
        if (reason.value !== undefined && (reason.value.length < 1 || reason.value.length > 2000)) {
          return refusal(
            ["options", "reason"],
            "invalid_reason",
            "A reason is 1 to 2,000 characters.",
          );
        }
        const denied = await onlySystemManagers(tx, who);
        if (denied) return denied;
        // Under the organization's file lock, as any removal of a stored
        // file (S-052): an original also kept in the files store (S-075)
        // stops being the import's, and its removal is logged with the
        // copy's time so the purge can free the copy once nothing else
        // holds that content.
        await lockOrganizationFiles(tx, who.organizationId);
        const found = await readEadImportTop(tx, who.organizationId, importId);
        const removed = await removeEadImportOriginalIn(tx, who.organizationId, importId, {
          by: who.actor,
          reason: reason.value ?? null,
        });
        if (removed === "unknown" || found === undefined) return unknown;
        if (removed === "already_removed") return originalRemoved();
        const after = await readEadImport(tx, who.organizationId, importId);
        if (after === undefined) return unknown;
        if (found.inStore) {
          const stamp = await options.files?.copyStamp(who.organizationId, found.sha256);
          const mtime = stamp !== undefined && stamp.mtimeNs >= 0n ? stamp.mtimeNs : undefined;
          await insertEadImportEvent(
            tx,
            who.organizationId,
            { importId, sha256: found.sha256, size: after.byteSize },
            who.actor,
            mtime,
          );
        }
        return { ok: true, value: after };
      });
    },

    async checkConnection(options) {
      return Object.freeze(
        await checkWriterConnection(db, { allowHostCreate: options?.allowHostCreate === true }),
      );
    },
  } satisfies RecordService);
  return composed;
}

/**
 * The agent records a record-link value points to, with each one's own kind
 * (S-238, D-482), read in the organization; a link to anything that isn't an
 * agent record, or that can't be read, is left out.
 */
async function agentLinksOf(
  tx: Parameters<typeof readStoredRecord>[0],
  organizationId: Parameters<typeof readStoredRecord>[1],
  value: JsonValue,
): Promise<{ label: string; agentType: "person" | "organization" | "family" }[]> {
  const list: readonly JsonValue[] = Array.isArray(value) ? value : [value];
  const out: { label: string; agentType: "person" | "organization" | "family" }[] = [];
  for (const item of list.slice(0, 50)) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) continue;
    const id = Object.getOwnPropertyDescriptor(item, "recordId")?.value as unknown;
    const label = Object.getOwnPropertyDescriptor(item, "label")?.value as unknown;
    if (typeof id !== "string" || !isRecordId(id) || typeof label !== "string") continue;
    const stored = await readStoredRecord(tx, organizationId, id);
    if (stored?.ok !== true || stored.value.record.kind !== "agent") continue;
    // Only an agent the public can see now (published on a home site, passing the publish check).
    if ((await publishedRecordView(tx, organizationId, id)) === undefined) continue;
    out.push({ label, agentType: stored.value.record.agentType });
  }
  return out;
}
