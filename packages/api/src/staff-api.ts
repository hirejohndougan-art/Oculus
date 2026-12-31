/**
 * The staff JSON API (T-042, D-079): records, the dry-run check, staff
 * search, templates and identifier types, each a thin wrapper over the
 * service layer (D-067), which is the only writer and decides every
 * permission (D-072, D-074). These are the admin's routes (D-034: served on
 * the admin's own hostname, D-052); none of them may be served to a public
 * site.
 *
 * Every request, before the service is asked anything:
 * 1. the server's own rules (server.ts, D-051, D-058): path, body size and
 *    type, cookies, and for every change an `Origin` listed in
 *    `OCULUS_ORIGINS` naming this host (or `Sec-Fetch-Site: same-origin`);
 * 2. the session cookie (`__Host-oculus_session`) must name a **full**
 *    session: `resolveSession` (D-069) refuses a session waiting for its
 *    second step, an ended or expired one and an unknown token alike, all
 *    `401 unauthenticated`;
 * 3. every method but GET and HEAD carries `X-Oculus-CSRF`, the session's
 *    CSRF token (`csrfTokenFor`), compared in constant time
 *    (`checkCsrfToken`); otherwise `403 csrf_failed`, before the session is
 *    looked up;
 * 4. a per-session limit (rate-limit.ts): `429 rate_limited`;
 * 5. the service context is built from the session only: its organization,
 *    `user:<id>` and the session's ID (so the person's grants leave out the
 *    sites with a password the session hasn't unlocked, T-019d2), plus the
 *    working site from `X-Oculus-Site` (checked as a site ID here; whether
 *    the person works there is the service's, answered as for a site that
 *    doesn't exist, a locked one included).
 *
 * Replies: data as JSON. Refusals are fixed codes: `{ "error": code }`,
 * with core's `issues` (fixed codes, the checks' own messages) for a draft
 * that fails a check (`422 invalid`), an edit conflict (`412
 * version_conflict`, with the names-only `conflict`) and a change that needs
 * confirming (`409 confirmation_required`). A record that doesn't exist and
 * one the person may not see are the same `404 not_found`, byte for byte
 * (the service answers both `unknown_record`). Nothing a database or the
 * code throws reaches a reply: the service maps errors to fixed codes and
 * hands the raw error to `onError`, which this module logs redacted
 * (`redactedError`: the error's class name and SQLSTATE or system code
 * only, never its message, `detail`, `where` or bound values, D-068).
 *
 * History, restore and the workflow (T-043, D-082): a record's versions
 * (a page of summaries, one version's content, two compared) for people
 * holding `records.history` where the record is (read-only people see no
 * old versions, D-072); restoring a version (`If-Match` the current
 * version, the service's `restoreVersion` with its S-020/S-028 checks and
 * lock order); and the four workflow moves of D-075/D-076 (`If-Match`,
 * optional `reason`), each checked by the service: sending for review and
 * back to draft need the edit permission, publishing and withdrawing
 * `records.publish`; and the approval queue (records sent for review on
 * the whole sites where the person may publish). Every one of them
 * answers a record that doesn't
 * exist, one on another site and another organization's alike (`404
 * not_found`), and a version the record doesn't have the same way, but
 * only once the person may read its history.
 *
 * The admin's lists (T-046, D-083): `GET /api/records` (the working site's
 * items, filtered by state and record type, sorted, or searched), `GET
 * /api/record-types`, `GET /api/working-site` (what the person may do
 * there), and `GET /api/records/:id` says what the person may do with the
 * record (`can`) and what it inherits (`inherited`).
 *
 * Files (M-002, D-086): `POST /api/records/:id/files` streams one file's
 * bytes to the file store (an upload route: its own type list, the cap
 * counted as it streams), after the session, CSRF, `If-Match` and the
 * asset's edit permission are checked and before a byte is read; `GET
 * /api/records/:id/files` lists an asset's files.
 * Reading files (M-003, D-097), for anyone who may view the asset, only
 * through `fileReply` (D-089): `GET /api/records/:id/files/:fileId/content`
 * downloads any file, always as `application/octet-stream` and an
 * attachment; `.../view` shows a JPEG, PNG, GIF or WebP inline (by its
 * sniffed type, never its name or claimed type; `422 not_viewable`
 * otherwise); `.../thumbnail?size=small|medium` a JPEG thumbnail made by
 * the service (`422 no_thumbnail` when none can be made); `.../play` plays
 * an audio or video file inline by its sniffed type (`422 not_playable`
 * otherwise), honouring one byte range so it seeks (T-141a, D-356). A file
 * the asset doesn't have is the same `404 not_found` as a missing record.
 * Downloads and views are always whole files.
 * Virus scanning (S-040, D-113): each listed file carries its content's
 * `scan` (`pending`, `clean`, `infected`, `failed`, `not_scanned`). With a
 * scanner set up only clean files are read: `409 scan_pending` and `409
 * scan_failed` otherwise, files stored before scanning was turned on are
 * read until their first scan (`not_yet_scanned`); an infected file is `423
 * quarantined`, scanner or not. While scanning is on an upload larger than
 * the scanner takes is `413 too_large_to_scan`. System managers read `GET /api/system/file-scans` (on or off, and
 * the organization's counts) and queue every clean and failed file again
 * with `POST /api/system/file-scans/rescan` (recent sign-in; `409
 * scanning_off` without a scanner). `GET /api/system/file-scans/quarantined`
 * lists the quarantined files and `POST /api/system/file-scans/release`
 * (`{ sha256, signature, reason }`, recent sign-in) releases one the scanner
 * wrongly flagged, logged and scanned afresh (S-040a, D-124; `409
 * scanning_off`, `409 not_quarantined` also when no stored file names it,
 * `409 scan_changed`, `413 too_large_to_scan` when the scanner couldn't take
 * it). Digital preservation (T-144b1, D-543): system managers read `GET
 * /api/system/preservation/formats` (counts by format and risk class, the
 * contents waiting, and the contents at risk or not identified by name) and
 * ask for every content to be identified again with `POST
 * /api/system/preservation/formats/identify-again` (`{ asked }`); the
 * format-risk registry (S-590, D-770) is `GET` and `POST
 * /api/system/preservation/formats/registry` (`{ key, risk, reason }`, `risk`
 * null to go back to Oculus's own class), which copies are made from a format
 * (S-592, D-772) `POST /api/system/preservation/formats/rules` (`{ key, master,
 * access }`, both null for Oculus's own rule), and every file at risk, a page at a
 * time, `GET /api/system/preservation/formats/files`; the
 * Fixity report (T-144b2, D-544), `GET /api/system/preservation/fixity`
 * (counts of contents checked within the cycle, never checked, overdue and
 * failing, and the failing contents by name). A file's preservation history
 * (T-144b3, D-545): `GET /api/records/:id/files/:fileId/history` (its format,
 * last fixity check and PREMIS events, newest first) and `GET
 * /api/records/:id/files/:fileId/premis.xml` (the same as PREMIS 3.0 XML),
 * for whoever may list the asset's files; its preservation copy (T-144b4,
 * D-546), a baseline TIFF, downloaded with `GET
 * /api/records/:id/files/:fileId/preservation-copy` (`404
 * no_preservation_copy` when it has none), under the same virus-scan rule, and
 * its access copy (S-592) at `…/access-copy` by the same rules;
 * and its technical metadata (S-591, D-771), `GET
 * /api/records/:id/files/:fileId/technical` (`{ technical }`, null until read).
 * System settings (T-048a, D-087): `POST /api/sites` and `PUT
 * /api/sites/:id` make and rename a site (in the session's organization, or
 * the `organizationId` given), and `GET`/`PUT /api/system-settings` read and
 * change the sign-in rules (`If-None-Match: *` for the first change, else
 * `If-Match: "v<N>"`). The service lets only system managers do any of it;
 * the changes also need a recent sign-in (`403 reauthentication_required`).
 * `GET`/`PUT /api/organization/time-zone` read the organization's time
 * zone and local day, and set it (system managers, recent sign-in; T-034e).
 * `GET`/`PUT /api/organization/ead-settings` read and replace its EAD
 * settings (S-071b: agency and country codes, its name in EAD files, the
 * language of its descriptions; system managers, recent sign-in, the
 * version as the ETag like the sign-in rules).
 * Proposed changes (T-035b2, D-140): while the approval step is on,
 * `POST /api/records/:id/proposals` (the body `PUT /api/records/:id` takes,
 * `If-Match` the version it starts from) proposes an edit of a published
 * record, and `POST /api/records/:id/versions/:version/restore-proposals`
 * proposes a restore the same way (S-086b2b; the restore route's body);
 * `GET /api/proposals` lists the waiting ones (without their
 * drafts), 50 a page with `next` the `?after=` for the page that follows
 * (`null` when none does), and `/api/proposals/:changeId` reads one;
 * `POST /api/proposals/:changeId/approve`, `/reject` (`{ "reason" }`
 * optional; the publish permission) and `/withdraw` (the proposer) decide.
 * A proposal over 4 MiB as stored is `422 proposal_too_large`.
 * A save the step holds is `409 review_required`; a second waiting change
 * `409 already_pending`; a change already decided `409 not_pending`; an
 * approval of a change whose proposer may no longer edit the record
 * `409 proposer_not_permitted` (S-086a); an approval of a change whose
 * record changed since it was proposed `409 version_conflict` (it sends no
 * `If-Match`, so not 412; S-086b1). Such a change has closed itself by then
 * (state `closed`, `decisionReason` `record_changed`; S-086b2b), as one
 * whose record was deleted or whose proposer lost access has: rejecting or
 * withdrawing a closed change is `409 not_pending`.
 * Files behind the step (S-082, D-181): a file attached to a published
 * asset while the step is on answers `"held": true` and isn't public until
 * approved; `DELETE` of a public file of such an asset answers `202` with
 * `{ "removed": false, "hold": … }` and the file stays until approved.
 * `GET /api/file-holds` lists the waiting ones, a page at a time
 * (`?after=`, `next`; S-112); `POST
 * /api/file-holds/:holdId/approve`, `/reject` (the publish permission) and
 * `/withdraw` (whoever asked) decide, with no body.
 * `GET`/`PUT /api/organization/approval-step` read and turn on or off the
 * approval step (`{ "required": true }`; system managers, recent sign-in;
 * T-035a): while it is on, only a record ready for review is published.
 * An unknown site is `404 not_found`.
 *
 * A site's public access (T-080f4, D-152): `GET`/`PUT
 * /api/sites/:id/public-access` (`{ access }`: open, password or
 * restricted; `If-None-Match: *` the first time, then `If-Match: "v<N>"`),
 * for the site's managers and system managers, every change with the
 * password entered in the last 10 minutes; any other site is 404.
 *
 * Dublin Core mappings (T-050b, D-096): `GET`/`PUT
 * /api/templates/:key/dublin-core`, a template's stored mapping
 * (`If-None-Match: *` for the first, `If-Match: "v<N>"` after; a change
 * shown at once on published records answers `409 confirmation_required`
 * until `confirmPublished`). Saving a template, a mapping or an identifier
 * type also needs a recent sign-in (`403 reauthentication_required`, S-060a):
 * each can show staff-only values on every published record.
 *
 * EAD import (T-059c3, D-107, D-142): `POST /api/ead-imports/plan` (the
 * dry run) and `POST /api/ead-imports` (the import) take the file as a raw
 * upload (at most `MAX_EAD_IMPORT_BYTES`, counted as it streams; its name in
 * `X-Oculus-File-Name`) with `?template=`, `?identifierType=`,
 * `?fillMissing=1` and `?asCopy=1`, in their own rate bucket (`import`);
 * `?from=marc` takes one MARC 21 record (MARCXML or `.mrc`) instead, read
 * into EAD 2002 first (T-135b, D-325).
 * The same file again is `409 already_imported` unless `asCopy=1`. With a
 * virus scanner set up the file is scanned before anything is imported
 * (S-074): `422 infected_file`, `413 too_large_to_scan`, `503 scan_failed`.
 * Nothing of the body is read until the query, the name, a declared length
 * and the person's right to import are checked; a session runs one EAD
 * transfer at a time and the process `MAX_EAD_TRANSFERS` (`429
 * too_many_imports`); a session that ends while the file arrives makes
 * nothing (`401`).
 * A file of more units than one request imports (`needsJob` in the dry
 * run) is imported in the background (S-097b, D-197): `POST
 * /api/ead-imports/jobs`, the same upload and query as the import, answers
 * `202` with `{ jobId }` once who may import, the session and the input are
 * checked; `GET /api/ead-imports/jobs/:jobId` reads its stage, its units made
 * and in all, and its end (the import's answer, or why nothing was made),
 * and `POST /api/ead-imports/jobs/:jobId/cancel` asks it to stop; `GET
 * /api/ead-imports/jobs` lists the person's own (S-121). Only the
 * person who started a job reads or stops it (anyone else: `404 not_found`);
 * a second job for the organization is `409 import_running`, too many in
 * the process `429 busy`.
 * `GET /api/ead-imports/:id/original` downloads the original file, always
 * as an attachment, for those who may edit its top unit; anyone else, and
 * an import that doesn't exist, get the same `404 not_found`. With a files
 * store the original is kept there too (S-075) and its virus scan decides,
 * as any file's: `409 scan_pending`, `409 scan_failed`, `423 quarantined`;
 * an import the store can't take is `413 payload_too_large`,
 * `413 quota_exceeded` or `507 disk_full`. System managers list the
 * imports (`GET /api/ead-imports`, newest first, 100 a page, `?before=`)
 * and remove an original (`DELETE /api/ead-imports/:id/original`,
 * `{ "reason" }` optional, recent sign-in; S-097c): the import stays
 * recorded, and its original is then `410 original_removed`.
 *
 * Not here: signing in, the second step, password reset and signing out
 * (T-045 adds those routes beside these, with `credentials: true` for the
 * 8 KiB limit, and writes the cookie through the reply's cookie writer).
 */
import type { PreservationJobs } from "./preservation-jobs.js";
import type { SecondStore } from "./second-copy-pass.js";
import type { PathSiteSettings } from "./path-sites.js";
import type { SyncTransport } from "./sync-transport.js";
import type { ToolSetting } from "./assistant-tools.js";
import { createHash } from "node:crypto";
import type { Readable } from "node:stream";
import type { OmekaReadOptions, OmekaReadResult } from "./omeka-snapshot-read.js";
import type { RawGet } from "./public-download.js";
import {
  checkCsrfToken,
  cleanFileName,
  csrfTokenFor,
  isClaimedMediaType,
  isSiteId,
  isUserId,
  issue,
  type Issue,
  type OrganizationId,
  type RecordId,
  grantPermissions,
  reportCsv,
  MAX_MARC_UPLOAD_BYTES,
  STANDARD_PRESETS,
  agentToEacCpf,
  functionToEacCpf,
  writeEacCpf,
} from "@oculus/core";
import {
  MAX_EAD_IMPORT_BYTES,
  authenticatorMoveFor,
  hasActiveSecondFactor,
  keepSessionInUse,
  LOGO_MAX_BYTES,
  resolveSession,
  SITE_MEDIA_MAX_BYTES,
  type FullSession,
  type Queryable,
  type SecretKeyring,
} from "@oculus/db";
import {
  contextFromSession,
  moveOmekaDetails,
  addStarterLinks,
  reportPdf,
  setPrintedFontsFilesDir,
  type ContentSlice,
  type FileStore,
  type ReceivedFile,
  type RecordService,
  type ServiceContext,
  type ServiceRefusal,
  type WorkflowOptions,
} from "@oculus/service";
import { OCULUS_COOKIES } from "./cookies.js";
import { Refusal } from "./errors.js";
import { untilAborted } from "./abortable.js";
import { SessionEndedError, fileReply, type FileReply } from "./file-replies.js";
import {
  MIN_DOWNLOAD_BYTES,
  MIN_DOWNLOAD_WINDOW_MS,
  StreamCounter,
  releaseWhenAborted,
} from "./download-limits.js";
import type { SetupApiOptions } from "./setup-api.js";
import {
  MAX_UPLOAD_BYTES,
  type OculusReply,
  type OculusRequest,
  type OculusRoute,
} from "./routes.js";
import { peopleApiRoutes, type PeopleApiOptions } from "./people-api.js";
import { updateApiRoutes, type UpdateApiOptions } from "./update-api.js";
import { filesPurgeApiRoutes } from "./files-purge-api.js";
import {
  BACKUP_PART_BYTES,
  backupsApiRoutes,
  partFileName,
  type BackupsApiOptions,
} from "./backups-api.js";
import {
  collectionEventApiRoutes,
  recordingTrackApiRoutes,
  fileTextApiRoutes,
  deaccessionApiRoutes,
  exhibitionApiRoutes,
  loanApiRoutes,
  researcherApiRoutes,
  storageApiRoutes,
} from "./loans-api.js";
import type { HoldImport } from "./import-lock.js";
import { authorityApiRoutes } from "./authorities-api.js";
import { directoryApiRoutes, themeApiRoutes, type EditorPassOptions } from "./themes-api.js";
import type { DirectoryReader } from "./directory.js";
import { assistantApiRoutes, type AssistantApiOptions } from "./assistant-api.js";
import { problemsApiRoutes, type ProblemsApiOptions } from "./problems-api.js";
import { connectorRoutes, type ConnectorOptions, type TransactionalDb } from "./connector-api.js";
import { deedFormLinkApiRoutes } from "./deed-form-links-api.js";
import type {
  CommunityInvitationMailInput,
  DeedFormLinkMailInput,
  MembershipReminderMailInput,
  CareReminderMailInput,
  LoanReminderMailInput,
  DateReminderMailInput,
  VisitorReplyMailInput,
  PolicyReminderMailInput,
} from "./mail-messages.js";
import { deedSubmissionApiRoutes } from "./deed-submissions-api.js";
import { deedTemplateApiRoutes } from "./deed-templates-api.js";
import { submissionsApiRoutes } from "./submissions-api.js";
import { authorityLookupApiRoutes, type AuthorityLookupOptions } from "./authority-lookup-api.js";
import type { HttpGet } from "./update-github.js";
import { newsApiRoutes } from "./news-api.js";
import type { PublicSubjects } from "./public-subjects.js";
import {
  DEFAULT_RATE_LIMITS,
  SessionRateLimiter,
  databaseCounts,
  type RateBucket,
} from "./rate-limit.js";

/** Ready-made profiles' routes (T-177, D-481), their module loaded on first use. */
export const PROFILE_ROUTES = Object.freeze([
  { method: "GET", path: "/api/profiles" },
  { method: "POST", path: "/api/profiles" },
] as const);

/** Saved reports' routes (T-143b), their module loaded on first use. */
export const SAVED_REPORT_ROUTES = Object.freeze([
  { method: "GET", path: "/api/reports/saved" },
  { method: "GET", path: "/api/reports/saved/:id" },
  { method: "PUT", path: "/api/reports/saved/:id" },
  { method: "DELETE", path: "/api/reports/saved/:id" },
] as const);

/** EAC-CPF import's routes (T-136b), uploads of at most 5 MiB, their module loaded on first use. */
export const EAC_CPF_IMPORT_ROUTES = Object.freeze([
  { method: "POST", path: "/api/eac-cpf/plan", upload: { maxBytes: 5 * 1024 * 1024 } },
  { method: "POST", path: "/api/eac-cpf", upload: { maxBytes: 5 * 1024 * 1024 } },
] as const);

/** Staff MODS (S-491b): the download, and imports of at most 5 MiB, their module loaded on first use. */
export const MODS_ROUTES = Object.freeze([
  { method: "GET", path: "/api/records/:id/mods" },
  { method: "POST", path: "/api/mods/plan", upload: { maxBytes: 5 * 1024 * 1024 } },
  { method: "POST", path: "/api/mods", upload: { maxBytes: 5 * 1024 * 1024 } },
] as const);

/** Spreadsheet import's routes (T-116), uploads of at most 8 MiB, their module loaded on first use. */
export const SPREADSHEET_IMPORT_ROUTES = Object.freeze([
  { method: "GET", path: "/api/spreadsheet-imports/template" },
  {
    method: "POST",
    path: "/api/spreadsheet-imports/columns",
    upload: { maxBytes: 8 * 1024 * 1024 },
  },
  { method: "POST", path: "/api/spreadsheet-imports/names", upload: { maxBytes: 8 * 1024 * 1024 } },
  {
    method: "POST",
    path: "/api/spreadsheet-imports/plan",
    upload: { maxBytes: (8 * 1024 + 512) * 1024 },
  },
  {
    method: "POST",
    path: "/api/spreadsheet-imports",
    upload: { maxBytes: (8 * 1024 + 512) * 1024 },
  },
  { method: "GET", path: "/api/spreadsheet-imports/mappings" },
  { method: "PUT", path: "/api/spreadsheet-imports/mappings/:id" },
  { method: "DELETE", path: "/api/spreadsheet-imports/mappings/:id" },
  { method: "GET", path: "/api/spreadsheet-imports/updates" },
  {
    method: "POST",
    path: "/api/spreadsheet-imports/updates/plan",
    upload: { maxBytes: (8 * 1024 + 512) * 1024 },
  },
  {
    method: "POST",
    path: "/api/spreadsheet-imports/updates",
    upload: { maxBytes: (8 * 1024 + 512) * 1024 },
  },
  { method: "POST", path: "/api/spreadsheet-imports/updates/:id/undo" },
] as const);

/** The PastPerfect import (S-554), its modules loaded on first use. */
export const PASTPERFECT_IMPORT_ROUTES = Object.freeze([
  { method: "GET", path: "/api/pastperfect-imports" },
  {
    method: "POST",
    path: "/api/pastperfect-imports/plan",
    upload: { maxBytes: (32 * 1024 + 256) * 1024 },
  },
  {
    method: "POST",
    path: "/api/pastperfect-imports/:id/run",
    upload: { maxBytes: (32 * 1024 + 256) * 1024 },
  },
  { method: "POST", path: "/api/pastperfect-imports/:id/undo" },
] as const);

/** MARC import of books (T-149c), its module loaded on first use. */
export const BOOK_IMPORT_ROUTES = Object.freeze([
  { method: "POST", path: "/api/book-imports/plan", upload: { maxBytes: 4 * 2 ** 20 } },
  { method: "POST", path: "/api/book-imports", upload: { maxBytes: 4 * 2 ** 20 } },
] as const);

/** The Omeka S import's routes (T-099b, D-528), their module loaded on first use. */
export const OMEKA_IMPORT_ROUTES = Object.freeze([
  { method: "GET", path: "/api/omeka-import" },
  { method: "POST", path: "/api/omeka-import/read" },
  { method: "POST", path: "/api/omeka-import/upload", upload: { maxBytes: 16 * 2 ** 30 } },
  { method: "GET", path: "/api/omeka-import/mapping" },
  { method: "PUT", path: "/api/omeka-import/mapping" },
  { method: "POST", path: "/api/omeka-import/dry-run" },
  { method: "PUT", path: "/api/omeka-import/copies" },
  { method: "POST", path: "/api/omeka-import/run" },
  { method: "POST", path: "/api/omeka-import/stop" },
  { method: "GET", path: "/api/omeka-import/report" },
] as const);

/** The newspaper batch import's routes (T-118b2, D-614), their module loaded on first use. */
export const NEWSPAPER_IMPORT_ROUTES = Object.freeze([
  { method: "GET", path: "/api/newspaper-import" },
  { method: "POST", path: "/api/newspaper-import/run" },
  { method: "POST", path: "/api/newspaper-import/stop" },
  { method: "GET", path: "/api/newspaper-import/report" },
] as const);

/** Files only from Omeka S (T-121a, D-529), their module loaded on first use. */
export const OMEKA_FILES_ROUTES = Object.freeze([
  { method: "POST", path: "/api/omeka-files/items" },
  { method: "POST", path: "/api/omeka-files/media" },
  { method: "POST", path: "/api/omeka-files/copy" },
] as const);

/** Members, gifts, pledges and volunteers' routes (T-142b to T-142e), their module loaded on first use. */
export const GIVING_ROUTES = Object.freeze([
  { method: "GET", path: "/api/membership-levels" },
  { method: "POST", path: "/api/membership-levels" },
  { method: "PUT", path: "/api/membership-levels/:key" },
  { method: "GET", path: "/api/records/:id/memberships" },
  { method: "POST", path: "/api/memberships" },
  { method: "PUT", path: "/api/memberships/:id" },
  { method: "GET", path: "/api/memberships/:id/history" },
  { method: "GET", path: "/api/memberships/due" },
  { method: "GET", path: "/api/mailing-list" },
  { method: "GET", path: "/api/gifts/by-year" },
  { method: "POST", path: "/api/membership-reminders" },
  { method: "GET", path: "/api/membership-reminders" },
  { method: "GET", path: "/api/gift-funds" },
  { method: "POST", path: "/api/gift-funds" },
  { method: "PUT", path: "/api/gift-funds/:key" },
  { method: "GET", path: "/api/gift-campaigns" },
  { method: "POST", path: "/api/gift-campaigns" },
  { method: "PUT", path: "/api/gift-campaigns/:key" },
  { method: "GET", path: "/api/records/:id/gifts" },
  { method: "POST", path: "/api/gifts" },
  { method: "PUT", path: "/api/gifts/:id" },
  { method: "GET", path: "/api/records/:id/pledges" },
  { method: "POST", path: "/api/pledges" },
  { method: "PUT", path: "/api/pledges/:id" },
  { method: "GET", path: "/api/pledges/:id/history" },
  { method: "GET", path: "/api/gifts/:id/history" },
  { method: "GET", path: "/api/records/:id/volunteer" },
  { method: "PUT", path: "/api/records/:id/volunteer" },
  { method: "POST", path: "/api/volunteer-hours" },
  { method: "PUT", path: "/api/volunteer-hours/:id" },
  { method: "GET", path: "/api/volunteer-hours/by-year" },
] as const);

/** One piece of a file sent in pieces (S-3110), unless the host takes less in one request. */
export const FILE_PIECE_BYTES = 16 * 1024 * 1024;

/** A record's file in pieces (S-3110), its module loaded on first use. */
export function filePiecesRoutes(pieceBytes: number) {
  return [
    { method: "POST", path: "/api/records/:id/files/pieces" },
    // An upload route for its longer time limit: the whole file is hashed.
    {
      method: "POST",
      path: "/api/records/:id/files/pieces/:uploadId",
      upload: { maxBytes: 1024 },
    },
    { method: "GET", path: "/api/file-pieces/:uploadId" },
    { method: "POST", path: "/api/file-pieces/:uploadId", upload: { maxBytes: pieceBytes } },
    { method: "DELETE", path: "/api/file-pieces/:uploadId" },
  ] as const;
}

/** "Check my setup"'s routes (T-189, D-407), their module loaded on first use. */
export const SETUP_ROUTES = Object.freeze([
  { method: "GET", path: "/api/system/setup" },
  { method: "POST", path: "/api/system/setup/test-email" },
  { method: "PUT", path: "/api/system/setup/organization" },
  { method: "POST", path: "/api/system/setup/finish" },
] as const);

/** Collection assessments' routes (T-134, D-405), their module loaded on first use. */
export const ASSESSMENT_ROUTES = Object.freeze([
  { method: "GET", path: "/api/records/:id/assessments" },
  { method: "POST", path: "/api/records/:id/assessments" },
  { method: "GET", path: "/api/storage/locations/:id/assessments" },
  { method: "POST", path: "/api/storage/locations/:id/assessments" },
  { method: "GET", path: "/api/assessments/report" },
] as const);

/** Damage and loss's routes (S-628, D-673), their module loaded on first use. */
export const INCIDENT_ROUTES = Object.freeze([
  { method: "GET", path: "/api/incidents" },
  { method: "POST", path: "/api/incidents" },
  { method: "GET", path: "/api/incidents/:id" },
  { method: "PUT", path: "/api/incidents/:id" },
  { method: "POST", path: "/api/incidents/:id/reports" },
  { method: "GET", path: "/api/incidents/:id/report.pdf" },
  { method: "GET", path: "/api/incidents/:id/objects/:recordId/description" },
  { method: "POST", path: "/api/incidents/:id/objects/:recordId/description.pdf" },
] as const);

/** Rights records' routes (S-629, D-710), their module loaded on first use. */
export const RIGHTS_ROUTES = Object.freeze([
  { method: "GET", path: "/api/rights-records" },
  { method: "POST", path: "/api/rights-records" },
  { method: "GET", path: "/api/rights-records/:id" },
  { method: "PUT", path: "/api/rights-records/:id" },
  { method: "POST", path: "/api/rights-reminders" },
] as const);

/** Reproductions' routes (S-630, D-711), their module loaded on first use. */
export const REPRODUCTION_ROUTES = Object.freeze([
  { method: "GET", path: "/api/reproduction-requests" },
  { method: "POST", path: "/api/reproduction-requests" },
  { method: "GET", path: "/api/reproduction-requests/:id" },
  { method: "PUT", path: "/api/reproduction-requests/:id" },
  { method: "GET", path: "/api/records/:id/reproduction" },
  { method: "PUT", path: "/api/records/:id/reproduction" },
] as const);

/** Entry terms, signatures and returns due (S-631, D-712), their module loaded on first use. */
export const MOVEMENT_SIGNATURE_ROUTES = Object.freeze([
  { method: "GET", path: "/api/entry-terms" },
  { method: "PUT", path: "/api/entry-terms" },
  { method: "GET", path: "/api/intakes/:id/signatures" },
  { method: "POST", path: "/api/intakes/:id/signatures" },
  { method: "GET", path: "/api/exits/:id/signatures" },
  { method: "POST", path: "/api/exits/:id/signatures" },
  { method: "GET", path: "/api/returns-due" },
  { method: "POST", path: "/api/return-reminders" },
] as const);

/** Tickets (S-3310, D-1502), their module loaded on first use. */
export const STAFF_TICKET_ROUTES = Object.freeze([
  { method: "GET", path: "/api/staff-tickets" },
  { method: "POST", path: "/api/staff-tickets" },
  { method: "GET", path: "/api/similar-tickets" },
  { method: "GET", path: "/api/staff-tickets/:number" },
  { method: "PUT", path: "/api/staff-tickets/:number" },
  { method: "POST", path: "/api/staff-tickets/:number/posts" },
  { method: "PUT", path: "/api/staff-tickets/:number/joined" },
] as const);

/** Messages between the people who sign in (S-3300, D-1501), their module loaded on first use. */
export const STAFF_MESSAGE_ROUTES = Object.freeze([
  { method: "GET", path: "/api/staff-messages" },
  { method: "POST", path: "/api/staff-messages" },
  { method: "GET", path: "/api/staff-messages/:id" },
  { method: "POST", path: "/api/staff-messages/:id" },
  { method: "PUT", path: "/api/staff-messages/:id/read" },
  { method: "PUT", path: "/api/staff-mail" },
  { method: "POST", path: "/api/staff-files", upload: { maxBytes: 5 * 1024 * 1024 } },
  { method: "GET", path: "/api/staff-files/:fileId" },
] as const);

/** The people who sign in, for each other (S-3170, D-1500), their module loaded on first use. */
export const STAFF_DIRECTORY_ROUTES = Object.freeze([
  { method: "GET", path: "/api/staff-directory" },
  { method: "GET", path: "/api/staff-directory/:userId" },
  { method: "GET", path: "/api/staff-directory/:userId/photo" },
  { method: "GET", path: "/api/staff-directory/:userId/profile" },
  { method: "PUT", path: "/api/staff-directory/:userId/profile" },
  { method: "PUT", path: "/api/staff-directory/:userId/photo" },
] as const);
/** The people a site names in public (T-201, D-730), their module loaded on first use. */
export const PERSONNEL_ROUTES = Object.freeze([
  { method: "GET", path: "/api/sites/:id/personnel" },
  { method: "POST", path: "/api/sites/:id/personnel" },
  { method: "PUT", path: "/api/sites/:id/personnel/:profileId" },
  { method: "DELETE", path: "/api/sites/:id/personnel/:profileId" },
  { method: "PUT", path: "/api/sites/:id/personnel-types" },
  { method: "PUT", path: "/api/sites/:id/personnel-order" },
  { method: "GET", path: "/api/me/profiles" },
  { method: "PUT", path: "/api/me/profiles/:siteId" },
] as const);

