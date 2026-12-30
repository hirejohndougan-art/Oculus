/**
 * The database role the service layer writes with (T-032, D-063, D-067).
 *
 * Roles are cluster-wide and `CREATE ROLE` needs a privilege a shared host
 * may not give (D-035, D-046), so migrations create none. The deployment
 * (T-051) creates one login role for the service and runs
 * `grantWriterRole` once, as the owner, after migrating; tests do the same
 * in their throwaway databases. **The service's role is the only one that
 * may write**: no table grants anything to PUBLIC, and any other role (a
 * reporting login, a role for public sites later) gets at most SELECT.
 *
 * The writer can't change history (no UPDATE, DELETE or TRUNCATE on any
 * version table), can't delete a record except with its deletion version
 * (0008's triggers), can't disable triggers, drop or alter anything (only
 * the owner can) and can't create tables in `public` (PostgreSQL 15 and
 * later give PUBLIC no CREATE there). It must never connect as the owner,
 * which can disable triggers. `grantWriterRole` only adds privileges: it
 * never revokes what a role already holds, and `checkWriterConnection`
 * refuses a role holding anything more.
 */
import { SHARE_TABLE_PRIVILEGES } from "./shares.js";
import { DEFINITION_EVENT_TABLE_PRIVILEGES } from "./definition-events.js";
import { SYSTEM_EVENT_TABLE_PRIVILEGES } from "./system-events.js";
import { EAD_IMPORT_TABLE_PRIVILEGES } from "./ead-imports.js";
import { SITE_PASSWORD_TABLE_PRIVILEGES } from "./site-passwords.js";
import { SITE_PUBLIC_ACCESS_TABLE_PRIVILEGES } from "./site-public-access.js";
import { SITE_DESIGN_TABLE_PRIVILEGES } from "./site-designs.js";
import { SITE_MENU_TABLE_PRIVILEGES } from "./site-menus.js";
import { SITE_REDIRECT_TABLE_PRIVILEGES } from "./site-redirects.js";
import { SITE_PUBLIC_PATH_TABLE_PRIVILEGES } from "./site-public-paths.js";
import { SITE_PAGE_TABLE_PRIVILEGES } from "./site-pages.js";
import {
  PUBLIC_SUBMISSION_TABLE_PRIVILEGES,
  SUBMISSION_RECORD_TABLE_PRIVILEGES,
} from "./public-submissions.js";
import { SITE_HEADER_FOOTER_TABLE_PRIVILEGES } from "./site-header-footers.js";
import { SITE_FIELD_DISPLAY_TABLE_PRIVILEGES } from "./site-field-displays.js";
import { SITE_SEARCH_TABLE_PRIVILEGES } from "./site-search-settings.js";
import { SITE_FOOTER_CREDIT_TABLE_PRIVILEGES } from "./site-footer-credit.js";
import { SITE_RIGHTS_CHOICE_TABLE_PRIVILEGES } from "./site-rights-choices.js";
import {
  HIDDEN_ASSET_TABLE_PRIVILEGES,
  IMAGE_ADJUSTMENT_TABLE_PRIVILEGES,
  IMAGE_RIGHTS_TABLE_PRIVILEGES,
  RECORD_SITE_SHOWING_TABLE_PRIVILEGES,
  SIGN_IN_PICTURE_TABLE_PRIVILEGES,
} from "./record-site-showings.js";
import { SITE_NEWS_TABLE_PRIVILEGES } from "./site-news.js";
import { ACCOUNT_TABLE_PRIVILEGES } from "./accounts.js";
import { SYSTEM_MANAGER_REMOVAL_TABLE_PRIVILEGES } from "./people.js";
import { PEOPLE_TABLE_PRIVILEGES } from "./people.js";
import { PERMISSION_TABLE_PRIVILEGES } from "./permissions.js";
import type { Database, Queryable } from "./client.js";
import { PASSWORD_RESET_TABLE_PRIVILEGES } from "./password-resets.js";
import { SECOND_FACTOR_TABLE_PRIVILEGES } from "./second-factor.js";
import { ALERT_NOTICE_TABLE_PRIVILEGES } from "./alert-notices.js";
import { SESSION_TABLE_PRIVILEGES } from "./sessions.js";
import { STORED_FILE_TABLE_PRIVILEGES } from "./stored-files.js";
import { FILE_SCAN_TABLE_PRIVILEGES } from "./file-scans.js";
import { ACCESSION_TABLE_PRIVILEGES } from "./accessions.js";
import { ACCESSION_FILE_TABLE_PRIVILEGES } from "./accession-files.js";
import { SITE_LOGO_TABLE_PRIVILEGES } from "./site-logos.js";
import { DEED_FORM_LINK_TABLE_PRIVILEGES } from "./deed-form-links.js";
import { SITE_MEDIA_TABLE_PRIVILEGES } from "./site-media.js";
import { LOAN_TABLE_PRIVILEGES } from "./loans.js";
import { FILE_HOLD_TABLE_PRIVILEGES } from "./file-holds.js";
import { PENDING_CHANGE_TABLE_PRIVILEGES } from "./pending-changes.js";
import { STORAGE_TABLE_PRIVILEGES } from "./storage.js";
import { RELATIONSHIP_TYPE_TABLE_PRIVILEGES } from "./record-checks.js";
import { ASSISTANT_TABLE_PRIVILEGES } from "./assistant.js";
import { PROBLEM_TABLE_PRIVILEGES } from "./problems.js";
import { REQUEST_COUNT_TABLE_PRIVILEGES } from "./request-counts.js";
import { CONNECTOR_TABLE_PRIVILEGES } from "./connector.js";
import { HOST_CHECK_TABLE_PRIVILEGES } from "./host-checks.js";
import { CRON_RUN_TABLE_PRIVILEGES, UNSENT_MAIL_TABLE_PRIVILEGES } from "./cron-runs.js";
import { SCHEDULED_BACKUP_TABLE_PRIVILEGES } from "./scheduled-backups.js";
import { BACKUP_LINK_TABLE_PRIVILEGES } from "./backup-links.js";
import { CUSTOM_ROLE_TABLE_PRIVILEGES } from "./custom-roles.js";
import { sql } from "./sql.js";

/** The writer's grants on 0553's tables (T-172a, D-502): visitor groups and cultural protocols. Here, not in cultural-protocols.ts, so start-up never loads that file. */
export const CULTURAL_PROTOCOL_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    visitor_groups: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    cultural_protocols: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    cultural_protocol_groups: Object.freeze(["INSERT", "DELETE"]),
    record_protocols: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // The change log: insert only (0553's guard).
    cultural_protocol_events: Object.freeze(["INSERT"]),
  });

/** The writer's grants on 0660's tables (T-172c, D-658): visitors' accounts, sign-ins and groups. Here, so start-up never loads visitor-accounts.ts. */
export const VISITOR_ACCOUNT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // A site's setting: made once, then changed; never deleted.
    visitor_sign_in_sites: Object.freeze(["INSERT", "UPDATE"]),
    visitor_accounts: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // UPDATE: only a code's tries, only up (0660's guard).
    visitor_sign_in_codes: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    visitor_sessions: Object.freeze(["INSERT", "DELETE"]),
    // UPDATE: only whether a member is a steward (0660's guard).
    visitor_group_members: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // The change log: insert only (0660's guard).
    visitor_group_events: Object.freeze(["INSERT"]),
    // Google and Microsoft accounts (S-655, 0811): an organization's details,
    // a site's switch, started sign-ins and ties (never changed), the log.
    visitor_providers: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    visitor_provider_sites: Object.freeze(["INSERT", "UPDATE"]),
    visitor_provider_states: Object.freeze(["INSERT", "DELETE"]),
    visitor_provider_accounts: Object.freeze(["INSERT", "DELETE"]),
    visitor_provider_events: Object.freeze(["INSERT"]),
  });

/** The writer's grants on 0675's tables (T-172e, D-667): visitors' favourites and saved lists. Here, so start-up never loads visitor-lists.ts. */
export const VISITOR_LIST_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // UPDATE: only a named list's name (0675's guard).
    visitor_lists: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    visitor_list_records: Object.freeze(["INSERT", "DELETE"]),
  });

/** The writer's grants on 0595's, 0602's and 0619's tables (T-171b1, T-171b2, T-171c1): the NAGPRA switch, mark, consents, summaries and inventories. Here, so start-up never loads nagpra.ts. */
export const NAGPRA_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  // The organization's switch: set and changed, never deleted.
  organization_nagpra: Object.freeze(["INSERT", "UPDATE"]),
  // A record's mark: made, changed and taken off.
  record_nagpra_marks: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  // The change log: insert only (0595's guard).
  record_nagpra_events: Object.freeze(["INSERT"]),
  // Consents (T-171b2, 0602): recorded, and withdrawn once (0602's guard).
  record_nagpra_consents: Object.freeze(["INSERT", "UPDATE"]),
  // Summaries and inventories (T-171c1, 0619): never deleted; entries come and go;
  // extensions decided once (0619's guard); the log insert only.
  nagpra_documents: Object.freeze(["INSERT", "UPDATE"]),
  nagpra_document_items: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  nagpra_document_extensions: Object.freeze(["INSERT", "UPDATE"]),
  nagpra_document_events: Object.freeze(["INSERT"]),
  // Consulting parties and consultation (T-171d1, 0625): parties come and go;
  // consultations changed, never deleted (0625's guard).
  nagpra_document_parties: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  nagpra_consultations: Object.freeze(["INSERT", "UPDATE"]),
  // Consultation letters and files (T-171d2, 0627): kept by INSERT, never
  // changed, taken off by DELETE; their copies' log append-only.
  nagpra_consultation_files: Object.freeze(["INSERT", "DELETE"]),
  nagpra_consultation_file_events: Object.freeze(["INSERT"]),
  // Repatriation requests (T-171e, 0655): changed, never deleted; a step only
  // taken back, once (0655's guards).
  nagpra_requests: Object.freeze(["INSERT", "UPDATE"]),
  nagpra_request_steps: Object.freeze(["INSERT", "UPDATE"]),
});

/** The writer's grants on 0572's tables (T-173a): a record's TK and BC Labels. Here, so start-up never loads cultural-labels.ts. */
export const CULTURAL_LABEL_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // A record's list replaced whole: its rows deleted and added.
    record_cultural_labels: Object.freeze(["INSERT", "DELETE"]),
    // The change log: insert only (0572's guard).
    record_label_events: Object.freeze(["INSERT"]),
  });

/** The writer's grants on 0665's tables (T-174): community records and their invitations. Here, so start-up never loads community-records.ts. */
export const COMMUNITY_RECORD_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    community_records: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // Made, then used or withdrawn once (0665's guard).
    community_invitations: Object.freeze(["INSERT", "UPDATE"]),
    // The change log: insert only (0665's guard).
    community_record_events: Object.freeze(["INSERT"]),
  });

/** The writer's grants on 0628's table (S-493): records' own positions on a map. */
export const RECORD_POSITION_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Set and changed by an upsert, cleared by DELETE.
    record_positions: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  });

/** The writer's grants on 0554's tables (D-067 allow-list, roles.ts). */
export const TRANSCRIPTION_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Opened by INSERT, its columns changed (0557), closed by DELETE.
    transcription_openings: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // Sent by INSERT; only the review is set, once, and the address erased
    // (0554, 0590); deleted only when rejected three months ago (S-507).
    transcriptions: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // A page's state set and changed.
    transcription_pages: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
  });

