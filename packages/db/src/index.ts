/**
 * @oculus/db: the only package that talks to PostgreSQL (D-050). Every query
 * is written with the `sql` tag; `migrate` applies `packages/db/migrations`;
 * `catalog.ts` reads and writes the catalog tables (every record write with
 * its version, `record-versions.ts`; comparing and restoring versions,
 * `record-restore.ts`; today's checks before a write, `record-checks.ts`;
 * deleting with a tombstone, `record-delete.ts`; workflow states, the
 * publish check and the public output of published records, `workflow.ts`;
 * the writer role's grants, `roles.ts`), `identifiers.ts` the
 * identifier tables and `vocabularies.ts` the stored terms and the index of
 * which records use them, all through core's validators; `search.ts` is
 * staff search (STAFF ONLY: never for a public site, D-066); `accounts.ts`
 * users, invitations and password sign-in (D-068); `sessions.ts` sessions
 * (D-069; promotion past the second step is internal, for T-038 only);
 * `permissions.ts` sites, role assignments, System settings and a person's
 * access, read under locks (D-072).
 */
export { sql, joinSql, isSql, Sql, MAX_PARAMETERS } from "./sql.js";
export type { SqlScalar, SqlValue } from "./sql.js";
export {
  asAnyone,
  asVisitor,
  openDatabase,
  typeParsers,
  visitorReads,
  ConnectionLostError,
  IdleLimitError,
  isDatabaseFailure,
  isDatabaseTimeout,
  TimeLimitError,
  createDatabase,
  dropDatabase,
} from "./client.js";
export type { Database, DatabaseOptions, Queryable, Row } from "./client.js";
export {
  migrate,
  checkServerVersion,
  readMigrations,
  pendingMigrations,
  defaultMigrationsDir,
  MigrationError,
  OLDEST_MAJOR,
  NEWEST_TESTED_MAJOR,
  MIGRATION_LOCK_KEY,
} from "./migrate.js";
export type { MigrateOptions, MigrateResult, MigrationFile, AppliedMigration } from "./migrate.js";
export {
  insertOrganization,
  readOrganization,
  insertTemplateVersion,
  readTemplate,
  insertRecordTypeVersion,
  readRecordType,
  insertRecord,
  updateRecord,
  readRecord,
  readStoredRecord,
  readStoredRecords,
  MAX_STORED_RECORDS_READ,
  readRecordPlace,
  readRecordPlaces,
  lockArrangement,
  lockRecord,
  lockDefinition,
  versionConflict,
} from "./catalog.js";
export type {
  StoredTemplate,
  StoredRecordType,
  StoredRecord,
  RecordUpdate,
  RecordUpdateResult,
  VersionConflict,
  ChangedName,
  RecordPlace,
} from "./catalog.js";
export {
  isActorId,
  validateRecordChange,
  readVersion,
  readVersions,
  readVersionSummaries,
  compareVersions,
  DEFAULT_VERSION_LIST_LIMIT,
  MAX_VERSION_LIST_LIMIT,
  MAX_REASON_LENGTH,
} from "./record-versions.js";
export type {
  RecordAction,
  RecordChange,
  RecordVersion,
  RecordVersionSummary,
  RecordVersions,
  VersionComparison,
} from "./record-versions.js";
export { restoreVersion, restoreReason, MAX_DESCENDANTS_WALKED } from "./record-restore.js";
export {
  beginManyRecords,
  recordCheckIssues,
  fixedMessages,
  linkedIds,
  withCalculatedFields,
} from "./record-checks.js";
export type { RecordCheckOptions } from "./record-checks.js";
export { deleteRecord } from "./record-delete.js";
export {
  listPublishedForOai,
  listBesideOnSite,
  listRandomShownOnSite,
  listShownOnSite,
  listShownBooks,
  countShownBooks,
  BOOK_TEMPLATE_KEY,
  MAX_BOOK_SEARCH,
  listShownWords,
  countShownWords,
  shownWordLetters,
  listShownWordLists,
  WORD_TEMPLATE_KEY,
  listSitemapRecords,
  listSitemapDays,
  countSitemapRecords,
  type SitemapRange,
  writeSitemapDays,
  type SitemapRecord,
  MAX_SITEMAP_RECORDS,
  countShownOnSite,
  MAX_SHOWN_OFFSET,
  oaiRepository,
  oaiStoredStamp,
  isOaiCollection,
  listOaiCollections,
  listOaiTypes,
  oaiTypeMembers,
  isTypeKey as isOaiTypeKey,
  MAX_OAI_SET_DEPTH,
  writeOaiStamps,
  MAX_OAI_CANDIDATES,
  MAX_OAI_RESTAMPS,
  OAI_READ_TIME_LIMIT_MS,
} from "./oai.js";
export type { OaiCandidate, OaiListOptions, OaiReadOptions, ShownRecord } from "./oai.js";
export {
  facetsOfSearch,
  facetChoices,
  facetsOfSite,
  decadesOfSite,
  MAX_DECADES_SHOWN,
  isDecade,
  isFacetValue,
  isSearchYear,
  isSearchFilters,
  hasFilters,
  countSearch,
  hasWords,
  MAX_SEARCH_CONDITIONS,
  wordsOfSite,
  MAX_SITE_WORDS,
  SEARCH_PARTS,
  SEARCH_SORTS,
  MAX_SORT_KEY,
  MAX_SORT_FIELDS,
  MAX_SORT_CHOICES,
  isSortFieldKey,
  isFieldRanges,
  MAX_RANGE_FIELDS,
  sortableFieldsOf,
  publicSearchDocument,
  searchPortal,
  recordsDescribedWith,
  searchShownOnSite,
  typesShown,
  writePublicSearchDocuments,
  FACET_VALUES_SHOWN,
  MAX_FACET_HITS,
  MAX_FACET_VALUE,
  MAX_FACET_VALUES,
  MAX_FACET_CHOICES,
  type ChoiceFacet,
  MAX_PUBLIC_SEARCH_OFFSET,
  MAX_PUBLIC_SEARCH_QUERY,
  MAX_PUBLIC_SEARCH_TEXT,
  MAX_PUBLIC_PAGE_TEXT,
} from "./public-search.js";
export type {
  FacetCount,
  NotPublicNow,
  PortalCandidate,
  PublicSearchDocument,
  PublicSearchFilters,
  SearchFacets,
  SearchPart,
  SearchSort,
  FieldSort,
  FieldRange,
  RangeUnit,
  SortableField,
  SearchCondition,
  SearchQuery,
  SearchWords,
} from "./public-search.js";
export {
  changeWorkflowState,
  publishCheckIssues,
  readPublicRecord,
  readPublicRecords,
  MAX_PUBLIC_RECORDS,
  readSharedPublicRecord,
  PUBLIC_READ_TIME_LIMIT_MS,
  POOL_WAIT_NOTICED_MS,
  MAX_PUBLIC_READ_TIME_LIMIT_MS,
  MAX_PUBLIC_READ_BUDGET_MS,
  publicValueSources,
  inheritedValues,
  effectiveEntries,
  recordDependents,
  hasPublishedDependent,
  recordClosureIds,
  lockRecordsShared,
  readWorkflowState,
  publishedRecordView,
  recordsInState,
  MAX_STATE_LIST_LIMIT,
} from "./workflow.js";
export type {
  InheritedValue,
  EffectiveEntry,
  PublicRecordOptions,
  SharedHome,
  SharedPublicRecord,
  SharedPublicRecordOptions,
  PublicValueSource,
  StateListEntry,
  WorkflowChangeResult,
} from "./workflow.js";
export {
  publicTermCounts,
  publicTermCountsForStaff,
  publicOutputMarker,
  readStoredPublicSubjects,
  storePublicSubjects,
  MAX_PUBLIC_COUNT_RECORDS,
} from "./public-terms.js";
export type {
  PublicTermCount,
  PublicTermCountOptions,
  PublicTermCounts,
  PublicTermCountsForStaff,
  StoredPublicSubjects,
} from "./public-terms.js";
export type { RecordDeletion, RecordDeletionResult } from "./record-delete.js";
export {
  grantWriterRole,
  grantIdentityRead,
  identityGrantHint,
  reservedRoleName,
  checkWriterConnection,
  createRevokesFor,
  grantPublicReaderRole,
  checkPublicReaderConnection,
  PUBLIC_READER_FUNCTIONS,
  PUBLIC_READER_DEFINERS,
  WRITER_GRANTS,
  WRITER_PRIVILEGES,
} from "./roles.js";
export type { WriterRoleProblem } from "./roles.js";
export type { RestoreOptions } from "./record-restore.js";
export {
  readIdentifierTypes,
  insertIdentifierType,
  updateIdentifierType,
  saveRecordIdentifiers,
  readRecordIdentifiers,
  allocateIdentifier,
  allocateIdentifiers,
} from "./identifiers.js";
export type { AllocationRequest, StoredRecordIdentifiers } from "./identifiers.js";
export {
  termKey,
  canonicalTermUri,
  saveTerm,
  readTerm,
  readTerms,
  refreshRecordTerms,
  clearRecordTerms,
  termUsageCounts,
  recordsUsingTerm,
  recordsWithStaleTerms,
  DEFAULT_TERM_LIST_LIMIT,
  MAX_TERM_LIST_LIMIT,
} from "./vocabularies.js";
export type {
  StoredTerm,
  StoredTerms,
  TermUsage,
  RecordTerms,
  TermCount,
  TermCounts,
  TermUsers,
  StaleRecords,
} from "./vocabularies.js";
export {
  listTemplates,
  readRecordsOfRecordType,
  readRecordsUsingTemplate,
  publishedAmong,
  publishedHoldingType,
  countPublishedHoldingType,
  lockIdentifierType,
  identifierKeyInUse,
  organizationSiteIds,
  MAX_AFFECTED_PUBLISHED,
} from "./definitions.js";
export type { TemplateSummary } from "./definitions.js";
export { readRecordsForChecks } from "./catalog.js";
export {
  publishedUsingTemplate,
  countPublishedUsingTemplate,
  readDublinCoreMapping,
  writeDublinCoreMapping,
} from "./dublin-core-mappings.js";
export type { StoredDublinCoreMapping } from "./dublin-core-mappings.js";
export {
  searchRecords,
  MAX_SEARCH_QUERY_LENGTH,
  DEFAULT_SEARCH_LIMIT,
  MAX_SEARCH_LIMIT,
} from "./search.js";
export type {
  SearchHit,
  SearchResults,
  SearchOptions,
  MatchedBy,
  RecordListSort,
} from "./search.js";
export type { NamedRecord, NamedRecords } from "./free-text-names.js";
export type { StoredCollectionEvent } from "./collection-events.js";
export type {
  CleaningPage,
  CleaningSites,
  SheetRecordRow,
  SheetUsedValueRow,
  StaleLinkRow,
  TermWithoutUriRow,
  UsedTermRow,
} from "./data-cleaning.js";
export type {
  ExhibitionSaveOutcome,
  StoredExhibition,
  StoredExhibitionVersion,
} from "./exhibitions.js";
export type {
  RelatedAgentRow,
  RelatedAgentRows,
  AuthorityRow,
  AuthorityRows,
  AuthoritySites,
  LinkingRecord,
  LinkingRecords,
} from "./authorities.js";
export {
  listRecords,
  listRecordTypes,
  MAX_LIST_LIMIT,
  MAX_LIST_OFFSET,
  MAX_REPORT_SCAN,
  readReportRecords,
} from "./record-list.js";
export type { ReportRecordRow } from "./record-list.js";
export type {
  ListedRecord,
  RecordList,
  RecordListOptions,
  RecordTypeSummary,
} from "./record-list.js";
export {
  createFirstSystemAdmin,
  createInvitation,
  revokeInvitation,
  acceptInvitation,
  acceptInvitationForUser,
  signIn,
  clearSignInThrottle,
  deleteExpiredSignInThrottles,
  INVALID_CREDENTIALS,
  DEFAULT_DELIVERY_TIMEOUT_MS,
  ACCOUNT_TABLE_PRIVILEGES,
} from "./accounts.js";
export type {
  FirstSystemAdmin,
  InvitationRequest,
  InvitationMessage,
  InvitationDelivery,
  InvitedRole,
  InvitationOptions,
  CreatedInvitation,
  InvitationAcceptance,
  SignInRequest,
  SignInSuccess,
  SignInFailure,
  SignInResult,
  Membership,
} from "./accounts.js";
export {
  PERMISSION_TABLE_PRIVILEGES,
  loadAccess,
  lockPersonForRoleChange,
  lockPeopleForRead,
  lockPeopleForRoleChange,
  unitsHolding,
  placesHolding,
  sitesSharedInto,
  insertSite,
  readSite,
  renameSite,
  sitesForPerson,
  insertRoleAssignment,
  readRoleAssignment,
  deleteRoleAssignment,
  moveRoleAssignments,
  ROLE_MOVE_BATCH,
  listRoleAssignments,
  isAssignmentCursor,
  MAX_ASSIGNMENT_PAGE,
  DEFAULT_ASSIGNMENT_PAGE,
  isMember,
  grantsScopedTo,
  hasRecordsBelow,
  childrenOffSite,
  readSystemSettings,
  writeSystemSettings,
} from "./permissions.js";
export type {
  RecordPosition,
  SiteChoice,
  RoleAssignment,
  RoleAssignmentPage,
  NewRoleAssignment,
  StoredSystemSettings,
} from "./permissions.js";
export {
  beginSession,
  readPendingSession,
  resolveSession,
  keepSessionInUse,
  sessionIsUsable,
  rotateSession,
  switchOrganization,
  listSessions,
  endSession,
  endOwnSession,
  endOtherSessions,
  endUserSessions,
  deleteExpiredSessions,
  deleteOldPasswordResets,
  runCleanup,
  WRONG_CODE_MEMORY_SECONDS,
  UNEXPLAINED_TOLD_AFTER_SECONDS,
  NO_SESSION,
  MAX_LISTED_SESSIONS,
  SESSION_TABLE_PRIVILEGES,
} from "./sessions.js";
export {
  requestPasswordReset,
  sendPasswordReset,
  completePasswordReset,
  RESET_REQUESTED,
  MAX_RESET_WORK,
  PASSWORD_RESET_TABLE_PRIVILEGES,
} from "./password-resets.js";
export type {
  PasswordResetMessage,
  PasswordResetDelivery,
  PasswordChangedDelivery,
  PasswordChangedMessage,
  ResetOutcome,
  ResetRequestOptions,
  ResetRequest,
  ResetRequestReply,
  AdminResetOptions,
  ResetCompletion,
} from "./password-resets.js";
export type {
  NoSession,
  SessionFailure,
  SessionCallOptions,
  FullSession,
  PendingSession,
  IssuedSession,
  SessionSummary,
  SessionStart,
  SessionOptions,
  ResolveOptions,
  PromotionRefusal,
  CleanupResult,
} from "./sessions.js";
export {
  completeSecondStep,
  startEnrolment,
  confirmEnrolment,
  reauthenticate,
  regenerateRecoveryCodes,
  secondFactorStatus,
  resetSecondFactor,
  makeSystemManagerWithSecondStep,
  confirmSystemManagerRemovalWithSecondStep,
  emailManagerMayNot,
  resealSecondFactorSecrets,
  sendSecondStepCode,
  startEmailEnrolment,
  completeDesktopSignIn,
  completePasswordOnlySignIn,
  passwordOnlyFor,
  desktopInstall,
  authenticatorMoveFor,
  startAuthenticatorMove,
  confirmAuthenticatorMove,
  accountEnrolmentLinkRequired,
  accountEnrolmentMethods,
  startAccountEnrolment,
  startAccountEmailEnrolment,
  confirmAccountEnrolment,
  SecondStepDatabaseError,
  SECOND_FACTOR_TABLE_PRIVILEGES,
  DEFAULT_TOTP_ISSUER,
  MAX_ENROLMENT_STARTS,
  TOTP_CHAIN_LENGTH,
  ENROLMENT_TOKEN_SECONDS,
} from "./second-factor.js";
export type {
  SecondStepRefusal,
  SecondStepInput,
  EnrolmentStart,
  EnrolmentOptions,
  EnrolmentDone,
  ReauthenticationInput,
  SecondFactorStatus,
  AuthenticatorMoveDone,
  AuthenticatorMoveInput,
  AccountEnrolmentOptions,
  AccountEnrolmentDone,
  TwoStepChangedMessage,
  TwoStepChangedDelivery,
  ResealResult,
  EnrolmentMessage,
  EnrolmentDelivery,
  EmailCodeDelivery,
  EmailCodeMessage,
  EmailCodeSent,
  ConfirmedRemoval,
} from "./second-factor.js";
export type {
  LostCodeLinkDelivery,
  LostCodeLinkMessage,
  LostCodeLinkRefused,
  LostCodeLinkUsed,
  LostCodeRequested,
  LostCodeResetDelivery,
  LostCodeResetMessage,
} from "./lost-code.js";
export type {
  ListedSignInProvider,
  ProviderAccount,
  OpenedSignInProvider,
  ProviderSignInRefused,
  ProviderWriteResult,
  SignInProviderFields,
  StoredSignInProvider,
  TakenProviderSignIn,
} from "./sign-in-providers.js";
export { markDesktopInstall, unmarkDesktopInstall } from "./desktop-install.js";
export {
  secondFactorKeyUse,
  revokeLostKeySecondFactors,
  MAX_KEPT_KEYS,
} from "./second-factor-key-loss.js";
export type { KeyLossResult } from "./second-factor-key-loss.js";
export {
  loadSecretKeyring,
  isSecretKeyring,
  sealKeyFor,
  SecretKeyError,
  SECRET_KEY_VARIABLE,
  PREVIOUS_SECRET_KEYS_VARIABLE,
} from "./secret-key.js";
export type { SecretKeyring, SealKeyLabel } from "./secret-key.js";
export {
  pendingSignInState,
  organizationChoices,
  readSignedInPerson,
  languageOfAddress,
  savePersonLanguage,
  MAX_ORGANIZATION_CHOICES,
} from "./sign-in-screens.js";
export type { PendingSignInState, OrganizationChoice, SignedInPerson } from "./sign-in-screens.js";
export {
  FILE_SCAN_TABLE_PRIVILEGES,
  SCAN_FAILURES,
  SCAN_STATES,
  QUARANTINE_FILES_LISTED,
  QUARANTINE_LISTED,
  RELEASE_REASON_MAX,
  claimDueScan,
  isReleaseReason,
  isScanSignature,
  listQuarantined,
  namedContentSize,
  queueScan,
  queueUnscanned,
  recordScanResult,
  releaseQuarantine,
  rescanContents,
  scanCounts,
  scanState,
  scanStates,
} from "./file-scans.js";
export type {
  ClaimedScan,
  QuarantinedContent,
  RecordedScan,
  ReleasedScan,
  ScanCounts,
  ScanFailure,
  ScanResult,
  ScanState,
  StoredScan,
} from "./file-scans.js";
export {
  STORED_FILE_TABLE_PRIVILEGES,
  MAX_FILES_PER_LIST,
  findStoredFile,
  insertStoredFile,
  countStoredFiles,
  listStoredFiles,
  storedFileById,
  lockOrganizationFiles,
  organizationFileBytes,
  organizationHasContent,
  deleteStoredFile,
  namedContents,
  findStoredFileById,
  insertStoredFileEvent,
  purgeCandidates,
  readFileStoreLease,
  lockFileStoreLease,
  insertFileStoreEpoch,
  fileStoreEpochBefore,
  millisecondsSincePurge,
  databaseIdentity,
  identityKnown,
  currentFingerprint,
  TRASH_GRACE_SECONDS,
  trashedContents,
  insertFilePurgeStep,
  existingOrganizations,
  readFileStoreBinding,
  insertFileStoreBinding,
  REMOVED_FILE_GRACE_SECONDS,
} from "./stored-files.js";
export type {
  NewStoredFile,
  StoredFile,
  StoredFileEventKind,
  PurgeCandidate,
  TrashedContent,
  FileStoreLease,
} from "./stored-files.js";
export {
  sendSecondStepAlertNotices,
  ALERT_NOTICE_TABLE_PRIVILEGES,
  ALERT_NOTICE_WINDOW_SECONDS,
  ALERT_NOTICE_BATCH,
  ALERT_SUMMARY_LINES,
} from "./alert-notices.js";
export type {
  SecondStepAlertMessage,
  SecondStepAlertDelivery,
  AlertedPerson,
  AlertNoticeRun,
  AlertNoticeOptions,
} from "./alert-notices.js";
export {
  actingSession,
  listMembers,
  readMember,
  memberGrants,
  membersGrants,
  memberSessions,
  memberSecondStep,
  setAccountDisabled,
  databaseNow,
  invitationMadeSince,
  pendingInvitations,
  insertPeopleEvent,
  insertApiKey,
  listApiKeys,
  readActiveApiKeys,
  revokeApiKey,
  MAX_API_KEYS,
  readAuditTrail,
  isAuditCursor,
  changedProperties,
  DEFINITION_SUBJECTS,
  SCAN_EVENT_KINDS,
  PEOPLE_EVENT_KINDS,
  PEOPLE_TABLE_PRIVILEGES,
  MAX_MEMBERS,
  MEMBER_ALERTS_LISTED,
  MAX_AUDIT_PAGE,
  DEFAULT_AUDIT_PAGE,
  FILE_HOLD_STEPS,
} from "./people.js";
export type { ActiveApiKey, ApiKeyRow } from "./people.js";
export type {
  Member,
  MemberGrant,
  MemberSession,
  MemberSecondStep,
  NewPeopleEvent,
  PeopleEventKind,
  AuditFilter,
  AuditScope,
  AuditEntry,
  DefinitionSubject,
  ShareStep,
  FileHoldStep,
  ScanEventKind,
  AuditPage,
} from "./people.js";
export {
  STARTER_TEMPLATE_FIELDS,
  STARTER_TEMPLATE_KEY,
  checkBeforeSetup,
  databaseBeforeSetup,
  describeFound,
  isEmptyInstall,
  lockAndCheckBeforeSetup,
  setUpFirstInstall,
  SETUP_LOCK_TIMEOUT,
} from "./first-setup.js";
export type {
  BeforeSetup,
  FirstInstall,
  FirstInstallResult,
  SetupCheckOptions,
} from "./first-setup.js";
export type { ExpectedRoles } from "./catalog-fingerprint.js";
export {
  SHARE_STATES,
  SHARE_TABLE_PRIVILEGES,
  MAX_SHARE_PAGE,
  MAX_OPEN_OFFERS,
  DECLINE_COOLDOWN_DAYS,
  SHARE_OFFER_LIMIT_STATE,
  SHARE_COOLDOWN_STATE,
  SHARE_CHANGED,
  insertShare,
  isShareId,
  liveShare,
  lockShare,
  moveShare,
  readShare,
  sharedItemViews,
  sharesIntoSite,
  sharesOfRecord,
} from "./shares.js";
export type { Share, SharePageOptions, ShareState, SharedItemView } from "./shares.js";
export {
  ACCESSION_TABLE_PRIVILEGES,
  MAX_ACCESSION_PAGE,
  accessionUses,
  accessionsProducing,
  deleteDonorContact,
  listDonorSources,
  MAX_DONOR_SOURCES,
  insertAccession,
  listAccessions,
  lockAccessionHolds,
  sitesBelow,
  numberUsedBefore,
  readAccession,
  readAccessionHolds,
  readAccessionRecords,
  publishedBelow,
  readDonorContact,
  recordsNamedWithSource,
  saveDonorContact,
  updateAccession,
} from "./accessions.js";
export {
  ACCESSION_FILE_TABLE_PRIVILEGES,
  MAX_ACCESSION_FILES,
  accessionFileById,
  accessionProducing,
  countAccessionFiles,
  deleteAccessionFile,
  findAccessionFile,
  insertAccessionFile,
  insertAccessionFileEvent,
  listAccessionFiles,
  readDeedEvents,
  readDeedSigning,
} from "./accession-files.js";
export type { AccessionFile, DeedEvent, DeedSigning, NewAccessionFile } from "./accession-files.js";
export type {
  DonorSourceRow,
  SaveOutcome,
  StoredAccession,
  StoredDonorContact,
} from "./accessions.js";
export {
  STORAGE_TABLE_PRIVILEGES,
  storageNow,
  storagePlaceSite,
  insertStorageMove,
  lockStorage,
  readStorage,
  saveStorageLevels,
  saveStorageLocation,
  saveContainerProfile,
  storageUses,
} from "./storage.js";
export type { StorageSaveOutcome, StoredDefinition, StoredStorage } from "./storage.js";
export {
  CUSTOM_ROLE_TABLE_PRIVILEGES,
  countHoldings,
  deleteCustomRole,
  holdingsOfRole,
  insertCustomRole,
  listCustomRoleEvents,
  listCustomRoles,
  readCustomRole,
  recordCustomRoleEvent,
  shareCustomRole,
  updateCustomRole,
} from "./custom-roles.js";
export type {
  CustomRoleEvent,
  RoleHolding,
  StoredCustomRole,
  StoredCustomRoleEvent,
} from "./custom-roles.js";
export {
  LOAN_TABLE_PRIVILEGES,
  insertConditionCheck,
  insertLoan,
  loanUses,
  onAgreedLoan,
  onOpenExhibition,
  readAccessionRecordsMap,
  readAccessionsNaming,
  readConditionChecks,
  readLoanHistory,
  readLoans,
  updateLoan,
} from "./loans.js";
export type { LoanSaveOutcome, StoredLoan, StoredLoanVersion } from "./loans.js";
export {
  SYSTEM_EVENT_KINDS,
  SYSTEM_EVENT_TABLE_PRIVILEGES,
  insertOwnerSignInEvent,
  insertSystemEvent,
} from "./system-events.js";
export type {
  NewAutomaticSettingEvent,
  NewAutomaticUpdateEvent,
  NewFilePurgeEvent,
  NewSystemEvent,
  SystemEventKind,
} from "./system-events.js";
// The command-line tools are loaded when run, never with every request in
// one-request mode (S-188e, D-313): only their types and the terminal's
// questions are here.
export { terminalAsk } from "./terminal-ask.js";
export type { Ask } from "./terminal-ask.js";
export type { ResealOptions, ResealReport } from "./reseal-secrets-cli.js";