/** The media browser (S-2810), its module loaded on first use. */
export const SITE_PICTURE_ROUTES = Object.freeze([
  { method: "GET", path: "/api/sites/:siteId/pictures" },
  { method: "POST", path: "/api/sites/:siteId/picture-folders" },
  { method: "PUT", path: "/api/sites/:siteId/picture-folders/:folderId" },
  { method: "DELETE", path: "/api/sites/:siteId/picture-folders/:folderId" },
  { method: "PUT", path: "/api/sites/:siteId/media/:mediaId/folder" },
  { method: "PUT", path: "/api/sites/:siteId/pictures/archive/:recordId" },
  { method: "DELETE", path: "/api/sites/:siteId/pictures/archive/:recordId" },
] as const);

/** Emergency planning's routes (S-627, D-672), their module loaded on first use. */
export const EMERGENCY_ROUTES = Object.freeze([
  { method: "GET", path: "/api/sites/:id/emergency-plan" },
  { method: "PUT", path: "/api/sites/:id/emergency-plan" },
  { method: "GET", path: "/api/sites/:id/emergency-plan.pdf" },
  { method: "GET", path: "/api/salvage-priority" },
  { method: "PUT", path: "/api/salvage-priority" },
] as const);

/** Recurring care's routes (S-555, D-670), their module loaded on first use. */
export const CARE_ROUTES = Object.freeze([
  { method: "GET", path: "/api/care-tasks" },
  { method: "POST", path: "/api/care-tasks" },
  { method: "GET", path: "/api/care-tasks/:id" },
  { method: "PUT", path: "/api/care-tasks/:id" },
  { method: "POST", path: "/api/care-tasks/:id/done" },
  { method: "GET", path: "/api/care-staff" },
  { method: "GET", path: "/api/planned-checks" },
  { method: "GET", path: "/api/records/:id/care-needs" },
  { method: "PUT", path: "/api/records/:id/care-needs" },
  { method: "POST", path: "/api/care-reminders" },
] as const);

/** Documentation plans, reviews and audits' routes (S-633, D-680), their module loaded on first use. */
export const DOCUMENTATION_ROUTES = Object.freeze([
  { method: "GET", path: "/api/documentation-plans" },
  { method: "POST", path: "/api/documentation-plans" },
  { method: "PUT", path: "/api/documentation-plans/:id" },
  { method: "POST", path: "/api/documentation-plans/:id/projects" },
  { method: "PUT", path: "/api/documentation-projects/:id" },
  { method: "GET", path: "/api/documentation-staff" },
  { method: "GET", path: "/api/collection-reviews" },
  { method: "POST", path: "/api/collection-reviews" },
  { method: "GET", path: "/api/collection-reviews/:id" },
  { method: "PUT", path: "/api/collection-reviews/:id" },
  { method: "POST", path: "/api/collection-reviews/:id/results" },
  { method: "GET", path: "/api/collection-audits" },
  { method: "POST", path: "/api/collection-audits" },
  { method: "GET", path: "/api/collection-audits/:id" },
  { method: "POST", path: "/api/collection-audits/:id/records/:recordId/check" },
  { method: "POST", path: "/api/collection-audits/:id/records/:recordId/fix" },
  { method: "POST", path: "/api/collection-audits/:id/finish" },
] as const);

/** Printing records' route (S-557), its module loaded on first use. */
export const RECORD_SHEET_ROUTES = Object.freeze([
  { method: "POST", path: "/api/record-sheets" },
] as const);

/** Reports shared outside Oculus (T-176b2, D-681): staff's routes and the links', their module loaded on first use. */
export const REPORT_SHARE_ROUTES = Object.freeze([
  { method: "GET", path: "/api/report-shares" },
  { method: "POST", path: "/api/report-shares" },
  { method: "POST", path: "/api/report-shares/:id/revoke" },
  { method: "GET", path: "/api/report-replies" },
  { method: "GET", path: "/api/report-replies/:id/photos/:n" },
  { method: "POST", path: "/api/report-replies/:id/accept" },
  { method: "POST", path: "/api/report-replies/:id/dismiss" },
  { method: "GET", path: "/shared-report/style.css" },
  { method: "GET", path: "/shared-report/:token" },
  { method: "GET", path: "/shared-report/:token/report.pdf" },
  { method: "GET", path: "/shared-report/:token/photos/:n" },
  { method: "GET", path: "/shared-report/:token/reply" },
] as const);

/** Partner collections (T-216), loaded on first use. */
export const PARTNER_ROUTES = Object.freeze([
  { method: "GET", path: "/api/sites/:siteId/partners" },
  { method: "POST", path: "/api/sites/:siteId/partners" },
  { method: "PUT", path: "/api/sites/:siteId/partners/:partnerId" },
  { method: "POST", path: "/api/sites/:siteId/partners/:partnerId/turn" },
  { method: "POST", path: "/api/sites/:siteId/partners/:partnerId/collect" },
  { method: "DELETE", path: "/api/sites/:siteId/partners/:partnerId" },
] as const);
/** Uses of the collection's routes (S-616, D-649), their module loaded on first use. */
export const COLLECTION_USE_ROUTES = Object.freeze([
  { method: "GET", path: "/api/collection-uses" },
  { method: "GET", path: "/api/collection-uses/counts" },
  { method: "POST", path: "/api/collection-uses/from-request" },
  { method: "GET", path: "/api/collection-uses/from-request/:submissionId" },
  { method: "GET", path: "/api/collection-uses/:id" },
  { method: "POST", path: "/api/collection-uses" },
  { method: "PUT", path: "/api/collection-uses/:id" },
] as const);

/** Visitor groups and cultural protocols' routes (T-172d, D-507), loaded on first use. */
export const PROTOCOL_ROUTES = Object.freeze([
  { method: "GET", path: "/api/sites/:id/visitor-groups" },
  { method: "POST", path: "/api/sites/:id/visitor-groups" },
  { method: "PUT", path: "/api/sites/:id/visitor-groups/:groupId" },
  { method: "DELETE", path: "/api/sites/:id/visitor-groups/:groupId" },
  { method: "GET", path: "/api/sites/:id/cultural-protocols" },
  { method: "POST", path: "/api/sites/:id/cultural-protocols" },
  { method: "PUT", path: "/api/sites/:id/cultural-protocols/:protocolId" },
  { method: "DELETE", path: "/api/sites/:id/cultural-protocols/:protocolId" },
  { method: "GET", path: "/api/records/:id/cultural-protocol" },
  { method: "PUT", path: "/api/records/:id/cultural-protocol" },
  // The public's sign-in and the groups' members (T-172c, D-658).
  { method: "GET", path: "/api/sites/:id/visitor-sign-in" },
  { method: "PUT", path: "/api/sites/:id/visitor-sign-in" },
  // With a Google or Microsoft account (S-655, D-801).
  { method: "GET", path: "/api/sites/:id/visitor-providers" },
  { method: "PUT", path: "/api/sites/:id/visitor-providers/:provider" },
  { method: "PUT", path: "/api/system/visitor-providers/:provider" },
  { method: "DELETE", path: "/api/system/visitor-providers/:provider" },
  { method: "GET", path: "/api/sites/:id/visitor-groups/:groupId/members" },
  { method: "POST", path: "/api/sites/:id/visitor-groups/:groupId/members" },
  { method: "PUT", path: "/api/sites/:id/visitor-groups/:groupId/members/:visitorId" },
  { method: "DELETE", path: "/api/sites/:id/visitor-groups/:groupId/members/:visitorId" },
] as const);

/** TK and BC Labels' routes (T-173d), their module loaded on first use. */
export const LABEL_ROUTES = Object.freeze([
  { method: "GET", path: "/api/records/:id/cultural-labels" },
  { method: "PUT", path: "/api/records/:id/cultural-labels" },
  { method: "GET", path: "/api/records/:id/cultural-labels/history" },
] as const);

/** Community records' routes (T-174, D-661), their module loaded on first use. */
export const COMMUNITY_RECORD_ROUTES = Object.freeze([
  { method: "GET", path: "/api/records/:id/community-records" },
  { method: "POST", path: "/api/records/:id/community-records" },
  { method: "PUT", path: "/api/records/:id/community-records/:communityId" },
  { method: "DELETE", path: "/api/records/:id/community-records/:communityId" },
  { method: "POST", path: "/api/records/:id/community-records/:communityId/move" },
  { method: "PUT", path: "/api/records/:id/community-records/:communityId/protocol" },
  { method: "GET", path: "/api/records/:id/community-records/history" },
  { method: "GET", path: "/api/sites/:siteId/community-records/waiting" },
  { method: "POST", path: "/api/records/:id/community-invitations" },
  { method: "DELETE", path: "/api/records/:id/community-invitations/:invitationId" },
] as const);

/** The NAGPRA switch and mark (T-171b1, D-602), their module loaded on first use. */
export const NAGPRA_ROUTES = Object.freeze([
  { method: "GET", path: "/api/nagpra/settings" },
  { method: "PUT", path: "/api/nagpra/settings" },
  { method: "GET", path: "/api/records/:id/nagpra" },
  { method: "PUT", path: "/api/records/:id/nagpra" },
  { method: "GET", path: "/api/records/:id/nagpra/history" },
  { method: "GET", path: "/api/records/:id/nagpra/handling" },
  { method: "GET", path: "/api/records/:id/nagpra/consents" },
  { method: "POST", path: "/api/records/:id/nagpra/consents" },
  { method: "POST", path: "/api/records/:id/nagpra/consents/:consentId/withdraw" },
  // Summaries and inventories (T-171c1, D-607).
  { method: "GET", path: "/api/nagpra/documents" },
  { method: "POST", path: "/api/nagpra/documents" },
  { method: "GET", path: "/api/nagpra/documents/:id" },
  { method: "PUT", path: "/api/nagpra/documents/:id" },
  { method: "GET", path: "/api/nagpra/documents/:id/history" },
  { method: "PUT", path: "/api/nagpra/documents/:id/items/:recordId" },
  { method: "DELETE", path: "/api/nagpra/documents/:id/items/:recordId" },
  { method: "POST", path: "/api/nagpra/documents/:id/extensions" },
  { method: "POST", path: "/api/nagpra/documents/:id/extensions/:extensionId/decide" },
  // Consulting parties and consultation (T-171d1, D-635).
  { method: "PUT", path: "/api/nagpra/documents/:id/parties/:recordId" },
  { method: "DELETE", path: "/api/nagpra/documents/:id/parties/:recordId" },
  { method: "POST", path: "/api/nagpra/documents/:id/consultations" },
  { method: "PUT", path: "/api/nagpra/documents/:id/consultations/:consultationId" },
  // Its notice's days and its repatriation requests (T-171e, D-655).
  { method: "PUT", path: "/api/nagpra/documents/:id/notice" },
  { method: "POST", path: "/api/nagpra/documents/:id/requests" },
  { method: "PUT", path: "/api/nagpra/documents/:id/requests/:requestId" },
  { method: "POST", path: "/api/nagpra/documents/:id/requests/:requestId/steps" },
  { method: "POST", path: "/api/nagpra/documents/:id/requests/:requestId/steps/:stepId/take-back" },
  { method: "POST", path: "/api/nagpra/documents/:id/requests/:requestId/transfer" },
] as const);

/** NAGPRA consultation files (T-171d2): listed with the server's upload limit (nagpra-api.ts `nagpraFileRoutes`). */
const NAGPRA_FILES = "/api/nagpra/documents/:id/consultations/:consultationId/files";

/** A Local Contexts Hub project's Labels (T-173c, D-601), their module loaded on first use. */
export const LOCAL_CONTEXTS_ROUTES = Object.freeze([
  { method: "GET", path: "/api/local-contexts/status" },
  { method: "GET", path: "/api/local-contexts/projects/:projectId" },
] as const);

/** Handwriting read on another computer (T-217), its module loaded on first use. */
export const HANDWRITING_ROUTES = Object.freeze([
  { method: "GET", path: "/api/sites/:siteId/handwriting" },
  { method: "POST", path: "/api/sites/:siteId/handwriting" },
  { method: "GET", path: "/api/sites/:siteId/handwriting/sets/:set" },
  { method: "GET", path: "/api/sites/:siteId/handwriting/:pageId" },
  { method: "DELETE", path: "/api/sites/:siteId/handwriting/:pageId" },
  { method: "GET", path: "/api/sites/:siteId/handwriting/:pageId/picture" },
  { method: "PUT", path: "/api/sites/:siteId/handwriting/:pageId/reading" },
  { method: "PUT", path: "/api/sites/:siteId/handwriting/:pageId/lines" },
  { method: "POST", path: "/api/sites/:siteId/handwriting/:pageId/approve" },
  { method: "POST", path: "/api/sites/:siteId/handwriting/:pageId/reject" },
] as const);

/** Volunteer transcription's staff routes (T-140d1), their module loaded on first use. */
export const TRANSCRIPTION_ROUTES = Object.freeze([
  { method: "GET", path: "/api/records/:id/transcription" },
  { method: "PUT", path: "/api/records/:id/transcription" },
  { method: "GET", path: "/api/sites/:id/transcriptions" },
  { method: "POST", path: "/api/transcriptions/:id/approve" },
  { method: "POST", path: "/api/transcriptions/:id/reject" },
  { method: "GET", path: "/api/sites/:id/transcription-credits" },
  { method: "GET", path: "/api/records/:id/transcription-tables" },
  { method: "POST", path: "/api/sites/:id/transcriptions/erase-email" },
] as const);

/** Conservation treatments' and valuations' routes (T-170a, T-170b), their module loaded on first use. */
export const TREATMENT_ROUTES = Object.freeze([
  { method: "GET", path: "/api/records/:id/treatments" },
  { method: "POST", path: "/api/records/:id/treatments" },
  { method: "GET", path: "/api/treatments/:id" },
  { method: "PUT", path: "/api/treatments/:id" },
  { method: "GET", path: "/api/treatments/:id/history" },
  { method: "GET", path: "/api/records/:id/valuations" },
  { method: "POST", path: "/api/records/:id/valuations" },
  { method: "GET", path: "/api/insurance-policies" },
  { method: "POST", path: "/api/insurance-policies" },
  { method: "PUT", path: "/api/insurance-policies/:id" },
  { method: "GET", path: "/api/insurance-policies/:id/history" },
  { method: "GET", path: "/api/value-at-risk" },
  { method: "GET", path: "/api/policy-reminders" },
  { method: "POST", path: "/api/policy-reminders" },
] as const);

/** Loan agreements, loans due back and their reminders (S-472), their module loaded on first use. */
export const LOAN_PAPER_ROUTES = Object.freeze([
  { method: "GET", path: "/api/loan-agreement-wordings" },
  { method: "PUT", path: "/api/loan-agreement-wordings/:direction" },
  { method: "GET", path: "/api/loans/:id/agreement" },
  { method: "GET", path: "/api/loans/due" },
  { method: "POST", path: "/api/loan-reminders" },
] as const);

/** What is due a second look, and what objects are booked for (S-634), loaded on first use. */
export const SPECTRUM_CHECK_ROUTES = Object.freeze([
  { method: "GET", path: "/api/care-due" },
  { method: "GET", path: "/api/bookings" },
] as const);

/** Staff notifications' routes (T-202a), their module loaded on first use. */
export const NOTIFICATION_ROUTES = Object.freeze([
  { method: "GET", path: "/api/notifications" },
  { method: "GET", path: "/api/notifications/count" },
  { method: "POST", path: "/api/notifications/changes" },
  { method: "PUT", path: "/api/notifications/choices" },
] as const);

/** Unfinished wizards' routes (T-179), their module loaded on first use. */
export const WIZARD_DRAFT_ROUTES = Object.freeze([
  { method: "GET", path: "/api/wizard-drafts" },
  { method: "GET", path: "/api/wizard-drafts/:id" },
  { method: "PUT", path: "/api/wizard-drafts/:id" },
  { method: "DELETE", path: "/api/wizard-drafts/:id" },
] as const);

/** The pictures on an authority's card (S-2880), their module loaded on first use. */
export const MAIN_PICTURE_ROUTES = Object.freeze([
  { method: "GET", path: "/api/authorities/:id/photos" },
  { method: "PUT", path: "/api/authorities/:id/main-picture" },
] as const);

/** Photo tags' staff routes (T-195), their module loaded on first use. */
export const PHOTO_TAG_ROUTES = Object.freeze([
  { method: "GET", path: "/api/records/:id/photo-tags" },
  { method: "PUT", path: "/api/photo-tags/:id" },
  { method: "DELETE", path: "/api/photo-tags/:id" },
  // The tagging work lists (T-195c2).
  { method: "GET", path: "/api/photo-tags/unidentified" },
  { method: "GET", path: "/api/photo-tags/people-without-photos" },
] as const);

/** Old maps laid over today's (T-215): staff routes, their module loaded on first use. */
export const OLD_MAP_ROUTES = Object.freeze([
  { method: "GET", path: "/api/records/:id/old-maps" },
  { method: "PUT", path: "/api/old-maps/:fileId" },
  { method: "DELETE", path: "/api/old-maps/:fileId" },
] as const);

/** The Sites screen's routes (S-3340, S-3350), their module loaded on first use. */
export const MANAGED_SITE_ROUTES = Object.freeze([
  { method: "GET", path: "/api/managed-sites" },
  { method: "POST", path: "/api/managed-sites/:id/deletion" },
  { method: "PUT", path: "/api/managed-sites/:id/deletion" },
  { method: "DELETE", path: "/api/managed-sites/:id/deletion" },
  { method: "POST", path: "/api/managed-sites/:id/restore" },
] as const);

/** Messages from the public about an item: staff routes (T-196a), their module loaded on first use. */
export const ITEM_MESSAGE_ROUTES = Object.freeze([
  { method: "GET", path: "/api/item-messages" },
  { method: "POST", path: "/api/sites/:siteId/item-messages/:id/replies" },
  { method: "GET", path: "/api/sites/:siteId/item-messages" },
  { method: "GET", path: "/api/sites/:siteId/item-messages/:id" },
  { method: "GET", path: "/api/sites/:siteId/item-messages/:id/file" },
  { method: "PUT", path: "/api/sites/:siteId/item-messages/:id" },
  { method: "DELETE", path: "/api/sites/:siteId/item-messages/:id" },
  { method: "GET", path: "/api/records/:id/item-messages/count" },
  { method: "GET", path: "/api/sites/:siteId/item-message-access" },
  { method: "GET", path: "/api/sites/:siteId/item-message-readers" },
  { method: "PUT", path: "/api/sites/:siteId/item-message-readers/:userId" },
  { method: "DELETE", path: "/api/sites/:siteId/item-message-readers/:userId" },
  { method: "GET", path: "/api/sites/:siteId/item-message-alerts" },
  { method: "PUT", path: "/api/sites/:siteId/item-message-alerts" },
] as const);

/** Custom working stages' routes (T-193), their module loaded on first use. */
export const WORK_STAGE_ROUTES = Object.freeze([
  { method: "GET", path: "/api/stage-sets" },
  { method: "PUT", path: "/api/stage-sets/:id" },
  { method: "DELETE", path: "/api/stage-sets/:id" },
  { method: "GET", path: "/api/stage-sets/:id/queue" },
  { method: "GET", path: "/api/records/:id/stage" },
  { method: "POST", path: "/api/records/:id/stage" },
  { method: "POST", path: "/api/sets/:id/batch-stage" },
] as const);

/** Inventory checks' routes (T-148a), their module loaded on first use. */
export const INVENTORY_ROUTES = Object.freeze([
  { method: "GET", path: "/api/inventories" },
  { method: "POST", path: "/api/inventories" },
  { method: "GET", path: "/api/inventories/:id" },
  { method: "POST", path: "/api/inventories/:id/marks" },
  { method: "POST", path: "/api/inventories/:id/finish" },
  { method: "GET", path: "/api/missing-records" },
  { method: "POST", path: "/api/missing-records" },
] as const);

/** Saved sets' routes (T-147a), their module loaded on first use. */
export const RECORD_SET_ROUTES = Object.freeze([
  { method: "GET", path: "/api/sets" },
  { method: "GET", path: "/api/sets/:id" },
  { method: "PUT", path: "/api/sets/:id" },
  { method: "DELETE", path: "/api/sets/:id" },
  { method: "POST", path: "/api/sets/:id/batch-edit/preview" },
  { method: "POST", path: "/api/sets/:id/batch-edit/apply" },
  { method: "POST", path: "/api/sets/:id/batch-edit/undo" },
  { method: "POST", path: "/api/sets/:id/batch-state/preview" },
  { method: "POST", path: "/api/sets/:id/batch-state/apply" },
  { method: "POST", path: "/api/sets/:id/batch-file/preview" },
  { method: "POST", path: "/api/sets/:id/batch-file/apply" },
  { method: "POST", path: "/api/sets/:id/batch-box/preview" },
  { method: "POST", path: "/api/sets/:id/batch-box/apply" },
  { method: "POST", path: "/api/sets/:id/batch-exhibition/preview" },
  { method: "POST", path: "/api/sets/:id/batch-exhibition/apply" },
  // Records ticked in the Items list (S-3510).
  { method: "POST", path: "/api/picked-records" },
  { method: "POST", path: "/api/picked-records/undo" },
] as const);

/** Authority merges' routes (T-138d1), their module loaded on first use. */
export const AUTHORITY_MERGE_ROUTES = Object.freeze([
  { method: "POST", path: "/api/authorities/:id/merge" },
  { method: "POST", path: "/api/authority-merges/:id/undo" },
] as const);

/** The intake routes (T-168a, D-351), loaded on first use. */
export const INTAKE_ROUTES = Object.freeze([
  { method: "GET", path: "/api/intakes" },
  { method: "POST", path: "/api/intakes" },
  { method: "GET", path: "/api/intakes/:id" },
  { method: "PUT", path: "/api/intakes/:id" },
  { method: "GET", path: "/api/intakes/:id/history" },
  { method: "POST", path: "/api/intakes/:id/accession" },
  { method: "GET", path: "/api/records/:id/intakes" },
] as const);

/** The object exit routes (T-168b1, D-354), loaded on first use. */
export const EXIT_ROUTES = Object.freeze([
  { method: "GET", path: "/api/exits" },
  { method: "POST", path: "/api/exits" },
  { method: "GET", path: "/api/exits/:id" },
  { method: "PUT", path: "/api/exits/:id" },
  { method: "GET", path: "/api/exits/:id/history" },
  { method: "POST", path: "/api/exits/:id/moves" },
  { method: "GET", path: "/api/records/:id/exits" },
] as const);

/** The sync routes (T-162c2b1, D-361), loaded on first use: a sync key, never a session. */
export const SYNC_ROUTES = Object.freeze([
  { method: "GET", path: "/api/sync/records" },
  { method: "GET", path: "/api/sync/records/:id" },
  { method: "GET", path: "/api/sync/contents" },
  { method: "PUT", path: "/api/sync/records/:id", machine: true },
  // A digital asset's files, by content hash (T-162c4a, D-490).
  { method: "GET", path: "/api/sync/records/:id/files/:sha256" },
  {
    method: "PUT",
    path: "/api/sync/records/:id/files/:sha256",
    machine: true,
    upload: { maxBytes: MAX_UPLOAD_BYTES },
  },
] as const);

/** Sync keys and links to other installs (T-162c3, D-488), loaded on first use. */
export const SYNC_LINK_ROUTES = Object.freeze([
  { method: "GET", path: "/api/system/sync-keys" },
  { method: "POST", path: "/api/system/sync-keys" },
  { method: "POST", path: "/api/system/sync-keys/:id/revoke" },
  { method: "GET", path: "/api/system/sync-links" },
  { method: "POST", path: "/api/system/sync-links" },
  { method: "POST", path: "/api/system/sync-links/:id" },
  { method: "POST", path: "/api/system/sync-links/:id/remove" },
  // Conflicts shown to a person and settled by one (T-162d, D-492).
  { method: "GET", path: "/api/system/sync-links/:id/conflicts" },
  { method: "GET", path: "/api/system/sync-links/:id/conflicts/:recordId" },
  { method: "POST", path: "/api/system/sync-links/:id/conflicts/:recordId" },
  { method: "POST", path: "/api/system/sync-links/:id/failures/:recordId/retry" },
] as const);

/** Which of an organization's sites are in the install's portal (T-161, D-489), loaded on first use. */
export const PORTAL_ROUTES = Object.freeze([
  { method: "GET", path: "/api/system/portal" },
  { method: "POST", path: "/api/system/portal/sites/:id" },
] as const);

/** The most of a shared report's reply (T-176c): its photographs together, and its words. */
export const REPORT_REPLY_POST_BYTES = 20 * 1024 * 1024 + 64 * 1024;

/** Fonts for printed forms (S-127d, D-840): system managers only, loaded on first use. */
export const PRINTED_FONTS_ROUTES = Object.freeze([
  { method: "GET", path: "/api/system/printed-fonts" },
  { method: "POST", path: "/api/system/printed-fonts/:id/download" },
] as const);

/** The API key routes (T-162b1, D-350), loaded on first use. */
export const API_KEY_ROUTES = Object.freeze([
  { method: "GET", path: "/api/system/api-keys" },
  { method: "POST", path: "/api/system/api-keys" },
  { method: "POST", path: "/api/system/api-keys/:id/revoke" },
] as const);

/**
 * Routes whose module loads on their first request (one-request mode's
 * start-up budget): each listed method and path answers with the loaded
 * module's route of the same method and path. The listed routes must match
 * the module's (a test checks), with the same upload limit: the body's
 * handling is decided before the handler runs. Never a form or credentials
 * route.
 */
export function lazyRoutes(
  listed: readonly {
    readonly method: OculusRoute["method"];
    readonly path: string;
    readonly upload?: { readonly maxBytes: number };
    /** A route for programs (T-162c2b2's sync PUT): as `OculusRoute.machine`. */
    readonly machine?: boolean;
  }[],
  load: () => Promise<readonly OculusRoute[]>,
): OculusRoute[] {
  let loaded: Promise<readonly OculusRoute[]> | undefined;
  return listed.map((r) => ({
    method: r.method,
    path: r.path,
    ...(r.upload === undefined ? {} : { upload: { maxBytes: r.upload.maxBytes } }),
    ...(r.machine === true ? { machine: true } : {}),
    handler: async (request: OculusRequest, reply: OculusReply) => {
      const routes = await (loaded ??= load().catch((error: unknown) => {
        // Not kept (S-1682): one failed load (no file handle free) would refuse these until a restart.
        loaded = undefined;
        throw error;
      }));
      const route = routes.find((x) => x.method === r.method && x.path === r.path);
      if (route === undefined) throw new Error(`no route ${r.method} ${r.path} in its module`);
      return route.handler(request, reply);
    },
  }));
}

/** A fixed-shape log record: never an error object, a token, a body or a query. */
export interface ApiLogRecord {
  readonly event:
    | "service_error"
    | "session_error"
    | "refused_5xx"
    // The sign-in routes (sign-in-api.ts, D-081) and the admin's startup (admin-server.ts).
    | "sign_in_error"
    | "client_address_warning"
    | "reset_settled"
    | "startup_warning"
    // A host check result that changed (T-111d): `code` feature:from>to.
    | "host_check_changed"
    | "connector_client_registered"
    | "connector_connected"
    // The mail outbox and senders (mail-outbox.ts, mail.ts, D-085): the
    // message kind as `operation`, an error class or reason as `code`.
    | "mail_sent"
    | "mail_retry"
    | "mail_failed"
    | "mail_refused"
    | "mail_dropped"
    | "mail_dev"
    // The two-step alert notices (alert-notices.ts): people notified, as `code`.
    | "alert_notices"
    // The email to sites' managers about messages from the public (item-message-alerts.ts, T-196c3): emails handed over, as `code`.
    | "fixity_alerts"
    | "item_message_alerts"
    // The hourly cleanup (cleanup-runner.ts, S-063): rows deleted or alerts written, as `code`.
    | "cleanup"
    // A cleanup table stopped at its batch cap with rows left (S-220): `code` is the batch count.
    | "cleanup_backlog"
    // An exhibit the job couldn't close or erase (S-2940): why, as `code`.
    | "exhibit_kept"
    // Software updates (T-060): the step in `operation`, a version in `code`.
    | "update_event"
    // OAI-PMH left a record out of a list as too slow to read (S-043b): its ID as `code`.
    | "oai_record_skipped"
    // A look-up in an outside authority file failed (T-138f1): the source as
    // `operation`, the reason as `code`; never the words looked up.
    | "authority_lookup_failed"
    // A Local Contexts Hub fetch that failed (T-173c): why only, as `code`.
    | "local_contexts_fetch_failed"
    // S-290: the notice to every system manager couldn't be queued (`operation` what).
    | "system_manager_notice_failed"
    // A sign-in with a provider failed (T-156a, D-417): a fixed reason as `code`,
    // never a value from the provider.
    | "provider_sign_in_failed";
  readonly operation?: string;
  readonly code?: string;
  readonly name?: string;
}