/** The writer's grants on 0570's and 0575's tables (T-196a, T-196c5): messages from the public about an item, and their chosen readers. Here, not in item-messages.ts, so start-up never loads that file. */
export const ITEM_MESSAGE_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    // Sent by INSERT (what was sent never changes, 0570's trigger); staff's
    // state and note set by UPDATE; deleted by staff.
    item_messages: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // The people a site's managers choose to read them (0575, T-196c5):
    // chosen by INSERT, removed by DELETE, never changed.
    item_message_readers: Object.freeze(["INSERT", "DELETE"]),
    // Whether a site's managers are emailed (0576, T-196c3): set by INSERT and
    // UPDATE; the background job moves what was emailed forward by UPDATE.
    item_message_alerts: Object.freeze(["INSERT", "UPDATE"]),
    // A visitor's file kept with a message (0593, T-196c2): kept by INSERT,
    // never changed, deleted with its message; its copy's log append-only.
    item_message_files: Object.freeze(["INSERT", "DELETE"]),
    item_message_file_events: Object.freeze(["INSERT"]),
    // The code a sender proves their address with (1503, S-3360): counted and
    // made again by UPDATE, gone once used.
    item_message_codes: Object.freeze(["INSERT", "UPDATE", "DELETE"]),
    // What staff answered by email: kept as sent, gone with its message.
    item_message_replies: Object.freeze(["INSERT"]),
  });

/**
 * Exactly what the writer may do to each table, beyond SELECT on every table
 * (D-067): what the data-access functions use, no more. `UPDATE` is there
 * also where only a row lock needs it (`SELECT … FOR SHARE` and the like
 * need UPDATE on the table): `organizations` (locked while an identifier
 * type is added). UPDATE on `identifier_types` is a real write as well as a
 * lock: `updateIdentifierType` changes a type's definition and uniqueness
 * rule, so with direct SQL the writer can also loosen a rule (`all_time` to
 * `none`). Nothing
 * deletes organizations, templates, record types, identifier types or terms,
 * and versions are only ever inserted.
 */
/**
 * Authority merges (T-138d1, D-315): made, then marked undone. Here rather
 * than in authority-merges.ts, which is loaded only when used.
 */
export const AUTHORITY_MERGE_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({ authority_merges: Object.freeze(["INSERT", "UPDATE"]) });

/** Saved reports (T-143b, D-326). Here for the same reason. */
export const SAVED_REPORT_TABLE_PRIVILEGES: Readonly<Record<string, readonly string[]>> =
  Object.freeze({ saved_reports: Object.freeze(["INSERT", "UPDATE", "DELETE"]) });