/** `npm run setup`'s work (setup-cli.ts), loaded when called. */
export async function runSetupCli(
  ...args: Parameters<typeof import("./setup-cli.js").runSetupCli>
): Promise<number> {
  return (await import("./setup-cli.js")).runSetupCli(...args);
}

/** Reseals stored secrets under the current key (reseal-secrets-cli.ts), loaded when called. */
export async function runReseal(
  ...args: Parameters<typeof import("./reseal-secrets-cli.js").runReseal>
): Promise<number> {
  return (await import("./reseal-secrets-cli.js")).runReseal(...args);
}

/** `npm run reseal-secrets` (reseal-secrets-cli.ts), loaded when called. */
export async function runResealCli(
  ...args: Parameters<typeof import("./reseal-secrets-cli.js").runResealCli>
): Promise<number> {
  return (await import("./reseal-secrets-cli.js")).runResealCli(...args);
}
export {
  backup,
  BackupError,
  executable,
  findTools,
  findToolsAtLeast,
  findToolsFor,
  installTools,
  restoreRoleProblems,
  restoresInto,
  toolMajor,
} from "./backup.js";
export { contentsOf } from "./backup-catalog.js";
export {
  RESTORE_MARK_SCHEMA,
  RESTORE_UNFINISHED_MESSAGE,
  restoreUnfinished,
} from "./restore-mark.js";
export type { BackupOptions, BackupResult } from "./backup.js";