export interface StaffApiOptions {
  /** The database sessions are resolved in (the service's writer pool). */
  readonly db: Queryable;
  /** The service, made with `onError: serviceErrorLogger(log)` so its errors are logged redacted. */
  readonly service: RecordService;
  /** Where fixed-shape log records go; default: one JSON line on standard error. */
  readonly log?: (record: ApiLogRecord) => void;
  /** Requests per minute per session, per kind (rate-limit.ts). */
  readonly rateLimits?: Partial<Record<RateBucket, number>>;
  /** The limiter's clock (tests). */
  readonly clock?: () => number;
  /**
   * The file store (M-002, D-086), the same one the service was made with
   * (`createService(db, { files })`). Without one, uploads answer `503
   * files_unavailable`.
   */
  readonly files?: FileStore;
  /**
   * The largest body one request can carry here (S-3110): PHP's limit in
   * one-request mode; left out, no less than the store's cap. A record's
   * larger files arrive in pieces; every other screen takes no more than this.
   */
  readonly requestMaxBytes?: number | undefined;
  /** For tests: the GET a picture's web address is fetched with (S-2770). */
  readonly pictureGet?: RawGet;
  /**
   * The Omeka S import (T-099b, D-528): its folder (`OCULUS_OMEKA_DIR`;
   * left out, the screen says how to set it up) and, for tests, the reader.
   */
  readonly omekaImport?: {
    readonly dir?: string | undefined;
    /** Why the folder named can't be used (S-602). */
    readonly problem?: "in_files" | undefined;
    readonly read?: (options: OmekaReadOptions) => Promise<OmekaReadResult>;
    /** For tests: the GET the files-only copy uses (T-121a), and its pause. */
    readonly get?: RawGet;
    readonly sleep?: (ms: number) => Promise<void>;
  };
  /**
   * One background import of a kind at a time across the install's servers
   * (S-602, import-lock.ts); left out, only in this process.
   */
  readonly holdImport?: HoldImport;
  /** What an Omeka S key is sealed with while it waits for the background job (S-1468). */
  readonly importKeys?: SecretKeyring | undefined;
  /** The newspaper batch import (T-118b2, D-614): its folder (`OCULUS_NEWSPAPER_DIR`). */
  readonly newspaperImport?: {
    readonly dir?: string | undefined;
    readonly problem?: "in_files" | undefined;
  };
  /**
   * Limits on streamed files (defaults: 4 a session, 8 a person, 64 KiB every
   * 10 s; played recordings' ranges counted apart, 6 a session, 12 a
   * person); tests change them.
   */
  readonly downloads?: {
    readonly perSession?: number;
    readonly perUser?: number;
    readonly playsPerSession?: number;
    readonly playsPerUser?: number;
    readonly minBytes?: number;
    readonly windowMs?: number;
    /** How often a running stream checks its session is still live (S-060b). */
    readonly sessionCheckMs?: number;
  };
  /** People, roles and the audit trail (T-048, people-api.ts); left out, those routes aren't served. */
  readonly people?: PeopleApiOptions;
  /**
   * The add-on directory of themes and packs (T-123c, D-283); left out, its
   * routes answer `503 directory_unavailable`.
   */
  readonly directory?: DirectoryReader;
  /** Software updates (T-060, update-api.ts); left out, those routes aren't served. */
  readonly updates?: UpdateApiOptions;
  /** Scheduled backups (T-130, backups-api.ts): where they go and the connection. */
  readonly backups?: BackupsApiOptions;
  /**
   * BagIt export (T-144b5, D-547): the folder bags are written to (undefined
   * when it can't be used: no bag is asked for), each public site's origin,
   * and the size of a download's parts (default the backups').
   */
  readonly bags?: {
    readonly dir: () => string | undefined;
    readonly siteOrigin: (organizationId: OrganizationId, siteId: string) => string | undefined;
    readonly partBytes?: number;
  };
  /**
   * Two-way Archivematica (T-144b6, D-548): the keyring its keys are
   * sealed with, and the environment naming the hosts and transfer folder
   * the operator allows. Without a keyring nothing can be saved.
   */
  readonly archivematica?: {
    readonly keyring?: SecretKeyring;
    readonly env?: Readonly<Record<string, string | undefined>>;
  };
  /** The cron lines this server needs, and when each last ran (S-597, D-784). */
  readonly preservationJobs?: () => Promise<PreservationJobs>;
  /**
   * Off-site copies (S-594, D-781): the keyring their secret is sealed
   * with, and the environment saying whether private addresses are allowed.
   */
  readonly offsite?: {
    readonly keyring?: SecretKeyring;
    readonly env?: Readonly<Record<string, string | undefined>>;
  };
  /**
   * The server's environment, for the second storage location's state on
   * the Fixity report (T-144b7, D-549): set, not set, or why it can't be
   * used (never its path).
   */
  readonly secondLocationEnv?: Readonly<Record<string, string | undefined>>;
  /** The cached public Subjects counts (S-038, public-subjects.ts), for their staff view. */
  readonly publicSubjects?: Pick<PublicSubjects, "statusNow">;
  /** Look-ups in outside authority files (T-138f1, D-299); off unless `enabled`. */
  readonly authorityLookups?: AuthorityLookupOptions;
  /**
   * Fetching a Local Contexts Hub project's Labels (T-173c, D-601): the
   * environment holding `OCULUS_LOCAL_CONTEXTS_API_KEY` (off without it),
   * read when the routes' module first loads; tests give a transport.
   */
  readonly localContexts?: {
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly get?: HttpGet;
  };
  /**
   * For donors' deed form links (T-067d2): each public site's origin, and
   * the mailer's sender for emailing a link.
   */
  /** Renewal reminders (T-142g2): the mailer's delivery, when mail is set up. */
  readonly memberships?: {
    readonly remind?: (message: MembershipReminderMailInput) => Promise<void>;
  };
  /** Loans due back, to staff (S-472): the mailer's delivery, when mail is set up. */
  readonly loans?: {
    readonly remind?: (message: LoanReminderMailInput) => Promise<void>;
  };
  /** Policy renewal reminders to staff (T-170c2b): the mailer's delivery, when mail is set up. */
  readonly insurance?: {
    readonly remind?: (message: PolicyReminderMailInput) => Promise<void>;
  };
  /** Reminders of recurring care due, to staff (S-555): the mailer's delivery, when mail is set up. */
  readonly care?: {
    readonly remind?: (message: CareReminderMailInput) => Promise<void>;
  };
  /** The admin's origin, where a shared report's link opens and nowhere else (T-176b2). */
  readonly sharedReportOrigin?: string;
  /** Reminders of other dates coming up, to staff (S-629): the mailer's delivery, when mail is set up. */
  readonly dates?: {
    readonly remind?: (message: DateReminderMailInput) => Promise<void>;
  };
  /** Emails a visitor staff's reply to their message (S-3360): the mailer's, when mail is set up. */
  readonly itemMessages?: {
    readonly reply?: (message: VisitorReplyMailInput) => Promise<void>;
  };
  readonly deedFormLinks?: {
    readonly siteOrigin?: (siteId: string) => string | undefined;
    readonly deliver?: (message: DeedFormLinkMailInput) => Promise<void>;
  };
  /** Emailed invitations to describe an item (T-174): the mailer's delivery, when mail is set up. */
  readonly communityInvitations?: {
    readonly deliver?: (message: CommunityInvitationMailInput) => Promise<void>;
  };
  /**
   * The edit bar (T-087a, D-166): the passes `POST /api/sites/:id/editor-pass`
   * makes, and the public hosts they open. Without it the route answers
   * `409 no_public_host`.
   */
  readonly editor?: EditorPassOptions;
  /** The Claude connection (T-107a, D-210): the keyring that seals its key. */
  readonly assistant?: AssistantApiOptions;
  /**
   * Syncs with other installs (T-162c3, D-488): the keyring that seals the
   * other install's key, and the settings naming the hosts a run may reach.
   */
  readonly syncLinks?: {
    readonly keyring?: SecretKeyring;
    readonly env?: Readonly<Record<string, string | undefined>>;
    /** How the other install is reached (tests hand requests to a second server). */
    readonly transport?: SyncTransport;
  };
  /** Problems Oculus finds in itself (T-107d, D-212). */
  readonly problems?: ProblemsApiOptions;
  /** The Claude connector (T-128, D-240): the admin's origin and Oculus's version. */
  readonly connector?: ConnectorOptions;
  /**
   * Public sites at a path on the admin's host (D-230, S-197): where the
   * names go and the settings file's own names. Only behind the PHP front.
   */
  readonly pathSites?: PathSiteSettings;
  /** A site's own address as visitors reach it, when this server has one for it (S-655). */
  readonly visitorAddress?: (organizationId: string, siteId: string) => string | undefined;
  /** What Claude's connector tools may need to know about the install (S-198). */
  readonly toolSetting?: ToolSetting;
  /** The process ends once it has answered (one-request mode): imports that go on after are kept for the background job (S-1468). */
  readonly endsWithAnswer?: boolean;
  /**
   * Whether email really goes out (`Mailer.realSender`, D-280). The two-step rule "emailed
   * code only" is refused without it (T-104b, D-215: the rule never leaves
   * nobody a way to set up).
   */
  readonly mailAvailable?: boolean;
  /** What "Check my setup" may say about the server's settings (T-189, D-407). */
  readonly setup?: SetupApiOptions;
}

/** Files streamed at once per session (M-003). */
export const MAX_DOWNLOADS_PER_SESSION = 4;
/** Files streamed at once per person, across all their sessions (M-003). */
export const MAX_DOWNLOADS_PER_USER = 8;
/**
 * Played recordings' ranges streamed at once per session (S-351): counted
 * apart from downloads, so the players on one page don't use up the
 * session's downloads. Each is at most 4 MiB (D-356) and a paused one is
 * cut at the minimum rate.
 */
export const MAX_PLAYS_PER_SESSION = 6;
/** Played recordings' ranges streamed at once per person (S-351). */
export const MAX_PLAYS_PER_USER = 12;
/**
 * A site's own pictures streamed at once per session (S-1681): the picture
 * screens show dozens together, each at most 5 MiB, and a browser asks for
 * a screenful at once.
 */
export const MAX_PICTURES_PER_SESSION = 100;
/** A site's own pictures streamed at once per person (S-1681). */
export const MAX_PICTURES_PER_USER = 200;
// Moved to download-limits.ts (S-081); still exported from here for callers.
export { MIN_DOWNLOAD_BYTES, MIN_DOWNLOAD_WINDOW_MS };
/**
 * A streamed file checks its session this often, and stops once the session
 * has ended (S-060b): signed out, ended by a manager, the account disabled,
 * the membership removed, timed out, from this process or another.
 */
export const DOWNLOAD_SESSION_CHECK_MS = 5_000;

/** The headers carrying an upload's original name (percent-encoded UTF-8) and claimed type. */
export const FILE_NAME_HEADER = "x-oculus-file-name";

export const FILE_TYPE_HEADER = "x-oculus-file-type";

/** An upload's name when the client gives none. */
const UNNAMED_FILE = "untitled";

/** The header carrying the CSRF token on every change. */
export const CSRF_HEADER = "x-oculus-csrf";
/** The header naming the working site. */
export const SITE_HEADER = "x-oculus-site";
/** `1` marks a request as Claude's for the signed-in person (T-107b, D-211): their access is capped. */
export const ASSISTANT_HEADER = "x-oculus-assistant";
/**
 * The header that marks a read as background (T-062, D-098): `1` on a GET
 * the admin sends without the person doing anything (polling, a check of
 * whether the session is still alive). Such a read is served as usual but
 * isn't a use of the session, so it never holds off the idle limit. Only
 * `1` is accepted; on a change it is refused, because a change is always a
 * use. Sending it can only make a session end sooner, so it needs no proof.
 */
export const BACKGROUND_HEADER = "x-oculus-background";

/**
 * Whether the request counts as a use of the session (T-062, D-098):
 * `false` for a GET marked with `X-Oculus-Background: 1`, and `false` for
 * one the browser says came from another site (`Sec-Fetch-Site` other than
 * `same-origin` or `none`), so a cross-site top-level navigation that
 * carries the `SameSite=Lax` cookie can't keep a session going. Without
 * `Sec-Fetch-Site` (older browsers, other clients) a request counts. The
 * header with any value but `1`, or on a change, is `400 bad_request`.
 */

/** Staff EAD exports one process runs at once (T-059b's review). */
export const MAX_STAFF_EAD_EXPORTS = 2;

export function isActivity(request: OculusRequest): boolean {
  const value = request.headers[BACKGROUND_HEADER];
  const read = request.method === "GET" || request.method === "HEAD";
  if (value !== undefined && (value !== "1" || !read)) {
    throw new Refusal(400, "bad_request");
  }
  if (value !== undefined) return false;
  const site = request.headers["sec-fetch-site"];
  return site === undefined || site === "same-origin" || site === "none";
}

/**
 * A short, non-secret name for a session that the admin's tabs put on their
 * messages to each other (T-062, D-098), so a tab ignores another session's
 * news: the first 16 base64url characters of a SHA-256 of the session's ID
 * with a fixed label. The ID is random (UUIDv4) and is not the token, so
 * this gives nothing that signs in; it changes with every new session
 * (sign-in, switching organization).
 */
export function sessionMarker(sessionId: string): string {
  return createHash("sha256")
    .update(`oculus-idle-marker:${sessionId}`)
    .digest("base64url")
    .slice(0, 16);
}

const SYSTEM_CODE = /^E[A-Z0-9_]{1,40}$/;
const SQLSTATE = /^[0-9A-Z]{5}$/;
const CLASS_NAME = /^[A-Za-z][A-Za-z0-9_]{0,60}$/;

/**
 * What the log may hold of a thrown error: its class name and its SQLSTATE
 * or Node system code, read from own data properties only. Never its
 * message (a driver's message can quote a value), `detail` (a unique
 * violation's key), `where` (bound parameters, D-068) or stack.
 */
export function redactedError(error: unknown): { readonly name?: string; readonly code?: string } {
  const out: { name?: string; code?: string } = {};
  if (typeof error !== "object" || error === null) return out;
  try {
    const code = Object.getOwnPropertyDescriptor(error, "code");
    const value: unknown = code !== undefined && "value" in code ? code.value : undefined;
    if (typeof value === "string" && (SQLSTATE.test(value) || SYSTEM_CODE.test(value))) {
      out.code = value;
    }
    let proto: unknown = Object.getPrototypeOf(error);
    while (typeof proto === "object" && proto !== null) {
      const ctor = Object.getOwnPropertyDescriptor(proto, "constructor");
      const fn: unknown = ctor !== undefined && "value" in ctor ? ctor.value : undefined;
      const name =
        typeof fn === "function" ? Object.getOwnPropertyDescriptor(fn, "name") : undefined;
      const text: unknown = name !== undefined && "value" in name ? name.value : undefined;
      if (typeof text === "string" && CLASS_NAME.test(text)) {
        out.name = text;
        break;
      }
      proto = Object.getPrototypeOf(proto);
    }
  } catch {
    // A Proxy's trap threw: log nothing more.
  }
  return out;
}

function defaultLog(record: ApiLogRecord): void {
  try {
    process.stderr.write(`${JSON.stringify({ oculus: record })}\n`);
  } catch {
    // Logging can't fail a request.
  }
}

/** The service's `onError`, logging the redacted error with the operation. */
export function serviceErrorLogger(
  log: (record: ApiLogRecord) => void = defaultLog,
): (error: unknown, operation: string) => void {
  return (error, operation) => {
    log({
      event: "service_error",
      operation: CLASS_NAME.test(operation) ? operation : "unknown",
      ...redactedError(error),
    });
  };
}

// ---------------------------------------------------------------------------
// Reading the request

/** A JSON object body, or `400 bad_body`. */
export function objectBody(request: OculusRequest): Readonly<Record<string, unknown>> {
  const body = request.body;
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new Refusal(400, "bad_body");
  }
  return body as Readonly<Record<string, unknown>>;
}

/** The body's keys must be among `allowed`; else `422 invalid` naming the first other. */
export function onlyKeys(
  body: Readonly<Record<string, unknown>>,
  allowed: readonly string[],
  reply: OculusReply,
): { readonly error: string; readonly issues: readonly Issue[] } | undefined {
  const extra = Object.keys(body).find((k) => !allowed.includes(k));
  if (extra === undefined) return undefined;
  reply.status(422);
  return {
    error: "invalid",
    issues: [
      issue([extra], "unknown_property", `The request body has only ${allowed.join(", ")}.`),
    ],
  };
}

export const VERSION_TAG = /^"v([1-9][0-9]{0,9})"$/;
const TYPE_TAG = /^"t-([A-Za-z0-9_-]{32})"$/;

/** The service takes versions below 2^31 - 1; a bigger tag is malformed here, not refused there (S-032). */
const inVersionRange = (text: string): boolean => {
  const n = Number(text);
  return Number.isSafeInteger(n) && n < 2 ** 31 - 1;
};

/** `If-Match: "v<N>"`: the version an edit started from (428 without, 400 malformed). */
export function ifMatchVersion(request: OculusRequest): number {
  const value = request.headers["if-match"];
  if (value === undefined) throw new Refusal(428, "precondition_required");
  const match = VERSION_TAG.exec(value);
  if (match?.[1] === undefined || !inVersionRange(match[1])) {
    throw new Refusal(400, "bad_if_match");
  }
  return Number(match[1]);
}

/**
 * For a definition saved by PUT: `If-None-Match: *` for a new one, or
 * `If-Match` with its tag; exactly one of them (428 without, 400 both or
 * malformed).
 */
export function newOrMatch(
  request: OculusRequest,
  pattern: RegExp,
): { readonly tag: string } | "new" {
  const match = request.headers["if-match"];
  const none = request.headers["if-none-match"];
  if (match === undefined && none === undefined) throw new Refusal(428, "precondition_required");
  if (match !== undefined && none !== undefined) throw new Refusal(400, "bad_if_match");
  if (none !== undefined) {
    if (none !== "*") throw new Refusal(400, "bad_if_match");
    return "new";
  }
  const found = pattern.exec(match ?? "");
  if (found?.[1] === undefined) throw new Refusal(400, "bad_if_match");
  if (pattern === VERSION_TAG && !inVersionRange(found[1])) {
    throw new Refusal(400, "bad_if_match");
  }
  return { tag: found[1] };
}

/** One text query parameter (400 when sent twice). */
export function queryText(request: OculusRequest, name: string): string | undefined {
  const value = request.query[name];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Refusal(400, "bad_query");
  return value;
}

/**
 * A share list's page (S-036a): `?before=<share ID>` and, for a site's
 * list, `?state=offered|accepted`. Left for the service to check; only a
 * repeated parameter is refused here (400).
 */
export function sharePage(
  request: OculusRequest,
  withState = false,
): { before?: string; state?: string } {
  const before = queryText(request, "before");
  const state = withState ? queryText(request, "state") : undefined;
  return {
    ...(before === undefined ? {} : { before }),
    ...(state === undefined ? {} : { state }),
  };
}

/** A whole number query parameter (400 otherwise). */
export function queryNumber(request: OculusRequest, name: string, max: number): number | undefined {
  const text = queryText(request, name);
  if (text === undefined) return undefined;
  if (!/^[1-9][0-9]{0,9}$/.test(text)) throw new Refusal(400, "bad_query");
  const n = Number(text);
  if (n > max) throw new Refusal(400, "bad_query");
  return n;
}

/**
 * A version number from the path or the query: a whole number from 1, or
 * 0 for anything else, which the service answers as a version the record
 * doesn't have (only once the person may read its history, so a malformed
 * number says nothing about a record they can't see).
 */
function versionNumber(text: string | undefined): number {
  if (text === undefined || !/^[1-9][0-9]{0,9}$/.test(text)) return 0;
  const n = Number(text);
  return n < 2 ** 31 - 1 ? n : 0;
}

/** An optional body of a workflow move or a restore: only `allowed` keys. */
function optionalBody(
  request: OculusRequest,
  allowed: readonly string[],
  reply: OculusReply,
):
  | { readonly body: Readonly<Record<string, unknown>> }
  | { readonly error: string; readonly issues: readonly Issue[] } {
  if (request.body === undefined) return { body: {} };
  const body = objectBody(request);
  const extra = onlyKeys(body, allowed, reply);
  return extra ?? { body };
}

/**
 * An upload's original name from `X-Oculus-File-Name` (percent-encoded
 * UTF-8, as `encodeURIComponent` writes it), cleaned by core's
 * `cleanFileName`: metadata only, never part of a path. `400 bad_file_name`
 * when it can't be decoded or kept.
 */
export function uploadName(request: OculusRequest): string {
  const raw = request.headers[FILE_NAME_HEADER];
  if (raw === undefined) return UNNAMED_FILE;
  let decoded: string;
  try {
    if (raw.length > 2048) throw new Error("too long");
    decoded = decodeURIComponent(raw);
  } catch {
    throw new Refusal(400, "bad_file_name");
  }
  const name = cleanFileName(decoded);
  if (name === undefined) throw new Refusal(400, "bad_file_name");
  return name;
}

/**
 * The type the client claims for an upload: `X-Oculus-File-Type`, else the
 * request's own type unless it is `application/octet-stream`. A hint, kept
 * beside the type sniffed from the bytes; `400 bad_file_type` when malformed.
 */
export function claimedType(request: OculusRequest, contentType: string): string | undefined {
  const raw = request.headers[FILE_TYPE_HEADER];
  if (raw === undefined) {
    return contentType === "application/octet-stream" ? undefined : contentType;
  }
  const type = raw.trim().toLowerCase();
  if (type === "") return undefined;
  if (!isClaimedMediaType(type)) throw new Refusal(400, "bad_file_type");
  return type;
}

/** The file codes of the service, as HTTP refusals; `undefined` for anything else. */
export function fileRefusal(result: ServiceRefusal): Refusal | undefined {
  const codes = new Set(result.issues.map((i) => i.code));
  // A file the asset doesn't have: the same reply as a missing record.
  if (codes.has("unknown_file")) return new Refusal(404, "not_found");
  // A file with no preservation copy (T-144b4).
  if (codes.has("no_preservation_copy")) return new Refusal(404, "no_preservation_copy");
  // A marked record's files, kept from someone without `nagpra.view` (T-171b3b, D-605).
  if (codes.has("nagpra_restricted")) return new Refusal(403, "nagpra_restricted");
  if (codes.has("not_viewable")) return new Refusal(422, "not_viewable");
  // Not a recording a browser plays (T-141a): downloaded instead.
  if (codes.has("not_playable")) return new Refusal(422, "not_playable");
  // Virus scanning (S-040, D-113): only clean files are read while a
  // scanner is set up; an infected one is never read.
  if (codes.has("quarantined")) return new Refusal(423, "quarantined");
  if (codes.has("scan_pending")) return new Refusal(409, "scan_pending");
  if (codes.has("scan_failed")) return new Refusal(409, "scan_failed");
  if (codes.has("scanning_off")) return new Refusal(409, "scanning_off");
  // Releasing a false positive (S-040a): no longer quarantined, or found
  // infected with something else since the page was loaded.
  if (codes.has("not_quarantined")) return new Refusal(409, "not_quarantined");
  if (codes.has("scan_changed")) return new Refusal(409, "scan_changed");
  // Larger than the scanner takes: it could never be scanned, so never kept.
  if (codes.has("too_large_to_scan")) return new Refusal(413, "too_large_to_scan");
  if (codes.has("no_thumbnail")) return new Refusal(422, "no_thumbnail");
  // Too large to make in process on this host (T-111f): the admin says so.
  if (codes.has("thumbnail_not_here")) return new Refusal(422, "thumbnail_not_here");
  if (codes.has("busy")) return new Refusal(503, "busy");
  if (codes.has("not_cached")) return new Refusal(405, "method_not_allowed");
  if (codes.has("files_unavailable")) return new Refusal(503, "files_unavailable");
  if (codes.has("file_too_large")) return new Refusal(413, "payload_too_large");
  if (codes.has("quota_exceeded")) return new Refusal(413, "quota_exceeded");
  // A digital item, an accession or a consultation with all the files it can keep.
  if (codes.has("too_many_files")) return new Refusal(409, "too_many_files");
  if (codes.has("disk_full")) return new Refusal(507, "disk_full");
  // The session ended while an upload ran (S-060b).
  if (codes.has("no_session")) return new Refusal(401, "unauthenticated");
  return undefined;
}

// ---------------------------------------------------------------------------
// Service answers as HTTP replies

const MISSING_CODES: ReadonlySet<string> = new Set(["unknown_record", "invalid_id"]);
/** A version the record doesn't have: the service asks only after the history permission. */
const NO_VERSION_CODES: ReadonlySet<string> = new Set(["unknown_version", "invalid_version"]);
const VERSION_PATHS: ReadonlySet<string> = new Set(["version", "from", "to"]);
const SERVER_FAULTS: ReadonlySet<string> = new Set([
  "internal_error",
  "writer_role_refused",
  "read_committed_required",
  "unreadable_record",
  "unreadable_template",
  "unreadable_types",
  // A stored theme core no longer accepts (T-079a): the server's, never the request's.
  "unreadable_theme",
  // Stored loans, moves or condition checks core no longer accepts (T-076a).
  "unreadable_loans",
  "unreadable_checks",
  "invalid_time",
]);
const CONTEXT_CODES: ReadonlySet<string> = new Set([
  "invalid_organization",
  "unknown_organization",
  "invalid_actor",
  "invalid_site",
]);

/** The refusal as the HTTP reply: thrown `Refusal` for fixed codes, or data with issues. */
export function refused(
  result: ServiceRefusal,
  reply: OculusReply,
  log: (r: ApiLogRecord) => void,
) {
  const issues = result.issues;
  const codes = new Set(issues.map((i) => i.code));
  const onPath = (i: Issue, first: string): boolean => i.path.length === 1 && i.path[0] === first;
  // A record (or template) that doesn't exist and one out of sight: the
  // service answers both alike, and so does this, with nothing else.
  if (
    issues.length > 0 &&
    issues.every(
      (i) =>
        (MISSING_CODES.has(i.code) && onPath(i, "recordId")) ||
        (NO_VERSION_CODES.has(i.code) &&
          i.path.length === 1 &&
          VERSION_PATHS.has(String(i.path[0]))) ||
        (i.code === "unknown_template" && onPath(i, "key")) ||
        // Another organization's accession and a missing one alike (T-066a).
        (i.code === "unknown_accession" && onPath(i, "accessionId")) ||
        // A builder page's revision that isn't there (T-131c2).
        (i.code === "unknown_revision" && onPath(i, "revision")) ||
        // One of a site's pages that isn't there (T-208c).
        (i.code === "unknown_page" && onPath(i, "pageId")) ||
        // An exhibit that isn't there (T-207b).
        (i.code === "unknown_exhibit" && onPath(i, "exhibitId")) ||
        // A builder library template that isn't the site's (T-131l).
        (i.code === "unknown_template" && onPath(i, "templateId")) ||
        // Another organization's proposed change and a missing one alike (T-035b2).
        (i.code === "unknown_change" && onPath(i, "changeId")) ||
        // Contact details not there, or for an agent out of the person's
        // sites: alike (T-073a).
        (i.code === "unknown_contact" && onPath(i, "agentId")) ||
        // A held file change of another organization, of an asset out of
        // sight, or a missing one alike (S-082).
        ((i.code === "unknown_hold" || i.code === "unknown_file") && onPath(i, "holdId")) ||
        (i.code === "unknown_share" && onPath(i, "shareId")) ||
        // Another organization's loan, one naming a record out of sight and
        // a missing one alike (T-076a).
        (i.code === "unknown_loan" && onPath(i, "loanId")) ||
        // Another organization's exhibition, one naming a record out of sight
        // and a missing one alike (T-154b).
        (i.code === "unknown_exhibition" && onPath(i, "exhibitionId")) ||
        // Another organization's deaccession, one naming a record out of
        // sight and a missing one alike (T-146b).
        (i.code === "unknown_deaccession" && onPath(i, "deaccessionId")) ||
        // Another organization's membership, one of an agent out of reach,
        // and a missing one alike; and so for an agent's list (T-142b).
        (i.code === "unknown_membership" && onPath(i, "membershipId")) ||
        (i.code === "unknown_member" && onPath(i, "agentId")) ||
        // Another organization's gift, one of an agent out of reach and a
        // missing one alike (T-142c).
        (i.code === "unknown_gift" && onPath(i, "giftId")) ||
        // A researcher out of the person's sites, another organization's and
        // a missing one alike, and their visits (T-198a).
        (i.code === "unknown_researcher" && onPath(i, "researcherId")) ||
        (i.code === "unknown_visit" && onPath(i, "visitId")) ||
        // A request or checkout out of the person's reading rooms (T-198b).
        (i.code === "unknown_checkout" && onPath(i, "checkoutId")) ||
        (i.code === "unknown_pledge" && onPath(i, "pledgeId")) ||
        (i.code === "unknown_hours" && onPath(i, "entryId")) ||
        // Another organization's location, container profile or barcode
        // and a missing one alike (T-133b).
        (i.code === "unknown_location" && onPath(i, "locationId")) ||
        (i.code === "unknown_profile" && onPath(i, "profileId")) ||
        (i.code === "unknown_barcode" && onPath(i, "barcode")) ||
        // A relationship type that isn't the organization's (T-155b1).
        (i.code === "unknown_relationship_type" && onPath(i, "key")) ||
        // An EAD import that isn't there or isn't the person's to read (T-059c3).
        (i.code === "unknown_import" && onPath(i, "importId")) ||
        // A background import that isn't there or isn't this person's (S-097b).
        (i.code === "unknown_job" && onPath(i, "jobId")) ||
        (i.code === "unknown_site" && onPath(i, "siteId")) ||
        // Another site's submission and a missing one alike (T-088h3a).
        (i.code === "unknown_submission" && onPath(i, "submissionId")) ||
        // A site with no logo (T-079c): as any missing thing.
        (i.code === "no_logo" && onPath(i, "siteId")) ||
        // Another site's image and a missing one alike (T-088e1).
        (i.code === "unknown_media" && onPath(i, "mediaId")) ||
        // A site with no redirect from that old link (T-088a).
        (i.code === "unknown_redirect" && onPath(i, "from")) ||
        // Another site's news post or event and a missing one alike (T-088j1).
        (i.code === "unknown_post" && onPath(i, "postId")) ||
        (i.code === "unknown_event" && onPath(i, "eventId")) ||
        // Another site's profile and a missing one alike (T-201).
        (i.code === "unknown_profile" && onPath(i, "profileId")) ||
        // A share offered to a site that doesn't exist (or to its own home
        // site): the same 404 as any other unknown site (S-050).
        (i.code === "unknown_site" && onPath(i, "targetSiteId")) ||
        // A custom role that isn't the organization's (T-041a).
        (i.code === "unknown_role" && onPath(i, "key")) ||
        // A recording's file and track out of sight or missing alike (T-141c).
        (i.code === "unknown_file" && onPath(i, "fileId")) ||
        (i.code === "unknown_track" && onPath(i, "trackId")) ||
        // A NAGPRA summary or inventory out of sight and a missing one alike (T-171c1).
        (i.code === "unknown_document" && onPath(i, "id")) ||
        // A repatriation request that isn't that summary's or inventory's (T-171e).
        (i.code === "unknown_request" && onPath(i, "requestId")) ||
        // A page with no text, or no such page, as any missing thing (T-117a).
        (i.code === "no_text" && onPath(i, "page")),
    )
  ) {
    throw new Refusal(404, "not_found");
  }
  if (codes.has("not_permitted")) throw new Refusal(403, "not_permitted");
  // A marked record's files (T-171b3b, D-605): text and captions routes too.
  if (codes.has("nagpra_restricted")) throw new Refusal(403, "nagpra_restricted");
  // An EAD import's original that a system manager removed (S-097c).
  if (codes.has("original_removed")) throw new Refusal(410, "original_removed");
  if (issues.some((i) => CONTEXT_CODES.has(i.code) && i.path[0] === "context")) {
    // The session's organization or person is gone or unusable.
    throw new Refusal(403, "not_permitted");
  }
  for (const code of SERVER_FAULTS) {
    if (codes.has(code)) {
      log({ event: "refused_5xx", code });
      throw new Refusal(500, "internal_error");
    }
  }
  if (codes.has("retry")) throw new Refusal(503, "retry");
  if (codes.has("timeout")) throw new Refusal(503, "timeout");
  if (codes.has("search_timeout")) throw new Refusal(503, "search_timeout");
  if (codes.has("missing_reference") || codes.has("refused_by_database")) {
    throw new Refusal(409, "conflict");
  }
  // The approval step (T-035a, T-035b2; D-137, D-140): the request was
  // sound but the record's or the proposal's state doesn't allow it, each
  // with its own `error` so a screen can offer the next step (propose
  // instead of save; read the waiting change).
  // `staff_only_unconfirmed` (S-096a, D-188): publishing an imported
  // staff-only unit needs `confirmStaffOnlyRead` in the request.
  for (const code of [
    "review_required",
    "already_pending",
    "not_pending",
    "proposer_not_permitted",
    // Scans or files changed since the person was asked about them (S-929).
    "files_changed",
    "staff_only_unconfirmed",
    "staff_only_above_unconfirmed",
  ]) {
    if (codes.has(code)) {
      reply.status(409);
      return { error: code, issues };
    }
  }
  // `confirmation_required` (T-141e2, D-522): a warning to confirm with
  // `confirm: true` (a recording without captions), one issue per file at
  // ["files", <file ID>]. Only those: a missing `confirm` elsewhere (API and
  // sync keys, system managers) names the field and stays a 422 (train-M3-7).
  if (issues.some((i) => i.code === "confirmation_required" && i.path[0] === "files")) {
    reply.status(409);
    return { error: "confirmation_required", issues };
  }
  if (codes.has("version_conflict")) {
    reply.status(412);
    return {
      error: "version_conflict",
      issues,
      ...(result.conflict === undefined ? {} : { conflict: result.conflict }),
    };
  }
  if (
    codes.has("needs_confirmation") ||
    codes.has("publishes_records") ||
    codes.has("drops_published_records") ||
    // A custom role people hold (T-041a): who first, then their number.
    codes.has("affects_people") ||
    codes.has("role_in_use")
  ) {
    reply.status(409);
    return { error: "confirmation_required", issues };
  }
  if (codes.has("too_many_records")) {
    reply.status(422);
    return { error: "too_many_records", issues };
  }
  reply.status(422);
  return { error: "invalid", issues };
}

// ---------------------------------------------------------------------------
// Claude's own calls (S-3410): made and run by staff-actions.ts, loaded only with them.

/** Requests made here for Claude, with who they are for (`signedIn` reads it). */
export const claudeRequests = new WeakMap<
  OculusRequest,
  { readonly session: FullSession; readonly context: ServiceContext }
>();

/**
 * The sessions made here for those calls. They say nothing of a system
 * manager, so `recentSignIn`, which asks only system managers for their
 * password again, knows them by this.
 */
export const claudeSessions = new WeakSet<FullSession>();

// ---------------------------------------------------------------------------
// The routes

export type Handler = (
  request: OculusRequest,
  reply: OculusReply,
  signed: { readonly session: FullSession; readonly context: ServiceContext },
) => Promise<unknown>;