export const WRITER_PRIVILEGES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  organizations: ["INSERT", "UPDATE"],
  templates: ["INSERT"],
  template_versions: ["INSERT"],
  // T-050b (D-096): one current mapping per template, replaced in place.
  dublin_core_mappings: ["INSERT", "UPDATE"],
  record_types: ["INSERT"],
  record_type_versions: ["INSERT"],
  records: ["INSERT", "UPDATE", "DELETE"],
  record_versions: ["INSERT"],
  // S-584 (0616): deletions past the days marked final by the cleanup; never changed.
  final_deletions: ["INSERT"],
  // S-929 (0950): what a deletion took with it, only added to; what was kept of
  // its files is emptied when they are back or the deletion is final.
  deletion_sets: ["INSERT"],
  deletion_files: ["INSERT"],
  // UPDATE: a volunteer's address erased from what is kept too (S-953, S-507).
  deletion_file_parts: ["INSERT", "UPDATE", "DELETE"],
  deletion_record_parts: ["INSERT", "UPDATE", "DELETE"],
  identifier_types: ["INSERT", "UPDATE"],
  identifier_holdings: ["INSERT", "UPDATE", "DELETE"],
  record_identifiers: ["INSERT", "DELETE"],
  former_identifiers: ["INSERT", "DELETE"],
  identifier_counters: ["INSERT", "UPDATE"],
  terms: ["INSERT", "UPDATE"],
  record_term_index: ["INSERT", "UPDATE", "DELETE"],
  record_terms: ["INSERT", "DELETE"],
  // Accounts (D-068): sign-in time and re-hash, accepting and revoking
  // invitations, memberships, and the sign-in counters (UPDATE also for
  // their `SELECT … FOR UPDATE`; DELETE when a sign-in succeeds and for the
  // cleanup). Nothing deletes users, invitations or memberships.
  ...ACCOUNT_TABLE_PRIVILEGES,
  // T-150b (D-330): removals of system managers, asked then confirmed or cancelled once.
  ...SYSTEM_MANAGER_REMOVAL_TABLE_PRIVILEGES,
  // Sites, role assignments and System settings (D-072): sites are made and
  // renamed, never deleted; a role is granted by INSERT and revoked by
  // DELETE, never changed in place; the one System settings row is made
  // once and then updated.
  ...PERMISSION_TABLE_PRIVILEGES,
  // Sessions (D-069): made at sign-in and on a change of organization,
  // refreshed, promoted and rotated, deleted at sign-out and by the cleanup.
  ...SESSION_TABLE_PRIVILEGES,
  // Password reset links (D-078): made, used and revoked, deleted by the
  // cleanup. Their counters are in sign_in_throttles (above).
  ...PASSWORD_RESET_TABLE_PRIVILEGES,
  // Two-step sign-in (D-077): factors set up, moved and reset; passes and
  // recovery codes written (codes also used and superseded); the wrong-code
  // counters. Nothing deletes a factor, a pass or a recovery code.
  ...SECOND_FACTOR_TABLE_PRIVILEGES,
  // S-422 (0567): reset links, made then used or superseded. Written here,
  // not in lost-code.ts, so start-up never loads that module (S-188).
  second_step_lost_code_links: ["INSERT", "UPDATE"],
  // Single sign-on (T-156a, 0569): providers, started sign-ins, ties to a
  // provider's account and their log. Here, not in sign-in-providers.ts, for
  // the same reason.
  sign_in_providers: ["INSERT", "UPDATE", "DELETE"],
  sign_in_provider_states: ["INSERT", "UPDATE", "DELETE"],
  // DELETE only when a provider's issuer or client changes (R1, 2026-12-16):
  // a `sub` means nothing under another issuer or (Entra ID) another client.
  sign_in_provider_accounts: ["INSERT", "DELETE"],
  sign_in_provider_events: ["INSERT"],
  // S-442 (0834): made at the provider's answer, deleted when used.
  sign_in_provider_reentries: ["INSERT", "DELETE"],
  // S-443 (0835): what each issuer publishes, kept about an hour.
  sign_in_provider_documents: ["INSERT", "UPDATE", "DELETE"],
  // T-139a4b (0592, D-611): a site's languages, made at the first change,
  // then changed, never deleted; its change log, insert only. Written here,
  // not in site-languages.ts, so start-up loads nothing more (D-418).
  site_languages: ["INSERT", "UPDATE"],
  site_language_events: ["INSERT"],
  // Stored files (M-002, D-086): attached by INSERT; rows never change, and
  // `removeFile` deletes the row of a file taken off its record (its events
  // stay, append-only).
  ...STORED_FILE_TABLE_PRIVILEGES,
  // Virus scan results (S-040, D-113): queued, then moved along; never
  // deleted, and an infected content never changed back (0048's guard).
  ...FILE_SCAN_TABLE_PRIVILEGES,
  // Accessions and donor contacts (T-018c, D-114): accessions are made and
  // changed, never deleted; a contact may be deleted. Their produced-records
  // list and history are the migration's trigger's.
  ...ACCESSION_TABLE_PRIVILEGES,
  // Deed scans kept with their accession (T-066a, D-130): attached by
  // INSERT, removed by DELETE, never changed; their log only added to.
  ...ACCESSION_FILE_TABLE_PRIVILEGES,
  // Proposed changes while the approval step is on (T-035b1, D-140):
  // proposed, then decided once; never deleted (0121's guard).
  ...PENDING_CHANGE_TABLE_PRIVILEGES,
  // Held changes of a published asset's files (S-082, D-181): the attach
  // hold is written by 0144's trigger as the writer, a removal is asked for
  // here; decided once, never deleted (0144's guard).
  ...FILE_HOLD_TABLE_PRIVILEGES,
  // Storage (T-018d, D-115): levels and locations made and changed, never
  // deleted; moves insert only (a mistake is put right by a later move).
  ...STORAGE_TABLE_PRIVILEGES,
  // Relationship types (T-155b1, D-318): made and changed, never deleted.
  ...RELATIONSHIP_TYPE_TABLE_PRIVILEGES,
  // The Claude connection (T-107a, D-210): settings saved and changed,
  // levels set and removed; the change log and the action log only grow.
  ...ASSISTANT_TABLE_PRIVILEGES,
  // Problems Oculus finds in itself (T-107d, D-212): recorded and counted,
  // their state and note changed; never deleted.
  ...PROBLEM_TABLE_PRIVILEGES,
  ...REQUEST_COUNT_TABLE_PRIVILEGES,
  ...CONNECTOR_TABLE_PRIVILEGES,
  ...HOST_CHECK_TABLE_PRIVILEGES,
  // When the host's cron last ran (T-111e, D-242): one row, never deleted.
  ...CRON_RUN_TABLE_PRIVILEGES,
  ...UNSENT_MAIL_TABLE_PRIVILEGES,
  // Scheduled backups (T-130a, D-284): the schedule's one row and each run,
  // never deleted (a run's file removal is a timestamp).
  ...SCHEDULED_BACKUP_TABLE_PRIVILEGES,
  // Backup download links (T-130b, D-285): made, used and finished, never deleted.
  ...BACKUP_LINK_TABLE_PRIVILEGES,
  ...AUTHORITY_MERGE_TABLE_PRIVILEGES,
  ...SAVED_REPORT_TABLE_PRIVILEGES,
  // Loans and condition checks (T-018b, D-118): loans made and changed,
  // never deleted; checks insert only. A loan's records and history are the
  // migration's trigger's.
  ...LOAN_TABLE_PRIVILEGES,
  // Exhibitions (T-154a, D-316): made and changed, never deleted. The records
  // they name and their history are the migration's trigger's.
  exhibitions: ["INSERT", "UPDATE"],
  // Intakes (T-168a, D-351): made and changed, never deleted. The records
  // they name and their history are the migration's trigger's.
  intakes: ["INSERT", "UPDATE"],
  // Object exits (T-168b1, D-354): made and changed, never deleted. The
  // records they name and their history are the migration's trigger's.
  exits: ["INSERT", "UPDATE"],
  // Deaccessions (T-146a, D-339): made and changed, never deleted. The
  // records they name and their history are the migration's trigger's.
  deaccessions: ["INSERT", "UPDATE"],
  // Membership levels and memberships (T-142b, D-338): made and changed, never
  // deleted. Their history is the migration's trigger's.
  membership_levels: ["INSERT", "UPDATE"],
  memberships: ["INSERT", "UPDATE"],
  // Inventory checks (T-148a, 0498): made and changed while open, never deleted,
  // but for an entry added by a mark taken back (S-1970, 1484's trigger).
  inventories: ["INSERT", "UPDATE"],
  inventory_entries: ["INSERT", "UPDATE", "DELETE"],
  // Items marked missing or found outside one (S-3210, 1486): only ever added.
  missing_marks: ["INSERT"],
  // Saved sets of records (T-147a, D-353): made, changed and deleted by their owners.
  record_sets: ["INSERT", "UPDATE", "DELETE"],
  // Unfinished wizards (T-179, D-385): made, changed and deleted by their owners.
  wizard_drafts: ["INSERT", "UPDATE", "DELETE"],
  // Staff notifications (T-202a, 0830): events added and pruned; each
  // person's own marks and choices.
  notification_events: ["INSERT", "DELETE"],
  notification_marks: ["INSERT", "UPDATE", "DELETE"],
  notification_people: ["INSERT", "UPDATE"],
  // Custom working stages (T-193, D-470): sets made, changed and deleted by
  // system managers; a record's stage set, moved and cleared; moves only
  // ever added to the change log (0549's guard).
  stage_sets: ["INSERT", "UPDATE", "DELETE"],
  record_stages: ["INSERT", "UPDATE", "DELETE"],
  record_stage_events: ["INSERT"],
  // People tagged in a photo (T-195, D-471): tags made, changed and
  // removed by staff; their change log only ever added to (0550's guard).
  photo_tags: ["INSERT", "UPDATE", "DELETE"],
  photo_tag_events: ["INSERT"],
  // Old maps laid over today's (T-215, D-1465); their change log only ever
  // added to (1465's guard).
  old_maps: ["INSERT", "UPDATE", "DELETE"],
  old_map_events: ["INSERT"],
  // Sync keys (T-162c2a, D-361): made, and revoked once (0395's guard).
  // (Written here, not imported from sync-keys.ts: that module loads on
  // demand, and importing it put it in one-request start-up, S-362.)
  sync_keys: ["INSERT", "UPDATE"],
  // Syncs with other installs (T-162c3, D-488, 0494): links made, changed and
  // removed by system managers and their runs; what both installs agreed
  // on, the copies that keep failing and the conflicts found, per link.
  sync_links: ["INSERT", "UPDATE", "DELETE"],
  sync_agreed: ["INSERT", "UPDATE", "DELETE"],
  sync_failures: ["INSERT", "UPDATE", "DELETE"],
  sync_conflicts: ["INSERT", "UPDATE", "DELETE"],
  // A copy left part-way while its files arrive (T-162c4a, D-490, 0552).
  sync_partial_copies: ["INSERT", "UPDATE", "DELETE"],
  // A person's choice settling a conflict (T-162d, D-492, 0571).
  sync_resolutions: ["INSERT", "UPDATE", "DELETE"],
  // Copies waiting for the receiving side's review (S-497, 0837).
  sync_reviews: ["INSERT", "UPDATE", "DELETE"],
  // Sites an organization puts in the install's portal (T-161, D-489, 0495):
  // joined by INSERT, left by DELETE.
  portal_sites: ["INSERT", "DELETE"],
  // Renewal reminders sent (S-303): only ever added.
  membership_reminders: ["INSERT"],
  // Gifts, funds and campaigns (T-142c, D-338): made and changed, never
  // deleted. A gift's history is the migration's trigger's.
  gift_designations: ["INSERT", "UPDATE"],
  gifts: ["INSERT", "UPDATE"],
  // Pledges (T-142d): made and changed, never deleted.
  pledges: ["INSERT", "UPDATE"],
  // Volunteers and their hours (T-142e): made and changed, never deleted.
  volunteers: ["INSERT", "UPDATE"],
  volunteer_hours: ["INSERT", "UPDATE"],
  // Collection management events (T-159a, D-331): only ever added.
  collection_events: ["INSERT"],
  // Collection assessments (T-134, D-405): only ever added.
  collection_assessments: ["INSERT"],
  // Recurring care (S-555, D-670, 0680): tasks changed, never deleted; what was done only ever added.
  care_tasks: ["INSERT", "UPDATE"],
  care_done: ["INSERT"],
  care_reminders: ["INSERT"],
  // What a record needs (S-632, D-671, 0681): each save a new version, only ever added.
  record_care_needs: ["INSERT"],
  // Emergency plans (S-627, D-672, 0682): each save a new version; salvage priorities come and go.
  emergency_plans: ["INSERT"],
  salvage_priorities: ["INSERT", "UPDATE", "DELETE"],
  // The people a site names in public (T-201, D-730, 0824), their groups and the change log.
  // The media browser's folders, and the archive's pictures kept in them (S-2810).
  site_media_folders: ["INSERT", "UPDATE", "DELETE"],
  site_archive_pictures: ["INSERT", "UPDATE", "DELETE"],
  personnel_types: ["INSERT", "UPDATE"],
  personnel_profiles: ["INSERT", "UPDATE", "DELETE"],
  personnel_events: ["INSERT"],
  // Each person's profile for the people they work with (S-3170, D-1500, 1500), and its change log.
  staff_profiles: ["INSERT", "UPDATE"],
  staff_profile_events: ["INSERT"],
  // Messages between the people who sign in, and the files sent (S-3300, D-1501, 1501).
  staff_conversations: ["INSERT", "UPDATE"],
  staff_conversation_people: ["INSERT", "UPDATE"],
  staff_messages: ["INSERT"],
  staff_files: ["INSERT", "UPDATE", "DELETE"],
  staff_mail_choices: ["INSERT", "UPDATE"],
  // Tickets (S-3310, D-1502, 1502).
  staff_tickets: ["INSERT", "UPDATE"],
  staff_ticket_posts: ["INSERT"],
  staff_ticket_people: ["INSERT", "UPDATE", "DELETE"],
  // Who made a site (S-3340, D-1505, 1505), and asking for one to be deleted
  // (S-3350, D-1506, 1506): kept, never deleted.
  site_creations: ["INSERT"],
  site_deletions: ["INSERT", "UPDATE"],
  // Damage and loss (S-628, D-673, 0683): each save a new version, only ever added.
  incidents: ["INSERT"],
  incident_objects: ["INSERT"],
  incident_reports: ["INSERT"],
  // Rights records (S-629, D-710, 0818): each save a new version, only ever added.
  rights_records: ["INSERT"],
  rights_record_objects: ["INSERT"],
  // Reproductions (S-630, D-711, 0819): each save a new version, only ever added.
  reproduction_requests: ["INSERT"],
  reproduction_request_records: ["INSERT"],
  reproduction_details: ["INSERT"],
  // Entry terms and signatures (S-631, D-712, 0820): only ever added.
  entry_terms: ["INSERT"],
  movement_signatures: ["INSERT"],
  // Uses of the collection (S-616, D-649, 0645): changed, never deleted (0645's guard).
  collection_uses: ["INSERT", "UPDATE"],
  // Documentation plans, collections reviews and audits (S-633, D-680, 0690): changed, never
  // deleted (0690's guards); a review's results only ever added.
  documentation_plans: ["INSERT", "UPDATE"],
  documentation_projects: ["INSERT", "UPDATE"],
  collection_reviews: ["INSERT", "UPDATE"],
  collection_review_results: ["INSERT"],
  collection_audits: ["INSERT", "UPDATE"],
  collection_audit_checks: ["INSERT", "UPDATE"],
  // Links to one report for someone without an account (T-176b2, D-681, 0691): made, then
  // revoked once, never deleted; what happened to each only ever added.
  report_shares: ["INSERT", "UPDATE"],
  report_share_events: ["INSERT"],
  // Their readers' replies (T-176c, D-682, 0812): decided once, never deleted; their photographs
  // go when they are decided, and what happened to each copy is only ever added.
  report_share_replies: ["INSERT", "UPDATE"],
  report_share_reply_files: ["INSERT", "DELETE"],
  // A reply being accepted (S-1463, 1451): its row goes when it is decided.
  report_reply_acceptances: ["INSERT", "UPDATE", "DELETE"],
  // Records too slow for a harvest, on a one-request host (S-1469, 1453).
  slow_records: ["INSERT", "UPDATE", "DELETE"],
  // Imports kept for the background job (S-1468, 1452); old ended ones are removed.
  import_jobs: ["INSERT", "UPDATE", "DELETE"],
  report_share_reply_file_events: ["INSERT"],
  // Conservation treatments (T-170a, D-466): each save a new version, only ever added.
  conservation_treatments: ["INSERT"],
  // Object valuations (T-170b, D-467): only ever added.
  object_valuations: ["INSERT"],
  // Insurance policies (T-170c1, D-468): each save a new version, only ever added.
  insurance_policies: ["INSERT"],
  // Policy renewal reminders sent (T-170c2b, D-469): only ever added.
  policy_reminders: ["INSERT"],
  // Loan agreement wording and loan reminders (S-472, D-690): only ever added.
  loan_agreement_wordings: ["INSERT"],
  loan_reminders: ["INSERT"],
  // A recording's captions, subtitles, descriptions and chapters (T-141c,
  // D-363): saved, replaced and removed by staff who may edit the asset.
  recording_tracks: ["INSERT", "UPDATE", "DELETE"],
  // Changes of a public recording's tracks waiting for approval (S-523):
  // asked for, then decided once; never deleted (0817's guard).
  recording_track_holds: ["INSERT", "UPDATE"],
  // The text on a file's pages (T-117a, D-384): saved and corrected; it
  // goes with its file (the cascade), never deleted on its own.
  file_texts: ["INSERT", "UPDATE"],
  // Where a page's words are on its image (T-157a): saved by the OCR pass
  // with each reading; they go with their page (the cascade).
  file_text_words: ["INSERT", "UPDATE"],
  // Files whose text wants reading (T-117b, D-401): noted with each new
  // stored file (insertStoredFile, D-550) and by "Read the text", dropped or
  // marked by the OCR pass.
  file_text_wanted: ["INSERT", "UPDATE", "DELETE"],
  // Each time every unread file was asked for (S-619, 0822): insert-only.
  file_text_requests: ["INSERT"],
  // Format identification (T-144b1, D-543): a result per content, added and
  // read again (its guard refuses removal and a key change).
  file_formats: ["INSERT", "UPDATE"],
  // Contents whose copy the format pass couldn't read, and when to try again:
  // dropped when the content is identified.
  file_format_waits: ["INSERT", "UPDATE", "DELETE"],
  // The organization's own risk marks on formats (S-590, 0852).
  format_risk_marks: ["INSERT", "UPDATE", "DELETE"],
  // What JHOVE said of each preservation copy (S-538, 0856): checked again
  // when it gave no verdict, dropped with the copy.
  preservation_copy_validations: ["INSERT", "UPDATE", "DELETE"],
  // What is made from each format (S-592, 0854).
  normalization_rules: ["INSERT", "UPDATE", "DELETE"],
  // Technical metadata (S-591, 0853): a result per content, read again and
  // dropped with its content's last file; copies that couldn't be read.
  file_technical_metadata: ["INSERT", "UPDATE", "DELETE"],
  file_technical_waits: ["INSERT", "UPDATE", "DELETE"],
  // Scheduled fixity checks (T-144b2, D-544): each content's last check
  // (its guard refuses removal and a key change), every failure (insert-only)
  // and a large copy's check in progress (dropped when it ends).
  file_fixity: ["INSERT", "UPDATE"],
  file_fixity_failures: ["INSERT"],
  file_fixity_progress: ["INSERT", "UPDATE", "DELETE"],
  // When each copy is next due for its check, worked out again as checks end
  // and files come and go, and how far that sweep got (S-537, D-780).
  file_fixity_due: ["INSERT", "UPDATE", "DELETE"],
  file_fixity_sweeps: ["INSERT", "UPDATE"],
  // The failures told by email and looked at (S-596, D-783).
  fixity_alerts: ["INSERT", "UPDATE"],
  // A large second copy made in parts (S-541, D-619): how far it got, claimed
  // by the run writing it, dropped when the copy is made or starts again.
  second_copy_progress: ["INSERT", "UPDATE", "DELETE"],
  // Usage statistics (T-151, D-631): counters added to in batches by the
  // public server (one row per site, day, kind and subject).
  usage_counts: ["INSERT", "UPDATE"],
  // Visitor analytics, heatmaps and Google Analytics (T-203, D-970): old rows are deleted on time.
  organization_google_analytics: ["INSERT", "UPDATE"],
  site_insights: ["INSERT", "UPDATE"],
  insight_visits: ["INSERT", "UPDATE", "DELETE"],
  insight_counts: ["INSERT", "UPDATE", "DELETE"],
  insight_spots: ["INSERT", "UPDATE", "DELETE"],
  // The weekly check for broken links (T-209c, D-1101): what is no longer linked to is forgotten.
  site_link_sweeps: ["INSERT", "UPDATE"],
  // Addresses nobody needs sent on (S-2860).
  site_ignored_addresses: ["INSERT", "DELETE"],
  site_links: ["INSERT", "DELETE"],
  site_link_checks: ["INSERT", "UPDATE", "DELETE"],
  // Partner collections (T-216, D-1470): what is gone at the source is deleted; the log only grows.
  partners: ["INSERT", "UPDATE", "DELETE"],
  partner_records: ["INSERT", "UPDATE", "DELETE"],
  partner_events: ["INSERT"],
  // Handwriting read on another computer (T-217, D-1475): one not judged yet may be taken off.
  handwriting_pages: ["INSERT", "UPDATE", "DELETE"],
  // Spreadsheets saved as drafts (T-116 part, 0626): by hash, added to on a
  // second save the person meant.
  spreadsheet_import_files: ["INSERT", "UPDATE"],
  // Saved columns and updates that can be undone (T-116, 0640).
  spreadsheet_mappings: ["INSERT", "UPDATE", "DELETE"],
  spreadsheet_updates: ["INSERT", "UPDATE", "DELETE"],
  // PastPerfect imports and what each made (S-554, 0821): kept, an undo only marked.
  pastperfect_imports: ["INSERT", "UPDATE"],
  pastperfect_import_steps: ["INSERT", "UPDATE"],
  // The preservation history (T-144b3, D-545): insert-only events.
  file_preservation_events: ["INSERT"],
  // Preservation copies (T-144b4, D-546): a copy made, and deleted when no
  // record file holds its original (its trigger refuses a change in place);
  // the purge's log of copies insert-only; the originals waiting.
  preservation_copies: ["INSERT", "DELETE"],
  preservation_copy_events: ["INSERT"],
  preservation_copy_waits: ["INSERT", "UPDATE", "DELETE"],
  // BagIt export (T-144b5, D-547): the setting saved; a bag asked for, its
  // steps and state changed by the job; its work list and entries deleted
  // once it is finished; who asked, downloaded or changed the setting
  // insert-only.
  bag_settings: ["INSERT", "UPDATE"],
  bag_exports: ["INSERT", "UPDATE"],
  bag_export_items: ["INSERT", "UPDATE", "DELETE"],
  bag_export_entries: ["INSERT", "DELETE"],
  bag_export_events: ["INSERT"],
  // A finished bag's check (S-593, 0855): asked for, then moved on by the job.
  bag_checks: ["INSERT", "UPDATE"],
  // Two-way Archivematica (T-144b6, D-548): the settings saved; a transfer
  // asked for and moved on by the job; its file list deleted once it is
  // finished; links made and given their DIP; events insert-only.
  archivematica_settings: ["INSERT", "UPDATE"],
  archivematica_transfers: ["INSERT", "UPDATE"],
  archivematica_transfer_files: ["INSERT", "DELETE"],
  archivematica_links: ["INSERT", "UPDATE"],
  archivematica_events: ["INSERT"],
  // Off-site copies (S-594, D-781): the settings saved, what the job last
  // found, a copy sent and moved on; events insert-only.
  offsite_settings: ["INSERT", "UPDATE"],
  offsite_state: ["INSERT", "UPDATE"],
  offsite_copies: ["INSERT", "UPDATE"],
  offsite_events: ["INSERT"],
  // How often and how hard stored files are looked after (S-597, D-784).
  preservation_schedule: ["INSERT", "UPDATE"],
  // A site's OCR languages (T-117b, D-401): set and changed.
  site_ocr_languages: ["INSERT", "UPDATE"],
  // Reading-room researchers (T-198a, D-344): made, changed and deleted on
  // request; their visits added and removed; the change log insert only.
  researchers: ["INSERT", "UPDATE", "DELETE"],
  researcher_visits: ["INSERT", "DELETE"],
  researcher_events: ["INSERT"],
  // Their requests and checkouts (T-198b, D-352): made, then moved on
  // (requested → out → returned, or cancelled); deleted with the researcher,
  // or once finished and past the organization's period (T-198d, D-364:
  // 0400's guard refuses any other).
  reading_room_checkouts: ["INSERT", "UPDATE", "DELETE"],
  // How long names stay, and the counts left when they go (T-198d, D-364).
  reading_room_retention: ["INSERT", "UPDATE"],
  reading_room_tallies: ["INSERT", "UPDATE"],
  // Copies made (T-198c, D-362): only ever added; deleted with the researcher.
  reading_room_copies: ["INSERT"],
  // The change log of people and roles (T-048, D-084): insert only.
  ...PEOPLE_TABLE_PRIVILEGES,
  // Custom roles (T-041a, D-121): made, changed and deleted (only while
  // nobody holds one, 0143's guard); their change log insert only.
  ...CUSTOM_ROLE_TABLE_PRIVILEGES,
  // Two-step alert notices (D-085): one row per alert, only ever added.
  ...ALERT_NOTICE_TABLE_PRIVILEGES,
  // Shares between sites (T-041b, D-094): offered, then moved along their
  // life; never deleted by the writer. Since 0043 they outlive their record,
  // ending as `deleted` or `moved` (S-036b).
  ...SHARE_TABLE_PRIVILEGES,
  // A published record shown on more of its organization's sites (T-122,
  // D-288): shown by INSERT, stopped by DELETE; the log insert only.
  ...RECORD_SITE_SHOWING_TABLE_PRIVILEGES,
  // Assets hidden from the public (T-132a, D-391): hidden by INSERT, shown
  // by DELETE; the log insert only.
  ...HIDDEN_ASSET_TABLE_PRIVILEGES,
  // Image adjustments (S-437b, D-430): set, changed, reset; the log insert only.
  ...IMAGE_ADJUSTMENT_TABLE_PRIVILEGES,
  // Image rights (T-158b, D-432): set, changed, cleared; the log insert only.
  ...IMAGE_RIGHTS_TABLE_PRIVILEGES,
  // Sign-in pictures (T-124k, D-409): chosen, credit changed, taken away;
  // the log insert only.
  ...SIGN_IN_PICTURE_TABLE_PRIVILEGES,
  // Visitor groups and cultural protocols (T-172a, D-502): groups and
  // protocols made, changed and removed, a record put under one or taken
  // off; the log insert only.
  ...CULTURAL_PROTOCOL_TABLE_PRIVILEGES,
  // Visitor accounts and group membership (T-172c, D-658).
  ...VISITOR_ACCOUNT_TABLE_PRIVILEGES,
  // Visitors' favourites and saved lists (T-172e, D-667).
  ...VISITOR_LIST_TABLE_PRIVILEGES,
  // Volunteer transcription (T-140a, D-504): records opened and closed,
  // what volunteers send (only the review set, once), pages' states.
  ...TRANSCRIPTION_TABLE_PRIVILEGES,
  ...ITEM_MESSAGE_TABLE_PRIVILEGES,
  // TK and BC Labels (T-173a): a record's list replaced whole; the log
  // insert only.
  ...CULTURAL_LABEL_TABLE_PRIVILEGES,
  // Community records (T-174, 0665).
  ...COMMUNITY_RECORD_TABLE_PRIVILEGES,
  ...RECORD_POSITION_TABLE_PRIVILEGES,
  // An item's scans in their own order (S-878, 0960): an item's order
  // replaced whole (DELETE then INSERT).
  scan_order: ["INSERT", "DELETE"],
  // The main picture of a person, place or event (S-2880, 1440): chosen, and
  // changed in place.
  main_pictures: ["INSERT", "UPDATE"],
  // The NAGPRA switch and mark (T-171b1): the mark made, changed and taken
  // off; its log insert only.
  ...NAGPRA_TABLE_PRIVILEGES,
  // Installs and rollbacks in the change log (T-060a): append-only.
  ...SYSTEM_EVENT_TABLE_PRIVILEGES,
  // Site passwords (T-019d1, D-128): a row per site, changed in place
  // (never deleted); unlocks made and removed; their change log insert only.
  ...SITE_PASSWORD_TABLE_PRIVILEGES,
  // A site's public access and visitors' unlocks (T-080f2, D-152): the
  // setting made and changed, its log insert only, unlocks made and deleted.
  ...SITE_PUBLIC_ACCESS_TABLE_PRIVILEGES,
  // Definitions made or changed (S-064, D-117): append-only, written by
  // migration 0058's triggers.
  ...DEFINITION_EVENT_TABLE_PRIVILEGES,
  // Stored OAI-PMH datestamps (S-041, D-108): made and moved by the
  // background pass; a record that stops being shown is marked, never deleted.
  oai_datestamps: ["INSERT", "UPDATE"],
  // EAD imports (T-059c2, D-142): one row per confirmed import, only added.
  ...EAD_IMPORT_TABLE_PRIVILEGES,
  // The public search index (T-080d2, D-153): each site's set replaced by
  // the background pass; a record no longer shown loses its row.
  public_search_documents: ["INSERT", "UPDATE", "DELETE"],
  // The public Subjects counts kept for one-request mode (S-447, D-560): one
  // row per site, replaced in place by the background pass.
  public_subject_counts: ["INSERT", "UPDATE"],
  // The day each sitemap address last changed (S-440d, D-564): made and
  // moved by the background pass; an item no longer shown loses its row.
  sitemap_days: ["INSERT", "UPDATE", "DELETE"],
  // Themes and each site's theme settings (T-079a, D-135): installed and
  // installed again (UPDATE also for the lock a site's save takes), chosen
  // and adjusted; never deleted by the writer.
  themes: ["INSERT", "UPDATE"],
  site_themes: ["INSERT", "UPDATE"],
  // Installed packs (T-123b, D-283): installed, installed again and removed
  // (S-519, 0832 logs each removal).
  packs: ["INSERT", "UPDATE", "DELETE"],
  // Which of them a site's builder offers (S-520, 0833): chosen and unchosen.
  site_packs: ["INSERT", "DELETE"],
  // A site's design drafts (T-084b, D-149): saved and deleted; their log
  // insert only.
  ...SITE_DESIGN_TABLE_PRIVILEGES,
  // A site's live menus (T-084c, D-159): made and changed, never deleted.
  ...SITE_MENU_TABLE_PRIVILEGES,
  // A site's redirects from old links (T-088a, D-167): made, changed and removed.
  ...SITE_REDIRECT_TABLE_PRIVILEGES,
  ...SITE_PUBLIC_PATH_TABLE_PRIVILEGES,
  ...SITE_PAGE_TABLE_PRIVILEGES,
  // What visitors send through a site's forms (T-088h1, D-173): made, then only its status changed.
  ...PUBLIC_SUBMISSION_TABLE_PRIVILEGES,
  // Draft records made from submissions (T-165, D-505): added only.
  ...SUBMISSION_RECORD_TABLE_PRIVILEGES,
  ...SITE_HEADER_FOOTER_TABLE_PRIVILEGES,
  // A site's field toggles (T-082a, D-164): made and changed, never deleted.
  ...SITE_FIELD_DISPLAY_TABLE_PRIVILEGES,
  // A site's search and sharing settings (T-088c1, D-169): made and changed, never deleted.
  ...SITE_SEARCH_TABLE_PRIVILEGES,
  // "Powered by Oculus" in a site's footer (T-108, D-218): made and changed; its log insert only.
  ...SITE_FOOTER_CREDIT_TABLE_PRIVILEGES,
  // A site's Advanced design setting (T-131f, D-247): made and changed; its log insert only.
  // Kept here, as site-advanced-design.ts is loaded on demand (T-131t).
  site_advanced_designs: ["INSERT", "UPDATE"],
  site_advanced_design_events: ["INSERT"],
  // Builder pages' revisions (T-131c2, D-247): written at publish, the oldest deleted; restores logged.
  // Kept here, as site-page-revisions.ts is loaded on demand (T-131t).
  site_page_revisions: ["INSERT", "DELETE"],
  site_page_revision_events: ["INSERT"],
  // Every version of a header and its menus (T-209b, D-1093): written at publish, never changed or deleted.
  // Kept here, as site-header-versions.ts is loaded on demand.
  site_header_versions: ["INSERT"],
  // Links that show an exhibit before it is published (T-207l, D-1080): made, then turned off once.
  // Kept here, as exhibit-previews.ts is loaded on demand.
  exhibit_previews: ["INSERT", "UPDATE"],
  // When a site's design or an exhibit is to be published by itself (T-207m, D-1081): set, then ended once.
  // Kept here, as publish-dates.ts is loaded on demand.
  site_publish_dates: ["INSERT", "UPDATE"],
  // Past exhibits and those in the Trash (S-2940, D-1410): moved, put back, and gone with the exhibit.
  // Kept here, as exhibits-away.ts is loaded on demand.
  site_exhibits_put_away: ["INSERT", "UPDATE", "DELETE"],
  // The page builder's library (T-131l, D-511): saved and deleted, never changed.
  // Kept here, as site-builder-templates.ts is loaded on demand (T-131t).
  site_builder_templates: ["INSERT", "DELETE"],
  // The rights a site offers in the record editor (T-112, D-223): made and changed; its log insert only.
  ...SITE_RIGHTS_CHOICE_TABLE_PRIVILEGES,
  // A site's news posts and events (T-088j1, D-176): written and deleted.
  ...SITE_NEWS_TABLE_PRIVILEGES,
  // A site's logo (T-079c, D-138): set, described, replaced or taken off; its log append-only.
  ...SITE_LOGO_TABLE_PRIVILEGES,
  // A site's own media (T-088e1, D-171): added, described, removed; its log append-only.
  ...SITE_MEDIA_TABLE_PRIVILEGES,
  // Deed of gift templates (T-069c, D-145): made and moved along (UPDATE
  // also for their row lock), versions and events only ever added, a
  // site's offered set replaced (DELETE then INSERT).
  deed_templates: ["INSERT", "UPDATE"],
  deed_template_versions: ["INSERT"],
  deed_template_events: ["INSERT"],
  deed_template_sites: ["INSERT", "DELETE"],
  // Signed deed forms (T-067b, D-151): stored, then reviewed once; never
  // deleted, and what was signed never changed (0205's trigger).
  deed_submissions: ["INSERT", "UPDATE"],
  // Photos and files sent with the online deed form (T-067c2c1, D-158): held
  // for their form, joined to the signed form once (UPDATE), or deleted
  // when their form expired unsent (0206's trigger keeps joined ones); the
  // log append-only.
  deed_form_files: ["INSERT", "UPDATE", "DELETE"],
  deed_form_file_events: ["INSERT"],
  // Links that open the deed form for one donor (T-067d1, D-160): made,
  // then used or revoked once (0207's trigger); never deleted.
  ...DEED_FORM_LINK_TABLE_PRIVILEGES,
});