export {
  looksLikeTimeZone,
  readOrganizationTimeZone,
  writeOrganizationTimeZone,
} from "./organization-time-zone.js";
// T-189b (D-534): whether the organization's setup is finished (the rest in on-demand.ts).
export { organizationSetupUnfinished } from "./organization-time-zone.js";
// T-034f (D-123): candidates for the access-holds pass.
export {
  MAX_HOLD_CANDIDATES,
  changedAboveSince,
  hasPendingChange,
  olderTransactionOpen,
  filesChangedSince,
  heldAmong,
  lockRecordState,
  organizationDay,
  organizationIds,
  publishedPerhapsHeld,
  withdrawnBy,
} from "./access-holds.js";
export { approvalRequired, readApprovalStep, writeApprovalStep } from "./approval-step.js";
export type { ApprovalStep } from "./approval-step.js";
export { readEadSettings, writeEadSettings } from "./ead-settings.js";
export type { StoredEadSettings } from "./ead-settings.js";
export {
  listThemes,
  readTheme,
  writeTheme,
  sitesUsingTheme,
  siteOfOrganization,
  readSiteTheme,
  writeSiteTheme,
} from "./themes.js";
export type { StoredTheme, StoredSiteTheme } from "./themes.js";
export {
  SITE_PASSWORD_TABLE_PRIVILEGES,
  UNUSABLE_SITE_PASSWORD,
  WRONG_SITE_PASSWORD,
  lockedSites,
  readSiteProtection,
  removeSitePassword,
  setSitePassword,
  siteUnlocked,
  unlockSite,
} from "./site-passwords.js";
export type { SiteProtection, UnlockResult } from "./site-passwords.js";
export {
  readPublicHiddenAsset,
  readPublicHiddenAssets,
  MAX_HIDDEN_ASSET_IDS,
  readPublicPageTexts,
  MAX_FILES_BATCH,
  readPublicRecordFiles,
  readPublicRecordsFiles,
  readSharedScanFiles,
} from "./public-files.js";
export {
  MAX_COLLECTION_PICTURE_TRIES,
  MAX_ITEM_SCANS,
  MAX_SITE_COLLECTIONS,
  listCollectionPictureCandidates,
  listFirstScanCandidates,
  listScanCandidates,
  listNamedCandidates,
  listTopCollectionCandidates,
  representedCandidate,
} from "./public-scans.js";
export type { PublicFile, PublicPageText, SharedScanHome } from "./public-files.js";
export {
  MAX_PENDING_LIST,
  MAX_PENDING_REQUEST_BYTES,
  PENDING_CHANGE_TABLE_PRIVILEGES,
  PENDING_CHANGE_CLOSED_REASONS,
  applyingPendingChange,
  closePendingChange,
  decidePendingChange,
  insertPendingChange,
  listPendingChanges,
  pendingRequestTooLarge,
  readPendingChange,
  SYNC_REPLACED,
  syncCopyRejected,
} from "./pending-changes.js";
export type { PendingChange, PendingChangeState, PendingSyncCopy } from "./pending-changes.js";
export {
  FILE_HOLD_TABLE_PRIVILEGES,
  MAX_FILE_HOLD_LIST,
  decideFileHold,
  insertFileRemovalHold,
  listWaitingFileHolds,
  readFileHold,
  waitingFileHold,
  waitingFileHoldsOf,
} from "./file-holds.js";
export type { FileHold, FileHoldChange, FileHoldState, WaitingFileHold } from "./file-holds.js";
export {
  LOGO_DESCRIPTION_MAX,
  LOGO_MAX_BYTES,
  LOGO_MAX_SIDE,
  LOGO_TYPES,
  SITE_LOGO_TABLE_PRIVILEGES,
  deleteSiteLogo,
  insertSiteLogo,
  insertSiteLogoEvent,
  isLogoDescription,
  listSiteLogoDescriptions,
  MAX_LOGO_DESCRIPTIONS,
  nextSiteLogoVersion,
  readSiteLogo,
  updateSiteLogoDescription,
} from "./site-logos.js";
export type { SiteLogo, SiteLogoDescription } from "./site-logos.js";