/** An upload's bytes received for a signed-in person (S-1680): the file, or the refusal thrown. */
export type ReceiveUpload = (
  request: OculusRequest,
  session: FullSession,
  context: ServiceContext,
  limits: {
    readonly maxFileBytes: number;
    readonly usedBytes: number;
    /** `maxFileBytes` may be the virus scanner's: a larger file is then `too_large_to_scan`. */
    readonly scanned?: true;
  },
) => Promise<ReceivedFile>;

/** EAD uploads and original downloads running at once in one process (each holds up to 50 MiB). */
export const MAX_EAD_TRANSFERS = 4;

/** System settings' route: open to a system manager who must still move (S-167). */
const SYSTEM_SETTINGS_PATH = "/api/system-settings";
/** The session's own route (the idle timer): open to someone who must still move (S-167). */
const SESSION_PATH = "/api/session";

/** The staff API's routes, for `buildServer({ routes })`. */
/** Whether the server has a second storage location set (T-144b7, S-542b), whatever state it is in. */
async function secondLocationSet(env: StaffApiOptions["secondLocationEnv"]): Promise<boolean> {
  if (env === undefined) return false;
  const { secondLocationDir } = await import("./second-location.js");
  const { bucketSettings } = await import("./second-bucket.js");
  return secondLocationDir(env) !== undefined || bucketSettings(env).state === "set";
}