/**
 * The writer's privileges, as statements with `%I` for the role (quoted by
 * PostgreSQL's `format`): USAGE on the schema, SELECT on every table, then
 * `WRITER_PRIVILEGES`.
 */
export const WRITER_GRANTS: readonly string[] = Object.freeze([
  "GRANT USAGE ON SCHEMA public TO %I",
  "GRANT SELECT ON ALL TABLES IN SCHEMA public TO %I",
  ...Object.entries(WRITER_PRIVILEGES).map(
    ([table, privileges]) => `GRANT ${privileges.join(", ")} ON public.${table} TO %I`,
  ),
]);

/**
 * `public` (every role) and `pg_` names (PostgreSQL's own roles), in any
 * case: never a writer, never given a grant (S-052 third review).
 */
export function reservedRoleName(role: string): boolean {
  const name = role.toLowerCase();
  return name === "public" || name.startsWith("pg_");
}

/** A role name `grantWriterRole` takes: lower case, digits and `_`, up to 63 characters. */
const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/**
 * Gives `role` the writer's privileges (`WRITER_GRANTS`) in the connected
 * database. Run as the owner of the tables (the migrating role), in a
 * transaction. The role must exist. Also tries `grantIdentityRead`, which
 * only a superuser (or a role holding that grant with its option) can do:
 * `identityReadable` says whether the role can now read the cluster's
 * system identifier, which the purge of removed files needs (S-052).
 */