export {
  MAX_PUBLIC_FINDING_AID_UNITS,
  MAX_STAFF_FINDING_AID_UNITS,
  PUBLIC_FINDING_AID_DEADLINE_MS,
  findingAidItemIds,
  findingAidUnitIds,
  MAX_PUBLIC_FINDING_AID_ITEMS,
  MAX_STAFF_FINDING_AID_ITEMS,
  readPublicFindingAid,
} from "./finding-aids.js";
export { MAX_PUBLIC_EAC_RELATIONS, readPublicAgent } from "./finding-aids.js";
export type { PublicAgent } from "./finding-aids.js";
export type { FindingAidUnitRow, PublicFindingAidOptions } from "./finding-aids.js";
export {
  EAD_IMPORT_TABLE_PRIVILEGES,
  MAX_EAD_IMPORT_BYTES,
  MAX_EAD_IMPORT_LIST,
  confirmStaffOnlyReview,
  findEadImports,
  insertEadImport,
  insertEadImportEvent,
  listEadImports,
  readEadImport,
  readEadImportContent,
  readEadImportTop,
  removeEadImportOriginal,
  staffOnlyReviewPending,
  staffOnlyMarks,
  MAX_STAFF_ONLY_MARKS,
  type StaffOnlyMark,
  underUnconfirmedStaffOnly,
} from "./ead-imports.js";
export type { EadImportEntry, EadImportListed, NewEadImport } from "./ead-imports.js";
export { readPublicSiteLook, sitePartMark, sitePartPassed } from "./public-look.js";
export type { PublicSiteInsights, PublicSiteLook } from "./public-look.js";
export {
  MAX_CONTENTS_PAGE,
  MAX_PUBLIC_PHOTO_TAGS,
  MAX_PUBLIC_RELATION_KEYS,
  readPublicCommunityRecords,
  readPublicMainPicture,
  readPublicPhotoTags,
  readPublicRelationLabels,
  readPublicPhotosOfPerson,
  readPublicRecordContents,
  readPublicRecordsNaming,
} from "./public-contents.js";
export type {
  PublicMainPicture,
  PublicRelationLabels,
  PublicContents,
  PublicNaming,
  PublicPhotoTag,
  PublicTaggedPhoto,
} from "./public-contents.js";
export {
  SITE_PUBLIC_ACCESS_TABLE_PRIVILEGES,
  deleteEndedVisitorUnlocks,
  readPublicAccess,
  unlockSiteForVisitor,
  visitorUnlocked,
  writePublicAccess,
} from "./site-public-access.js";
export type { PublicAccessState, VisitorUnlockResult } from "./site-public-access.js";
export {
  DESIGN_PARTS,
  SITE_DESIGN_TABLE_PRIVILEGES,
  deleteDesignDrafts,
  insertDesignPublication,
  insertExhibitPublication,
  readDesignDrafts,
  writeDesignDraft,
} from "./site-designs.js";
export type { DesignPart, StoredDesignDraft } from "./site-designs.js";
export {
  SITE_MENU_TABLE_PRIVILEGES,
  readSiteMenus,
  recordsNotInOrganization,
  writeSiteMenus,
} from "./site-menus.js";
export type { StoredSiteMenus } from "./site-menus.js";
export {
  SITE_PAGE_TABLE_PRIVILEGES,
  pagesDraftDocument,
  readNextSitePages,
  readSitePages,
} from "./site-pages.js";
export {
  PUBLIC_SUBMISSION_TABLE_PRIVILEGES,
  SUBMISSION_RECORD_TABLE_PRIVILEGES,
  SUBMISSION_STATUSES,
  countRecentSubmissions,
  insertSubmission,
  insertSubmissionRecord,
  listSubmissionRecords,
  isSealKey,
  isSubmissionStatus,
  listSubmissions,
  submissionsWithRecords,
  lockSiteSubmissions,
  readSubmission,
  setSubmissionStatus,
  spendFormSeal,
} from "./public-submissions.js";
export type { StoredSubmission, SubmissionCursor, SubmissionStatus } from "./public-submissions.js";
export type { StoredSitePages } from "./site-pages.js";
export {
  SITE_HEADER_FOOTER_TABLE_PRIVILEGES,
  readSiteHeaderFooter,
  writeSiteHeaderFooter,
} from "./site-header-footers.js";
export type { StoredSiteHeaderFooter } from "./site-header-footers.js";
export {
  readPublicMapTiles,
  readPublicPlacePoints,
  readPublicSitePlaces,
  listPublicPages,
  readBorrowedRecords,
  readRecordExhibits,
  readPublicExhibit,
  readPublicPageAddresses,
  readPublicSitePage,
  readPublicSiteMedia,
  readPublicSiteMediaList,
  type PublicPlacePoint,
  type PageInExhibit,
  type PublicExhibit,
  type PublicSitePage,
  type PublicSiteMedia,
  type ExhibitPart,
} from "./public-look.js";
export type { PublicSitePlace } from "./public-look.js";
export {
  SITE_FIELD_DISPLAY_TABLE_PRIVILEGES,
  readSiteFieldDisplay,
  writeSiteFieldDisplay,
  type StoredSiteFieldDisplay,
} from "./site-field-displays.js";
export {
  SITE_MEDIA_MAX_BYTES,
  SITE_MEDIA_MAX_PER_SITE,
  SITE_MEDIA_MAX_SIDE,
  SITE_MEDIA_TABLE_PRIVILEGES,
  SITE_MEDIA_TYPES,
  countSiteMedia,
  deleteSiteMedia,
  insertSiteMedia,
  insertSiteMediaEvent,
  isSiteMediaDescription,
  listSiteMedia,
  mediaNotOnSite,
  readSiteMedia,
  replaceSiteMediaContent,
  updateSiteMediaCitation,
  updateSiteMediaDescription,
  type SiteMedia,
} from "./site-media.js";
export {
  listDeedTemplates,
  readDeedTemplateRow,
  readDeedTemplateVersion,
  insertDeedTemplate,
  saveDeedTemplateVersion,
  changeDeedTemplateStatus,
  readSiteDeedTemplates,
  replaceSiteDeedTemplates,
  listDeedTemplateFamily,
} from "./deed-templates.js";
export type { StoredDeedTemplate, DeedTemplateStatus } from "./deed-templates.js";
export {
  readDeedFormSource,
  listDeedFormLanguages,
  listOfferedDeedForms,
  deedSigningTime,
  insertDeedSubmission,
  listDeedSubmissions,
  readDeedSubmission,
  reviewDeedSubmissionRow,
  accessionOfOrganization,
} from "./deed-submissions.js";
export type {
  DeedFormLanguage,
  StoredDeedSubmission,
  StoredDeedSubmissionSummary,
  DeedSubmissionState,
  DeedFormSource,
} from "./deed-submissions.js";
export {
  DEED_FORM_FILE_MAX_BYTES,
  DEED_FORM_FILE_TYPES,
  deleteHeldDeedFormFile,
  insertDeedFormFile,
  insertDeedFormFileEvent,
  isFormKey,
  joinDeedFormFiles,
  listExpiredDeedFormFiles,
  listHeldDeedFormFiles,
  listSubmissionFiles,
  submissionFileById,
} from "./deed-form-files.js";
export type { DeedFormFile, NewDeedFormFile } from "./deed-form-files.js";
export {
  DEED_FORM_LINK_TABLE_PRIVILEGES,
  MAX_LISTED_DEED_FORM_LINKS,
  insertDeedFormLink,
  listDeedFormLinks,
  readDeedFormLink,
  readLinkedDeedFormSource,
  revokeDeedFormLink,
  useDeedFormLink,
  accessionOfLinkedSubmission,
  markDeedFormLinkOpened,
} from "./deed-form-links.js";
export type { DeedFormLink, LinkedDeedFormSource } from "./deed-form-links.js";
export {
  MAX_REDIRECT_PAGE,
  SITE_REDIRECT_TABLE_PRIVILEGES,
  countSiteRedirects,
  deleteSiteRedirect,
  listSiteRedirects,
  readPublicSiteRedirect,
  readSiteRedirect,
  writeSiteRedirect,
  type StoredSiteRedirect,
} from "./site-redirects.js";
export {
  SITE_FOOTER_CREDIT_TABLE_PRIVILEGES,
  readFooterCredit,
  writeFooterCredit,
  type StoredFooterCredit,
} from "./site-footer-credit.js";
export {
  MAX_SHOWINGS_LIST,
  RECORD_SITE_SHOWING_TABLE_PRIVILEGES,
  SHOWING_HOME_SITE,
  SHOWING_NOT_PUBLISHED,
  deleteShowing,
  heldShowings,
  insertShowing,
  restoreHeldShowings,
  showingsOfRecord,
  showingsOfSite,
  sitesOfOrganization,
  type HeldShowing,
  type SiteShowingEntry,
  type StoredShowing,
} from "./record-site-showings.js";
export {
  SITE_RIGHTS_CHOICE_TABLE_PRIVILEGES,
  readRightsChoices,
  writeRightsChoices,
  type StoredRightsChoices,
} from "./site-rights-choices.js";
export {
  SITE_SEARCH_TABLE_PRIVILEGES,
  readPublicSiteSearch,
  readPublicSiteEmbedOrigins,
  readSiteSearch,
  writeSiteSearch,
  type StoredSiteSearch,
} from "./site-search-settings.js";
export {
  IMPORTABLE_EVENTS_LIMIT,
  SITE_NEWS_LIST_LIMIT,
  SITE_NEWS_TABLE_PRIVILEGES,
  deleteNewsItem,
  listImportableEvents,
  listNewsItems,
  readImportableEvent,
  readNewsItem,
  writeNewsPost,
  writeSiteEvent,
} from "./site-news.js";
export type { NewsKind, NewsState, StoredNewsItem, ImportableEvent } from "./site-news.js";
export {
  PUBLIC_NEWS_PAGE,
  readPublicEvent,
  readPublicEvents,
  readPublicNews,
  readPublicNewsPost,
  type PublicEvent,
  type PublicEventRead,
  type PublicEventsPage,
  type PublicNewsPage,
} from "./public-news.js";
export {
  ASSISTANT_SETTING,
  ASSISTANT_VIA_SETTING,
  ASSISTANT_TABLE_PRIVILEGES,
  createConversation,
  deleteConversation,
  listConversations,
  MAX_CONVERSATIONS_PER_PERSON,
  readConversation,
  saveConversation,
  listAssistantActions,
  listAssistantLevels,
  logAssistantAction,
  openAssistantApiKey,
  organizationSites,
  readAssistantCap,
  readAssistantLevel,
  readAssistantSettings,
  storableJson,
  writeAssistantLevel,
  writeAssistantSettings,
} from "./assistant.js";
export type {
  AssistantAction,
  AssistantWriteResult,
  ListedAssistantLevel,
  ListedConversation,
  StoredConversation,
  StoredAssistantSettings,
} from "./assistant.js";
export {
  changeProblem,
  cleanProblem,
  listProblems,
  MAX_PROBLEMS,
  PROBLEM_SOURCES,
  PROBLEM_STATES,
  PROBLEM_TABLE_PRIVILEGES,
  problemFingerprint,
  readProblem,
  recordProblem,
} from "./problems.js";
export type {
  CleanProblem,
  Problem,
  ProblemReport,
  ProblemSource,
  ProblemState,
} from "./problems.js";
export {
  HOST_WRITER_CREATE_VARIABLE,
  foreignOwnedObjects,
  foreignOwnedRefusal,
  hostWriterCreateFrom,
} from "./host-writer-create.js";
export {
  REQUEST_COUNT_TABLE_PRIVILEGES,
  deleteOldRequestCounts,
  requestCountAtLimit,
  takeRequestCount,
} from "./request-counts.js";
export {
  CONNECTOR_ACCESS,
  CONNECTOR_ACCESS_SECONDS,
  CONNECTOR_REFRESH_SECONDS,
  CONNECTOR_REQUEST_SECONDS,
  CONNECTOR_TABLE_PRIVILEGES,
  allowConnectorRequest,
  connectorTokenHash,
  deleteOldConnectorRows,
  endConnectorGrant,
  isConnectorAccess,
  listConnectorGrants,
  liveConnectorGrant,
  openForConnection,
  sealForConnection,
  newConnectorToken,
  pkceMatches,
  readConnectorClient,
  readConnectorRequest,
  redeemConnectorCode,
  refreshConnectorGrant,
  refuseConnectorRequest,
  registerConnectorClient,
  resolveConnectorToken,
  revokeConnectorToken,
  startConnectorRequest,
} from "./connector.js";
export type {
  ConnectorAccess,
  ConnectorCaller,
  ConnectorClient,
  ConnectorGrantView,
  ConnectorRequestView,
  ConnectorSealPurpose,
  ConnectorTokens,
} from "./connector.js";
export {
  HOST_CHECK_TABLE_PRIVILEGES,
  hostCheckDue,
  readHostChecks,
  saveHostChecks,
  type HostCheckChange,
  type HostCheckInput,
  type SavedHostCheck,
} from "./host-checks.js";
export {
  CRON_RUN_TABLE_PRIVILEGES,
  readCronRuns,
  recordCronEnd,
  recordCronStart,
  type CronOutcome,
  type CronRuns,
} from "./cron-runs.js";
// The cleanup's deletes in batches (S-170).
export {
  CLEANUP_BATCH_ROWS,
  CLEANUP_MAX_BATCHES,
  cleanupBatches,
  deleteInBatches,
  type CleanupBatches,
} from "./batched-delete.js";
export {
  MAX_STORED_PATH_SITES,
  SITE_PUBLIC_PATH_TABLE_PRIVILEGES,
  listStoredPathSites,
  readSitePublicPath,
  storedPathSiteNames,
  writeSitePublicPath,
  type StoredPathSite,
} from "./site-public-paths.js";
export {
  BACKUP_FILE_NAME,
  BACKUP_KINDS,
  DEFAULT_BACKUP_SETTINGS,
  MAX_KEPT_BACKUPS,
  SCHEDULED_BACKUP_TABLE_PRIVILEGES,
  STALE_RUN_MINUTES,
  adoptBackupFile,
  beatBackupRun,
  backupFileName,
  backupSettingsProblem,
  backupsBeyond,
  claimBackupRun,
  finishBackupRun,
  insertBackupEvent,
  isBackupFileName,
  knownTimeZone,
  lastScheduledAt,
  listBackupRuns,
  markBackupRemoved,
  nextScheduledAt,
  readBackupRun,
  readBackupSettings,
  requestBackup,
  planBackupFile,
  failedBackupFileNames,
  unadoptedBackupRuns,
  writeBackupSettings,
  zonedInstant,
  askBackupRun,
  endedRunsWithPartials,
  markPartialRemoved,
  putBackupRunAside,
  reportBackupProgress,
  withdrawBackupRequest,
  type BackupAction,
  type BackupProgress,
  type BackupClaim,
  type BackupEvent,
  type BackupKind,
  type BackupOutcome,
  type BackupRun,
  type BackupSettings,
  type BackupSettingsWrite,
  type SavedBackupSettings,
  type TransactionalDb as BackupDb,
} from "./scheduled-backups.js";
export {
  ARCHIVE_END,
  ArchiveError,
  archivePathOk,
  entryHeader,
  hashEntry,
  listArchive,
  padding as archivePadding,
  type ArchiveEntry,
} from "./backup-archive.js";
export {
  estimateFullBackup,
  fullBackup,
  FullBackupError,
  FullBackupPaused,
  measuringDatabase,
  partialPaths,
  removePartial,
  FULL_FORMAT,
  FULL_FORMAT_VERSION,
  FULL_ROOT,
  settingsText,
  storedFiles,
  STORE_AREAS,
  type FullBackupOptions,
  type FullManifest,
  type ManifestEntry,
} from "./full-backup.js";
export {
  BACKUP_LINK_MINUTES,
  BACKUP_LINK_TABLE_PRIVILEGES,
  BACKUP_LINK_USE_HOURS,
  BACKUP_PART_TRIES,
  createBackupLink,
  hasActiveSecondFactor,
  MAX_BACKUP_PARTS,
  recordBackupDownload,
  startBackupPart,
  useBackupLink,
  type BackupLinkMade,
  type BackupLinkRefusal,
  type BackupLinkUse,
  type NewBackupLink,
} from "./backup-links.js";
export {
  REMOVAL_ACTIONS,
  REMOVAL_OPEN_DAYS,
  anotherSystemManager,
  insertGrantRequest,
  cancelGrantRequest,
  listOpenGrantRequests,
  systemManagerAddresses,
  SYSTEM_MANAGER_REMOVAL_TABLE_PRIVILEGES,
  cancelRemovalRequest,
  insertRemovalRequest,
  listOpenRemovals,
} from "./people.js";
export type { OpenGrantRequest, OpenRemoval, PendingInvitation, RemovalAction } from "./people.js";