export function staffApiRoutes(options: StaffApiOptions): OculusRoute[] {
  const { db, service } = options;
  const log = options.log ?? defaultLog;
  /** A bag download's part size (T-144b5): as the backups', unless given. */
  const bagPartBytes = (): number =>
    options.bags?.partBytes ?? options.backups?.partBytes ?? BACKUP_PART_BYTES;
  const limiter = new SessionRateLimiter(
    { ...DEFAULT_RATE_LIMITS, ...options.rateLimits },
    options.clock,
  );

  /**
   * Wraps a handler with the session, CSRF, rate and context steps of the
   * module header. `unsafe` for every method but GET.
   */
  // Staff EAD exports running now (T-059b's review).
  let eadExportsRunning = 0;

  function signedIn(bucket: RateBucket, unsafe: boolean, handler: Handler) {
    return async (request: OculusRequest, reply: OculusReply): Promise<unknown> => {
      // A call the Claude connector made in this process (S-3410): known by the
      // object itself, so nothing sent over the network is ever taken for one.
      const claudes = claudeRequests.get(request);
      if (claudes !== undefined) {
        const site = request.headers[SITE_HEADER];
        if (site !== undefined && !isSiteId(site)) throw new Refusal(422, "invalid_site");
        return handler(request, reply, {
          session: claudes.session,
          context: { ...claudes.context, ...(site === undefined ? {} : { siteId: site }) },
        });
      }
      const token = request.cookies[OCULUS_COOKIES.session];
      if (token === undefined) throw new Refusal(401, "unauthenticated");
      // Before the database is asked: a change without the token (or with
      // another session's) is refused at once, in constant time.
      if (unsafe && !checkCsrfToken(token, request.headers[CSRF_HEADER])) {
        throw new Refusal(403, "csrf_failed");
      }
      const activity = isActivity(request);
      const resolved = await resolveSession(db, token, {
        activity,
        onError: (error) => {
          log({ event: "session_error", ...redactedError(error) });
        },
      });
      if (!resolved.ok) {
        if (resolved.code === "no_session") throw new Refusal(401, "unauthenticated");
        throw new Refusal(503, "unavailable");
      }
      const session = resolved.session;
      if (!limiter.take(session.sessionId, bucket)) throw new Refusal(429, "rate_limited");
      // S-167 (John, 2026-12-02 20:46 CT: C; D-220's amendment): someone who
      // must move from emailed codes to an authenticator (the rule no longer
      // allows emailed codes) is refused every staff request until they do;
      // the move, its code, /api/me and sign-out are sign-in routes and stay
      // open, and so does `/api/session` (the idle timer on the set-up page).
      // A system manager may still read and change System settings, so one
      // on email who narrowed the rule can widen it again.
      if (
        (await authenticatorMoveFor(db, session.userId, options.mailAvailable === true)) ===
          "required" &&
        request.path !== SESSION_PATH &&
        !(session.systemAdmin && request.path === SYSTEM_SETTINGS_PATH)
      ) {
        throw new Refusal(403, "two_step_move_required");
      }
      const siteHeader = request.headers[SITE_HEADER];
      if (siteHeader !== undefined && !isSiteId(siteHeader)) {
        reply.status(422);
        return {
          error: "invalid",
          issues: [issue(["context", "siteId"], "invalid_site", "The working site is a site ID.")],
        };
      }
      // A request the admin's Claude panel sends for Claude (T-107b, D-211:
      // an upload the person confirmed): the service then cuts the person's
      // access to their Claude level. It can only ever take rights away, so
      // it needs no proof beyond the session's own.
      const claude = request.headers[ASSISTANT_HEADER];
      if (claude !== undefined && claude !== "1") throw new Refusal(400, "bad_request");
      const context: ServiceContext = {
        ...contextFromSession(session),
        ...(siteHeader === undefined ? {} : { siteId: siteHeader }),
        ...(claude === "1" ? { assistant: true } : {}),
      };
      return handler(request, reply, { session, context });
    };
  }

  /** Making or changing a site: a site manager too enters their password and a code first (S-3340). */
  async function recentForSiteManager(
    context: ServiceContext,
    session: FullSession,
  ): Promise<void> {
    if (session.recentlyAuthenticated || session.systemAdmin) return;
    if ((await service.managedSites(context)).ok) {
      throw new Refusal(403, "reauthentication_required");
    }
  }

  function answer<T>(
    result: { readonly ok: true; readonly value: T } | ServiceRefusal,
    reply: OculusReply,
    ok: (value: T) => unknown,
  ): unknown {
    return result.ok ? ok(result.value) : refused(result, reply, log);
  }

  const recordId = (request: OculusRequest): RecordId => request.params.id as RecordId;

  /** A sign-in provider's refusal: missing is 404, a stale version 412 (T-156a). */
  function providerRefusal(result: ServiceRefusal, reply: OculusReply): unknown {
    const codes = result.issues.map((i) => i.code);
    if (codes.includes("unknown_provider")) throw new Refusal(404, "not_found");
    if (codes.includes("version_conflict")) throw new Refusal(412, "version_conflict");
    return refused(result, reply, log);
  }

  /** One of D-075's moves: `If-Match` the version seen, an optional `{ reason }`. */
  function workflowRoute(
    path: string,
    move: "submitForReview" | "returnToDraft" | "publish" | "withdraw",
  ): OculusRoute {
    return {
      method: "POST",
      path,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        // `confirmStaffOnlyRead` (S-096a) and `confirm` (T-141e2): publish
        // only; the service checks their types.
        const read = optionalBody(
          request,
          move === "publish" ? ["reason", "confirmStaffOnlyRead", "confirm"] : ["reason"],
          reply,
        );
        if ("error" in read) return read;
        const options: WorkflowOptions = {
          expectedVersion,
          ...(read.body.reason === undefined ? {} : { reason: read.body.reason as string }),
          ...(read.body.confirmStaffOnlyRead === undefined
            ? {}
            : { confirmStaffOnlyRead: read.body.confirmStaffOnlyRead as boolean }),
          ...(read.body.confirm === undefined ? {} : { confirm: read.body.confirm as boolean }),
        };
        const result = await service[move](context, recordId(request), options);
        return answer(result, reply, (value) => {
          reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    };
  }

  /** Download or view one file (M-003): the service checks, fileReply sends. */
  // Streamed files per session (M-003, review item 5; S-035's core): at
  // most `perSession` at once, and each must keep sending at least
  // `minBytes` every `windowMs` or it is cut off, so a slow reader can't
  // hold files open (and the server's sockets) for the 2-hour deadline.
  const downloadLimits = {
    perSession: options.downloads?.perSession ?? MAX_DOWNLOADS_PER_SESSION,
    perUser: options.downloads?.perUser ?? MAX_DOWNLOADS_PER_USER,
    playsPerSession: options.downloads?.playsPerSession ?? MAX_PLAYS_PER_SESSION,
    playsPerUser: options.downloads?.playsPerUser ?? MAX_PLAYS_PER_USER,
    minBytes: options.downloads?.minBytes ?? MIN_DOWNLOAD_BYTES,
    windowMs: options.downloads?.windowMs ?? MIN_DOWNLOAD_WINDOW_MS,
    sessionCheckMs: options.downloads?.sessionCheckMs ?? DOWNLOAD_SESSION_CHECK_MS,
  };
  // Counted per session and person, kept to the minimum rate (download-limits.ts).
  const streaming = new StreamCounter(downloadLimits);

  /**
   * Transfers still running, by session (S-060b): one check per session
   * every `sessionCheckMs`, by session ID (a new token from re-entering the
   * password changes nothing), which also keeps the session in use, so a
   * long download or upload doesn't hit the idle limit. Once the session is
   * no longer a usable full session (signed out, ended by a manager, the
   * account disabled, the membership removed, past its absolute end, from
   * this process or another), every transfer of it is stopped. Switching
   * organization is one of those ends, on purpose (D-186): the old
   * organization's transfers stop with its session. A database that can't
   * answer for a moment stops nothing.
   */
  interface Watch {
    readonly stops: Set<() => void>;
    timer?: NodeJS.Timeout;
    checking: boolean;
  }
  const watched = new Map<string, Watch>();
  function watchSession(session: FullSession, stop: () => void): () => void {
    let entry = watched.get(session.sessionId);
    if (entry === undefined) {
      const made: Watch = { stops: new Set(), checking: false };
      made.timer = setInterval(() => {
        if (made.checking) return;
        made.checking = true;
        keepSessionInUse(db, session.sessionId, session.userId, {
          onError: (error) => {
            log({ event: "session_error", ...redactedError(error) });
          },
        })
          .then((state) => {
            if (state !== "ended") return;
            for (const each of [...made.stops]) each();
          })
          .catch(() => undefined)
          .finally(() => {
            made.checking = false;
          });
      }, downloadLimits.sessionCheckMs);
      made.timer.unref();
      watched.set(session.sessionId, made);
      entry = made;
    }
    const mine = entry;
    mine.stops.add(stop);
    return () => {
      mine.stops.delete(stop);
      if (mine.stops.size === 0 && watched.get(session.sessionId) === mine) {
        clearInterval(mine.timer);
        watched.delete(session.sessionId);
      }
    };
  }

  /**
   * The opener, kept to the minimum rate (`StreamCounter.wrap`; the count
   * against the session and the person is the route's own hold), and
   * stopped once its session has ended (S-060b); the watch keeps the session
   * in use meanwhile.
   */
  function rateKept(session: FullSession, open: () => Readable): () => Readable {
    const wrapped = streaming.wrap([], open);
    return () => {
      const stream = wrapped();
      // This one, the counter's and the reply's own "close" listeners pass Node's warning at 10.
      stream.setMaxListeners(20);
      const unwatch = watchSession(session, () => {
        stream.destroy(new SessionEndedError());
      });
      stream.once("close", unwatch);
      return stream;
    };
  }

  /**
   * A streamed file for a signed-in person (M-003; S-081, D-182), for every
   * staff route that streams one. The session's and the person's caps are
   * checked and the download counted at once, before `work` reads anything,
   * until the reply is over (the server calls `ended`), as the public route
   * does (T-058a's review): requests arriving together can't all pass the
   * check, and a small file a slow client leaves in the server's buffers
   * still counts while its connection is open. The count is freed too when
   * `work` answers without a file or throws, and when the request ends
   * while it still waits. `work` returns `send(...)` for the file: kept to
   * the minimum rate, no longer than its size can take at it, and stopped
   * when its session ends.
   */
  async function countedDownload(
    request: OculusRequest,
    session: FullSession,
    // Played recordings count apart, against their own caps (S-351).
    // and so do a site's own pictures, a screenful at once (S-1681).
    lane: "download" | "play" | "picture",
    work: (
      send: (file: {
        /** Opens the file, or one slice of it when `ranges` asks (T-141a). */
        readonly open: (slice?: ContentSlice) => Readable;
        readonly size: number;
        readonly mediaType: string;
        readonly fileName: string;
        readonly disposition: "inline" | "attachment";
        /** A played recording's byte range (T-141a): the request's headers. */
        readonly ranges?: {
          readonly range: string | undefined;
          readonly ifRange: string | undefined;
        };
      }) => FileReply,
    ) => Promise<unknown>,
  ): Promise<unknown> {
    const of = lane === "download" ? "" : `${lane}-`;
    const keys = [`${of}session:${session.sessionId}`, `${of}user:${session.userId}`];
    const [perSession, perUser] =
      lane === "play"
        ? [downloadLimits.playsPerSession, downloadLimits.playsPerUser]
        : lane === "picture"
          ? [MAX_PICTURES_PER_SESSION, MAX_PICTURES_PER_USER]
          : [downloadLimits.perSession, downloadLimits.perUser];
    if (streaming.count(keys[0] ?? "") >= perSession || streaming.count(keys[1] ?? "") >= perUser) {
      throw new Refusal(429, "too_many_downloads");
    }
    const release = streaming.hold(keys);
    releaseWhenAborted(request.signal, release);
    // Whether `work` made the file reply, whose `ended` then frees the count.
    const sent = { value: false };
    try {
      const result = await work(({ open, ranges, ...file }) => {
        const deadlineMs = streaming.deadlineMs(file.size);
        const made = fileReply({
          ...file,
          body: rateKept(session, () => open()),
          // A slice is kept to the same rate and session as the whole file.
          ...(ranges === undefined
            ? {}
            : {
                ranges: {
                  ...ranges,
                  openSlice: (slice: ContentSlice) => rateKept(session, () => open(slice))(),
                },
              }),
          ended: release,
          ...(deadlineMs === undefined ? {} : { deadlineMs }),
        });
        sent.value = true;
        return made;
      });
      if (!sent.value) release();
      return result;
    } catch (error) {
      release();
      throw error;
    }
  }

  /** Download or view one file (M-003): the service checks, fileReply sends. */
  function readFileRoute(
    request: OculusRequest,
    reply: OculusReply,
    session: FullSession,
    context: ServiceContext,
    use: "download" | "view" | "play",
  ): Promise<unknown> {
    return countedDownload(request, session, use === "play" ? "play" : "download", async (send) => {
      const result = await service.fileContent(
        context,
        recordId(request),
        request.params.fileId ?? "",
        use,
      );
      if (!result.ok) {
        const fixed = fileRefusal(result);
        if (fixed !== undefined) throw fixed;
        return refused(result, reply, log);
      }
      const { file, open } = result.value;
      return send({
        open,
        size: file.size,
        // The sniffed type (D-086); fileReply sends a download as
        // application/octet-stream whatever it is.
        mediaType: file.mediaType,
        fileName: file.name,
        disposition: use === "download" ? "attachment" : "inline",
        // A recording is played and sought by byte ranges (T-141a, D-356).
        ...(use === "play"
          ? { ranges: { range: request.headers.range, ifRange: request.headers["if-range"] } }
          : {}),
      });
    });
  }

  /** Download or view one of an accession's files (T-066a): as `readFileRoute`. */
  function readAccessionFileRoute(
    request: OculusRequest,
    reply: OculusReply,
    session: FullSession,
    context: ServiceContext,
    use: "download" | "view",
  ): Promise<unknown> {
    return countedDownload(request, session, "download", async (send) => {
      const result = await service.accessionFileContent(
        context,
        request.params.id ?? "",
        request.params.fileId ?? "",
        use,
      );
      if (!result.ok) {
        const fixed = fileRefusal(result);
        if (fixed !== undefined) throw fixed;
        return refused(result, reply, log);
      }
      const { file, open } = result.value;
      return send({
        open,
        size: file.size,
        mediaType: file.mediaType,
        fileName: file.name,
        disposition: use === "view" ? "inline" : "attachment",
      });
    });
  }

  const files = options.files;
  // The printed forms read downloaded CJK fonts from the files folder (S-127d, D-840).
  setPrintedFontsFilesDir(files?.dir);
  // The route's own streaming cap is the store's per-file cap (D-086), or
  // the host's cap on one request when that is smaller (S-3110).
  const uploadLimit = Math.min(
    files?.maxFileBytes ?? 1,
    options.requestMaxBytes ?? Number.POSITIVE_INFINITY,
  );
  /** The size of one piece (S-3110). */
  const pieceBytes = Math.min(
    FILE_PIECE_BYTES,
    Math.max(1, options.requestMaxBytes ?? FILE_PIECE_BYTES),
  );
  /** What screens that send a file in one request may be given (S-3110). */
  const oneRequestLimit = (): number | null => {
    const limit = service.fileUploadLimit();
    return limit === undefined ? null : Math.min(limit, uploadLimit);
  };

  /**
   * An upload's bytes into the files store, for every staff route that takes
   * a file: stopped once the session ends while they arrive (S-060b,
   * S-1680), also when the client has stopped sending (S-094b), and the
   * store's refusals as this API's.
   */
  const receiveUpload: ReceiveUpload = async (request, session, context, limits) => {
    const upload = request.upload;
    if (upload === undefined) throw new Refusal(400, "bad_body");
    if (files === undefined) throw new Refusal(503, "files_unavailable");
    const sessionEnded = new AbortController();
    const unwatch = watchSession(session, () => {
      sessionEnded.abort();
    });
    let received: Awaited<ReturnType<typeof files.receive>>;
    try {
      received = await files.receive(
        context.organizationId,
        untilAborted(upload.chunks(), sessionEnded.signal),
        {
          signal: AbortSignal.any([request.signal, sessionEnded.signal]),
          usedBytes: limits.usedBytes,
          maxBytes: limits.maxFileBytes,
        },
      );
    } catch (error) {
      if (sessionEnded.signal.aborted) throw new Refusal(401, "unauthenticated");
      throw error;
    } finally {
      unwatch();
    }
    if (received.ok) return received.file;
    switch (received.code) {
      case "empty_file":
        throw new Refusal(400, "empty_file");
      case "quota_exceeded":
        throw new Refusal(413, "quota_exceeded");
      case "disk_full":
        throw new Refusal(507, "disk_full");
      default:
        // Past the scanner's limit (below the store's own): said so.
        throw limits.scanned === true && limits.maxFileBytes < files.maxFileBytes
          ? new Refusal(413, "too_large_to_scan")
          : new Refusal(413, "payload_too_large");
    }
  };

  /**
   * EAD transfers in flight (T-059c3's review): an upload is held whole in
   * memory (up to 50 MiB, and copied once by the service) and so is an
   * original on its way out, so a session runs one at a time and the
   * process `MAX_EAD_TRANSFERS`; the next is `429 too_many_imports`.
   */
  const eadBySession = new Set<string>();
  async function oneEadTransfer<T>(
    session: FullSession,
    /** `untilSent()` keeps the count until the reply is over (S-1683): given to `fileReply` as `ended`. */
    work: (untilSent: () => () => void) => Promise<T>,
  ): Promise<T> {
    if (eadBySession.has(session.sessionId) || eadBySession.size >= MAX_EAD_TRANSFERS) {
      throw new Refusal(429, "too_many_imports");
    }
    eadBySession.add(session.sessionId);
    const release = (): void => {
      eadBySession.delete(session.sessionId);
    };
    // Whether the reply frees it.
    const sending = { value: false };
    try {
      const result = await work(() => {
        sending.value = true;
        return release;
      });
      if (!sending.value) release();
      return result;
    } catch (error) {
      release();
      throw error;
    }
  }

  /**
   * An EAD upload's input for the service (T-059c3): `?template=`,
   * `?identifierType=`, `?fillMissing=1` and `?asCopy=1`, the file's name
   * from `X-Oculus-File-Name`, and the whole body (at most
   * `MAX_EAD_IMPORT_BYTES`, the route's cap while it streams). Nothing of
   * the body is read until the query and the name are right, a declared
   * length fits, and the person may import at the working site; the read
   * stops if their session ends meanwhile (S-060b). The service checks
   * every value again.
   */
  async function eadInput(
    request: OculusRequest,
    reply: OculusReply,
    session: FullSession,
    context: ServiceContext,
  ): Promise<{ input: Record<string, unknown> } | { refusal: unknown }> {
    const upload = request.upload;
    if (upload === undefined) throw new Refusal(400, "bad_body");
    const flag = (name: string): boolean | undefined => {
      const value = queryText(request, name);
      if (value === undefined) return undefined;
      if (value !== "1" && value !== "0") throw new Refusal(400, "bad_query");
      return value === "1";
    };
    const template = queryText(request, "template");
    if (template === undefined) throw new Refusal(400, "bad_query");
    const identifierType = queryText(request, "identifierType");
    const fillMissing = flag("fillMissing");
    const asCopy = flag("asCopy");
    // `?from=marc` (T-135b): the upload is one MARC record, not EAD; the
    // service reads it into EAD and keeps the MARC file as the original.
    const from = queryText(request, "from");
    if (from !== undefined && from !== "marc") throw new Refusal(400, "bad_query");
    const fileName = uploadName(request);
    const declared = upload.declaredBytes;
    if (declared === 0) throw new Refusal(400, "empty_file");
    if (
      declared !== undefined &&
      declared > (from === "marc" ? MAX_MARC_UPLOAD_BYTES : MAX_EAD_IMPORT_BYTES)
    ) {
      throw new Refusal(413, "payload_too_large");
    }
    const may = await service.mayImportEad(context);
    if (!may.ok) return { refusal: refused(may, reply, log) };
    const sessionEnded = new AbortController();
    const unwatch = watchSession(session, () => {
      sessionEnded.abort();
    });
    const parts: Uint8Array[] = [];
    let size = 0;
    try {
      // The wait for bytes ends with the session too (S-094b).
      for await (const chunk of untilAborted(upload.chunks(), sessionEnded.signal)) {
        if (sessionEnded.signal.aborted) throw new Refusal(401, "unauthenticated");
        size += chunk.byteLength;
        if (size > MAX_EAD_IMPORT_BYTES) throw new Refusal(413, "payload_too_large");
        parts.push(chunk);
      }
    } finally {
      unwatch();
    }
    if (sessionEnded.signal.aborted) throw new Refusal(401, "unauthenticated");
    if (size === 0) throw new Refusal(400, "empty_file");
    return {
      input: {
        content: Buffer.concat(parts, size),
        fileName,
        ...(from === undefined ? {} : { from }),
        templateKey: template,
        ...(identifierType === undefined ? {} : { identifierType }),
        ...(fillMissing === undefined ? {} : { fillMissing }),
        ...(asCopy === undefined ? {} : { asCopy }),
        // Still live and this person's when the units are made (S-060b).
        sessionId: session.sessionId,
      },
    };
  }

  const keptImports = async () =>
    (await import("./import-queue.js")).importQueue(db, {
      later: options.endsWithAnswer === true,
      keyring: options.importKeys,
    });

  const all: OculusRoute[] = [
    {
      // An EAD import's dry run (T-059c3, D-107, D-142): the file is read
      // and planned, nothing is written.
      method: "POST",
      path: "/api/ead-imports/plan",
      upload: { maxBytes: MAX_EAD_IMPORT_BYTES },
      handler: signedIn("import", true, (request, reply, { session, context }) =>
        oneEadTransfer(session, async () => {
          const read = await eadInput(request, reply, session, context);
          if ("refusal" in read) return read.refusal;
          const result = await service.planEadImport(context, read.input);
          return answer(result, reply, (value) => value);
        }),
      ),
    },
    {
      // The import itself: every unit as a draft, all or nothing. A file
      // imported before is 409 already_imported unless ?asCopy=1.
      method: "POST",
      path: "/api/ead-imports",
      upload: { maxBytes: MAX_EAD_IMPORT_BYTES },
      handler: signedIn("import", true, (request, reply, { session, context }) =>
        oneEadTransfer(session, async () => {
          const read = await eadInput(request, reply, session, context);
          if ("refusal" in read) return read.refusal;
          const result = await service.importEad(context, read.input);
          if (!result.ok && result.issues.some((i) => i.code === "no_session")) {
            throw new Refusal(401, "unauthenticated");
          }
          if (!result.ok && result.issues.some((i) => i.code === "already_imported")) {
            reply.status(409);
            return { error: "already_imported", issues: result.issues };
          }
          // The original's virus scan (S-074): as uploads' own codes.
          if (!result.ok) {
            const codes = new Set(result.issues.map((i) => i.code));
            if (codes.has("infected_file")) throw new Refusal(422, "infected_file");
            if (codes.has("too_large_to_scan")) throw new Refusal(413, "too_large_to_scan");
            if (codes.has("scan_failed")) throw new Refusal(503, "scan_failed");
            // The files store, which keeps the original too (S-075), can't take it.
            if (codes.has("file_too_large")) throw new Refusal(413, "payload_too_large");
            if (codes.has("quota_exceeded")) throw new Refusal(413, "quota_exceeded");
            if (codes.has("disk_full")) throw new Refusal(507, "disk_full");
          }
          return answer(result, reply, (value) => {
            reply.status(201).header("location", `/api/records/${value.topRecordId}`);
            return value;
          });
        }),
      ),
    },
    {
      // The import as a background job (S-097b, D-197): all or nothing as
      // the import is, run after this request is answered.
      method: "POST",
      path: "/api/ead-imports/jobs",
      upload: { maxBytes: MAX_EAD_IMPORT_BYTES },
      handler: signedIn("import", true, (request, reply, { session, context }) =>
        oneEadTransfer(session, async () => {
          const read = await eadInput(request, reply, session, context);
          if ("refusal" in read) return read.refusal;
          const result = await service.startEadImportJob(context, read.input, {
            later: options.endsWithAnswer === true,
          });
          if (!result.ok && result.issues.some((i) => i.code === "no_session")) {
            throw new Refusal(401, "unauthenticated");
          }
          if (!result.ok && result.issues.some((i) => i.code === "import_running")) {
            reply.status(409);
            return { error: "import_running", issues: result.issues };
          }
          if (!result.ok && result.issues.some((i) => i.code === "busy")) {
            throw new Refusal(429, "busy");
          }
          return answer(result, reply, (value) => {
            reply.status(202).header("location", `/api/ead-imports/jobs/${value.jobId}`);
            return value;
          });
        }),
      ),
    },
    {
      // The person's own background imports, newest first (S-121): how the
      // import screen, opened again, finds the one it started.
      method: "GET",
      path: "/api/ead-imports/jobs",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.eadImportJobs(context);
        return answer(result, reply, (value) => ({ jobs: value }));
      }),
    },
    {
      method: "GET",
      path: "/api/ead-imports/jobs/:jobId",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.eadImportJob(context, request.params.jobId ?? "");
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/ead-imports/jobs/:jobId/cancel",
      handler: signedIn("import", true, async (request, reply, { context }) => {
        const result = await service.cancelEadImportJob(context, request.params.jobId ?? "");
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // The original file (D-142), for those who may edit its top unit:
      // always a download, never shown inline (it is XML and holds what the
      // file marked staff-only).
      method: "GET",
      path: "/api/ead-imports/:id/original",
      handler: signedIn("read", false, (request, reply, { session, context }) =>
        // Held whole in memory on its way out, so counted like an upload.
        oneEadTransfer(session, async (untilSent) => {
          const result = await service.eadImportOriginal(context, request.params.id ?? "");
          if (!result.ok) {
            // Kept in the files store, its scan decides (S-075), as any file's.
            const fixed = fileRefusal(result);
            if (fixed !== undefined) throw fixed;
            return refused(result, reply, log);
          }
          return fileReply({
            body: result.value.content,
            size: result.value.content.byteLength,
            mediaType: "application/xml",
            fileName: result.value.name,
            disposition: "attachment",
            ended: untilSent(),
          });
        }),
      ),
    },
    {
      // The organization's EAD imports, newest first (S-097c): system
      // managers only, without the files; `?before=` the last of the page before.
      method: "GET",
      path: "/api/ead-imports",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const before = queryText(request, "before");
        const result = await service.listEadImports(
          context,
          before === undefined ? {} : { before },
        );
        return answer(result, reply, (value) => ({ imports: value }));
      }),
    },
    {
      // Remove an import's original file (S-097c): system managers only,
      // after a recent sign-in; the import stays recorded with who, when and
      // why (`{ "reason" }` optional). Removed already: 410 original_removed.
      method: "DELETE",
      path: "/api/ead-imports/:id/original",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        let reason: unknown;
        if (request.body !== undefined) {
          const body = objectBody(request);
          const extra = onlyKeys(body, ["reason"], reply);
          if (extra) return extra;
          reason = body.reason;
        }
        recentSignIn(session);
        const result = await service.removeEadImportOriginal(
          context,
          request.params.id ?? "",
          reason === undefined ? {} : { reason: reason as string },
        );
        return answer(result, reply, (value) => ({ import: value }));
      }),
    },
    {
      // Attach a file to a digital asset (M-002, D-086): the body is the
      // file's bytes, streamed to disk, never buffered. Everything about the
      // person and the asset is checked before a byte is read.
      method: "POST",
      path: "/api/records/:id/files",
      upload: { maxBytes: uploadLimit },
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const expectedVersion = ifMatchVersion(request);
        const upload = request.upload;
        if (upload === undefined) throw new Refusal(400, "bad_body");
        const name = uploadName(request);
        const claimed = claimedType(request, upload.contentType);
        if (files === undefined) throw new Refusal(503, "files_unavailable");
        const id = recordId(request);
        const declared = upload.declaredBytes;
        if (declared === 0) throw new Refusal(400, "empty_file");
        const check = await service.mayAttachFile(context, id, {
          expectedVersion,
          ...(declared === undefined ? {} : { declaredBytes: declared }),
        });
        if (!check.ok) {
          const fixed = fileRefusal(check);
          if (fixed !== undefined) throw fixed;
          return refused(check, reply, log);
        }
        // The smaller cap while scanning is on: the scanner's (S-040).
        const file = await receiveUpload(request, session, context, {
          ...check.value,
          scanned: true,
        });
        const result = await service.attachFile(context, id, file, {
          expectedVersion,
          // Still live and this person's when the file is attached (S-060b).
          sessionId: session.sessionId,
          name,
          ...(claimed === undefined ? {} : { claimedType: claimed }),
        });
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
          return refused(result, reply, log);
        }
        reply.status(result.value.created ? 201 : 200);
        return {
          file: result.value.file,
          created: result.value.created,
          // Waiting for approval before the public sites show it (S-082).
          held: result.value.held,
        };
      }),
    },
    {
      // The files a restored asset may take back (S-582, D-591): removed in
      // the days before its deletion, their copies not purged.
      method: "GET",
      path: "/api/records/:id/returnable-files",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listReturnableFiles(context, recordId(request));
        return answer(result, reply, (files) => ({ files }));
      }),
    },
    {
      // Takes some of them back (S-582): `{ fileIds }`, If-Match on the asset.
      method: "POST",
      path: "/api/records/:id/returnable-files",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["fileIds"], reply);
        if (extra) return extra;
        const result = await service.returnRemovedFiles(context, recordId(request), {
          fileIds: body.fileIds,
          expectedVersion,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // Remove one file from an asset (M-002, D-086): the attach rule,
      // If-Match on the asset. Its copy goes at the next sweep once no row
      // names its content.
      method: "DELETE",
      path: "/api/records/:id/files/:fileId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const result = await service.removeFile(
          context,
          recordId(request),
          request.params.fileId ?? "",
          { expectedVersion },
        );
        if (!result.ok && result.issues.some((i) => i.code === "unknown_file")) {
          // A file the asset doesn't have: the same reply as a missing record.
          throw new Refusal(404, "not_found");
        }
        return answer(result, reply, (value) => {
          // Not removed: the removal waits for approval (S-082, D-181).
          if (!value.removed) reply.status(202);
          return value;
        });
      }),
    },
    {
      // Held file changes (S-082, D-181): the waiting ones on assets the
      // person may edit or publish, oldest first, a page at a time (S-112:
      // `?after=<the last page's next>`; `next` is null at the end).
      method: "GET",
      path: "/api/file-holds",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const after = queryText(request, "after");
        const result = await service.listFileHolds(context, after === undefined ? {} : { after });
        return answer(result, reply, (value) => ({ holds: value.holds, next: value.next }));
      }),
    },
    ...(["approve", "reject", "withdraw"] as const).map((move): OculusRoute => ({
      // approve and reject: the publish permission; withdraw: whoever asked.
      method: "POST",
      path: `/api/file-holds/:holdId/${move}`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const id = request.params.holdId ?? "";
        const result =
          move === "approve"
            ? await service.approveFileHold(context, id)
            : move === "reject"
              ? await service.rejectFileHold(context, id)
              : await service.withdrawFileHold(context, id);
        return answer(result, reply, (value) => value);
      }),
    })),
    {
      // One file's preservation history (T-144b3, D-545): its format, its
      // last fixity check and its PREMIS events, newest first. Whoever may
      // list the asset's files.
      method: "GET",
      path: "/api/records/:id/files/:fileId/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.fileHistory(
          context,
          recordId(request),
          request.params.fileId ?? "",
        );
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
        }
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // One file's technical metadata (S-591, D-771), or null when not read yet.
      method: "GET",
      path: "/api/records/:id/files/:fileId/technical",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.fileTechnicalMetadata(
          context,
          recordId(request),
          request.params.fileId ?? "",
        );
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
        }
        return answer(result, reply, (value) => ({ technical: value }));
      }),
    },
    {
      // The same history as a PREMIS 3.0 document, downloaded (T-144b3).
      method: "GET",
      path: "/api/records/:id/files/:fileId/premis.xml",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.fileHistoryPremis(
          context,
          recordId(request),
          request.params.fileId ?? "",
        );
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
          return refused(result, reply, log);
        }
        const bytes = new TextEncoder().encode(result.value.xml);
        return fileReply({
          body: bytes,
          size: bytes.byteLength,
          mediaType: "application/xml",
          fileName: result.value.fileName,
          disposition: "attachment",
        });
      }),
    },
    // A file's preservation copy (T-144b4, D-546) and its access copy
    // (S-592, D-772), downloaded: what the background pass made, as any file
    // is sent.
    ...(["preservation", "access"] as const).map((role): OculusRoute => ({
      method: "GET",
      path: `/api/records/:id/files/:fileId/${role}-copy`,
      handler: signedIn("read", false, (request, reply, { session, context }) =>
        countedDownload(request, session, "download", async (send) => {
          const result = await service.preservationCopyContent(
            context,
            recordId(request),
            request.params.fileId ?? "",
            role,
          );
          if (!result.ok) {
            const fixed = fileRefusal(result);
            if (fixed !== undefined) throw fixed;
            return refused(result, reply, log);
          }
          const { copy, fileName, open } = result.value;
          return send({
            open,
            size: copy.size,
            mediaType: copy.mediaType,
            fileName,
            disposition: "attachment",
          });
        }),
      ),
    })),
    {
      // Download one file (M-003, D-097): whatever it is, an attachment
      // sent as application/octet-stream (fileReply), named by RFC 6266.
      method: "GET",
      path: "/api/records/:id/files/:fileId/content",
      handler: signedIn("read", false, (request, reply, { session, context }) =>
        readFileRoute(request, reply, session, context, "download"),
      ),
    },
    {
      // Show one file inline (M-003): a JPEG, PNG, GIF or WebP by its
      // sniffed type only, with fileReply's sandboxing CSP and nosniff.
      method: "GET",
      path: "/api/records/:id/files/:fileId/view",
      handler: signedIn("read", false, (request, reply, { session, context }) =>
        readFileRoute(request, reply, session, context, "view"),
      ),
    },
    {
      // Play one recording inline (T-141a, D-356): audio or video of a type
      // a browser plays (by sniffed type only), with byte ranges so it
      // starts at once and seeks; fileReply's sandboxing CSP and nosniff.
      method: "GET",
      path: "/api/records/:id/files/:fileId/play",
      handler: signedIn("read", false, (request, reply, { session, context }) =>
        readFileRoute(request, reply, session, context, "play"),
      ),
    },
    {
      // A thumbnail of one image (M-003): a JPEG made by the service.
      method: "GET",
      path: "/api/records/:id/files/:fileId/thumbnail",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const size = queryText(request, "size") ?? "small";
        if (size !== "small" && size !== "medium") throw new Refusal(400, "bad_query");
        // HEAD never makes a thumbnail: the cache's, or 405.
        const result = await service.fileThumbnail(
          context,
          recordId(request),
          request.params.fileId ?? "",
          size,
          { cacheOnly: request.method === "HEAD" },
        );
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
          return refused(result, reply, log);
        }
        const jpeg = result.value.jpeg;
        return fileReply({
          body: jpeg,
          size: jpeg.byteLength,
          mediaType: "image/jpeg",
          fileName: "thumbnail.jpg",
          disposition: "inline",
        });
      }),
    },
    {
      // The organization's accessions (T-073a, T-018c): donors.view, only
      // those connected to the person's sites (S-059a), 100 a page, newest
      // first; `?before=<accession ID>` for the next page.
      method: "GET",
      path: "/api/accessions",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const before = queryText(request, "before");
        // One donor's only (`donor`, their agent record), or those whose deed
        // is still waiting (`deed=waiting`), however old (S-1795).
        const donor = queryText(request, "donor");
        const deed = queryText(request, "deed");
        const result = await service.listAccessions(context, {
          ...(before === undefined ? {} : { before }),
          ...(donor === undefined ? {} : { donor }),
          ...(deed === undefined ? {} : { deed }),
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // Log an accession (T-073a): donors.edit. `nowHeld` names the
      // published records the save holds back from public view (D-114), so
      // the screen can offer to withdraw them.
      method: "POST",
      path: "/api/accessions",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["accession"], reply);
        if (extra) return extra;
        const result = await service.createAccession(context, body.accession);
        return answer(result, reply, (value) => {
          reply
            .status(201)
            .header("etag", `"v${String(value.version)}"`)
            .header("location", `/api/accessions/${value.accession.id}`);
          return value;
        });
      }),
    },
    {
      // One accession (T-073a): donors.view; another organization's, one
      // out of the person's sites and a missing one alike.
      method: "GET",
      path: "/api/accessions/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readAccession(context, request.params.id ?? "");
        return answer(result, reply, (value) => {
          reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    {
      // Change an accession (T-073a): donors.edit, `If-Match` the version
      // read; the whole accession is sent again.
      method: "PUT",
      path: "/api/accessions/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["accession"], reply);
        if (extra) return extra;
        const result = await service.updateAccession(
          context,
          request.params.id ?? "",
          body.accession,
          { expectedVersion },
        );
        return answer(result, reply, (value) => {
          reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    {
      // The donors (T-073c1): donors.view; the source agents of the
      // accessions connected to the person's sites and the agents whose
      // contact details they may read (S-059a), latest gift first.
      method: "GET",
      path: "/api/donors",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listDonors(context);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // A donor's contact details (T-073a): donors.view, for an agent
      // connected to the person's sites; none saved and out of sight alike.
      method: "GET",
      path: "/api/donors/:agentId/contact",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readDonorContact(context, request.params.agentId ?? "");
        return answer(result, reply, (value) => {
          reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    {
      // Save a donor's contact details (T-073a): donors.edit;
      // `If-None-Match: *` for the first save, `If-Match` after.
      method: "PUT",
      path: "/api/donors/:agentId/contact",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const tag = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["contact"], reply);
        if (extra) return extra;
        const result = await service.saveDonorContact(
          context,
          request.params.agentId ?? "",
          body.contact,
          { expectedVersion: tag === "new" ? 0 : Number(tag.tag) },
        );
        return answer(result, reply, (value) => {
          reply.status(tag === "new" ? 201 : 200).header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    {
      // Remove a donor's contact details (T-073a): donors.edit, `If-Match`.
      method: "DELETE",
      path: "/api/donors/:agentId/contact",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const result = await service.deleteDonorContact(context, request.params.agentId ?? "", {
          expectedVersion,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // Attach a scanned deed (or extra pages, a letter) to an accession
      // (T-066a, D-130): streamed as an asset's file is, after the person
      // and the accession are checked. donors.edit; no If-Match, since the
      // accession itself doesn't change.
      method: "POST",
      path: "/api/accessions/:id/files",
      upload: { maxBytes: uploadLimit },
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const upload = request.upload;
        if (upload === undefined) throw new Refusal(400, "bad_body");
        const name = uploadName(request);
        const claimed = claimedType(request, upload.contentType);
        if (files === undefined) throw new Refusal(503, "files_unavailable");
        const id = request.params.id ?? "";
        const declared = upload.declaredBytes;
        if (declared === 0) throw new Refusal(400, "empty_file");
        const check = await service.mayAttachAccessionFile(context, id, {
          ...(declared === undefined ? {} : { declaredBytes: declared }),
        });
        if (!check.ok) {
          const fixed = fileRefusal(check);
          if (fixed !== undefined) throw fixed;
          return refused(check, reply, log);
        }
        const file = await receiveUpload(request, session, context, {
          ...check.value,
          scanned: true,
        });
        const result = await service.attachAccessionFile(context, id, file, {
          // Still live and this person's when the file is attached (S-1680).
          sessionId: session.sessionId,
          name,
          ...(claimed === undefined ? {} : { claimedType: claimed }),
        });
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
          return refused(result, reply, log);
        }
        reply.status(result.value.created ? 201 : 200);
        return { file: result.value.file, created: result.value.created };
      }),
    },
    // A site's logo (T-079c, D-138): read, set (an upload, its description
    // in `?description=`), described again (If-Match), taken off,
    // and shown. site.settings on that site; another's site answers 404.
    {
      method: "GET",
      path: "/api/sites/:siteId/logo",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSiteLogo(context, request.params.siteId ?? "");
        return answer(result, reply, (value) => ({ logo: value }));
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:siteId/logo",
      upload: { maxBytes: LOGO_MAX_BYTES },
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const upload = request.upload;
        if (upload === undefined) throw new Refusal(400, "bad_body");
        if (files === undefined) throw new Refusal(503, "files_unavailable");
        // Its text description (D-027) rides in the query: `?description=…`.
        const description = queryText(request, "description");
        const siteId = request.params.siteId ?? "";
        const declared = upload.declaredBytes;
        if (declared === 0) throw new Refusal(400, "empty_file");
        const check = await service.maySetSiteLogo(context, siteId, {
          ...(declared === undefined ? {} : { declaredBytes: declared }),
        });
        if (!check.ok) {
          const fixed = fileRefusal(check);
          if (fixed !== undefined) throw fixed;
          return refused(check, reply, log);
        }
        const file = await receiveUpload(request, session, context, check.value);
        const result = await service.setSiteLogo(context, siteId, file, {
          description,
          // Still live and this person's when the logo is set (S-060b).
          sessionId: session.sessionId,
        });
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
          return refused(result, reply, log);
        }
        reply.status(201);
        return { logo: result.value };
      }),
    },
    {
      // The descriptions the site's logos have had, newest first (S-108).
      method: "GET",
      path: "/api/sites/:siteId/logo/history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.siteLogoHistory(context, request.params.siteId ?? "");
        return answer(result, reply, (value) => ({ descriptions: value }));
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:siteId/logo/description",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["description"], reply);
        if (extra) return extra;
        const result = await service.describeSiteLogo(
          context,
          request.params.siteId ?? "",
          body.description,
          { expectedVersion },
        );
        return answer(result, reply, (value) => ({ logo: value }));
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:siteId/logo",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        // The version read (T-084a2a): never a logo someone else just saved.
        const expectedVersion = ifMatchVersion(request);
        const result = await service.removeSiteLogo(context, request.params.siteId ?? "", {
          expectedVersion,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // The logo itself, to show in the admin: inline, a plain image by its sniffed type.
      method: "GET",
      path: "/api/sites/:siteId/logo/content",
      handler: signedIn("read", false, (request, reply, { session, context }) =>
        countedDownload(request, session, "download", async (send) => {
          const result = await service.siteLogoContent(context, request.params.siteId ?? "");
          if (!result.ok) {
            const fixed = fileRefusal(result);
            if (fixed !== undefined) throw fixed;
            return refused(result, reply, log);
          }
          const { logo, open } = result.value;
          return send({
            open,
            size: logo.size,
            mediaType: logo.mediaType,
            fileName: `logo.${logo.mediaType === "image/jpeg" ? "jpg" : logo.mediaType.slice(6)}`,
            disposition: "inline",
          });
        }),
      ),
    },
    // A site's own media (T-088e1, D-171): listed, added (an upload, its
    // description in `?description=`), described again (If-Match), removed,
    // and shown. site.settings on that site; another's site or image answers 404.
    {
      method: "GET",
      path: "/api/sites/:siteId/media",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listSiteMedia(context, request.params.siteId ?? "");
        return answer(result, reply, (value) => ({ media: value }));
      }),
    },
    // Added (POST …/media), or put in another's place wherever it is used (POST …/replace, If-Match; S-2810).
    ...([false, true] as const).map((replacing): OculusRoute => ({
      method: "POST",
      path: replacing ? "/api/sites/:siteId/media/:mediaId/replace" : "/api/sites/:siteId/media",
      upload: { maxBytes: SITE_MEDIA_MAX_BYTES },
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const upload = request.upload;
        if (upload === undefined) throw new Refusal(400, "bad_body");
        if (files === undefined) throw new Refusal(503, "files_unavailable");
        const expectedVersion = replacing ? ifMatchVersion(request) : undefined;
        // Its text description (D-027) rides in the query, as the logo's.
        const description = replacing ? undefined : queryText(request, "description");
        const siteId = request.params.siteId ?? "";
        const declared = upload.declaredBytes;
        if (declared === 0) throw new Refusal(400, "empty_file");
        const check = await service.mayAddSiteMedia(context, siteId, {
          ...(declared === undefined ? {} : { declaredBytes: declared }),
          ...(replacing ? { replacing } : {}),
        });
        if (!check.ok) {
          const fixed = fileRefusal(check);
          if (fixed !== undefined) throw fixed;
          return refused(check, reply, log);
        }
        const file = await receiveUpload(request, session, context, check.value);
        // Still live and this person's when it is kept (S-1680).
        const sessionId = session.sessionId;
        const result = replacing
          ? await service.replaceSiteMedia(context, siteId, request.params.mediaId ?? "", file, {
              expectedVersion,
              sessionId,
            })
          : await service.addSiteMedia(context, siteId, file, {
              description,
              sessionId,
              // Off every live page until where it is from has been answered (S-2760).
              ...(request.query.unsure === "1" ? { citation: { permission: "unsure" } } : {}),
            });
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
          return refused(result, reply, log);
        }
        if (!replacing) reply.status(201);
        return { media: result.value };
      }),
    })),
    {
      method: "PUT",
      path: "/api/sites/:siteId/media/:mediaId/description",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["description"], reply);
        if (extra) return extra;
        const result = await service.describeSiteMedia(
          context,
          request.params.siteId ?? "",
          request.params.mediaId ?? "",
          body.description,
          { expectedVersion },
        );
        return answer(result, reply, (value) => ({ media: value }));
      }),
    },
    {
      // A picture by its web address (S-2770): Oculus fetches its own copy, off every live page
      // until where it is from has been answered.
      method: "POST",
      path: "/api/sites/:siteId/media/from-address",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["address"], reply);
        if (extra) return extra;
        if (files === undefined) throw new Refusal(503, "files_unavailable");
        const { pictureFromWeb } = await import("./picture-from-web.js");
        const result = await pictureFromWeb(
          service,
          files,
          context,
          request.params.siteId ?? "",
          body.address,
          {
            signal: request.signal,
            ...(options.pictureGet === undefined ? {} : { get: options.pictureGet }),
          },
        );
        if (result.ok) reply.status(201);
        return answer(result, reply, (value) => ({ media: value }));
      }),
    },
    {
      // Where an image came from, whole, with its description (S-2760).
      method: "PUT",
      path: "/api/sites/:siteId/media/:mediaId/citation",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["description", "citation"], reply);
        if (extra) return extra;
        const result = await service.citeSiteMedia(
          context,
          request.params.siteId ?? "",
          request.params.mediaId ?? "",
          { description: body.description, citation: body.citation },
          { expectedVersion },
        );
        return answer(result, reply, (value) => ({ media: value }));
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:siteId/media/:mediaId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const result = await service.removeSiteMedia(
          context,
          request.params.siteId ?? "",
          request.params.mediaId ?? "",
        );
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // An image itself, to show in the admin: inline, a plain image by its sniffed type.
      method: "GET",
      path: "/api/sites/:siteId/media/:mediaId/content",
      handler: signedIn("read", false, (request, reply, { session, context }) =>
        countedDownload(request, session, "picture", async (send) => {
          const result = await service.siteMediaContent(
            context,
            request.params.siteId ?? "",
            request.params.mediaId ?? "",
          );
          if (!result.ok) {
            const fixed = fileRefusal(result);
            if (fixed !== undefined) throw fixed;
            return refused(result, reply, log);
          }
          const { media, open } = result.value;
          return send({
            open,
            size: media.size,
            mediaType: media.mediaType,
            fileName: `image.${media.mediaType === "image/jpeg" ? "jpg" : media.mediaType.slice(6)}`,
            disposition: "inline",
          });
        }),
      ),
    },
    {
      // Remove one file from an accession (T-066a): donors.edit. Its copy
      // stays until the purge (S-052).
      method: "DELETE",
      path: "/api/accessions/:id/files/:fileId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const result = await service.removeAccessionFile(
          context,
          request.params.id ?? "",
          request.params.fileId ?? "",
        );
        if (!result.ok && result.issues.some((i) => i.code === "unknown_file")) {
          throw new Refusal(404, "not_found");
        }
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // Download one of an accession's files: an attachment, as any file.
      method: "GET",
      path: "/api/accessions/:id/files/:fileId/content",
      handler: signedIn("read", false, (request, reply, { session, context }) =>
        readAccessionFileRoute(request, reply, session, context, "download"),
      ),
    },
    {
      // Show one inline: plain images only, by the sniffed type.
      method: "GET",
      path: "/api/accessions/:id/files/:fileId/view",
      handler: signedIn("read", false, (request, reply, { session, context }) =>
        readAccessionFileRoute(request, reply, session, context, "view"),
      ),
    },
    {
      // An accession's files (donors.view): name, size, type, who, when, scan.
      method: "GET",
      path: "/api/accessions/:id/files",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listAccessionFiles(context, request.params.id ?? "");
        return answer(result, reply, (value) => ({
          files: value,
          maxFileBytes: oneRequestLimit(),
        }));
      }),
    },
    {
      // The accession's deed changes from the change log (T-066c): each
      // status or signing-date change, who recorded it and when.
      method: "GET",
      path: "/api/accessions/:id/deed-history",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.deedHistory(context, request.params.id ?? "");
        return answer(result, reply, (value) => ({ events: value }));
      }),
    },
    {
      // The item's "Deed of gift" panel (T-066a): the accession that
      // produced the record, its deed status and files; for people who may
      // read the record and work with donors, 403 for anyone else.
      method: "GET",
      path: "/api/records/:id/deed-of-gift",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.deedOfGift(context, recordId(request));
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // The largest file this server takes (S-3100), for the screens that add
      // files before there is a record to ask about; as the lists below say it.
      method: "GET",
      path: "/api/upload-limit",
      handler: signedIn("read", false, () =>
        Promise.resolve({ maxFileBytes: service.fileUploadLimit() ?? null }),
      ),
    },
    {
      // The asset's files: name, size, sniffed type, who and when. Never
      // the bytes (the routes above send those).
      method: "GET",
      path: "/api/records/:id/files",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listFiles(context, recordId(request));
        return answer(result, reply, (value) => ({
          files: value,
          // So the admin can refuse a file that's too large before sending it.
          // While scanning is on, no more than the scanner takes (S-040).
          maxFileBytes: service.fileUploadLimit() ?? null,
        }));
      }),
    },
    {
      method: "GET",
      path: SESSION_PATH,
      handler: signedIn("read", false, (request, _reply, { session }) =>
        Promise.resolve({
          userId: session.userId,
          organizationId: session.organizationId,
          systemAdmin: session.systemAdmin,
          expiresAt: session.expiresAt,
          idleExpiresAt: session.idleExpiresAt,
          // The limit the admin's idle timer follows (T-062, D-098). The
          // timer asks here with a use when the person is active, and with
          // X-Oculus-Background: 1 to see whether the session still lives.
          idleSeconds: session.idleSeconds,
          idleSecondsLeft: session.idleSecondsLeft,
          sessionMarker: sessionMarker(session.sessionId),
          recentlyAuthenticated: session.recentlyAuthenticated,
          // Derived from the cookie's token (D-069): the admin sends it back
          // in X-Oculus-CSRF on every change. Readable by this origin only.
          csrfToken: csrfTokenFor(request.cookies[OCULUS_COOKIES.session]) ?? null,
        }),
      ),
    },
    {
      // A record's scans and recordings (D-224): the digital assets that
      // represent it, each one the person may view.
      method: "GET",
      path: "/api/records/:id/scans",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listScansOf(context, recordId(request));
        return answer(result, reply, (value) => ({
          scans: value.scans,
          // So the admin refuses a file that's too large before it makes the
          // file's scan record (S-1733).
          maxFileBytes: service.fileUploadLimit() ?? null,
        }));
      }),
    },
    {
      // An item's scans in their own order (S-878, D-950): `{ scans }`, the
      // item's scans in the order wanted; the service decides who may.
      method: "PUT",
      path: "/api/records/:id/scan-order",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["scans"], reply);
        if (extra) return extra;
        const result = await service.setScanOrder(context, recordId(request), {
          scans: body.scans,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readRecord(context, recordId(request));
        return answer(result, reply, (value) => {
          reply.header("etag", `"v${String(value.version)}"`);
          return {
            record: value.record,
            version: value.version,
            state: value.state,
            can: value.can,
            inherited: value.inherited,
            // An imported staff-only unit not yet confirmed, or a unit under one (S-096b).
            ...(value.staffOnlyImport === undefined
              ? {}
              : { staffOnlyImport: value.staffOnlyImport }),
            // The simpler form for the person's roles, if the template has one (T-155e).
            ...(value.screen === undefined ? {} : { screen: value.screen }),
          };
        });
      }),
    },
    {
      method: "POST",
      path: "/api/records",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["record", "identifiers", "reason"], reply);
        if (extra) return extra;
        // The service reads and checks its options itself (D-067).
        const createOptions = {
          ...(body.identifiers === undefined ? {} : { identifiers: body.identifiers }),
          ...(body.reason === undefined ? {} : { reason: body.reason }),
        };
        const result = await service.createRecord(context, body.record, createOptions as never);
        return answer(result, reply, (value) => {
          reply
            .status(201)
            .header("etag", `"v${String(value.version)}"`)
            .header("location", `/api/records/${value.record.id}`);
          return { record: value.record, version: value.version };
        });
      }),
    },
    {
      // "Duplicate this record" (T-153a): a new draft in the working site.
      method: "POST",
      path: "/api/records/:id/duplicate",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, [], reply);
        if (extra) return extra;
        const result = await service.duplicateRecord(context, request.params.id ?? "");
        return answer(result, reply, (value) => {
          reply
            .status(201)
            .header("etag", `"v${String(value.version)}"`)
            .header("location", `/api/records/${value.record.id}`);
          return { record: value.record, version: value.version };
        });
      }),
    },
    {
      method: "POST",
      path: "/api/records/check",
      handler: signedIn("check", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["record", "recordId"], reply);
        if (extra) return extra;
        const result = await service.checkRecord(
          context,
          body.record,
          body.recordId === undefined ? {} : { recordId: body.recordId },
        );
        return answer(result, reply, (value) => ({ issues: value.issues }));
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["record", "identifiers", "confirmDropped", "confirmTemplateMove", "reason"],
          reply,
        );
        if (extra) return extra;
        const options: Record<string, unknown> = { expectedVersion };
        for (const key of ["identifiers", "confirmDropped", "confirmTemplateMove", "reason"]) {
          if (body[key] !== undefined) options[key] = body[key];
        }
        const result = await service.updateRecord(
          context,
          recordId(request),
          body.record,
          options as never,
        );
        return answer(result, reply, (value) => {
          reply.header("etag", `"v${String(value.version)}"`);
          return { record: value.record, version: value.version, changed: value.changed };
        });
      }),
    },
    {
      // Propose an edit of a published record while the approval step is on
      // (T-035b2, D-140): the body PUT /api/records/:id takes, If-Match the
      // version it starts from. Saved as asked; applied only when approved.
      method: "POST",
      path: "/api/records/:id/proposals",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["record", "identifiers", "confirmDropped", "confirmTemplateMove", "reason"],
          reply,
        );
        if (extra) return extra;
        const options: Record<string, unknown> = { expectedVersion };
        for (const key of ["identifiers", "confirmDropped", "confirmTemplateMove", "reason"]) {
          if (body[key] !== undefined) options[key] = body[key];
        }
        const result = await service.proposeRecordChange(
          context,
          recordId(request),
          body.record,
          options as never,
        );
        return answer(result, reply, (value) => {
          reply.status(201).header("location", `/api/proposals/${value.id}`);
          return { change: value };
        });
      }),
    },
    {
      // The waiting changes of records the person may edit or publish, oldest
      // first, a page at a time: `?after=` the `next` of the page before
      // (`null` when nothing follows; S-086 item 2).
      method: "GET",
      path: "/api/proposals",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const after = queryText(request, "after");
        const result = await service.listPendingChanges(
          context,
          after === undefined ? {} : { after },
        );
        // Without each change's request (a whole draft of the record, up to
        // the body limit each): `GET /api/proposals/:changeId` has it.
        return answer(result, reply, (value) => ({
          next: value.next,
          changes: value.changes.map((change) => ({
            id: change.id,
            recordId: change.recordId,
            recordTitle: change.recordTitle,
            siteId: change.siteId,
            baseVersion: change.baseVersion,
            reason: change.reason,
            proposedBy: change.proposedBy,
            proposedAt: change.proposedAt,
            state: change.state,
          })),
        }));
      }),
    },
    {
      method: "GET",
      path: "/api/proposals/:changeId",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readPendingChange(context, request.params.changeId ?? "");
        return answer(result, reply, (value) => ({ change: value }));
      }),
    },
    ...(["approve", "reject", "withdraw"] as const).map((move): OculusRoute => ({
      // approve and reject: the publish permission; withdraw: the proposer.
      method: "POST",
      path: `/api/proposals/:changeId/${move}`,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        let reason: unknown;
        if (request.body !== undefined) {
          const body = objectBody(request);
          const extra = onlyKeys(body, move === "withdraw" ? [] : ["reason"], reply);
          if (extra) return extra;
          reason = body.reason;
        }
        const id = request.params.changeId ?? "";
        const options = reason === undefined ? {} : { reason: reason as string };
        if (move === "approve") {
          const result = await service.approveRecordChange(context, id, options);
          // The record changed since the change was proposed: a conflict with
          // the proposal's state, not a failed precondition of this request,
          // which sends no `If-Match` (S-086b1; RFC 9110 15.5.10, 15.5.13).
          if (!result.ok && result.issues.some((i) => i.code === "version_conflict")) {
            reply.status(409);
            return {
              error: "version_conflict",
              issues: result.issues,
              ...(result.conflict === undefined ? {} : { conflict: result.conflict }),
            };
          }
          return answer(result, reply, (value) => {
            reply.header("etag", `"v${String(value.saved.version)}"`);
            return {
              change: value.change,
              record: value.saved.record,
              version: value.saved.version,
            };
          });
        }
        const result =
          move === "reject"
            ? await service.rejectRecordChange(context, id, options)
            : await service.withdrawRecordChange(context, id);
        return answer(result, reply, (value) => ({ change: value }));
      }),
    })),
    {
      method: "DELETE",
      path: "/api/records/:id",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        let reason: unknown;
        let rest: Record<string, unknown> = {};
        if (request.body !== undefined) {
          const body = objectBody(request);
          // `dropNumbers: true` (S-717): its numbers go with it, and come
          // back if it is restored. `files` and `seen` (S-929): the answer to
          // the question below.
          const extra = onlyKeys(body, ["reason", "dropNumbers", "files", "seen"], reply);
          if (extra) return extra;
          ({ reason, ...rest } = body);
        }
        const deleteOptions = {
          expectedVersion,
          ...(reason === undefined ? {} : { reason }),
          ...rest,
        };
        const result = await service.deleteRecord(
          context,
          recordId(request),
          deleteOptions as never,
        );
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // What deleting it would take (S-929): its scans and their files, asked
      // before the DELETE above; `seen` goes back with the answer.
      method: "GET",
      path: "/api/records/:id/deletion",
      handler: signedIn("read", false, async (request, reply, { context }) =>
        answer(await service.askBeforeDeleting(context, recordId(request)), reply, (v) => v),
      ),
    },
    {
      // The pages and exhibits that use it (T-207i), said before it is unpublished or deleted.
      method: "GET",
      path: "/api/records/:id/page-uses",
      handler: signedIn("read", false, async (request, reply, { context }) =>
        answer(await service.recordPageUses(context, [recordId(request)]), reply, (v) => v),
      ),
    },
    {
      // Nomenclature 4.0 for the object name picker (S-558a, D-588).
      method: "GET",
      path: "/api/nomenclature",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const query = queryText(request, "q") ?? "";
        const limit = queryNumber(request, "limit", 50);
        const result = await service.searchNomenclature(
          context,
          query,
          limit === undefined ? {} : { limit },
        );
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // Older object names matched to Nomenclature 4.0 terms (S-558c, D-588):
      // `{ names: [name or { name, category? }], limit? }`; a POST only for
      // its list (it changes nothing).
      method: "POST",
      path: "/api/nomenclature/match",
      handler: signedIn("search", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["names", "limit"], reply);
        if (extra) return extra;
        const result = await service.matchNomenclature(
          context,
          body.names,
          body.limit === undefined ? {} : { limit: body.limit },
        );
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // The Deleted list (S-556a, D-586): records the person may restore.
      method: "GET",
      path: "/api/deleted-records",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const limit = queryNumber(request, "limit", 200);
        const before = queryText(request, "before");
        const result = await service.listDeletedRecords(context, {
          ...(limit === undefined ? {} : { limit }),
          ...(before === undefined ? {} : { before }),
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // Puts a deleted record back as a draft (S-556a).
      method: "POST",
      path: "/api/deleted-records/:id/restore",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        let reason: unknown;
        let check: unknown;
        if (request.body !== undefined) {
          const body = objectBody(request);
          const extra = onlyKeys(body, ["reason", "check"], reply);
          if (extra) return extra;
          reason = body.reason;
          check = body.check;
        }
        // `check: true` tries it and says what it would do (S-556b).
        const result = await service.restoreDeletedRecord(context, recordId(request), {
          ...(reason === undefined ? {} : { reason }),
          ...(check === undefined ? {} : { check }),
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "GET",
      path: "/api/search",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const query = queryText(request, "q");
        if (query === undefined) throw new Refusal(400, "bad_query");
        const limit = queryNumber(request, "limit", 100);
        const after = queryText(request, "after");
        const result = await service.searchRecords(context, query, {
          ...(limit === undefined ? {} : { limit }),
          ...(after === undefined ? {} : { after }),
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // The items list (T-046, D-083): the working site's records, filtered,
      // sorted or searched, a page at a time. Every filter is applied in
      // the database query, so a page's length says nothing about records
      // the person can't see.
      method: "GET",
      path: "/api/records",
      handler: signedIn("search", false, async (request, reply, { context }) => {
        const query = queryText(request, "q");
        const state = queryText(request, "state");
        const recordType = queryText(request, "type");
        // One kind or more, comma-separated: what a picker of people asks for (S-1793).
        const kind = queryText(request, "kind");
        const sort = queryText(request, "sort");
        const dir = queryText(request, "dir");
        const after = queryText(request, "after");
        const limit = queryNumber(request, "limit", 100);
        // By its number (S-3500): the reply then says how many records there are.
        const page = queryNumber(request, "page", 1_000_000);
        if (
          (state !== undefined && !/^[a-z_]{1,40}$/.test(state)) ||
          (recordType !== undefined && !/^[a-z][a-z0-9_-]{0,63}$/.test(recordType)) ||
          (kind !== undefined && !/^[a-z_]{1,20}(?:,[a-z_]{1,20}){0,9}$/.test(kind)) ||
          (sort !== undefined && !["updated", "title", "kind", "state"].includes(sort)) ||
          (dir !== undefined && dir !== "asc" && dir !== "desc") ||
          (page !== undefined && after !== undefined) ||
          (after !== undefined && !/^[0-9a-f.-]{1,80}$/.test(after)) ||
          query?.trim() === ""
        ) {
          throw new Refusal(400, "bad_query");
        }
        const result = await service.listItems(context, {
          ...(query === undefined ? {} : { query }),
          ...(state === undefined ? {} : { state }),
          ...(recordType === undefined ? {} : { recordType }),
          ...(kind === undefined ? {} : { kinds: kind.split(",") }),
          ...(sort === undefined ? {} : { sort }),
          ...(dir === undefined ? {} : { descending: dir === "desc" }),
          ...(after === undefined ? {} : { after }),
          ...(page === undefined ? {} : { page }),
          ...(limit === undefined ? {} : { limit }),
        });
        return answer(result, reply, (value) => ({
          records: value.records,
          next: value.next ?? null,
          ...(value.total === undefined ? {} : { total: value.total }),
        }));
      }),
    },
    {
      // A batch upload's plan (T-114, D-233): which of the working site's
      // records the files belong to, by the ID numbers in their names. Reads
      // only; the upload itself is the ordinary record and file calls.
      method: "POST",
      path: "/api/batch-upload/matches",
      handler: signedIn("search", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["fileNames"], reply);
        if (extra) return extra;
        const result = await service.matchFileNames(context, body.fileNames);
        return answer(result, reply, (value) => ({
          files: value.files,
          // So the plan leaves out a file too large for this server (S-1734).
          maxFileBytes: service.fileUploadLimit() ?? null,
        }));
      }),
    },
    {
      method: "GET",
      path: "/api/record-types",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listRecordTypes(context);
        return answer(result, reply, (value) => ({ recordTypes: value }));
      }),
    },
    {
      // What the person may do in the working site (T-046): which buttons
      // the admin shows. Every operation still checks for itself.
      method: "GET",
      path: "/api/working-site",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.siteAbilities(context);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // An EAD file of an archival unit and the units below it (T-059b,
      // D-120): `?version=ead2002` (default) or `ead3`. A download
      // (fileReply: application/octet-stream, attachment, nosniff, the
      // sandboxing CSP), never rendered as XML in the admin's origin.
      method: "GET",
      // Each export reads up to a whole finding aid (T-059b's review): its own
      // rate bucket (`ead`, per session), and at most
      // MAX_STAFF_EAD_EXPORTS at once in this process.
      path: "/api/records/:id/ead",
      handler: signedIn("ead", false, async (request, reply, { context }) => {
        const version = queryText(request, "version");
        if (eadExportsRunning >= MAX_STAFF_EAD_EXPORTS) throw new Refusal(503, "busy");
        eadExportsRunning++;
        let result: Awaited<ReturnType<typeof service.exportFindingAid>>;
        try {
          result = await service.exportFindingAid(context, recordId(request), {
            ...(version === undefined ? {} : { version }),
          });
        } finally {
          eadExportsRunning--;
        }
        if (!result.ok) return refused(result, reply, log);
        const bytes = new TextEncoder().encode(result.value.xml);
        return fileReply({
          body: bytes,
          size: bytes.byteLength,
          mediaType: "application/xml",
          fileName: result.value.fileName,
          disposition: "attachment",
        });
      }),
    },
    {
      // The same finding aid as a printable PDF for staff (T-152c, D-358):
      // staff-only parts marked "Staff only", box and folder numbers drawn.
      // Shares the EAD export's brake and its count of exports running.
      method: "GET",
      path: "/api/records/:id/finding-aid.pdf",
      handler: signedIn("ead", false, async (request, reply, { context }) => {
        if (eadExportsRunning >= MAX_STAFF_EAD_EXPORTS) throw new Refusal(503, "busy");
        eadExportsRunning++;
        let result: Awaited<ReturnType<typeof service.printFindingAid>>;
        try {
          result = await service.printFindingAid(context, recordId(request));
        } finally {
          eadExportsRunning--;
        }
        if (!result.ok) return refused(result, reply, log);
        return fileReply({
          body: result.value.pdf,
          size: result.value.pdf.byteLength,
          mediaType: "application/pdf",
          fileName: result.value.fileName,
          disposition: "attachment",
        });
      }),
    },
    {
      // A MARC 21 record of an archival unit alone (T-135a, D-291):
      // `?format=marcxml` (default) or `mrc` (ISO 2709). Shares the EAD
      // export's rate bucket and its limit on exports at once: it reads the
      // same way. A download, never rendered.
      method: "GET",
      path: "/api/records/:id/marc",
      handler: signedIn("ead", false, async (request, reply, { context }) => {
        const format = queryText(request, "format");
        if (eadExportsRunning >= MAX_STAFF_EAD_EXPORTS) throw new Refusal(503, "busy");
        eadExportsRunning++;
        let result: Awaited<ReturnType<typeof service.exportMarc>>;
        try {
          result = await service.exportMarc(context, recordId(request), {
            ...(format === undefined ? {} : { format }),
          });
        } finally {
          eadExportsRunning--;
        }
        if (!result.ok) return refused(result, reply, log);
        return fileReply({
          body: result.value.bytes,
          size: result.value.bytes.byteLength,
          mediaType: result.value.mediaType,
          fileName: result.value.fileName,
          disposition: "attachment",
        });
      }),
    },
    {
      // An agent as EAC-CPF (T-136c1, D-302): `?version=2` (default) or `1`.
      // Everything the person may read of it, relationships to the agents
      // they see on the working site; a download, as the EAD export.
      method: "GET",
      path: "/api/records/:id/eac-cpf",
      handler: signedIn("ead", false, async (request, reply, { context }) => {
        const version = queryText(request, "version") ?? "2";
        if (version !== "1" && version !== "2") throw new Refusal(400, "bad_query");
        const read = await service.readRecord(context, recordId(request));
        if (!read.ok) return refused(read, reply, log);
        const record = read.value.record;
        if (record.kind !== "agent") {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              issue(
                ["recordId"],
                "not_an_agent",
                "Only people, families and organizations export as EAC-CPF.",
              ),
            ],
          };
        }
        const template = await service.readTemplate(context, record.templateKey);
        if (!template.ok) return refused(template, reply, log);
        // Related agents: only those the Authorities screen shows this person here.
        const titles = new Map<string, string>();
        const uses = await service.authorityUses(context, record.id, { limit: 1 });
        if (uses.ok) {
          for (const r of uses.value.relations?.list ?? []) titles.set(r.otherId, r.otherTitle);
        }
        // Said in the file when relationships couldn't all be named (another
        // working site, too many, or too slow to read).
        const partial = !uses.ok || uses.value.relations?.truncated !== false;
        // Its functions (S-635): each read as this person, so with their own rights to it.
        const functions = [];
        const carriedOut = await service.agentFunctions(context, record.id);
        let functionsPartial = !carriedOut.ok || carriedOut.value.more;
        for (const id of carriedOut.ok ? carriedOut.value.ids : []) {
          const event = await service.readRecord(context, id);
          if (event.ok) {
            functions.push(functionToEacCpf(event.value.record.title, event.value.record.fields));
          } else functionsPartial = true;
        }
        const settings = await service.readEadSettings(context);
        const agencyName =
          (settings.ok ? settings.value.settings.agencyName : undefined) ?? "Oculus";
        const model = agentToEacCpf(record, template.value.template, {
          publicOnly: false,
          titleOf: (id) => titles.get(id),
          functions,
        });
        const notes = [
          partial
            ? "Relationships to other people, families and organizations may be missing: open the record on its own site to export them all."
            : undefined,
          functionsPartial ? "Some functions may be missing." : undefined,
        ].filter((n) => n !== undefined);
        const xml = writeEacCpf(model, {
          version,
          agencyName,
          now: new Date().toISOString(),
          ...(notes.length === 0 ? {} : { note: notes.join(" ") }),
        });
        const bytes = new TextEncoder().encode(xml);
        return fileReply({
          body: bytes,
          size: bytes.byteLength,
          mediaType: "application/xml",
          fileName: `agent-${record.id}-eac-cpf${version === "1" ? "-1" : ""}.xml`,
          disposition: "attachment",
        });
      }),
    },
    {
      // A custom report (T-143a, D-296): the definition in the body; JSON,
      // or with `?format=csv` a CSV download, or `?format=pdf` a printable
      // PDF (T-143e, D-327) titled with the body's optional `title`. Heavy like an EAD export (up
      // to MAX_REPORT_SCAN records), so it shares that rate bucket and the
      // limit on exports at once in this process.
      method: "POST",
      path: "/api/reports/run",
      handler: signedIn("ead", true, async (request, reply, { context }) => {
        const format = queryText(request, "format");
        if (format !== undefined && format !== "csv" && format !== "json" && format !== "pdf") {
          throw new Refusal(400, "invalid_format");
        }
        const body = objectBody(request);
        const extra = onlyKeys(body, ["definition", "title"], reply);
        if (extra) return extra;
        // The name printed on a PDF (T-143e): one line of text, or none.
        const title = body.title;
        if (title !== undefined && (typeof title !== "string" || title.length > 200)) {
          throw new Refusal(400, "invalid_title");
        }
        if (eadExportsRunning >= MAX_STAFF_EAD_EXPORTS) throw new Refusal(503, "busy");
        eadExportsRunning++;
        let result: Awaited<ReturnType<typeof service.runReport>>;
        try {
          result = await service.runReport(context, body.definition);
        } finally {
          eadExportsRunning--;
        }
        if (!result.ok) return refused(result, reply, log);
        if (format === "pdf") {
          let made: Awaited<ReturnType<typeof reportPdf>>;
          eadExportsRunning++;
          try {
            made = await reportPdf({
              result: result.value,
              ...(title === undefined ? {} : { title }),
              madeAt: new Date(),
            });
          } finally {
            eadExportsRunning--;
          }
          return fileReply({
            body: made.pdf,
            size: made.pdf.byteLength,
            mediaType: "application/pdf",
            fileName: "report.pdf",
            disposition: "attachment",
          });
        }
        if (format === "csv") {
          const bytes = new TextEncoder().encode(reportCsv(result.value));
          return fileReply({
            body: bytes,
            size: bytes.byteLength,
            mediaType: "text/csv",
            fileName: "report.csv",
            disposition: "attachment",
          });
        }
        return answer(result, reply, (value) => ({
          columns: value.columns,
          rows: value.rows,
          ...(value.groups === undefined ? {} : { groups: value.groups }),
          total: value.total,
          rowsCut: value.rowsCut,
          truncated: value.truncated,
        }));
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/versions",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const limit = queryNumber(request, "limit", 100);
        const after = queryNumber(request, "after", 2 ** 31 - 2);
        const result = await service.listVersions(context, recordId(request), {
          ...(limit === undefined ? {} : { limit }),
          ...(after === undefined ? {} : { after }),
        });
        return answer(result, reply, (value) => ({
          versions: value.versions,
          next: value.truncated ? (value.versions.at(-1)?.version ?? null) : null,
        }));
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/versions/:version",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readRecordVersion(
          context,
          recordId(request),
          versionNumber(request.params.version),
        );
        return answer(result, reply, (value) => ({ version: value }));
      }),
    },
    {
      method: "GET",
      path: "/api/records/:id/compare",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.compareRecordVersions(
          context,
          recordId(request),
          versionNumber(queryText(request, "from")),
          versionNumber(queryText(request, "to")),
        );
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/versions/:version/restore",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const read = optionalBody(request, ["reason", "confirmMadePublic"], reply);
        if ("error" in read) return read;
        const options: Record<string, unknown> = { expectedVersion };
        for (const key of ["reason", "confirmMadePublic"]) {
          if (read.body[key] !== undefined) options[key] = read.body[key];
        }
        const result = await service.restoreVersion(
          context,
          recordId(request),
          versionNumber(request.params.version),
          options as never,
        );
        return answer(result, reply, (value) => {
          reply.header("etag", `"v${String(value.version)}"`);
          return { record: value.record, version: value.version };
        });
      }),
    },
    {
      // A restore of a record the approval step holds, proposed for review
      // (S-086b2b, D-140): the same request as the restore itself.
      method: "POST",
      path: "/api/records/:id/versions/:version/restore-proposals",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const expectedVersion = ifMatchVersion(request);
        const read = optionalBody(request, ["reason", "confirmMadePublic"], reply);
        if ("error" in read) return read;
        const result = await service.proposeRecordRestore(
          context,
          recordId(request),
          versionNumber(request.params.version),
          {
            expectedVersion,
            ...(read.body.reason === undefined ? {} : { reason: read.body.reason }),
            ...(read.body.confirmMadePublic === undefined
              ? {}
              : { confirmMadePublic: read.body.confirmMadePublic }),
          } as never,
        );
        return answer(result, reply, (value) => {
          reply.status(201).header("location", `/api/proposals/${value.id}`);
          return { change: value };
        });
      }),
    },
    {
      method: "GET",
      path: "/api/review-queue",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const limit = queryNumber(request, "limit", 100);
        const after = queryText(request, "after");
        const result = await service.reviewQueue(context, {
          ...(limit === undefined ? {} : { limit }),
          ...(after === undefined ? {} : { after }),
        });
        return answer(result, reply, (value) => ({
          records: value.records,
          next: value.next ?? null,
        }));
      }),
    },
    workflowRoute("/api/records/:id/submit-for-review", "submitForReview"),
    workflowRoute("/api/records/:id/return-to-draft", "returnToDraft"),
    workflowRoute("/api/records/:id/publish", "publish"),
    workflowRoute("/api/records/:id/withdraw", "withdraw"),
    ...(options.people === undefined
      ? []
      : peopleApiRoutes(options.people, {
          // S-418: staff-repeatable links counted in the database.
          counts: databaseCounts(db),
          service,
          log,
          signedIn,
        })),
    ...(options.updates === undefined
      ? []
      : updateApiRoutes(options.updates, { db, service, log, signedIn })),
    // Clean up removed files (S-052): only where files are stored.
    ...(files === undefined ? [] : filesPurgeApiRoutes({ service, log, signedIn })),
    // Scheduled backups (T-130, D-284): system managers only.
    ...("transaction" in db
      ? backupsApiRoutes(options.backups ?? {}, {
          db: db as TransactionalDb,
          service,
          log,
          signedIn,
        })
      : []),
    // Themes and each site's theme settings (T-079b, D-135).
    ...themeApiRoutes({
      service,
      log,
      signedIn,
      ...(options.editor === undefined ? {} : { editor: options.editor }),
    }),
    // The add-on directory of themes and packs (T-123c, D-283).
    ...directoryApiRoutes({ directory: options.directory, service, log, signedIn }),
    // Loans and condition checks (T-076a, D-191).
    ...loanApiRoutes({ service, log, signedIn }),
    // Collection management events (T-159a, D-331).
    ...collectionEventApiRoutes({ service, log, signedIn }),
    // A recording's captions, subtitles, descriptions and chapters (T-141c, D-363).
    ...recordingTrackApiRoutes({ service, log, signedIn }),
    ...fileTextApiRoutes({
      service,
      log,
      signedIn,
      servingMode: options.toolSetting?.servingMode,
      ...(options.secondLocationEnv === undefined ? {} : { env: options.secondLocationEnv }),
    }),
    // Physical exhibitions (T-154b, D-316).
    ...exhibitionApiRoutes({ service, log, signedIn }),
    ...deaccessionApiRoutes({ service, log, signedIn }),
    // Members, gifts, pledges and volunteers (T-142b to T-142e, D-338): their
    // module loaded on first use.
    ...lazyRoutes(GIVING_ROUTES, async () =>
      (await import("./memberships-api.js")).givingApiRoutes({
        service,
        log,
        signedIn,
        remind: options.memberships?.remind,
      }),
    ),
    // Reading-room researchers and their visits (T-198a, D-344).
    ...researcherApiRoutes({ service, log, signedIn }),
    ...storageApiRoutes({
      service,
      log,
      signedIn,
      ...(options.toolSetting?.publicOrigin === undefined
        ? {}
        : { publicOrigin: options.toolSetting.publicOrigin }),
    }),
    ...relationshipTypeApiRoutes({ service, log, signedIn }),
    // The Authorities screen (T-138a, D-293) and the Collections screen (S-310, D-341).
    ...authorityApiRoutes({ service, log, signedIn }),
    // The Claude connection's settings, levels and action log (T-107a, D-210).
    ...assistantApiRoutes(options.assistant ?? {}, { service, log, signedIn }),
    // Problems Oculus finds in itself, and the admin's own error reports (T-107d, D-212).
    ...problemsApiRoutes(options.problems ?? {}, { service, log, signedIn }),
    // The Claude connector: Oculus as an MCP server, "Sign in with Oculus" (T-128, D-240).
    ...("transaction" in db
      ? connectorRoutes(
          {
            ...(options.connector ?? {}),
            ...(options.toolSetting === undefined ? {} : { toolSetting: options.toolSetting }),
            mailAvailable: options.mailAvailable === true,
            // The connector's upload tools (T-128d).
            ...(options.files === undefined ? {} : { files: options.files }),
            requestMaxBytes: options.requestMaxBytes,
          },
          {
            service,
            db: db as TransactionalDb,
            log,
            signedIn,
            // What the admin's screens can do, for the connector's actions (S-3410).
            staffRoutes: () => all,
          },
        )
      : []),
    // Deed of gift templates (T-069d, D-145).
    ...deedTemplateApiRoutes({ service, log, signedIn }),
    // Signed deed forms for staff (T-067f2, D-157).
    ...deedSubmissionApiRoutes({ service, log, signedIn }),
    // Links that open the deed form for one donor (T-067d1, D-160).
    ...deedFormLinkApiRoutes({
      service,
      log,
      signedIn,
      db,
      ...(options.deedFormLinks?.siteOrigin === undefined
        ? {}
        : { siteOrigin: options.deedFormLinks.siteOrigin }),
      ...(options.deedFormLinks?.deliver === undefined
        ? {}
        : { deliver: options.deedFormLinks.deliver }),
    }),
    // A site's Public submissions (T-088h3a, D-173): staff-only.
    ...submissionsApiRoutes({ service, log, signedIn }),
    ...newsApiRoutes({ service, log, signedIn }),
    // Intake, or object entry (T-168a, D-351).
    ...lazyRoutes(INTAKE_ROUTES, async () =>
      (await import("./intakes-api.js")).intakeApiRoutes({ service, log, signedIn }),
    ),
    // Object exit (T-168b1, D-354).
    ...lazyRoutes(EXIT_ROUTES, async () =>
      (await import("./exits-api.js")).exitApiRoutes({ service, log, signedIn }),
    ),
    // Reading a set for sync (T-162c2b1, D-361): a sync key only.
    ...lazyRoutes(SYNC_ROUTES, async () =>
      (await import("./sync-api.js")).syncApiRoutes({
        db,
        service,
        log,
        limiter,
        ...(files === undefined ? {} : { files }),
      }),
    ),
    // Sync keys and links to other installs (T-162c3, D-488): system managers only.
    ...lazyRoutes(SYNC_LINK_ROUTES, async () =>
      (await import("./sync-links-api.js")).syncLinkApiRoutes({
        db,
        service,
        log,
        signedIn,
        ...(options.syncLinks?.keyring === undefined ? {} : { keyring: options.syncLinks.keyring }),
        ...(options.syncLinks?.env === undefined ? {} : { env: options.syncLinks.env }),
        ...(options.syncLinks?.transport === undefined
          ? {}
          : { transport: options.syncLinks.transport }),
      }),
    ),
    // Fonts for printed forms (S-127d, D-840): system managers only.
    ...lazyRoutes(PRINTED_FONTS_ROUTES, async () =>
      (await import("./printed-fonts-api.js")).printedFontsApiRoutes({
        log,
        signedIn,
        filesDir: options.files?.dir,
      }),
    ),
    // The install's portal (T-161, D-489): system managers only.
    ...lazyRoutes(PORTAL_ROUTES, async () =>
      (await import("./portal-api.js")).portalApiRoutes({ service, log, signedIn }),
    ),
    // Read-only API keys (T-162b1, D-350): system managers only.
    ...lazyRoutes(API_KEY_ROUTES, async () =>
      (await import("./api-keys-api.js")).apiKeyApiRoutes({ service, log, signedIn }),
    ),
    // Ready-made profiles by kind of collection (T-177, D-481).
    ...lazyRoutes(PROFILE_ROUTES, async () =>
      (await import("./profiles-api.js")).profileApiRoutes({ service, log, signedIn }),
    ),
    // Saved reports (T-143b, D-326).
    ...lazyRoutes(SAVED_REPORT_ROUTES, async () =>
      (await import("./saved-reports-api.js")).savedReportApiRoutes({ service, log, signedIn }),
    ),
    // EAC-CPF import into a draft agent (T-136b, D-302).
    ...lazyRoutes(EAC_CPF_IMPORT_ROUTES, async () =>
      (await import("./eac-cpf-import-api.js")).eacCpfImportApiRoutes({ service, log, signedIn }),
    ),
    // Staff MODS download and import (S-491b).
    ...lazyRoutes(MODS_ROUTES, async () =>
      (await import("./mods-api.js")).modsApiRoutes({ service, log, signedIn }),
    ),
    // Spreadsheet import, checked first (T-116, D-378).
    // MARC import of books (T-149c, D-477).
    ...lazyRoutes(BOOK_IMPORT_ROUTES, async () =>
      (await import("./book-import-api.js")).bookImportApiRoutes({ service, log, signedIn }),
    ),
    ...lazyRoutes(SPREADSHEET_IMPORT_ROUTES, async () =>
      (await import("./spreadsheet-import-api.js")).spreadsheetImportApiRoutes({
        service,
        log,
        signedIn,
        servingMode: options.toolSetting?.servingMode,
      }),
    ),
    // The PastPerfect import (S-554, D-720): system managers only.
    ...lazyRoutes(PASTPERFECT_IMPORT_ROUTES, async () =>
      (await import("./pastperfect-import-api.js")).pastPerfectImportApiRoutes({
        service,
        log,
        signedIn,
        servingMode: options.toolSetting?.servingMode,
      }),
    ),
    // The Omeka S import (T-099b, D-528): system managers only.
    // Imports kept for the host's background job (S-1468): asked for here when
    // the process ends with its answer, and seen and stopped wherever they are.
    ...lazyRoutes(OMEKA_IMPORT_ROUTES, async () =>
      (await import("./omeka-import-api.js")).omekaImportApiRoutes({
        service,
        log,
        signedIn,
        omekaDir: options.omekaImport?.dir,
        folderProblem: options.omekaImport?.problem,
        queue: await keptImports(),
        ...(options.holdImport === undefined ? {} : { hold: options.holdImport }),
        watchSession,
        ...(options.files === undefined ? {} : { files: options.files }),
        ...(options.omekaImport?.read === undefined ? {} : { read: options.omekaImport.read }),
      }),
    ),
    // The newspaper batch import (T-118b2, D-614): system and site managers.
    ...lazyRoutes(NEWSPAPER_IMPORT_ROUTES, async () =>
      (await import("./newspaper-import-api.js")).newspaperImportApiRoutes({
        service,
        log,
        signedIn,
        newspaperDir: options.newspaperImport?.dir,
        folderProblem: options.newspaperImport?.problem,
        queue: await keptImports(),
        ...(options.holdImport === undefined ? {} : { hold: options.holdImport }),
        ...(options.files === undefined ? {} : { files: options.files }),
      }),
    ),
    // Files only from Omeka S, as scans of the item being edited (T-121a, D-529).
    ...lazyRoutes(OMEKA_FILES_ROUTES, async () =>
      (await import("./omeka-files-api.js")).omekaFilesApiRoutes({
        service,
        log,
        signedIn,
        ...(options.files === undefined ? {} : { files: options.files }),
        ...(options.omekaImport?.get === undefined ? {} : { get: options.omekaImport.get }),
        ...(options.omekaImport?.sleep === undefined ? {} : { sleep: options.omekaImport.sleep }),
      }),
    ),
    // Inventory checks (T-148a, D-501).
    ...lazyRoutes(INVENTORY_ROUTES, async () =>
      (await import("./inventories-api.js")).inventoryApiRoutes({ service, log, signedIn }),
    ),
    // Saved sets of records (T-147a, D-353).
    ...lazyRoutes(RECORD_SET_ROUTES, async () =>
      (await import("./record-sets-api.js")).recordSetApiRoutes({
        service,
        log,
        signedIn,
        servingMode: options.toolSetting?.servingMode,
      }),
    ),
    // The pictures on an authority's card (S-2880, D-1440).
    ...lazyRoutes(MAIN_PICTURE_ROUTES, async () =>
      (await import("./main-pictures-api.js")).mainPictureApiRoutes({ service, log, signedIn }),
    ),
    // People tagged in a photo (T-195, D-471).
    ...lazyRoutes(PHOTO_TAG_ROUTES, async () =>
      (await import("./photo-tags-api.js")).photoTagApiRoutes({ service, log, signedIn }),
    ),
    // Old maps laid over today's (T-215, D-1465).
    ...lazyRoutes(OLD_MAP_ROUTES, async () =>
      (await import("./old-maps-api.js")).oldMapApiRoutes({ service, log, signedIn }),
    ),
    // The Sites screen, and asking for a site to be deleted (S-3340, S-3350).
    ...lazyRoutes(MANAGED_SITE_ROUTES, async () =>
      (await import("./sites-managed-api.js")).managedSiteApiRoutes({
        service,
        log,
        signedIn,
        paths: options.pathSites,
      }),
    ),
    // Messages from the public about an item (T-196a).
    ...lazyRoutes(ITEM_MESSAGE_ROUTES, async () =>
      (await import("./item-messages-api.js")).itemMessageApiRoutes({
        service,
        log,
        signedIn,
        reply: options.itemMessages?.reply,
      }),
    ),
    // Custom working stages beside the publishing states (T-193, D-470).
    ...lazyRoutes(WORK_STAGE_ROUTES, async () =>
      (await import("./work-stages-api.js")).workStageApiRoutes({ service, log, signedIn }),
    ),
    // "Check my setup" (T-189, D-407).
    ...lazyRoutes(SETUP_ROUTES, async () =>
      (await import("./setup-api.js")).setupApiRoutes(options.setup ?? {}, {
        db,
        service,
        log,
        signedIn,
      }),
    ),
    // Collection assessments (T-134, D-405).
    ...lazyRoutes(ASSESSMENT_ROUTES, async () =>
      (await import("./assessments-api.js")).assessmentApiRoutes({ service, log, signedIn }),
    ),
    // Damage and loss (S-628, D-673).
    ...lazyRoutes(INCIDENT_ROUTES, async () =>
      (await import("./incidents-api.js")).incidentApiRoutes({ service, log, signedIn }),
    ),
    // Rights records (S-629, D-710).
    ...lazyRoutes(RIGHTS_ROUTES, async () =>
      (await import("./rights-records-api.js")).rightsApiRoutes({
        service,
        log,
        signedIn,
        remind: options.dates?.remind,
      }),
    ),
    // Reproductions (S-630, D-711).
    ...lazyRoutes(REPRODUCTION_ROUTES, async () =>
      (await import("./reproductions-api.js")).reproductionApiRoutes({ service, log, signedIn }),
    ),
    // Entry terms, signatures and returns due (S-631, D-712).
    ...lazyRoutes(MOVEMENT_SIGNATURE_ROUTES, async () =>
      (await import("./movement-signatures-api.js")).movementSignatureApiRoutes({
        service,
        log,
        signedIn,
        remind: options.dates?.remind,
      }),
    ),
    // The people a site names in public (T-201, D-730).
    ...lazyRoutes(PERSONNEL_ROUTES, async () =>
      (await import("./personnel-api.js")).personnelApiRoutes({ service, log, signedIn }),
    ),
    // Tickets (S-3310, D-1502).
    ...lazyRoutes(STAFF_TICKET_ROUTES, async () =>
      (await import("./staff-tickets-api.js")).staffTicketsApiRoutes({ service, log, signedIn }),
    ),
    // Messages between them (S-3300, D-1501).
    ...lazyRoutes(STAFF_MESSAGE_ROUTES, async () =>
      (await import("./staff-messages-api.js")).staffMessagesApiRoutes({
        service,
        log,
        signedIn,
      }),
    ),
    // The people who sign in, for each other (S-3170, D-1500).
    ...lazyRoutes(STAFF_DIRECTORY_ROUTES, async () =>
      (await import("./staff-directory-api.js")).staffDirectoryApiRoutes({
        service,
        log,
        signedIn,
      }),
    ),
    // The media browser (S-2810).
    ...lazyRoutes(SITE_PICTURE_ROUTES, async () =>
      (await import("./site-pictures-api.js")).sitePictureApiRoutes({ service, log, signedIn }),
    ),
    // Emergency planning (S-627, D-672).
    ...lazyRoutes(EMERGENCY_ROUTES, async () =>
      (await import("./emergency-api.js")).emergencyApiRoutes({ service, log, signedIn }),
    ),
    // Recurring care (S-555, D-670).
    ...lazyRoutes(CARE_ROUTES, async () =>
      (await import("./care-api.js")).careApiRoutes({
        service,
        log,
        signedIn,
        remind: options.care?.remind,
      }),
    ),
    // Documentation plans, collections reviews and audits (S-633, D-680).
    ...lazyRoutes(DOCUMENTATION_ROUTES, async () =>
      (await import("./documentation-api.js")).documentationApiRoutes({ service, log, signedIn }),
    ),
    // Records printed as sheets, cards or a list (S-557).
    ...lazyRoutes(RECORD_SHEET_ROUTES, async () =>
      (await import("./record-sheets-api.js")).recordSheetApiRoutes({ service, log, signedIn }),
    ),
    // Reports shared outside Oculus, and the pages their links open (T-176b2, D-681).
    ...lazyRoutes(REPORT_SHARE_ROUTES, async () =>
      (await import("./report-shares-api.js")).reportShareApiRoutes({
        service,
        db,
        log,
        signedIn,
        origin: options.sharedReportOrigin,
      }),
    ),
    // A reader's reply to one (T-176c, D-682): a form post with photographs.
    {
      method: "POST",
      path: "/shared-report/:token/reply",
      form: true,
      formFiles: true,
      upload: { maxBytes: REPORT_REPLY_POST_BYTES },
      handler: async (request) =>
        (await import("./report-shares-api.js")).postReportReply(
          { service, db, origin: options.sharedReportOrigin },
          request,
        ),
    },
    // Partner collections (T-216, D-1470).
    ...lazyRoutes(PARTNER_ROUTES, async () =>
      (await import("./partners-api.js")).partnerApiRoutes({ service, log, signedIn }),
    ),
    // Uses of the collection (S-616, D-649).
    ...lazyRoutes(COLLECTION_USE_ROUTES, async () =>
      (await import("./collection-uses-api.js")).collectionUseApiRoutes({
        service,
        log,
        signedIn,
      }),
    ),
    // Visitor groups and cultural protocols (T-172d, D-507).
    ...lazyRoutes(PROTOCOL_ROUTES, async () =>
      (await import("./protocols-api.js")).protocolApiRoutes({
        service,
        log,
        signedIn,
        visitorMail: options.mailAvailable === true,
        ...(options.assistant?.keyring === undefined ? {} : { keyring: options.assistant.keyring }),
        ...(options.visitorAddress === undefined ? {} : { visitorAddress: options.visitorAddress }),
      }),
    ),
    // TK and BC Labels on records (T-173d).
    ...lazyRoutes(LABEL_ROUTES, async () =>
      (await import("./labels-api.js")).labelApiRoutes({ service, log, signedIn }),
    ),
    // Community records and their invitations (T-174, D-661).
    ...lazyRoutes(COMMUNITY_RECORD_ROUTES, async () =>
      (await import("./community-records-api.js")).communityRecordApiRoutes({
        service,
        log,
        signedIn,
        db,
        ...(options.deedFormLinks?.siteOrigin === undefined
          ? {}
          : { siteOrigin: options.deedFormLinks.siteOrigin }),
        ...(options.communityInvitations?.deliver === undefined
          ? {}
          : { deliver: options.communityInvitations.deliver }),
      }),
    ),
    // A record's file in pieces (S-3110), for one the host won't take in one request.
    ...lazyRoutes(filePiecesRoutes(pieceBytes), async () =>
      (await import("./file-pieces-api.js")).filePiecesApiRoutes({
        service,
        log,
        signedIn,
        files,
        pieceBytes,
      }),
    ),
    // The NAGPRA switch and mark (T-171b1, D-602).
    // With the consultation file routes (T-171d2), at this server's upload limit.
    ...lazyRoutes(
      [
        ...NAGPRA_ROUTES,
        ...([
          { method: "POST", path: NAGPRA_FILES, upload: { maxBytes: uploadLimit } },
          { method: "DELETE", path: `${NAGPRA_FILES}/:fileId` },
          { method: "GET", path: `${NAGPRA_FILES}/:fileId/content` },
          { method: "GET", path: `${NAGPRA_FILES}/:fileId/view` },
        ] as const),
      ],
      async () =>
        (await import("./nagpra-api.js")).nagpraApiRoutes({
          service,
          log,
          signedIn,
          receiveUpload,
          uploadLimit,
          countedDownload,
        }),
    ),
    // A Local Contexts Hub project's Labels, for staff to look over (T-173c, D-601).
    ...lazyRoutes(LOCAL_CONTEXTS_ROUTES, async () =>
      (await import("./local-contexts-api.js")).localContextsApiRoutes({
        log,
        signedIn,
        ...(options.localContexts === undefined ? {} : { hub: options.localContexts }),
      }),
    ),
    // Volunteer transcription for staff (T-140d1, D-504).
    ...lazyRoutes(HANDWRITING_ROUTES, async () =>
      (await import("./handwriting-api.js")).handwritingApiRoutes({ service, log, signedIn }),
    ),
    ...lazyRoutes(TRANSCRIPTION_ROUTES, async () =>
      (await import("./transcriptions-api.js")).transcriptionApiRoutes({
        service,
        log,
        signedIn,
      }),
    ),
    // Conservation treatments (T-170a, D-466).
    ...lazyRoutes(TREATMENT_ROUTES, async () =>
      (await import("./treatments-api.js")).treatmentApiRoutes({
        service,
        log,
        signedIn,
        remind: options.insurance?.remind,
      }),
    ),
    // Loan agreements, loans due back and their reminders (S-472, D-690).
    ...lazyRoutes(LOAN_PAPER_ROUTES, async () =>
      (await import("./loan-papers-api.js")).loanPaperApiRoutes({
        service,
        log,
        signedIn,
        remind: options.loans?.remind,
      }),
    ),
    // What is due a second look, and what objects are booked for (S-634, D-694).
    ...lazyRoutes(SPECTRUM_CHECK_ROUTES, async () =>
      (await import("./spectrum-checks-api.js")).spectrumCheckApiRoutes({ service, log, signedIn }),
    ),
    // Staff notifications (T-202, D-820).
    ...lazyRoutes(NOTIFICATION_ROUTES, async () =>
      (await import("./notifications-api.js")).notificationApiRoutes({
        service,
        log,
        signedIn,
        ...(options.updates === undefined ? {} : { updates: options.updates }),
        ...(options.mailAvailable === undefined ? {} : { mailAvailable: options.mailAvailable }),
        secondLocation: () => secondLocationSet(options.secondLocationEnv),
      }),
    ),
    // Unfinished wizards (T-179, D-385).
    ...lazyRoutes(WIZARD_DRAFT_ROUTES, async () =>
      (await import("./wizard-drafts-api.js")).wizardDraftApiRoutes({ service, log, signedIn }),
    ),
    // Merging authorities, and undoing a merge (T-138d1, D-315).
    ...lazyRoutes(AUTHORITY_MERGE_ROUTES, async () =>
      (await import("./authority-merge-api.js")).authorityMergeApiRoutes({
        service,
        log,
        signedIn,
      }),
    ),
    ...authorityLookupApiRoutes({
      log,
      signedIn,
      ...(options.authorityLookups === undefined ? {} : { lookups: options.authorityLookups }),
    }),
    {
      method: "GET",
      path: "/api/templates",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listTemplates(context);
        return answer(result, reply, (value) => ({ templates: value }));
      }),
    },
    {
      method: "GET",
      path: "/api/templates/:key",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const version = queryNumber(request, "version", 2 ** 31 - 2);
        const result = await service.readTemplate(context, request.params.key ?? "", version);
        return answer(result, reply, (value) => {
          reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    {
      method: "PUT",
      path: "/api/templates/:key",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["template", "confirm", "confirmPublished", "confirmPublishedCount"],
          reply,
        );
        if (extra) return extra;
        // A template can make staff-only fields public on every published
        // record, or take records off the public sites (S-060a).
        recentSignIn(session);
        const template = body.template;
        const key = request.params.key;
        if (typeof template !== "object" || template === null || Array.isArray(template)) {
          throw new Refusal(400, "bad_body");
        }
        const named = (template as Record<string, unknown>).key;
        if (named !== undefined && named !== key) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [issue(["template", "key"], "wrong_key", "The template's key is the path's.")],
          };
        }
        const result = await service.saveTemplate(
          context,
          { ...(template as Record<string, unknown>), key },
          {
            expectedVersion: precondition === "new" ? 0 : Number(precondition.tag),
            ...(body.confirm === undefined ? {} : { confirm: body.confirm }),
            ...(body.confirmPublished === undefined
              ? {}
              : { confirmPublished: body.confirmPublished }),
            ...(body.confirmPublishedCount === undefined
              ? {}
              : { confirmPublishedCount: body.confirmPublishedCount }),
          },
        );
        return answer(result, reply, (value) => {
          if (precondition === "new") reply.status(201);
          reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    // The built-in presets a template can start from (T-137b, D-292): what
    // the Templates screen offers. Plain, organization-free data.
    {
      method: "GET",
      path: "/api/template-presets",
      handler: signedIn("read", false, async (_request, _reply, { context }) => {
        // Anyone who may read templates (the same check as GET /api/templates).
        const allowed = await service.listTemplates(context);
        if (!allowed.ok) return answer(allowed, _reply, () => ({}));
        return {
          presets: STANDARD_PRESETS.map((p) => ({
            key: p.key,
            label: p.label,
            description: p.description ?? "",
            appliesTo: p.appliesTo,
            fields: p.fields.length,
          })),
        };
      }),
    },
    // A new template from a preset, with its Dublin Core mapping (T-137b):
    // those who may change definitions, a new key only.
    {
      method: "POST",
      path: "/api/template-presets/:preset",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["key", "label"], reply);
        if (extra) return extra;
        // As any template save (S-060a).
        recentSignIn(session);
        const result = await service.createTemplateFromPreset(context, {
          preset: request.params.preset ?? "",
          key: body.key,
          ...(body.label === undefined ? {} : { label: body.label }),
        });
        return answer(result, reply, (value) => {
          reply.status(201);
          reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    // The Omeka details in a template's records' staff notes (S-183, D-281):
    // the plan (nothing written), then the move from the plan's version.
    // System managers only (the service checks `catalog.definitions`).
    {
      method: "GET",
      path: "/api/templates/:key/omeka-details",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.planOmekaDetails(context, {
          templateKey: request.params.key ?? "",
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/templates/:key/omeka-details",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["expectedTemplateVersion", "records"], reply);
        if (extra) return extra;
        // It adds public fields and shows values on published records (S-060a).
        recentSignIn(session);
        const result = await moveOmekaDetails(service, context, {
          templateKey: request.params.key ?? "",
          expectedTemplateVersion: body.expectedTemplateVersion,
          records: body.records,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    // The starter template's link fields for an organization set up before
    // them (S-371b, D-371): the plan (nothing written), then adding them
    // from the plan's version. Those who may change definitions.
    {
      method: "GET",
      path: "/api/templates/:key/starter-links",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.planStarterLinks(context, {
          templateKey: request.params.key ?? "",
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/templates/:key/starter-links",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["expectedTemplateVersion"], reply);
        if (extra) return extra;
        // A definition change wants a recent sign-in (S-060a).
        recentSignIn(session);
        const result = await addStarterLinks(service, context, {
          templateKey: request.params.key ?? "",
          expectedTemplateVersion: body.expectedTemplateVersion,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    // Saving a record type (T-047b1, D-037): those who may change
    // definitions, from the version the edit started from (`If-Match: "v<n>"`,
    // or `If-None-Match: *` for a new key). A change of kind that strands
    // records answers 409 `confirmation_required` until `confirm` names it.
    {
      method: "PUT",
      path: "/api/record-types/:key",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["recordType", "confirm"], reply);
        if (extra) return extra;
        // As templates: a definition change wants a recent sign-in (S-060a).
        recentSignIn(session);
        const recordType = body.recordType;
        const key = request.params.key;
        if (typeof recordType !== "object" || recordType === null || Array.isArray(recordType)) {
          throw new Refusal(400, "bad_body");
        }
        const named = (recordType as Record<string, unknown>).key;
        if (named !== undefined && named !== key) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              issue(["recordType", "key"], "wrong_key", "The record type's key is the path's."),
            ],
          };
        }
        const result = await service.saveRecordType(
          context,
          { ...(recordType as Record<string, unknown>), key },
          {
            expectedVersion: precondition === "new" ? 0 : Number(precondition.tag),
            ...(body.confirm === undefined ? {} : { confirm: body.confirm }),
          },
        );
        return answer(result, reply, (value) => {
          if (precondition === "new") reply.status(201);
          reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    // A template's Dublin Core mapping (T-050b, D-096, D-012): read by anyone
    // who may read templates; saved by those who may change definitions,
    // with D-076's published-records confirmation.
    {
      method: "GET",
      path: "/api/templates/:key/dublin-core",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readDublinCoreMapping(context, request.params.key ?? "");
        return answer(result, reply, (value) => {
          if (value.version > 0) reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    {
      method: "PUT",
      path: "/api/templates/:key/dublin-core",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["mapping", "confirmPublished", "confirmPublishedCount"],
          reply,
        );
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.saveDublinCoreMapping(
          context,
          request.params.key ?? "",
          body.mapping,
          {
            expectedVersion: precondition === "new" ? 0 : Number(precondition.tag),
            ...(body.confirmPublished === undefined
              ? {}
              : { confirmPublished: body.confirmPublished }),
            // Past the list's limit, the count confirms instead (S-039).
            ...(body.confirmPublishedCount === undefined
              ? {}
              : { confirmPublishedCount: body.confirmPublishedCount }),
          },
        );
        return answer(result, reply, (value) => {
          if (precondition === "new") reply.status(201);
          reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    {
      method: "GET",
      path: "/api/identifier-types",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listIdentifierTypes(context);
        return answer(result, reply, (value) => ({ identifierTypes: value }));
      }),
    },
    {
      method: "PUT",
      path: "/api/identifier-types/:key",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const precondition = newOrMatch(request, TYPE_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          [
            "identifierType",
            "confirm",
            "confirmPublished",
            "confirmPublishedCount",
            "confirmDropped",
          ],
          reply,
        );
        if (extra) return extra;
        recentSignIn(session);
        const type = body.identifierType;
        const key = request.params.key;
        if (typeof type !== "object" || type === null || Array.isArray(type)) {
          throw new Refusal(400, "bad_body");
        }
        const named = (type as Record<string, unknown>).key;
        if (named !== undefined && named !== key) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [
              issue(
                ["identifierType", "key"],
                "wrong_key",
                "The identifier type's key is the path's.",
              ),
            ],
          };
        }
        const result = await service.saveIdentifierType(
          context,
          { ...(type as Record<string, unknown>), key },
          {
            expectedTag: precondition === "new" ? null : precondition.tag,
            ...(body.confirm === undefined ? {} : { confirm: body.confirm }),
            ...(body.confirmPublished === undefined
              ? {}
              : { confirmPublished: body.confirmPublished }),
            // Past the list's limit, the count confirms instead (S-118, as S-039).
            ...(body.confirmPublishedCount === undefined
              ? {}
              : { confirmPublishedCount: body.confirmPublishedCount }),
            ...(body.confirmDropped === undefined ? {} : { confirmDropped: body.confirmDropped }),
          },
        );
        return answer(result, reply, (value) => {
          if (precondition === "new") reply.status(201);
          reply.header("etag", `"t-${value.tag}"`);
          return value;
        });
      }),
    },
    // Custom roles (T-041a, D-036, D-121): system managers only (the
    // service refuses everyone else), with a recent sign-in for changes.
    {
      method: "GET",
      path: "/api/custom-roles",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listCustomRoles(context);
        return answer(result, reply, (views) => ({
          roles: views.map((v) => ({ ...v.role, grants: v.grants })),
        }));
      }),
    },
    {
      method: "GET",
      path: "/api/custom-roles/history",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.customRoleHistory(context);
        return answer(result, reply, (events) => ({ events }));
      }),
    },
    {
      method: "GET",
      path: "/api/custom-roles/:key/holders",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.customRoleHolders(context, request.params.key ?? "");
        return answer(result, reply, (holders) => ({ holders }));
      }),
    },
    {
      method: "PUT",
      path: "/api/custom-roles/:key",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["role", "confirm", "confirmHolders"], reply);
        if (extra) return extra;
        const role = body.role;
        const key = request.params.key ?? "";
        if (typeof role !== "object" || role === null || Array.isArray(role)) {
          throw new Refusal(400, "bad_body");
        }
        const named = (role as Record<string, unknown>).key;
        if (named !== undefined && named !== key) {
          reply.status(422);
          return {
            error: "invalid",
            issues: [issue(["role", "key"], "wrong_key", "The role's key is the path's.")],
          };
        }
        recentSignIn(session);
        const result = await service.saveCustomRole(
          context,
          { ...(role as Record<string, unknown>), key },
          {
            expectedVersion: precondition === "new" ? 0 : Number(precondition.tag),
            ...(body.confirm === undefined ? {} : { confirm: body.confirm }),
            ...(body.confirmHolders === undefined ? {} : { confirmHolders: body.confirmHolders }),
          },
        );
        return answer(result, reply, (value) => {
          if (precondition === "new") reply.status(201);
          reply.header("etag", `"v${String(value.role.version)}"`);
          return { role: { ...value.role, grants: value.grants } };
        });
      }),
    },
    {
      method: "POST",
      path: "/api/custom-roles/:key/delete",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const expectedVersion = ifMatchVersion(request);
        const read = optionalBody(request, ["moveTo", "confirmHolders", "confirm"], reply);
        if ("error" in read) return read;
        recentSignIn(session);
        const result = await service.deleteCustomRole(context, request.params.key ?? "", {
          expectedVersion,
          ...(read.body.moveTo === undefined ? {} : { moveTo: read.body.moveTo }),
          ...(read.body.confirmHolders === undefined
            ? {}
            : { confirmHolders: read.body.confirmHolders }),
          // The sensitive permissions the holders gain by the move (T-041a's
          // review: the service asks for them, and the route refused the answer).
          ...(read.body.confirm === undefined ? {} : { confirm: read.body.confirm }),
        });
        return answer(result, reply, (value) => value);
      }),
    },
    // System settings (T-048a, D-087): the sign-in rules are system managers'
    // only, and sites a site manager's own too (S-3340, D-1505; the service
    // refuses everyone else). Making or
    // renaming a site and changing the rules also need a recent sign-in
    // (the T-041 review, D-072), checked here from the session.
    {
      method: "POST",
      path: "/api/sites",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["organizationId", "name", "publicPath"], reply);
        if (extra) return extra;
        recentSignIn(session);
        await recentForSiteManager(context, session);
        const result = await service.createSite(context, body, {
          fixed: options.pathSites?.fixed ?? [],
          starter: true,
          suggest: options.pathSites !== undefined,
        });
        return answer(result, reply, (site) => {
          reply.status(201);
          return { site };
        });
      }),
    },
    // Sites' public path names on shared hosting (S-197, D-289): every
    // site's, for system managers, with where the names go (`base`, null
    // when this install serves no path sites) and the settings file's own.
    {
      method: "GET",
      path: "/api/sites/public-paths",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listSitePublicPaths(context);
        return answer(result, reply, (paths) => ({
          base: options.pathSites?.base ?? null,
          paths,
          fixed: options.pathSites?.fixed ?? [],
        }));
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/public-path",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["organizationId", "publicPath"], reply);
        if (extra) return extra;
        recentSignIn(session);
        await recentForSiteManager(context, session);
        const result = await service.setSitePublicPath(
          context,
          { ...body, siteId: request.params.id ?? "" },
          { fixed: options.pathSites?.fixed ?? [] },
        );
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["organizationId", "name"], reply);
        if (extra) return extra;
        recentSignIn(session);
        await recentForSiteManager(context, session);
        const result = await service.renameSite(context, {
          ...body,
          siteId: request.params.id ?? "",
        });
        return answer(result, reply, (site) => ({ site }));
      }),
    },
    // A site's public access (T-080f4, D-152): open, password or restricted,
    // for the site's managers and system managers (the service decides; any
    // other site answers as missing). A change needs a recent sign-in and
    // starts from the version read (If-None-Match: * when never set).
    {
      method: "GET",
      path: "/api/sites/:id/public-access",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSitePublicAccess(context, request.params.id ?? "");
        return answer(result, reply, (value) => {
          if (value.version > 0) reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:id/public-access",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["access"], reply);
        if (extra) return extra;
        // Whoever may change it, site managers included, must have entered
        // their password in the last 10 minutes (D-152); anyone else gets
        // the missing site's 404 first, never a prompt to sign in again.
        const may = await service.readSitePublicAccess(context, request.params.id ?? "");
        if (!may.ok) return answer(may, reply, () => ({}));
        if (!session.recentlyAuthenticated) throw new Refusal(403, "reauthentication_required");
        const result = await service.setSitePublicAccess(
          context,
          request.params.id ?? "",
          body.access,
          { expectedVersion: precondition === "new" ? 0 : Number(precondition.tag) },
        );
        return answer(result, reply, (value) => {
          reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    // The public Subjects counts' staff view (S-038, D-106): when they were
    // made and how many public records were left out and why. For system
    // managers and the site's managers; any other site is not found.
    {
      method: "GET",
      path: "/api/sites/:id/public-subjects",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const siteId = request.params.id ?? "";
        const access = await service.myAccess(context);
        if (!access.ok) return answer(access, reply, () => ({}));
        const manages =
          access.value.systemManager ||
          access.value.grants.some(
            (g) =>
              // By permission, never the role's name (D-072): a custom role
              // holding site.settings counts (T-041a's review).
              grantPermissions(g).includes("site.settings") &&
              g.scope === null &&
              (g.siteId === null || g.siteId === siteId),
          );
        if (!manages) throw new Refusal(403, "not_permitted");
        const status = await options.publicSubjects?.statusNow(context.organizationId, siteId);
        if (status === undefined) throw new Refusal(404, "not_found");
        return status;
      }),
    },
    // Virus scanning (S-040, D-113): whether a scanner is set up and the
    // organization's files by scan state; and scanning them all again (after
    // the scanner's signatures were updated), which needs a recent sign-in.
    // System managers only (the service refuses everyone else).
    {
      method: "GET",
      path: "/api/system/file-scans",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.fileScanStatus(context);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/system/file-scans/rescan",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, [], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.rescanFiles(context);
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
        }
        return answer(result, reply, (value) => value);
      }),
    },
    // Digital preservation (T-144b1, D-543): the Formats report, and asking
    // for every content to be identified again. System managers only (the
    // service refuses everyone else).
    {
      method: "GET",
      path: "/api/system/preservation/formats",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.formatReport(context);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "GET",
      path: "/api/system/preservation/fixity",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.fixityReport(context);
        // The second location as the server finds it now (T-144b7), never its path.
        const env = options.secondLocationEnv;
        let secondLocation: Record<string, unknown> = { state: "not_set" };
        if (env !== undefined && result.ok) {
          const { secondLocation: check } = await import("./second-location.js");
          const { anySecondCopies } = await import("@oculus/db/on-demand");
          const hasCopies = await anySecondCopies(options.db);
          const { bucketLocation, bucketSettings } = await import("./second-bucket.js");
          // A bucket (S-542b) as the copy pass sees it; else the folder.
          const place =
            bucketSettings(env).state === "not_set"
              ? await check(env, { hasCopies })
              : await bucketLocation(env, { hasCopies }).then((b) =>
                  b.state === "ready" ? { state: "ready" as const, sameDisk: false } : b,
                );
          // As the copy pass sees it: a lost mark with copies recorded is said.
          secondLocation =
            place.state === "ready"
              ? { state: "ready", sameDisk: place.sameDisk }
              : place.state === "problem"
                ? { state: "problem", problem: place.problem }
                : { state: "not_set" };
        }
        return answer(result, reply, (value) => ({
          ...value,
          secondLocation,
          ...(options.mailAvailable === undefined ? {} : { mailAvailable: options.mailAvailable }),
        }));
      }),
    },
    // "I've looked at these" (S-596, D-783): takes the banner down for every
    // system manager; the files stay listed until they check right.
    {
      method: "POST",
      path: "/api/system/preservation/fixity/seen",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["until"], reply);
        if (extra) return extra;
        const result = await service.markFixityFailuresSeen(context, { until: body.until });
        return answer(result, reply, (value) => value);
      }),
    },
    // The preservation settings page (S-597, D-784): the schedule, the cron
    // lines and when each last ran, and where copies go. System managers only.
    {
      method: "GET",
      path: "/api/system/preservation/settings",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const schedule = await service.preservationSchedule(context);
        if (!schedule.ok) return answer(schedule, reply, () => ({}));
        const jobs = await options.preservationJobs?.();
        const { readOffsiteSettings, readOffsiteState } = await import("@oculus/db/on-demand");
        const offsite = await readOffsiteSettings(options.db, context.organizationId);
        const state = await readOffsiteState(options.db, context.organizationId);
        return {
          schedule: schedule.value,
          jobs: jobs ?? null,
          secondLocation: await secondLocationSet(options.secondLocationEnv),
          offsite: { enabled: offsite.enabled, problem: state.problem },
        };
      }),
    },
    {
      method: "PUT",
      path: "/api/system/preservation/settings",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["fixityDays", "backfillPace", "copyPace", "version"], reply);
        if (extra) return extra;
        const result = await service.savePreservationSchedule(context, {
          fixityDays: body.fixityDays,
          backfillPace: body.backfillPace,
          copyPace: body.copyPace,
          version: body.version,
        });
        if (!result.ok && result.issues.some((i) => i.code === "conflict")) {
          throw new Refusal(409, "conflict");
        }
        return answer(result, reply, (value) => value);
      }),
    },
    // Storage health (S-595, D-782): the counts over every stored file, and
    // the files behind each, for system managers.
    {
      method: "GET",
      path: "/api/system/preservation/health",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const second = await secondLocationSet(options.secondLocationEnv);
        const result = await service.storageHealth(context, second);
        return answer(result, reply, (value) => ({ ...value, secondLocation: second }));
      }),
    },
    {
      method: "GET",
      path: "/api/system/preservation/health/files",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const after = queryText(request, "after");
        const result = await service.storageHealthFiles(
          context,
          await secondLocationSet(options.secondLocationEnv),
          { list: queryText(request, "list"), ...(after === undefined ? {} : { after }) },
        );
        return answer(result, reply, (value) => value);
      }),
    },
    // Usage statistics (T-151, D-631): a site's counts for its managers, or their CSV.
    {
      method: "GET",
      path: "/api/sites/:siteId/statistics",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const format = queryText(request, "format");
        if (format !== undefined && format !== "csv") throw new Refusal(400, "bad_query");
        const result = await service.usageStatistics(context, {
          siteId: request.params.siteId ?? "",
          from: queryText(request, "from"),
          to: queryText(request, "to"),
          unit: queryText(request, "unit") ?? "month",
        });
        if (format === "csv" && result.ok) {
          const bytes = new TextEncoder().encode(usageCsv(result.value));
          return fileReply({
            body: bytes,
            size: bytes.byteLength,
            mediaType: "text/csv",
            fileName: `statistics-${result.value.from}-to-${result.value.to}.csv`,
            disposition: "attachment",
          });
        }
        return answer(result, reply, (value) => value);
      }),
    },
    // A site's broken links (T-209c, D-1101), for its managers.
    {
      method: "GET",
      path: "/api/sites/:siteId/broken-links",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.siteBrokenLinks(context, request.params.siteId ?? "");
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:siteId/broken-links/check",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.checkSiteLinks(context, request.params.siteId ?? "");
        return answer(result, reply, (value) => value);
      }),
    },
    // One mended where it is listed, in the draft (S-2860): the list then says so.
    {
      method: "POST",
      path: "/api/sites/:siteId/broken-links/fix",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["place", "kind", "target", "to"], reply);
        if (extra) return extra;
        const siteId = request.params.siteId ?? "";
        const { fixBrokenLink } = await import("./broken-link-fix.js");
        const fixed = await fixBrokenLink(service, context, siteId, body);
        if (!fixed.ok) return refused(fixed, reply, log);
        return answer(await service.siteBrokenLinks(context, siteId), reply, (value) => value);
      }),
    },
    // Addresses people tried that found nothing (S-2860): counts, never who.
    {
      method: "GET",
      path: "/api/sites/:siteId/missed-addresses",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.siteMissedAddresses(context, request.params.siteId ?? "");
        return answer(result, reply, (addresses) => ({ addresses }));
      }),
    },
    {
      method: "POST",
      path: "/api/sites/:siteId/missed-addresses/ignore",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["address", "ignore"], reply);
        if (extra) return extra;
        const result = await service.ignoreSiteAddress(
          context,
          request.params.siteId ?? "",
          body.address,
          body.ignore,
        );
        return answer(result, reply, (addresses) => ({ addresses }));
      }),
    },
    // Visitor analytics and heatmaps (T-203, D-970), for a site's managers.
    {
      method: "GET",
      path: "/api/sites/:siteId/insights",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const format = queryText(request, "format");
        if (format !== undefined && format !== "csv") throw new Refusal(400, "bad_query");
        const result = await service.siteInsights(context, {
          siteId: request.params.siteId ?? "",
          from: queryText(request, "from"),
          to: queryText(request, "to"),
        });
        if (format === "csv" && result.ok) {
          const bytes = new TextEncoder().encode(insightsCsv(result.value));
          return fileReply({
            body: bytes,
            size: bytes.byteLength,
            mediaType: "text/csv",
            fileName: `visitors-${result.value.from}-to-${result.value.to}.csv`,
            disposition: "attachment",
          });
        }
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "DELETE",
      path: "/api/sites/:siteId/insights",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const result = await service.eraseSiteInsights(context, request.params.siteId ?? "");
        return answer(result, reply, () => ({ erased: true }));
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:siteId/heatmaps",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.siteHeatmaps(context, request.params.siteId ?? "");
        return answer(result, reply, (pages) => ({ pages }));
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:siteId/insight-settings",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.insightSettings(context, request.params.siteId ?? "");
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "PUT",
      path: "/api/sites/:siteId/insight-settings",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["counting", "heatmaps", "notice", "words", "keepDays", "googleId"],
          reply,
        );
        if (extra) return extra;
        const siteId = request.params.siteId ?? "";
        const result = await service.saveInsightSettings(context, siteId, body);
        return answer(result, reply, (value) => value);
      }),
    },
    // The Google Analytics measurement ID every site shares: system managers.
    {
      method: "PUT",
      path: "/api/system/google-analytics",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["googleId"], reply);
        if (extra) return extra;
        const result = await service.setSharedGoogleAnalytics(context, body.googleId ?? null);
        return answer(result, reply, (value) => value);
      }),
    },
    // Putting a damaged copy back from the other copy (S-542, D-623): a
    // system manager, with a recent sign-in; the other copy is read again
    // and found right before anything is written.
    {
      method: "POST",
      path: "/api/system/preservation/fixity/repair",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["sha256", "damaged"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const env = options.secondLocationEnv;
        const installId = options.files?.boundTo();
        let second: SecondStore | undefined;
        if (env !== undefined && installId !== undefined) {
          const { secondStoreForChecks } = await import("./second-copy-pass.js");
          second = await secondStoreForChecks(options.db, env, installId);
        }
        const result = await service.repairFixityCopy(context, {
          sha256: body.sha256,
          damaged: body.damaged,
          second,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/system/preservation/formats/identify-again",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, [], reply);
        if (extra) return extra;
        const result = await service.identifyFormatsAgain(context);
        return answer(result, reply, (value) => value);
      }),
    },
    // The format-risk registry and the at-risk report (S-590, D-770): system
    // managers only (the service refuses everyone else).
    {
      method: "GET",
      path: "/api/system/preservation/formats/registry",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.formatRegistry(context);
        // Which of the programs copies need this server has (S-592), never where.
        const { conversionTools } = await import("@oculus/core/normalization");
        const tools = Object.keys(conversionTools(options.secondLocationEnv ?? {}));
        return answer(result, reply, (value) => ({ ...value, tools }));
      }),
    },
    {
      // Which copies are made from a format (S-592, D-772); both null: Oculus's own rule.
      method: "POST",
      path: "/api/system/preservation/formats/rules",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["key", "master", "access"], reply);
        if (extra) return extra;
        const result = await service.setNormalizationRule(context, {
          key: body.key,
          master: body.master,
          access: body.access,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/system/preservation/formats/registry",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["key", "risk", "reason"], reply);
        if (extra) return extra;
        const result = await service.setFormatRisk(context, {
          key: body.key,
          risk: body.risk,
          reason: body.reason,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "GET",
      path: "/api/system/preservation/formats/files",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.filesAtRisk(context, {
          risk: queryText(request, "risk"),
          key: queryText(request, "key"),
          after: queryText(request, "after"),
        });
        return answer(result, reply, (value) => value);
      }),
    },
    // BagIt export (T-144b5, D-547): system managers only (the service
    // refuses everyone else). Changing the setting, asking for a bag and
    // downloading one also need the password entered in the last 10
    // minutes; a full bag's download also a two-step method in use (as a
    // backup's, D-285). Bags are built by the background job only.
    {
      method: "GET",
      path: "/api/system/preservation/bags",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const settings = await service.bagSettings(context);
        if (!settings.ok) return answer(settings, reply, () => ({}));
        const bags = await service.listBags(context);
        const partBytes = bagPartBytes();
        return answer(bags, reply, (list) => ({
          settings: settings.value,
          available: options.bags?.dir() !== undefined,
          partBytes,
          bags: list.map((bag) => ({
            ...bag,
            parts:
              bag.state === "done" && bag.bytes !== null
                ? Math.max(1, Math.ceil(bag.bytes / partBytes))
                : null,
          })),
        }));
      }),
    },
    {
      method: "PUT",
      path: "/api/system/preservation/bags/settings",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["fullBags", "version"], reply);
        if (extra) return extra;
        const may = await service.bagSettings(context);
        if (!may.ok) return answer(may, reply, () => ({}));
        if (!session.recentlyAuthenticated) throw new Refusal(403, "reauthentication_required");
        // Turning full bags on lets staff data leave in a file: only for
        // someone with a two-step method in use, as a full bag's download.
        const userId = context.actor.startsWith("user:") ? context.actor.slice(5) : "";
        if (
          body.fullBags === true &&
          !(isUserId(userId) && (await hasActiveSecondFactor(db, userId)))
        ) {
          throw new Refusal(403, "two_step_required");
        }
        const result = await service.saveBagSettings(context, {
          fullBags: body.fullBags,
          version: body.version,
        });
        if (!result.ok && result.issues.some((i) => i.code === "conflict")) {
          throw new Refusal(409, "conflict");
        }
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/system/preservation/bags",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["scope", "recordId", "siteId", "contents"], reply);
        if (extra) return extra;
        const may = await service.bagSettings(context);
        if (!may.ok) return answer(may, reply, () => ({}));
        if (!session.recentlyAuthenticated) throw new Refusal(403, "reauthentication_required");
        if (options.bags?.dir() === undefined) throw new Refusal(409, "bags_unavailable");
        const result = await service.askForBag(
          context,
          {
            scope: body.scope,
            recordId: body.recordId,
            siteId: body.siteId,
            contents: body.contents,
          },
          options.bags.siteOrigin,
        );
        if (!result.ok && result.issues.some((i) => i.code === "bag_in_progress")) {
          throw new Refusal(409, "bag_in_progress");
        }
        if (result.ok) reply.status(202);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // Checking a finished bag (S-593, D-773): asked for here, done by the
      // background job; the answer is on the list of bags.
      method: "POST",
      path: "/api/system/preservation/bags/:id/check",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, [], reply);
        if (extra) return extra;
        const result = await service.askToCheckBag(context, request.params.id ?? "");
        if (!result.ok) {
          const codes = new Set(result.issues.map((i) => i.code));
          if (codes.has("unknown_bag")) throw new Refusal(404, "not_found");
          for (const code of ["bag_not_ready", "check_in_progress"]) {
            if (codes.has(code)) throw new Refusal(409, code);
          }
        } else reply.status(202);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "GET",
      path: "/api/system/preservation/bags/:id/parts/:part",
      handler: signedIn("read", false, async (request, reply, { session, context }) => {
        const id = request.params.id ?? "";
        const partText = request.params.part ?? "";
        if (!/^[1-9][0-9]{0,5}$/.test(partText)) throw new Refusal(404, "not_found");
        const found = await service.bagToDownload(context, id, false);
        if (!found.ok) {
          if (found.issues.some((i) => i.code === "unknown_bag"))
            throw new Refusal(404, "not_found");
          if (found.issues.some((i) => i.code === "bag_not_ready")) {
            throw new Refusal(409, "bag_not_ready");
          }
          return answer(found, reply, () => ({}));
        }
        if (!session.recentlyAuthenticated) throw new Refusal(403, "reauthentication_required");
        const userId = context.actor.startsWith("user:") ? context.actor.slice(5) : "";
        if (
          found.value.contents === "full" &&
          !(isUserId(userId) && (await hasActiveSecondFactor(db, userId)))
        ) {
          throw new Refusal(403, "two_step_required");
        }
        const dir = options.bags?.dir();
        if (dir === undefined) throw new Refusal(409, "bags_unavailable");
        const partBytes = bagPartBytes();
        const part = Number(partText);
        const { bagPartCount, openBagPart } = await import("./bag-download.js");
        const opened = await openBagPart(dir, found.value.name, found.value.bytes, part, partBytes);
        try {
          // Logged once, when its first part starts going out.
          if (part === 1) {
            const logged = await service.bagToDownload(context, id, true);
            if (!logged.ok) throw new Refusal(409, "bag_not_ready");
          }
        } catch (error) {
          opened.ended();
          throw error;
        }
        return fileReply({
          fileName: partFileName(
            `${found.value.name}.tar`,
            part,
            bagPartCount(found.value.bytes, partBytes),
          ),
          mediaType: "application/octet-stream",
          disposition: "attachment",
          size: opened.length,
          body: opened.body,
          ended: opened.ended,
        });
      }),
    },
    // Two-way Archivematica (T-144b6, D-548): system managers only (the
    // service refuses everyone else). Saving the settings (they hold two
    // API keys) needs the password entered in the last 10 minutes and a
    // two-step method in use; sending a bag needs a recent sign-in, and a
    // full bag a two-step method too (as its download). The transfers are
    // made and followed by the background job only.
    {
      method: "GET",
      path: "/api/system/preservation/archivematica",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const transport = await import("./archivematica-transport.js");
        const env = options.archivematica?.env ?? {};
        const folder = transport.archivematicaFolderFor(env, context.organizationId);
        const settings = await service.archivematicaSettings(
          context,
          folder !== undefined && "dir" in folder,
          transport.hasOwnArchivematicaFolder(env),
        );
        if (!settings.ok) return answer(settings, reply, () => ({}));
        const before = await service.listBagsSentBefore(context);
        if (!before.ok) return answer(before, reply, () => ({}));
        const transfers = await service.listArchivematicaTransfers(context);
        return answer(transfers, reply, (list) => ({
          settings: settings.value,
          hosts: transport.archivematicaHosts(env),
          privateAllowed: (env[transport.ARCHIVEMATICA_PRIVATE_ENV] ?? "").trim() === "on",
          folderProblem:
            folder === undefined
              ? "folder_not_set"
              : "problem" in folder
                ? folder.problem
                : settings.value.folderShared
                  ? "folder_shared"
                  : null,
          // For the operator's setting of a folder of its own (S-540).
          organizationId: context.organizationId,
          ownFolder: folder?.own === true,
          sentBefore: before.value,
          transfers: list,
        }));
      }),
    },
    {
      method: "PUT",
      path: "/api/system/preservation/archivematica/settings",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          [
            "enabled",
            "dashboardUrl",
            "dashboardUser",
            "dashboardKey",
            "storageUrl",
            "storageUser",
            "storageKey",
            "locationUuid",
            "locationPath",
            "processingConfig",
            "version",
          ],
          reply,
        );
        if (extra) return extra;
        const may = await service.archivematicaSettings(context, false);
        if (!may.ok) return answer(may, reply, () => ({}));
        if (!session.recentlyAuthenticated) throw new Refusal(403, "reauthentication_required");
        const userId = context.actor.startsWith("user:") ? context.actor.slice(5) : "";
        if (!(isUserId(userId) && (await hasActiveSecondFactor(db, userId)))) {
          throw new Refusal(403, "two_step_required");
        }
        const keyring = options.archivematica?.keyring;
        if (keyring === undefined) throw new Refusal(503, "keys_unavailable");
        const transport = await import("./archivematica-transport.js");
        const hosts = transport.archivematicaHosts(options.archivematica?.env ?? {});
        const result = await service.saveArchivematicaSettings(
          context,
          {
            enabled: body.enabled,
            dashboardUrl: body.dashboardUrl,
            dashboardUser: body.dashboardUser,
            // An empty or left-out key keeps the saved one.
            ...(body.dashboardKey === undefined ||
            body.dashboardKey === "" ||
            body.dashboardKey === null
              ? {}
              : { dashboardKey: body.dashboardKey }),
            storageUrl: body.storageUrl,
            storageUser: body.storageUser,
            ...(body.storageKey === undefined || body.storageKey === "" || body.storageKey === null
              ? {}
              : { storageKey: body.storageKey }),
            locationUuid: body.locationUuid,
            locationPath: body.locationPath,
            processingConfig: body.processingConfig,
            version: body.version,
          },
          keyring,
          (url) => transport.archivematicaHostAllowed(url, hosts),
        );
        if (!result.ok && result.issues.some((i) => i.code === "conflict")) {
          throw new Refusal(409, "conflict");
        }
        return answer(result, reply, (value) => value);
      }),
    },
    // Off-site copies in the organization's own storage (S-594, D-781):
    // system managers only (the service refuses everyone else). Saving the
    // settings sends every file there, so it needs the password entered in
    // the last 10 minutes and a two-step method in use; asking for copies to
    // be deleted needs a recent sign-in. The background job does both.
    {
      method: "GET",
      path: "/api/system/preservation/offsite",
      handler: signedIn("read", false, async (_request, reply, { context }) =>
        answer(await service.offsiteCopies(context), reply, (value) => value),
      ),
    },
    {
      method: "PUT",
      path: "/api/system/preservation/offsite/settings",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["enabled", "address", "region", "keyId", "secret", "bags", "takeOver", "version"],
          reply,
        );
        if (extra) return extra;
        const may = await service.offsiteConnection(context);
        if (!may.ok && may.issues.some((i) => i.code === "not_permitted")) {
          return answer(may, reply, () => ({}));
        }
        if (!session.recentlyAuthenticated) throw new Refusal(403, "reauthentication_required");
        const userId = context.actor.startsWith("user:") ? context.actor.slice(5) : "";
        if (!(isUserId(userId) && (await hasActiveSecondFactor(db, userId)))) {
          throw new Refusal(403, "two_step_required");
        }
        const keyring = options.offsite?.keyring;
        if (keyring === undefined) throw new Refusal(503, "keys_unavailable");
        const { offsiteAddressProblem } = await import("./offsite-pass.js");
        const result = await service.saveOffsiteSettings(
          context,
          {
            enabled: body.enabled,
            address: body.address,
            region: body.region,
            keyId: body.keyId,
            // An empty or left-out secret keeps the saved one.
            ...(body.secret === undefined || body.secret === "" || body.secret === null
              ? {}
              : { secret: body.secret }),
            bags: body.bags,
            ...(body.takeOver === undefined ? {} : { takeOver: body.takeOver }),
            version: body.version,
          },
          keyring,
          (given) => offsiteAddressProblem(given, options.offsite?.env ?? {}),
        );
        if (!result.ok && result.issues.some((i) => i.code === "conflict")) {
          throw new Refusal(409, "conflict");
        }
        return answer(result, reply, (value) => value);
      }),
    },
    // Asks the storage now, with the saved settings; writes nothing to it.
    {
      method: "POST",
      path: "/api/system/preservation/offsite/check",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const extra = onlyKeys(objectBody(request), [], reply);
        if (extra) return extra;
        const connection = await service.offsiteConnection(context);
        if (!connection.ok) {
          if (connection.issues.some((i) => i.code === "offsite_not_set")) {
            throw new Refusal(409, "offsite_not_set");
          }
          return answer(connection, reply, () => ({}));
        }
        const keyring = options.offsite?.keyring;
        const installId = options.files?.boundTo();
        if (keyring === undefined || installId === undefined) {
          throw new Refusal(503, "keys_unavailable");
        }
        const { openOffsite } = await import("./offsite-pass.js");
        const { anyOffsiteCopies } = await import("@oculus/db/on-demand");
        const place = await openOffsite(connection.value, {
          keyring,
          env: options.offsite?.env ?? {},
          installId,
          hasCopies: await anyOffsiteCopies(options.db, connection.value),
        });
        return answer({ ok: true, value: place }, reply, (value) => ({
          problem: value.state === "problem" ? value.problem : null,
        }));
      }),
    },
    {
      method: "POST",
      path: "/api/system/preservation/offsite/removals",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["copies"], reply);
        if (extra) return extra;
        const may = await service.offsiteConnection(context);
        if (!may.ok) {
          if (may.issues.some((i) => i.code === "offsite_not_set")) {
            throw new Refusal(409, "offsite_not_set");
          }
          return answer(may, reply, () => ({}));
        }
        recentSignIn(session);
        const result = await service.removeOffsiteCopies(context, body.copies);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/system/preservation/archivematica/transfers",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["bagId", "again"], reply);
        if (extra) return extra;
        const may = await service.listArchivematicaTransfers(context);
        if (!may.ok) return answer(may, reply, () => ({}));
        if (!session.recentlyAuthenticated) throw new Refusal(403, "reauthentication_required");
        // The service refuses a full bag without it (it reads the bag itself).
        const userId = context.actor.startsWith("user:") ? context.actor.slice(5) : "";
        const twoStep = isUserId(userId) && (await hasActiveSecondFactor(db, userId));
        const transport = await import("./archivematica-transport.js");
        const env = options.archivematica?.env ?? {};
        const folder = transport.archivematicaFolderFor(env, context.organizationId);
        if (folder === undefined || !("dir" in folder)) {
          throw new Refusal(409, "archivematica_unavailable");
        }
        if (body.again !== undefined && typeof body.again !== "boolean") {
          throw new Refusal(400, "bad_body");
        }
        const result = await service.sendBagToArchivematica(context, body.bagId, twoStep, {
          again: body.again === true,
          ownFolder: transport.hasOwnArchivematicaFolder(env),
        });
        if (!result.ok) {
          if (result.issues.some((i) => i.code === "unknown_bag"))
            throw new Refusal(404, "not_found");
          if (result.issues.some((i) => i.code === "two_step_required")) {
            throw new Refusal(403, "two_step_required");
          }
          for (const code of [
            "transfer_in_progress",
            "bag_not_ready",
            "archivematica_off",
            "full_bags_off",
            // Another organization's Archivematica reads the same folder, or
            // the bag was sent before and `again` wasn't said (S-540).
            "folder_shared",
            "already_sent",
          ]) {
            if (result.issues.some((i) => i.code === code)) throw new Refusal(409, code);
          }
        } else {
          reply.status(202);
        }
        return answer(result, reply, (value) => value);
      }),
    },
    // Releasing a false positive (S-040a, D-124): the quarantined files,
    // and releasing one with a reason, logged and scanned afresh. System
    // managers only; the release needs a recent sign-in.
    {
      method: "GET",
      path: "/api/system/file-scans/quarantined",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listQuarantinedFiles(context);
        return answer(result, reply, (value) => ({ quarantined: value }));
      }),
    },
    {
      method: "POST",
      path: "/api/system/file-scans/release",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["sha256", "signature", "reason"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.releaseQuarantinedFile(context, {
          sha256: body.sha256,
          signature: body.signature,
          reason: body.reason,
        });
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
        }
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "GET",
      path: SYSTEM_SETTINGS_PATH,
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.readSystemSettings(context);
        return answer(result, reply, (value) => {
          if (value.version > 0) reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    {
      method: "PUT",
      path: SYSTEM_SETTINGS_PATH,
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["settings"], reply);
        if (extra) return extra;
        recentSignIn(session);
        // T-104b (D-215): "emailed code only" needs mail that really goes
        // out, in either form of the rule (S-309); with the password alone
        // or an authenticator also allowed, someone can still sign in.
        const asked: unknown = body.settings;
        const rule: unknown =
          typeof asked === "object" && asked !== null
            ? Object.getOwnPropertyDescriptor(asked, "secondStepMethods")?.value
            : undefined;
        if (
          options.mailAvailable !== true &&
          (rule === "email" ||
            (Array.isArray(rule) &&
              (rule as unknown[]).length === 1 &&
              (rule as unknown[])[0] === "email"))
        ) {
          throw new Refusal(409, "mail_not_set_up");
        }
        const result = await service.changeSystemSettings(context, body.settings, {
          expectedVersion: precondition === "new" ? 0 : Number(precondition.tag),
        });
        return answer(result, reply, (value) => {
          reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    {
      // S-071b: the organization's EAD settings (its agency and country
      // codes, its name in EAD files, the language of its descriptions).
      // System managers; the version is the ETag, 0 before the first change.
      method: "GET",
      path: "/api/organization/ead-settings",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.readEadSettings(context);
        return answer(result, reply, (value) => {
          if (value.version > 0) reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },
    {
      method: "PUT",
      path: "/api/organization/ead-settings",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const precondition = newOrMatch(request, VERSION_TAG);
        const body = objectBody(request);
        const extra = onlyKeys(body, ["settings"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.changeEadSettings(context, body.settings, {
          expectedVersion: precondition === "new" ? 0 : Number(precondition.tag),
        });
        return answer(result, reply, (value) => {
          if (value.version > 0) reply.header("etag", `"v${String(value.version)}"`);
          return value;
        });
      }),
    },

    // Sharing items between sites (T-041d, D-094): the service decides every
    // permission and answers another organization's share, one out of
    // reach, and a missing one alike (`unknown_share`: 404 here).
    {
      method: "GET",
      path: "/api/records/:id/shares",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.sharesOfRecord(context, recordId(request), sharePage(request));
        return answer(result, reply, (page) => ({ shares: page.shares, next: page.next }));
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/shares",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(
          body,
          ["targetOrganizationId", "targetSiteId", "shownWhileLocked"],
          reply,
        );
        if (extra) return extra;
        const result = await service.offerRecord(context, {
          recordId: recordId(request),
          targetOrganizationId: body.targetOrganizationId,
          targetSiteId: body.targetSiteId,
          // The acknowledgement for a locked home site (S-271, D-424).
          ...(body.shownWhileLocked === undefined
            ? {}
            : { shownWhileLocked: body.shownWhileLocked }),
        });
        return answer(result, reply, (share) => {
          reply.status(201);
          return { share };
        });
      }),
    },
    {
      method: "GET",
      path: "/api/shares/:id",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.readSharedItem(context, request.params.id ?? "");
        return answer(result, reply, (share) => ({ share }));
      }),
    },
    shareMove("/api/shares/:id/accept", "acceptShare"),
    shareMove("/api/shares/:id/decline", "declineShare"),
    shareMove("/api/shares/:id/remove", "removeShare"),
    shareMove("/api/shares/:id/withdraw", "withdrawShare"),
    {
      method: "GET",
      path: "/api/sites/:id/share-offers",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.sharesIntoSite(
          context,
          request.params.id ?? "",
          sharePage(request, true),
        );
        return answer(result, reply, (page) => ({ shares: page.shares, next: page.next }));
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/shared-items",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.listSharedItems(
          context,
          request.params.id ?? "",
          sharePage(request),
        );
        return answer(result, reply, (page) => ({ shares: page.shares, next: page.next }));
      }),
    },
    // Showing a published record on more of the organization's sites (T-122,
    // D-288): the service decides every permission; a record out of sight
    // and another organization's site answer as missing ones (404).
    {
      method: "GET",
      path: "/api/records/:id/sites",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordSites(context, recordId(request));
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/records/:id/sites",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["siteId"], reply);
        if (extra) return extra;
        const result = await service.showOnSite(context, recordId(request), {
          siteId: body.siteId,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "DELETE",
      path: "/api/records/:id/sites/:siteId",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const result = await service.stopShowingOnSite(context, recordId(request), {
          siteId: request.params.siteId ?? "",
        });
        return answer(result, reply, (value) => value);
      }),
    },
    // The sign-in screens' pictures from the collection (T-124k, D-409):
    // system managers list, choose (with a credit line) and take them away.
    {
      method: "GET",
      path: "/api/organization/sign-in-pictures",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listSignInPictures(context);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/sign-in-picture",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["credit"], reply);
        if (extra) return extra;
        const result = await service.setSignInPicture(context, recordId(request), {
          credit: body.credit,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "DELETE",
      path: "/api/records/:id/sign-in-picture",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        const result = await service.removeSignInPicture(context, recordId(request));
        return answer(result, reply, (value) => value);
      }),
    },
    // Single sign-on providers (T-156a, D-417): system managers list, add,
    // change (If-Match "v<version>") and remove them, each change with a
    // recent sign-in. The client secret is sealed with the server's keyring
    // (the one that seals the Claude key) and never answered.
    {
      method: "GET",
      path: "/api/system/sign-in-providers",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listSignInProviders(context);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "POST",
      path: "/api/system/sign-in-providers",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        recentSignIn(session);
        const keyring = options.assistant?.keyring;
        if (keyring === undefined) throw new Refusal(503, "sign_in_providers_unavailable");
        const result = await service.addSignInProvider(context, body, keyring);
        if (result.ok) {
          reply.status(201).header("etag", `"v${String(result.value.version)}"`);
          return result.value;
        }
        return providerRefusal(result, reply);
      }),
    },
    {
      method: "PUT",
      path: "/api/system/sign-in-providers/:id",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const expectedVersion = ifMatchVersion(request);
        const body = objectBody(request);
        recentSignIn(session);
        const keyring = options.assistant?.keyring;
        if (keyring === undefined) throw new Refusal(503, "sign_in_providers_unavailable");
        const result = await service.changeSignInProvider(
          context,
          request.params.id ?? "",
          body,
          { expectedVersion },
          keyring,
        );
        if (result.ok) {
          reply.header("etag", `"v${String(result.value.version)}"`);
          return result.value;
        }
        return providerRefusal(result, reply);
      }),
    },
    {
      method: "DELETE",
      path: "/api/system/sign-in-providers/:id",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        if (request.body !== undefined) throw new Refusal(400, "bad_body");
        recentSignIn(session);
        const result = await service.removeSignInProvider(context, request.params.id ?? "");
        if (result.ok) {
          reply.status(204);
          return undefined;
        }
        return providerRefusal(result, reply);
      }),
    },
    // A digital asset's image files' adjustments (S-437b, D-430): rotate,
    // flip, crop and tone kept as a recipe per file; the service decides who
    // may change them; an asset out of sight is 404.
    {
      method: "GET",
      path: "/api/records/:id/image-adjustments",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.imageAdjustments(context, recordId(request));
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/image-adjustments",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["fileId", "all", "adjust", "steps", "reset"], reply);
        if (extra) return extra;
        const change: Record<string, unknown> = {};
        for (const key of ["fileId", "all", "adjust", "steps", "reset"]) {
          if (body[key] !== undefined) change[key] = body[key];
        }
        const result = await service.setImageAdjustments(context, recordId(request), change);
        return answer(result, reply, (value) => value);
      }),
    },
    // Image rights (T-158b, D-432): a largest public side and a watermark,
    // for a record (an item, a collection or a digital asset) or a site;
    // the service decides who may read and change them.
    ...(["record", "site"] as const).flatMap((kind) => {
      const path =
        kind === "record" ? "/api/records/:id/image-rights" : "/api/sites/:id/image-rights";
      const target = (request: OculusRequest) =>
        kind === "record"
          ? { recordId: request.params.id ?? "" }
          : { siteId: request.params.id ?? "" };
      return [
        {
          method: "GET" as const,
          path,
          handler: signedIn("read", false, async (request, reply, { context }) => {
            const result = await service.imageRights(context, target(request));
            return answer(result, reply, (value) => value);
          }),
        },
        {
          method: "PUT" as const,
          path,
          handler: signedIn("write", true, async (request, reply, { context }) => {
            const body = objectBody(request);
            const extra = onlyKeys(body, ["largestSide", "watermark"], reply);
            if (extra) return extra;
            const result = await service.setImageRights(context, target(request), {
              largestSide: body.largestSide ?? null,
              watermark: body.watermark ?? null,
            });
            return answer(result, reply, (value) => value);
          }),
        },
      ];
    }),
    // The adjustment screen's preview (S-437c): a thumbnail of one picture
    // with the recipe given in `recipe` (JSON), before it is saved. Only for
    // someone who may adjust the asset's pictures (the service's
    // `canAdjust`), and only for one of its pictures.
    {
      method: "GET",
      path: "/api/records/:id/image-adjustments/:fileId/preview",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const size = queryText(request, "size") ?? "medium";
        if (size !== "small" && size !== "medium") throw new Refusal(400, "bad_query");
        const text = queryText(request, "recipe");
        if (text === undefined || text.length > 2000) throw new Refusal(400, "bad_query");
        // Core's recipe reader, loaded with this route only (never at start-up).
        const { parseImageAdjustment } = await import("@oculus/core/image-adjustments");
        let parsed: ReturnType<typeof parseImageAdjustment>;
        try {
          parsed = parseImageAdjustment(JSON.parse(text) as unknown);
        } catch {
          throw new Refusal(400, "bad_query");
        }
        if (!parsed.ok) return refused({ ok: false, issues: parsed.issues }, reply, log);
        const view = await service.imageAdjustments(context, recordId(request));
        if (!view.ok) return refused(view, reply, log);
        const fileId = request.params.fileId ?? "";
        if (!view.value.canAdjust) throw new Refusal(403, "not_permitted");
        if (!view.value.files.some((f) => f.fileId === fileId)) {
          throw new Refusal(404, "not_found");
        }
        const result = await service.fileThumbnail(context, recordId(request), fileId, size, {
          preview: parsed.value,
        });
        if (!result.ok) {
          const fixed = fileRefusal(result);
          if (fixed !== undefined) throw fixed;
          return refused(result, reply, log);
        }
        const jpeg = result.value.jpeg;
        return fileReply({
          body: jpeg,
          size: jpeg.byteLength,
          mediaType: "image/jpeg",
          fileName: "preview.jpg",
          disposition: "inline",
        });
      }),
    },
    // A digital asset's files hidden from the public (T-132a, D-391): the
    // service decides who may hide or show; an asset out of sight is 404.
    {
      method: "GET",
      path: "/api/records/:id/hidden",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.assetHidden(context, recordId(request));
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/hidden",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["hidden"], reply);
        if (extra) return extra;
        const result = await service.setAssetHidden(context, recordId(request), {
          hidden: body.hidden,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    // A record's own position on a map (S-493, D-637): `{ position }` or
    // `{ position: null }`; the service decides who may change it.
    {
      method: "GET",
      path: "/api/records/:id/position",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordPosition(context, recordId(request));
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // The map it is picked on (S-493b, D-640): the tile provider and where to open.
      method: "GET",
      path: "/api/records/:id/position/map",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.recordPositionMap(context, recordId(request));
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // The same map for a place that isn't saved yet (T-210i).
      method: "GET",
      path: "/api/new-place-map",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.newPlaceMap(context);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "PUT",
      path: "/api/records/:id/position",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["position"], reply);
        if (extra) return extra;
        const result = await service.setRecordPosition(context, recordId(request), {
          position: body.position,
        });
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "GET",
      path: "/api/sites/:id/showings",
      handler: signedIn("read", false, async (request, reply, { context }) => {
        const result = await service.siteShowings(context, request.params.id ?? "");
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // T-034e (D-103): the organization's time zone and its local day.
      method: "GET",
      path: "/api/organization/time-zone",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.readOrganizationTimeZone(context);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "PUT",
      path: "/api/organization/time-zone",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["timeZone"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.changeOrganizationTimeZone(context, body.timeZone);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      // T-035a (D-137): whether records are reviewed before they are published.
      method: "GET",
      path: "/api/organization/approval-step",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.readApprovalStep(context);
        return answer(result, reply, (value) => value);
      }),
    },
    {
      method: "PUT",
      path: "/api/organization/approval-step",
      handler: signedIn("write", true, async (request, reply, { session, context }) => {
        const body = objectBody(request);
        const extra = onlyKeys(body, ["required"], reply);
        if (extra) return extra;
        recentSignIn(session);
        const result = await service.changeApprovalStep(context, body.required);
        return answer(result, reply, (value) => value);
      }),
    },
  ];
  return all;

  /** One of a share's moves (D-094): no body. */
  function shareMove(
    path: string,
    move: "acceptShare" | "declineShare" | "removeShare" | "withdrawShare",
  ): OculusRoute {
    return {
      method: "POST",
      path,
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const read = optionalBody(request, [], reply);
        if ("error" in read) return read;
        const result = await service[move](context, request.params.id ?? "");
        return answer(result, reply, (share) => ({ share }));
      }),
    };
  }
}