export async function grantWriterRole(
  db: Queryable,
  role: string,
): Promise<{ readonly identityReadable: boolean }> {
  if (!ROLE_NAME.test(role)) {
    throw new TypeError("A role name is lower case letters, digits and _, at most 63 characters.");
  }
  if (reservedRoleName(role)) {
    throw new TypeError("PUBLIC and pg_ roles are never Oculus's writer.");
  }
  for (const statement of WRITER_GRANTS) {
    // Names can't be parameters: the name goes in through set_config and is
    // quoted by format('%I').
    await db.rows(sql`SELECT set_config('oculus.grant_role', ${role}, true),
                             set_config('oculus.grant_statement', ${statement}, true)`);
    await db.execute(sql`DO $$ BEGIN
      EXECUTE format(current_setting('oculus.grant_statement'), current_setting('oculus.grant_role'));
    END $$`);
  }
  return { identityReadable: await grantIdentityRead(db, role) };
}

/**
 * The REVOKE statements that would take CREATE on the connected database
 * and on any schema away from `role` (held directly or through PUBLIC),
 * read from the catalogs by any role (D-225). `checkWriterConnection`
 * refuses a writer that holds either; setup on a shared host (where every
 * linked user gets both, and only the host can take them away) prints
 * these so the request to the host can be sent before the server is
 * started. Empty when the role holds neither, or doesn't exist.
 */