export {
  readRelationshipTypes,
  saveRelationshipType,
  RELATIONSHIP_TYPE_TABLE_PRIVILEGES,
} from "./record-checks.js";
export type { StoredRelationshipType } from "./record-checks.js";
// Authority merges (T-138d1) and saved reports (T-143b) are subpaths,
// `@oculus/db/authority-merges` and `@oculus/db/saved-reports`, loaded only
// when used (one-request mode's start-up budget).
export {
  HIDDEN_ASSET_NOT_ASSET,
  HIDDEN_ASSET_TABLE_PRIVILEGES,
  IMAGE_ADJUSTMENT_NOT_IMAGE,
  IMAGE_RIGHTS_TABLE_PRIVILEGES,
  readImageRights,
  effectiveImageRights,
  writeImageRights,
  type ImageRightsTarget,
  type StoredImageRights,
  IMAGE_ADJUSTMENT_TABLE_PRIVILEGES,
  MAX_SIGN_IN_PICTURES,
  MAX_SIGN_IN_PICTURES_SHOWN,
  SIGN_IN_CREDIT_MAX,
  SIGN_IN_PICTURE_LIMIT,
  SIGN_IN_PICTURE_NOT_ASSET,
  SIGN_IN_PICTURE_TABLE_PRIVILEGES,
  deleteSignInPicture,
  listSignInPictures,
  readAssetHidden,
  readImageAdjustments,
  signInPictureCandidates,
  writeAssetHidden,
  writeImageAdjustment,
  writeSignInPicture,
  type StoredImageAdjustment,
  type StoredSignInPicture,
} from "./record-site-showings.js";