/**
 * A change only a recently signed-in session may make (D-072, D-087): `403
 * reauthentication_required` otherwise, as T-037's `endUserSessions` answers.
 */
export function recentSignIn(session: FullSession): void {
  // Anyone else is the service's to refuse (`not_permitted`), so a person
  // who may not make the change is never told to sign in again for it.
  // Claude's calls (S-3410) never carry one, whoever they are for.
  if ((session.systemAdmin || claudeSessions.has(session)) && !session.recentlyAuthenticated) {
    throw new Refusal(403, "reauthentication_required");
  }
}

/**
 * Relationship types over HTTP (T-155b1, D-318), kept in this file (D-273's start-up budget) and
 * mounted by `staffApiRoutes` behind the staff routes' session, CSRF and origin rules.
 *
 * - `GET /api/relationship-types`: `{ types }`, each `{ type, version }`.
 * - `PUT /api/relationship-types/:key` `{ type }`: `If-None-Match: *` for a
 *   new one, `If-Match: "v<version>"` to change one. `catalog.definitions`
 *   only (system managers). A type is never deleted.
 */
function relationshipTypeApiRoutes(shared: {
  readonly service: RecordService;
  readonly log: (record: ApiLogRecord) => void;
  readonly signedIn: (
    bucket: RateBucket,
    unsafe: boolean,
    handler: Handler,
  ) => (request: OculusRequest, reply: OculusReply) => Promise<unknown>;
}): OculusRoute[] {
  const { service, log, signedIn } = shared;
  return [
    {
      method: "GET",
      path: "/api/relationship-types",
      handler: signedIn("read", false, async (_request, reply, { context }) => {
        const result = await service.listRelationshipTypes(context);
        return result.ok ? { types: result.value } : refused(result, reply, log);
      }),
    },
    {
      method: "PUT",
      path: "/api/relationship-types/:key",
      handler: signedIn("write", true, async (request, reply, { context }) => {
        const none = request.headers["if-none-match"];
        let expectedVersion: number;
        if (none !== undefined) {
          if (none !== "*" || request.headers["if-match"] !== undefined) {
            throw new Refusal(400, "bad_if_match");
          }
          expectedVersion = 0;
        } else {
          expectedVersion = ifMatchVersion(request);
        }
        const body = objectBody(request);
        const extra = onlyKeys(body, ["type"], reply);
        if (extra) return extra;
        const result = await service.saveRelationshipType(
          context,
          request.params.key ?? "",
          body.type,
          { expectedVersion },
        );
        if (!result.ok) return refused(result, reply, log);
        reply.header("etag", `"v${String(result.value.version)}"`);
        if (expectedVersion === 0) reply.status(201);
        return result.value;
      }),
    },
  ];
}