export async function createRevokesFor(db: Queryable, role: string): Promise<string[]> {
  const rows = await db.rows<{ statement: string }>(sql`
    WITH r AS (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = ${role})
    SELECT DISTINCT pg_catalog.format('REVOKE CREATE ON DATABASE %I FROM %s;', d.datname,
             CASE WHEN x.grantee = 0 THEN 'PUBLIC'
                  ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(x.grantee)::text) END) AS statement
      FROM r, pg_catalog.pg_database d,
           pg_catalog.aclexplode(COALESCE(d.datacl, pg_catalog.acldefault('d', d.datdba))) AS x
     WHERE d.datname = pg_catalog.current_database()
       AND x.grantee IN (r.oid, 0) AND x.privilege_type = 'CREATE'
    UNION
    SELECT DISTINCT pg_catalog.format('REVOKE CREATE ON SCHEMA %I FROM %s;', n.nspname,
             CASE WHEN x.grantee = 0 THEN 'PUBLIC'
                  ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(x.grantee)::text) END)
      FROM r, pg_catalog.pg_namespace n,
           pg_catalog.aclexplode(COALESCE(n.nspacl, pg_catalog.acldefault('n', n.nspowner))) AS x
     WHERE x.grantee IN (r.oid, 0) AND x.privilege_type = 'CREATE'`);
  // "DATABASE" sorts before "SCHEMA": the database's line first.
  return rows.map((row) => row.statement).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * The line to show when `grantIdentityRead` couldn't make its grant
 * (S-052, D-086): nothing fails over it, but the purge refuses until then.
 */
export function identityGrantHint(role: string): string {
  return `Purging removed files will answer identity_unknown until a superuser runs, in this database: GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO ${role};`;
}

/**
 * Lets `role` (default: the connected role) read the cluster's system
 * identifier, `GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system()`, in
 * the connected database (S-052): without it the database's identity is
 * only `-:<oid>`, which a restore into a fresh cluster shares, and the purge
 * of removed files refuses (`identity_unknown`). Only a superuser can grant
 * it; for anyone else it changes nothing and never fails (safe inside a
 * transaction). Returns whether the role can read it now.
 */
export async function grantIdentityRead(db: Queryable, role?: string): Promise<boolean> {
  const [who] = await db.rows<{ name: string }>(sql`SELECT current_user::text AS name`);
  const target = role ?? who?.name ?? "";
  if (reservedRoleName(target)) throw new TypeError("PUBLIC and pg_ roles are never given this.");
  const [already] = await db.rows<{ ok: boolean }>(sql`
    SELECT pg_catalog.has_function_privilege(${target}, 'pg_catalog.pg_control_system()', 'EXECUTE')
      AS ok`);
  if (already?.ok === true) return true;
  await db.rows(sql`SELECT set_config('oculus.grant_role', ${target}, true)`);
  await db.execute(sql`DO $$ BEGIN
    EXECUTE format('GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO %I',
                   current_setting('oculus.grant_role'));
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END $$`);
  const [now] = await db.rows<{ ok: boolean }>(sql`
    SELECT pg_catalog.has_function_privilege(${target}, 'pg_catalog.pg_control_system()', 'EXECUTE')
      AS ok`);
  return now?.ok === true;
}

/** What `checkWriterConnection` finds wrong with the connection's role. */
export interface WriterRoleProblem {
  readonly code:
    | "superuser"
    | "createrole"
    | "bypasses_row_security"
    | "replication"
    | "replication_role"
    | "role_setting"
    | "role_membership"
    | "owner"
    | "owns_object"
    | "object_privilege"
    | "extra_privilege"
    | "column_privilege"
    | "default_privilege"
    | "database_create"
    | "schema_create"
    | "parameter_privilege"
    | "trigger_not_always"
    | "subscription"
    | "security_definer_function"
    | "missing_privilege";
  readonly message: string;
}

/**
 * Settings a deployment may give the writer with `ALTER ROLE … SET`: time
 * limits and the name it shows. Any other setting on the writer's role (in
 * this database or all) is refused; on all roles, only
 * `session_replication_role` is.
 */
export const ALLOWED_ROLE_SETTINGS: readonly string[] = Object.freeze([
  "lock_timeout",
  "statement_timeout",
  "idle_in_transaction_session_timeout",
  "idle_session_timeout",
  "transaction_timeout",
  "application_name",
]);

/** At most this many items are named in a message; the rest are counted. */
const LISTED = 5;

function listed(items: readonly string[]): string {
  const shown = items.slice(0, LISTED).join(", ");
  return items.length > LISTED ? `${shown} and ${String(items.length - LISTED)} more` : shown;
}

/**
 * What is wrong with writing through this connection (D-067). An
 * **allowlist**: the writer must be a plain role holding exactly what
 * `grantWriterRole` gives, read from the catalogs' ACLs rather than through
 * `has_*_privilege` (which count only inherited privileges and miss column
 * grants). Checked for the role in effect (`current_user`) and the login
 * (`session_user`), since a session can `SET ROLE` back to the role it
 * logged in as. Each must:
 * - have none of SUPERUSER, CREATEROLE, BYPASSRLS, REPLICATION;
 * - be a member of **no role at all** (any `pg_auth_members` row, whatever
 *   its INHERIT, SET or ADMIN options): a role it can `SET ROLE` to, or
 *   re-grant itself, could hold TRIGGER, a parameter, CREATE or a predefined
 *   role such as `pg_create_subscription` or `pg_write_server_files`;
 * - own nothing in `public`, not `public` itself and not the database;
 * - be granted, itself or through PUBLIC, no table privilege in `public`
 *   beyond SELECT and `WRITER_PRIVILEGES` (PUBLIC: none), no column
 *   privilege at all, no default privileges (on future tables or
 *   sequences), no CREATE on the database or on `public`, and no SET or
 *   ALTER SYSTEM on any parameter (`session_replication_role = replica`
 *   turns ordinary triggers off).
 * It must also own nothing anywhere in this database or shared
 * (`pg_shdepend`: subscriptions, large objects, servers, publications …),
 * hold privileges on nothing but public's tables, schema public and
 * databases, have no GRANT OPTION (on tables, any database or schema
 * public: it could hand its privileges on), and have no session settings
 * but `ALLOWED_ROLE_SETTINGS` (nor may every role have
 * `session_replication_role` set). Temporary objects of its sessions are
 * not counted as owned. This session must not be in replica mode, every
 * non-internal trigger on public's tables must be ALWAYS
 * (`trigger_not_always`), and the database must have no subscription
 * (`subscription`). And the role in effect must hold every privilege
 * `grantWriterRole` gives. Empty when the connection is fit to be the service's. Run it at
 * startup and after every migration (new tables, new default privileges).
 */
export async function checkWriterConnection(
  db: Queryable,
  options: {
    /**
     * D-226 (`OCULUS_ALLOW_HOST_WRITER_CREATE=on`, amends this check): the
     * writer's own CREATE on the database and on schema `public`, which a
     * shared host grants and won't revoke, isn't a problem. CREATE through
     * PUBLIC or on any other schema still is, and so is owning anything.
     */
    readonly allowHostCreate?: boolean;
  } = {},
): Promise<WriterRoleProblem[]> {
  return checkRoleConnection(db, {
    selectAll: true,
    privileges: WRITER_PRIVILEGES,
    functions: [],
    noun: "writer",
    grant: "grantWriterRole",
    allowHostCreate: options.allowHostCreate === true,
  });
}

/** What a connection's role may hold, for `checkRoleConnection`. */
interface RoleProfile {
  /** SELECT on every table in `public` (the writer) or on none (the public reader). */
  readonly selectAll: boolean;
  /** Table privileges beyond SELECT, which the role must hold exactly. */
  readonly privileges: Readonly<Record<string, readonly string[]>>;
  /** Functions (with their argument types) the role must be able to EXECUTE. */
  readonly functions: readonly string[];
  readonly noun: string;
  readonly grant: string;
  /**
   * When set, every SECURITY DEFINER function the role can execute (through
   * PUBLIC or a grant, in any schema) must be in this list
   * (`schema.name(argument types)`); others are `security_definer_function`.
   */
  readonly definers?: readonly string[];
  /** D-226: the role's own CREATE on the database and on `public` is allowed. */
  readonly allowHostCreate?: boolean;
}

async function checkRoleConnection(
  db: Queryable,
  profile: RoleProfile,
): Promise<WriterRoleProblem[]> {
  const { noun } = profile;
  const tables = profile.selectAll ? Object.keys(profile.privileges) : [];
  const pairs = Object.entries(profile.privileges).flatMap(([table, privileges]) =>
    privileges.map((privilege) => [table, privilege] as const),
  );
  // A catalog read, never worth compiling: once the allowlist passed about 450
  // pairs, the planner's estimate passed jit_above_cost and every check spent
  // some 170 ms in JIT (train-M3-18). Off for this transaction only: the
  // caller's, or one of its own when `db` is a pool.
  const read = async (q: Queryable) => {
    await q.rows(sql`SELECT pg_catalog.set_config('jit', 'off', true)`);
    return q.rows<{
      current: boolean;
      superuser: boolean;
      createrole: boolean;
      bypass: boolean;
      replication: boolean;
      memberships: number;
      owner: boolean;
      extra: string[] | null;
      columns: string[] | null;
      defaults: string[] | null;
      database_create: string[] | null;
      schema_create: string[] | null;
      parameters: string[] | null;
      replica: boolean;
      settings: string[] | null;
      owns: string[] | null;
      objects: string[] | null;
      triggers: string[] | null;
      subscriptions: string[] | null;
      definers: string[] | null;
      privileges: boolean;
    }>(sql`
    WITH who AS (
      SELECT r.oid, r.rolname, r.rolsuper, r.rolcreaterole, r.rolbypassrls, r.rolreplication,
             w.current
      FROM (VALUES (current_user::text, true), (session_user::text, false)) AS w(name, current)
      JOIN pg_catalog.pg_roles r ON r.rolname = w.name
    ), allowed(table_name, privilege) AS (
      SELECT * FROM unnest(${pairs.map(([t]) => t)}::text[],
                           ${pairs.map(([, privilege]) => privilege)}::text[])
    ), public_tables AS (
      SELECT c.oid, c.relname, c.relkind,
             pg_catalog.aclexplode(COALESCE(c.relacl, pg_catalog.acldefault(
               (CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))) AS acl
      FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    )
    SELECT w.current,
           w.rolsuper AS superuser, w.rolcreaterole AS createrole,
           w.rolbypassrls AS bypass, w.rolreplication AS replication,
           (SELECT count(*)::integer FROM pg_catalog.pg_auth_members m
            WHERE m.member = w.oid) AS memberships,
           (EXISTS (SELECT 1 FROM pg_catalog.pg_class c
                    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public' AND pg_catalog.pg_has_role(w.oid, c.relowner, 'MEMBER'))
            OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p
                       JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
                       WHERE n.nspname = 'public' AND pg_catalog.pg_has_role(w.oid, p.proowner, 'MEMBER'))
            OR EXISTS (SELECT 1 FROM pg_catalog.pg_namespace n
                       WHERE n.nspname = 'public' AND pg_catalog.pg_has_role(w.oid, n.nspowner, 'MEMBER'))
            OR EXISTS (SELECT 1 FROM pg_catalog.pg_database d
                       WHERE d.datname = pg_catalog.current_database()
                         AND pg_catalog.pg_has_role(w.oid, d.datdba, 'MEMBER'))) AS owner,
           -- Table privileges granted to the role or to PUBLIC beyond the allowlist.
           (SELECT pg_catalog.array_agg(DISTINCT
                     t.relname || ' ' || (t.acl).privilege_type
                     || CASE WHEN (t.acl).grantee = 0 THEN ' (PUBLIC)' ELSE '' END
                     || CASE WHEN (t.acl).is_grantable THEN ' (grant option)' ELSE '' END)
            FROM public_tables t
            WHERE (t.acl).grantee IN (w.oid, 0)
              AND NOT ((t.acl).grantee = w.oid AND t.relkind <> 'S' AND NOT (t.acl).is_grantable
                       AND ((${profile.selectAll}::boolean AND (t.acl).privilege_type = 'SELECT')
                            OR EXISTS (SELECT 1 FROM allowed a
                                       WHERE a.table_name = t.relname
                                         AND a.privilege = (t.acl).privilege_type))))
           -- A grant option on any database or on schema public (S-015): it
           -- could hand CONNECT, TEMPORARY or USAGE on to other roles. PUBLIC
           -- can't hold grant options.
           || ARRAY(SELECT 'database ' || d.datname || ' ' || x.privilege_type || ' (grant option)'
                    FROM pg_catalog.pg_database d,
                         pg_catalog.aclexplode(COALESCE(d.datacl, pg_catalog.acldefault('d', d.datdba))) AS x
                    WHERE x.grantee = w.oid AND x.is_grantable)
           || ARRAY(SELECT 'schema public ' || x.privilege_type || ' (grant option)'
                    FROM pg_catalog.pg_namespace n,
                         pg_catalog.aclexplode(COALESCE(n.nspacl, pg_catalog.acldefault('n', n.nspowner))) AS x
                    WHERE n.nspname = 'public' AND x.grantee = w.oid AND x.is_grantable) AS extra,
           -- Any column privilege at all.
           (SELECT pg_catalog.array_agg(DISTINCT c.relname || '.' || a.attname || ' ' || x.privilege_type)
            FROM pg_catalog.pg_attribute a
            JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
            JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace,
                 pg_catalog.aclexplode(a.attacl) AS x
            WHERE n.nspname = 'public' AND a.attnum > 0 AND NOT a.attisdropped
              AND a.attacl IS NOT NULL AND x.grantee IN (w.oid, 0)) AS columns,
           -- Default privileges for future objects, but PUBLIC's own defaults
           -- (EXECUTE on functions, USAGE on types) that a revoke row repeats.
           (SELECT pg_catalog.array_agg(DISTINCT d.defaclobjtype::text || ' ' || x.privilege_type)
            FROM pg_catalog.pg_default_acl d, pg_catalog.aclexplode(d.defaclacl) AS x
            WHERE x.grantee IN (w.oid, 0)
              AND NOT (x.grantee = 0 AND ((d.defaclobjtype = 'f' AND x.privilege_type = 'EXECUTE')
                                          OR (d.defaclobjtype = 'T' AND x.privilege_type = 'USAGE')))) AS defaults,
           -- As the REVOKE that takes it away (D-225), for the message: on a
           -- shared host only the host can run it.
           (SELECT pg_catalog.array_agg(DISTINCT pg_catalog.format('REVOKE CREATE ON DATABASE %I FROM %s;',
                     d.datname, CASE WHEN x.grantee = 0 THEN 'PUBLIC'
                                     ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(x.grantee)::text) END))
            FROM pg_catalog.pg_database d,
                 pg_catalog.aclexplode(COALESCE(d.datacl, pg_catalog.acldefault('d', d.datdba))) AS x
            WHERE d.datname = pg_catalog.current_database()
              AND x.grantee IN (w.oid, 0) AND x.privilege_type = 'CREATE') AS database_create,
           -- CREATE on any schema: triggers pin search_path, but owner
           -- sessions (migrations, backups) use the default one.
           (SELECT pg_catalog.array_agg(DISTINCT pg_catalog.format('REVOKE CREATE ON SCHEMA %I FROM %s;',
                     n.nspname, CASE WHEN x.grantee = 0 THEN 'PUBLIC'
                                     ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(x.grantee)::text) END))
            FROM pg_catalog.pg_namespace n,
                 pg_catalog.aclexplode(COALESCE(n.nspacl, pg_catalog.acldefault('n', n.nspowner))) AS x
            WHERE x.grantee IN (w.oid, 0) AND x.privilege_type = 'CREATE') AS schema_create,
           -- pg_parameter_acl exists from PostgreSQL 15, the oldest supported (D-049).
           (SELECT pg_catalog.array_agg(DISTINCT p.parname || ' ' || x.privilege_type)
            FROM pg_catalog.pg_parameter_acl p, pg_catalog.aclexplode(p.paracl) AS x
            WHERE x.grantee IN (w.oid, 0)) AS parameters,
           -- This session must not be in replica mode, where ordinary
           -- triggers and foreign keys don't fire.
           pg_catalog.current_setting('session_replication_role') <> 'origin' AS replica,
           -- Settings applied to new sessions of the role (or of every role)
           -- in this database or in all.
           (SELECT pg_catalog.array_agg(DISTINCT c.setting)
            FROM pg_catalog.pg_db_role_setting d
            CROSS JOIN LATERAL unnest(d.setconfig) AS c(setting)
            WHERE d.setdatabase IN (0, (SELECT oid FROM pg_catalog.pg_database
                                        WHERE datname = pg_catalog.current_database()))
              AND ((d.setrole = w.oid
                    AND pg_catalog.split_part(c.setting, '=', 1) <> ALL(${ALLOWED_ROLE_SETTINGS}::text[]))
                   OR (d.setrole = 0
                       AND pg_catalog.split_part(c.setting, '=', 1) = 'session_replication_role'))) AS settings,
           -- Anything it owns, in this database or shared (subscriptions,
           -- schemas, large objects, servers, publications, databases …).
           -- Temporary objects (pg_temp_N, pg_toast_temp_N, and the schemas
           -- a crashed session left behind) are left out (S-015): a writer
           -- session using a temporary table must not make startup fail, and
           -- they are visible to their own session only and dropped with it.
           (SELECT pg_catalog.array_agg(DISTINCT d.classid::pg_catalog.regclass::text || ' ' || d.objid::text)
            FROM pg_catalog.pg_shdepend d
            WHERE d.refclassid = 'pg_catalog.pg_authid'::pg_catalog.regclass
              AND d.refobjid = w.oid AND d.deptype = 'o'
              AND d.dbid IN (0, (SELECT oid FROM pg_catalog.pg_database
                                 WHERE datname = pg_catalog.current_database()))
              AND NOT (d.dbid <> 0
                       AND COALESCE((pg_catalog.pg_identify_object(d.classid, d.objid, d.objsubid)).schema, '')
                           OPERATOR(pg_catalog.~) '^pg_(toast_)?temp_[0-9]+$')) AS owns,
           -- Privileges on anything but public's tables (their columns are the
           -- column check's), schema public and databases (pg_shdepend lists
           -- non-default ACL entries only; parameters are listed here too).
           (SELECT pg_catalog.array_agg(DISTINCT d.classid::pg_catalog.regclass::text || ' ' || d.objid::text)
            FROM pg_catalog.pg_shdepend d
            WHERE d.refclassid = 'pg_catalog.pg_authid'::pg_catalog.regclass
              AND d.refobjid = w.oid AND d.deptype = 'a'
              AND d.dbid IN (0, (SELECT oid FROM pg_catalog.pg_database
                                 WHERE datname = pg_catalog.current_database()))
              AND NOT (d.classid = 'pg_catalog.pg_database'::pg_catalog.regclass)
              AND NOT (d.classid = 'pg_catalog.pg_namespace'::pg_catalog.regclass
                       AND d.objid = 'public'::pg_catalog.regnamespace::oid)
              AND NOT (d.classid = 'pg_catalog.pg_class'::pg_catalog.regclass
                       AND EXISTS (SELECT 1 FROM pg_catalog.pg_class c
                                   WHERE c.oid = d.objid
                                     AND c.relnamespace = 'public'::pg_catalog.regnamespace))) AS objects,
           -- Every non-internal trigger on public's tables must fire ALWAYS
           -- (D-067, S-015): ORIGIN, REPLICA or disabled ones don't guard
           -- every session. Not per role, so the same on both rows.
           (SELECT pg_catalog.array_agg(c.relname || '.' || t.tgname ORDER BY c.relname, t.tgname)
            FROM pg_catalog.pg_trigger t
            JOIN pg_catalog.pg_class c ON c.oid = t.tgrelid
            WHERE c.relnamespace = 'public'::pg_catalog.regnamespace
              AND NOT t.tgisinternal AND t.tgenabled <> 'A') AS triggers,
           -- Any subscription in this database, whoever owns it (S-015): its
           -- apply worker runs in replica mode. Only the names are read
           -- (subconninfo is not readable by PUBLIC).
           (SELECT pg_catalog.array_agg(s.subname::text ORDER BY s.subname)
            FROM pg_catalog.pg_subscription s
            WHERE s.subdbid = (SELECT oid FROM pg_catalog.pg_database
                               WHERE datname = pg_catalog.current_database())) AS subscriptions,
           -- SECURITY DEFINER functions the role can run, beyond the allowed
           -- ones (S-019 review): each runs with its owner's privileges.
           (SELECT pg_catalog.array_agg(f.name ORDER BY f.name)
            FROM (SELECT n.nspname || '.' || p.proname || '('
                         || pg_catalog.oidvectortypes(p.proargtypes) || ')' AS name
                  FROM pg_catalog.pg_proc p
                  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
                  -- A trigger function can't be called by itself (T-018c).
                  WHERE p.prosecdef AND ${profile.definers !== undefined}::boolean
                    AND p.prorettype <> 'pg_catalog.trigger'::pg_catalog.regtype
                    AND pg_catalog.has_function_privilege(w.oid, p.oid, 'EXECUTE')) AS f
            WHERE f.name <> ALL(${[...(profile.definers ?? [])]}::text[])) AS definers,
           (NOT w.current
            OR (pg_catalog.has_schema_privilege(w.oid, 'public', 'USAGE')
                AND COALESCE((SELECT pg_catalog.bool_and(pg_catalog.has_table_privilege(w.oid, 'public.' || t, 'SELECT'))
                              FROM unnest(${tables}::text[]) AS t), true)
                AND COALESCE((SELECT pg_catalog.bool_and(
                                       pg_catalog.has_table_privilege(w.oid, 'public.' || a.table_name, a.privilege))
                              FROM allowed a), true)
                AND COALESCE((SELECT pg_catalog.bool_and(
                                       pg_catalog.has_function_privilege(w.oid, f, 'EXECUTE'))
                              FROM unnest(${[...profile.functions]}::text[]) AS f), true))) AS privileges
    FROM who w`);
  };
  const rows =
    typeof (db as Partial<Database>).transaction === "function"
      ? await (db as Database).transaction(read)
      : await read(db);
  const problems: WriterRoleProblem[] = [];
  const add = (code: WriterRoleProblem["code"], message: string): void => {
    problems.push({ code, message });
  };
  // A login or role that isn't in pg_roles (dropped mid-session) is refused.
  const unknown = rows.length < 2;
  const any = (pick: (row: (typeof rows)[number]) => boolean): boolean =>
    unknown || rows.some(pick);
  const all = (pick: (row: (typeof rows)[number]) => readonly string[] | null): string[] =>
    [...new Set(rows.flatMap((r) => pick(r) ?? []))].sort();
  if (any((r) => r.superuser)) add("superuser", "The service's login or role is a superuser.");
  if (any((r) => r.createrole)) add("createrole", "The service's login or role can create roles.");
  if (any((r) => r.bypass)) {
    add("bypasses_row_security", "The service's login or role bypasses row security.");
  }
  if (any((r) => r.replication)) {
    add("replication", "The service's login or role has the REPLICATION attribute.");
  }
  if (rows.some((r) => r.replica)) {
    add(
      "replication_role",
      "This session runs with session_replication_role other than origin, where the guarding triggers and foreign keys don't fire.",
    );
  }
  const settings = all((r) => r.settings);
  if (settings.length > 0) {
    add("role_setting", `Settings applied to the service's sessions: ${listed(settings)}.`);
  }
  if (any((r) => r.memberships > 0)) {
    add(
      "role_membership",
      `The service's login or role is a member of another role; the ${noun} must be a plain role that belongs to none.`,
    );
  }
  if (any((r) => r.owner)) {
    add(
      "owner",
      "The service's login or role owns the tables, functions, schema or database, and could turn off the triggers that guard history; give it its own login role.",
    );
  }
  const owns = all((r) => r.owns);
  if (owns.length > 0)
    add("owns_object", `Objects the service's login or role owns: ${listed(owns)}.`);
  const objects = all((r) => r.objects);
  if (objects.length > 0) {
    add("object_privilege", `Privileges on objects besides public's tables: ${listed(objects)}.`);
  }
  const extra = all((r) => r.extra);
  if (unknown || extra.length > 0) {
    add("extra_privilege", `Privileges beyond the ${noun}'s: ${listed(extra)}.`);
  }
  const triggers = all((r) => r.triggers);
  if (triggers.length > 0) {
    add(
      "trigger_not_always",
      `Triggers that don't fire in every session (ENABLE ALWAYS TRIGGER them): ${listed(triggers)}.`,
    );
  }
  const subscriptions = all((r) => r.subscriptions);
  if (subscriptions.length > 0) {
    add(
      "subscription",
      `Subscriptions in this database, whose apply workers skip ordinary triggers: ${listed(subscriptions)}.`,
    );
  }
  const definers = all((r) => r.definers);
  if (definers.length > 0) {
    add(
      "security_definer_function",
      `Functions that run with their owner's privileges, which the ${noun} may call: ${listed(definers)}.`,
    );
  }
  const columns = all((r) => r.columns);
  if (columns.length > 0) add("column_privilege", `Column privileges: ${listed(columns)}.`);
  const defaults = all((r) => r.defaults);
  if (defaults.length > 0) {
    add("default_privilege", `Default privileges on future objects: ${listed(defaults)}.`);
  }
  // Named exactly (D-225): whoever granted it (on a shared host, the host)
  // must take it away; the owner can't.
  const revoke = (statements: readonly string[]): string =>
    statements.length === 0
      ? ""
      : ` Whoever granted it (on a shared host, the host's support) must run: ${statements.join(" ")}`;
  // D-226: only the role's own grants, on the database and on `public`.
  const hostGranted = (statement: string): boolean =>
    profile.allowHostCreate === true &&
    !statement.endsWith(" FROM PUBLIC;") &&
    (statement.startsWith("REVOKE CREATE ON DATABASE ") ||
      statement.startsWith("REVOKE CREATE ON SCHEMA public FROM "));
  const databaseCreate = all((r) => r.database_create).filter((s) => !hostGranted(s));
  if (unknown || databaseCreate.length > 0) {
    add(
      "database_create",
      `The service's login, role or PUBLIC may CREATE in the database.${revoke(databaseCreate)}`,
    );
  }
  const schemaCreate = all((r) => r.schema_create).filter((s) => !hostGranted(s));
  if (unknown || schemaCreate.length > 0) {
    add(
      "schema_create",
      `The service's login, role or PUBLIC may CREATE in a schema.${revoke(schemaCreate)}`,
    );
  }
  const parameters = all((r) => r.parameters);
  if (parameters.length > 0) {
    add("parameter_privilege", `Privileges on server parameters: ${listed(parameters)}.`);
  }
  if (unknown || rows.some((r) => !r.privileges)) {
    add(
      "missing_privilege",
      `The service's role lacks the ${noun}'s privileges (${profile.grant}).`,
    );
  }
  return problems;
}

// ---------------------------------------------------------------------------
// The public reader (S-019, D-080)

/**
 * The functions the public sites read through, with their argument types:
 * `public_record_snapshot` (0017) and `public_dublin_core_mapping` (0022,
 * D-096), the only ways `readPublicRecord` reads, and the others below.
 */
export const PUBLIC_READER_FUNCTIONS: readonly string[] = Object.freeze([
  "public.public_record_snapshot(uuid, uuid, uuid)",
  // T-050b (D-096): a public record's stored Dublin Core mapping.
  "public.public_dublin_core_mapping(uuid, uuid, uuid)",
  // T-216 (D-1470): the partners a site has turned on, and what was collected from them.
  "public.public_partners(uuid, uuid)",
  "public.public_partner_records(uuid, uuid, uuid, text, integer, integer)",
  // T-034e (D-103): an organization's local day, for the accession register.
  "public.organization_local_day(uuid)",
  // T-041f (D-111): where an item shared into a public site lives.
  "public.shared_record_home(uuid, uuid, uuid)",
  // S-190 (D-314): where a scan of an item shared into a public site lives.
  "public.shared_scan_home(uuid, uuid, uuid)",
  // T-086b1 (D-179): the map tile provider, and the public positions of a map's places.
  "public.public_map_tiles()",
  "public.public_place_points(uuid, uuid, uuid[])",
  // T-080c (D-147): a published archival unit's public parts, by page.
  "public.public_record_contents(uuid, uuid, uuid, integer, integer)",
  // T-080e (D-147): the published records that name a person, group or place.
  "public.public_records_naming(uuid, uuid, uuid, integer, integer)",
  // S-635 (D-683): the published functions a published agent carried out.
  "public.public_agent_functions(uuid, uuid, uuid, integer)",
  // T-058a (D-131): a published digital asset's files.
  "public.public_record_files(uuid, uuid, uuid)",
  // T-117e (D-402): the page text marked public of a record's public files.
  "public.public_page_texts(uuid, uuid, uuid, integer)",
  // T-157b, S-618: the words a visitor searched for on a record's public pictures, with their boxes.
  "public.public_picture_word_hits(uuid, uuid, uuid, text[], uuid[], integer)",
  // T-132c (D-404): the hidden digital asset that stands for a public record.
  "public.public_hidden_asset_for(uuid, uuid, uuid)",
  // A page of cards at once (S-416, 0445).
  "public.public_hidden_assets_for(uuid, uuid, uuid[])",
  // T-080a (D-147): a site's name, theme and logo for its public pages.
  "public.public_site_look(uuid, uuid)",
  // T-084d3 (D-161): one of a site's own pages, at its address.
  "public.public_site_page(uuid, uuid, text)",
  // T-207c (D-1052): one of a site's published exhibits, with its own header and menus.
  "public.public_site_exhibit(uuid, uuid, uuid)",
  // T-207e (D-1060): its published exhibits, for the Exhibits page.
  "public.public_site_exhibits(uuid, uuid, timestamp with time zone, boolean, integer, integer)",
  // T-207j (D-1070): what the site's published exhibits show from the organization's other sites.
  "public.public_site_borrowed_records(uuid, uuid, uuid[])",
  // T-207l (D-1080): an exhibit's draft, for whoever has an open preview link's secret.
  "public.public_exhibit_preview(uuid, uuid, text, text)",
  "public.public_exhibit_preview_records(uuid, uuid, text, uuid[])",
  // S-2940 (D-1410): whether an exhibit that has closed had a page at an address.
  "public.public_exhibit_closed(uuid, uuid, text)",
  // T-207k: the published exhibits that use a public record.
  "public.public_site_record_exhibits(uuid, uuid, uuid)",
  // T-208b (D-1031): where some of a site's live pages are, and the list of them for its sitemap.
  "public.public_site_page_addresses(uuid, uuid, uuid[])",
  "public.public_site_page_list(uuid, uuid, integer, integer)",
  // S-551 (D-761): the marks of a site's pages, header and footer that passed the checks.
  "public.public_site_checks(uuid, uuid)",
  // T-088a (D-167): where one of a site's old links now goes.
  "public.public_site_redirect(uuid, uuid, text)",
  // T-082a (D-164): the fields a site hides for one template's records.
  "public.public_site_hidden_fields(uuid, uuid, text)",
  // T-088c1 (D-169): a site's search and sharing settings, for its public host.
  "public.public_site_search(uuid, uuid)",
  // T-167 (D-493): the websites that may frame a site's embed pages.
  "public.public_site_embed_origins(uuid, uuid)",
  // T-108 (D-218): whether a site's footer shows "Powered by Oculus".
  "public.public_site_footer_credit(uuid, uuid)",
  // T-139a4b (D-611): a site's languages and its default, for its public host.
  "public.public_site_languages(uuid, uuid)",
  // T-088e2 (D-171): one image of a site's own media.
  "public.public_site_media(uuid, uuid, uuid)",
  // T-088j2 (D-176): a site's published news posts and events.
  "public.public_site_news(uuid, uuid, integer, integer)",
  "public.public_site_news_post(uuid, uuid, text)",
  "public.public_site_events(uuid, uuid, timestamp with time zone, integer, integer)",
  "public.public_site_event(uuid, uuid, uuid)",
  // T-201 (D-730): a site's listed people, only the fields each has turned on.
  "public.public_site_personnel(uuid, uuid)",
  // T-195a (D-471): the public tags on a record's photos, and the photos a person is tagged in.
  "public.public_photo_tags(uuid, uuid, uuid)",
  "public.public_photos_of_person(uuid, uuid, uuid, integer, integer)",
  // S-2880 (D-1440): the picture on a public person's, place's or event's card.
  "public.public_main_picture(uuid, uuid, uuid)",
  // T-215 (D-1465): the old maps shown on a site, or one record's.
  "public.public_old_maps(uuid, uuid, uuid)",
  // T-155b3b (D-524): the labels of the relationship types a public output names.
  "public.public_relationship_labels(uuid, text[])",
  // T-173b (D-600): the TK and BC Labels and Notices of a public record.
  "public.public_record_labels(uuid, uuid, uuid)",
  // T-174 (D-661): the community records the public may read beside a public record.
  "public.public_community_records(uuid, uuid, uuid)",
  // S-493 (D-637): the public points of a site's records, blurred and hidden applied.
  "public.public_record_points(uuid, uuid)",
  // Every place of a site with where it is (T-211, 1173).
  "public.public_site_places(uuid, uuid)",
  // T-172c (D-658): whether a site lets the public sign in, and whether the
  // visitor whose session this transaction names may see a protocol's records.
  "public.public_visitor_sign_in(uuid, uuid)",
  // T-203 (D-970): what a site's pages count, and its Google Analytics IDs.
  "public.public_site_insights(uuid, uuid)",
  "public.visitor_sees_protocol(uuid, uuid)",
]);

/**
 * The only SECURITY DEFINER functions the public reader may be able to run
 * (`checkPublicReaderConnection`): its own read path, and 0014's
 * `second_step_next_order` (PUBLIC may call it; doing so only skips
 * numbers of an ordering sequence, D-077).
 */
export const PUBLIC_READER_DEFINERS: readonly string[] = Object.freeze([
  ...PUBLIC_READER_FUNCTIONS,
  "public.second_step_next_order()",
]);

/**
 * Gives `role` what the public sites need to read (S-019, D-080): USAGE on
 * schema `public`, and **no table privilege at all**. EXECUTE on
 * `PUBLIC_READER_FUNCTIONS` is PUBLIC's, as for every function (an explicit
 * grant would be an object privilege the allowlist refuses, and a revoke
 * from PUBLIC one a backup won't restore, D-064). So a public site's
 * connection can read nothing but the output of records public on a site:
 * no staff tables, accounts, sessions or second factors. Run as the owner,
 * in a transaction. The role must exist and should hold nothing else:
 * check it with `checkPublicReaderConnection`.
 */
export async function grantPublicReaderRole(db: Queryable, role: string): Promise<void> {
  if (!ROLE_NAME.test(role)) {
    throw new TypeError("A role name is lower case letters, digits and _, at most 63 characters.");
  }
  await db.rows(sql`SELECT set_config('oculus.grant_role', ${role}, true)`);
  await db.execute(sql`DO $$ BEGIN
    EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', current_setting('oculus.grant_role'));
  END $$`);
}

/**
 * What is wrong with reading the public sites through this connection
 * (S-019, D-080): `checkWriterConnection`'s allowlist with nothing allowed
 * on any table, not even SELECT, so any table privilege (to the role or to
 * PUBLIC) is `extra_privilege`; every other rule is the writer's (no
 * attributes, no memberships, owns nothing, no column or default
 * privileges, no CREATE, no parameters, no settings beyond
 * `ALLOWED_ROLE_SETTINGS`, not in replica mode). The role in effect must be
 * able to call `PUBLIC_READER_FUNCTIONS`, and must be able to call no
 * SECURITY DEFINER function but `PUBLIC_READER_DEFINERS`, in any schema
 * (`security_definer_function`): any other would let it read or write with
 * its owner's privileges. Empty when the connection is fit
 * for the public sites; T-050/T-051 run it at startup and after every
 * migration, and refuse to serve when it reports anything.
 */
export async function checkPublicReaderConnection(
  db: Queryable,
  options: {
    /**
     * D-230 (`OCULUS_ALLOW_HOST_WRITER_CREATE=on`, as D-226 for the writer):
     * the reader's own CREATE on the database and on schema `public`, which
     * a shared host grants every user and won't revoke, isn't a problem.
     * Owning anything still is, and so is CREATE through PUBLIC or on any
     * other schema; owner commands refuse anything another role owns.
     */
    readonly allowHostCreate?: boolean;
  } = {},
): Promise<WriterRoleProblem[]> {
  return checkRoleConnection(db, {
    selectAll: false,
    privileges: {},
    functions: PUBLIC_READER_FUNCTIONS,
    noun: "public reader",
    grant: "grantPublicReaderRole",
    definers: PUBLIC_READER_DEFINERS,
    allowHostCreate: options.allowHostCreate === true,
  });
}