/** One CSV cell: quoted, inner quotes doubled, a leading = + - @ tab or CR made text. */
function usageCell(value: string | number | null): string {
  let text = String(value ?? "").replace(/\r\n|\r|\n/g, " ");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** A site's visitors as CSV (T-203): the days, then each list under its own heading. */
export function insightsCsv(report: {
  readonly daily: readonly { day: string; visitors: number; views: number }[];
  readonly pages: readonly { address: string; title: string | null; count: number }[];
  readonly links: readonly { kind: string; target: string; label: string; count: number }[];
  readonly forms: readonly { address: string; count: number }[];
  readonly sources: readonly { source: string; count: number }[];
  readonly campaigns: readonly { campaign: string; source: string; count: number }[];
  readonly devices: readonly { device: string; count: number }[];
}): string {
  const rows: (readonly (string | number | null)[])[] = [
    ["day", "visitors", "page views"],
    ...report.daily.map((d) => [d.day, d.visitors, d.views]),
    [],
    ["page", "title", "views"],
    ...report.pages.map((p) => [p.address, p.title, p.count]),
    [],
    ["link", "kind", "words", "clicks"],
    ...report.links.map((l) => [l.target, l.kind, l.label, l.count]),
    [],
    ["form", "sent"],
    ...report.forms.map((f) => [f.address, f.count]),
    [],
    ["source", "visits"],
    ...report.sources.map((s) => [s.source, s.count]),
    [],
    ["campaign", "source", "visits"],
    ...report.campaigns.map((c) => [c.campaign, c.source, c.count]),
    [],
    ["device", "visits"],
    ...report.devices.map((d) => [d.device, d.count]),
  ];
  return `\uFEFF${rows.map((row) => row.map(usageCell).join(",")).join("\r\n")}\r\n`;
}

/** A site's statistics as CSV (T-151): the periods, then each list under its own heading. */
export function usageCsv(report: {
  readonly periods: readonly {
    period: string;
    views: number;
    downloads: number;
    searches: number;
    emptySearches: number;
    scans: number;
    pages: number;
  }[];
  readonly topPages: readonly { address: string; title: string | null; count: number }[];
  readonly topItems: readonly { recordId: string; title: string | null; count: number }[];
  readonly topDownloads: readonly { recordId: string; title: string | null; count: number }[];
  readonly topScans: readonly {
    recordId: string;
    title: string | null;
    address?: string;
    count: number;
  }[];
  readonly topSearches: readonly { words: string; count: number }[];
  readonly emptySearches: readonly { words: string; count: number }[];
  readonly referrers: readonly { host: string; count: number }[];
}): string {
  const lines: string[] = [];
  const row = (...cells: (string | number | null)[]) => {
    lines.push(cells.map(usageCell).join(","));
  };
  row(
    "Period",
    "Item page views",
    "Downloads",
    "Searches",
    "Searches that found nothing",
    "Label scans",
    "Other page views",
  );
  for (const p of report.periods) {
    row(p.period, p.views, p.downloads, p.searches, p.emptySearches, p.scans, p.pages);
  }
  lines.push("");
  row("Most viewed pages", "Address", "Views");
  for (const t of report.topPages) row(t.title, t.address, t.count);
  lines.push("");
  row("Most viewed items", "Record ID", "Views");
  for (const t of report.topItems) row(t.title, t.recordId, t.count);
  lines.push("");
  row("Most downloaded items", "Record ID", "Downloads");
  for (const t of report.topDownloads) row(t.title, t.recordId, t.count);
  lines.push("");
  row("Most scanned labels", "Record ID or address", "Scans");
  for (const t of report.topScans) row(t.title, t.address ?? t.recordId, t.count);
  lines.push("");
  row("Searches", "Times");
  for (const t of report.topSearches) row(t.words, t.count);
  lines.push("");
  row("Searches that found nothing", "Times");
  for (const t of report.emptySearches) row(t.words, t.count);
  lines.push("");
  row("Referring sites", "Visits");
  for (const t of report.referrers) row(t.host, t.count);
  return `${lines.join("\r\n")}\r\n`;
}
