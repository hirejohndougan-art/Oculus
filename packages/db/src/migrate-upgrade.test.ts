// Upgrading a database that already holds data (S-065, T-053 data review L3).
// Every other migration test starts from an empty database; here a database
// is migrated to 0039, filled with rows the code of that time could write
// (direct SQL, past every trigger and check of that schema), then migrated to
// the newest file. The rows must survive, unchanged, and still pass every new
// check: 0040 widens second_step_throttles' key check and 0050 adds its counts, 0043 rebuilds
// record_shares' states and foreign keys and adds the records triggers, 0049
// adds columns and checks to system_events, 0055 adds a column to
// second_step_alerts, and 0126 adds append-only guards.
//
// The last test lists every later file that changes an existing table
// (ALTER TABLE … ADD, DROP, ALTER or RENAME; UPDATE; DELETE FROM): a new one
// fails it until its rows are added to the seed below and it is named in
// COVERED, so no such migration ships without an upgrade of real data.
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { openDatabase, type Database, type Queryable } from "./client.js";
import { defaultMigrationsDir, migrate, MIGRATION_FILE } from "./migrate.js";
import { BUILT_IN_ROLES, STARTER_THEMES } from "@oculus/core";
import { sql } from "./sql.js";
import { insertTemplateVersion } from "./catalog.js";
import type { OrganizationId } from "@oculus/core";
import { freshDatabase, storeDirectVersion, type TestDatabase } from "./test-database.fixtures.js";

/** The schema the seed is written for: every file up to this one. */
const SEEDED_AT = "0039_stored_file_events.sql";

/**
 * Files after SEEDED_AT that change an existing table, each checked by the
 * upgrade below. A new such file must add rows for what it changes to `seed`
 * and its name here.
 */
const COVERED = [
  "0040_unexplained_wrong_codes.sql",
  "0043_share_limits_and_endings.sql",
  "0049_file_purge.sql",
  "0050_session_wrong_codes.sql",
  "0055_second_step_alert_code_time.sql",
  // The sprint's files (S-065's review, W17): 0072 widens
  // sign_in_throttles' key check (the seed's signInKeys); 0117 adds a
  // column and kinds to system_events (the seed's events); 0120 adds the
  // approval columns to organizations (the seed's organization).
  "0072_site_passwords.sql",
  "0117_second_factor_key_loss.sql",
  "0120_approval_step.sql",
  // 0123 (S-061, W10) fills record_versions.identifiers for each
  // record's latest version (its rows are written and upgraded by a test
  // of their own below, as the column is new there).
  "0123_identifier_versions.sql",
  // 0128 (S-073's review, W19) rewrites definition_events' subject and
  // shape checks. That table is newer than the seed (0058), so its rows are
  // written and upgraded by a test of their own below.
  "0128_theme_events.sql",
  // 0142 (S-040a's review, W14; built as 0071, renumbered 0118, 0125, 0142
  // as main passed it) adds file_scans.released_at and
  // file_scan_events.reason, and rewrites the events' kind and shape checks.
  // Both tables are newer than the seed (0048): their rows are written and
  // upgraded by a test of their own below.
  "0142_file_scan_release.sql",
  // 0143 (T-041a's review, W18) replaces role_assignments' CHECK of the
  // role's name (the seed's grants, one of each built-in role).
  "0143_custom_roles.sql",
  // 0148 (S-086b2b, W18) widens pending_record_changes' state and decision
  // checks. That table is newer than the seed (0121), so its rows are
  // written and upgraded by a test of their own below.
  "0148_pending_changes_closed.sql",
  // 0152 (T-080f2, W2; built as 0092) widens sign_in_throttles' key check
  // again, for a visitor's wrong site passwords (the seed's signInKeys, as
  // for 0072).
  "0152_site_public_access.sql",
  // 0155 (T-080d3, W4; built as 0096) adds the facet columns to
  // public_search_documents. That table is newer than the seed (0154): its
  // rows are written and upgraded by a test of their own below.
  "0155_public_search_facets.sql",
  // 0195 (S-071b, W18) adds the EAD settings to organizations (the seed's
  // organization): none set, at version 0.
  "0195_ead_settings.sql",
  // 0200 (S-074; built as 0088) adds ead_imports.scan and scanned_at. That
  // table is newer than the seed (0127): its rows are written and upgraded
  // by a test of their own below.
  "0200_ead_import_scans.sql",
  // 0201 (S-075; built as 0090) adds ead_imports.in_store: the same test.
  "0201_ead_originals_in_store.sql",
  // 0202 (S-067, W8; built as 0150) lets a custom role hold site.people: custom_roles'
  // permissions check is dropped and added again, wider. custom_roles is
  // newer than the seed (0143): its rows are written and upgraded by a test
  // of their own below.
  "0202_custom_roles_manage_people.sql",
  // 0204 (T-069f; built as 0085) adds deed_templates.family_id and language,
  // filled for templates already made. deed_templates is newer than the
  // seed (0203): its rows are written and upgraded by a test of their own
  // below.
  "0204_deed_template_translations.sql",
  // 0208 (S-097c, W8; built as 0149) lets an EAD import's original be
  // removed: content nullable, three new columns and checks, both triggers
  // rewritten. ead_imports is newer than the seed (0127): its rows are
  // written and upgraded by a test of their own below.
  "0208_ead_import_originals.sql",
  // 0251 (S-112, O2) adds stored_file_holds.decision_reason and the state
  // `closed`, and closes the holds of assets already deleted. That table is
  // newer than the seed (0144): its rows are written and upgraded by a test
  // of their own below.
  "0251_file_holds_closed.sql",
  // 0252 (U-004, O1) widens password_hash_ok for Argon2id and replaces
  // site_passwords' hash check. Site passwords are newer than the seed
  // (0072): their rows, and a user's scrypt hash, are written and upgraded
  // by a test of their own below.
  "0252_argon2id_passwords.sql",
  // 0263 (T-106b, O6; built as 0253) rewrites system_events' kind, source and shape checks
  // for automatic updates (the seed's events, which must still pass).
  "0263_automatic_updates.sql",
  // 0264 (T-104a, O3) gives second_factors a kind `email` (secret_box and
  // ratchet_anchor nullable, an email column, a shape check) and passes a
  // method `email`. Factors are newer than the seed (0014): a person's
  // authenticator and recovery codes are written and upgraded by a test of
  // their own below.
  "0264_emailed_codes.sql",
  // 0265 (T-105a, O3) makes second_step_passes.factor_id nullable for the
  // desktop's pass and adds its method and a check. Passes are newer than
  // the seed (0014): a person's pass is written and upgraded by a test of
  // their own below.
  "0265_desktop_mark.sql",
  // 0266 (T-110b, O8) lets themes.installed_by be NULL (Oculus's own
  // install) and installs Reading Room on an install that has people.
  // themes is newer than the seed (0079): its rows are written and
  // upgraded by a test of its own (reading-room-installed.test.ts).
  "0266_reading_room_installed.sql",
  // 0268 (T-104d, O9) adds second_factors.replaces (a move from emailed
  // codes to an authenticator), replaces the one-live-factor index with a
  // one-active constraint and a one-pending index, and widens passes' and
  // emailed codes' purposes with `move`. Factors and passes are newer than the seed
  // (0014): a person's factors and pass are written and upgraded by a test
  // of their own below.
  "0268_authenticator_move.sql",
  // 0271 (S-166) widens the one-active constraint to plain set-ups too,
  // removing any plain set-up left beside a factor in use (never
  // confirmable). Factors are newer than the seed (0014); the move's tests
  // (second-factor.move.test.ts) cover it.
  "0271_move_follow_ups.sql",
  // 0272 (T-111b) adds request_counts and 0273 (T-111d) host_checks, new
  // tables; nothing older changes.
  // 0274 (T-128) adds assistant_settings.connector, off by default for every
  // saved row (an organization's Claude panel settings are unchanged), and
  // the connector's three new tables (connector-api.test.ts covers them).
  "0274_claude_connector.sql",
  // 0275 (T-111e) adds cron_runs, a new table; nothing older changes.
  // 0301 (T-130a, L1; built as 0295) adds backup_settings and backup_runs and rewrites
  // system_events' kind and shape checks for three backup kinds (the
  // seed's events, which must still pass).
  "0301_scheduled_backups.sql",
  // 0305 (S-203, F1) adds the Research view's columns to
  // public_search_documents (newer than the seed): a test of its own below.
  "0305_public_search_research.sql",
  // 0306 (T-133a, E1) adds the subject `container_profile` to
  // definition_events' subject check (newer than the seed): the 0128 test
  // above migrates that table's rows through it to the newest file.
  "0306_container_profiles.sql",
  // 0309 (S-214, G4) adds sort_fields to public_search_documents (newer
  // than the seed): a test of its own below.
  "0309_public_search_field_sorts.sql",
  // 0321 (T-150a, E2; built as 0308) drops users' system_admin = bootstrap check (adding
  // users_bootstrap_system_admin, which the seed's bootstrap account
  // passes) and rewrites people_events' kind check with one more kind (the
  // seed's events, which must still pass).
  "0321_system_managers.sql",
  // 0331 (T-155b1, E1) adds the subject `relationship_type` to
  // definition_events' subject check: the 0128 test above covers it.
  "0331_relationship_types.sql",
  // 0339 (T-150b, E3) adds triggers on users that act only on a change of
  // system_admin or disabled_at (the upgrade makes none), and rewrites
  // people_events' kind check with three more kinds (the seed's events,
  // which must still pass).
  "0339_system_manager_removals.sql",
  // 0340 (T-142a, E1) lets a custom role hold the Finances permissions:
  // custom_roles' permissions check is dropped and added again, wider. Its
  // rows are written and upgraded by a test of their own below.
  "0340_finances_permission.sql",
  // custom_roles' permission check with the researcher permissions (T-198a);
  // the rows are untouched.
  "0354_researcher_permissions.sql",
  // 0363 (S-309, S1) rewrites second_step_passes' method check with
  // `password` and its no-factor check for it: the test below keeps the
  // seed's passes through it.
  "0363_sign_in_rules.sql",
  // 0364 (S-299, E4; built as 0345) adds the set columns to oai_datestamps,
  // empty for every stored row: a test of its own below.
  "0364_oai_set_of_each_record.sql",
  // 0381 (T-198b, E4; built as 0368) rewrites researcher_events' kind check with the
  // checkout kinds: the test below keeps logged events through it.
  "0381_reading_room_checkouts.sql",
  // 0419 (S-373a, K2; reserved as 0411, renumbered after main reached 0412) replaces records' parent check so an object may have a
  // parent (D-373): the seed's object records, filed in nothing, pass through it.
  "0419_items_in_collections.sql",
  // 0422 (S-318, O1; built as 0417) rewrites second_step_passes' and
  // second_step_email_codes' purpose checks with `enrol`: the test below
  // keeps the passes through it.
  "0422_set_up_from_account.sql",
  // 0428 (S-290, O1; built as 0423) rewrites people_events' kind check with the grant
  // request kinds, wider: the seed's events pass through it.
  "0428_system_manager_grant_requests.sql",
  // 0433 (T-139a4, O10) adds users.language, NULL for every stored person:
  // the scrypt test below keeps the stored values through it.
  "0433_person_language.sql",
  // 0435 (T-117e, O8; reserved as 0430, renumbered after main reached 0434) adds a stored generated column to file_texts (0427,
  // after the seed's schema): the database computes it for any rows there,
  // and its only new check is the generated column's own (none to fail).
  // Its trigger on stored_files fires on new rows only: the seed's files keep.
  "0435_ocr.sql",
  // 0444 (S-271, N2) adds record_shares.shown_while_locked, false for every
  // stored share (as before: shown only while the home site is open), and a
  // trigger that acts on an update of it only (the upgrade makes none).
  "0444_shares_while_locked.sql",
  // 0457 (S-415, N4) adds file_text_wanted.claimed_until, NULL (unclaimed)
  // for every stored note, with no check, and a partial index: notes keep.
  "0457_file_text_claims.sql",
  // 0493 (S-232, N10) adds record_site_showings.home_site_id, filled from each
  // row's record (a row on no site goes, as it showed nothing), then NOT NULL:
  // the seed (0039) has no showings, as the table came with 0298.
  "0493_showings_kept_across_holds.sql",
  // 0528 (T-189b, N16) adds the organization's contact details and setup
  // marks to organizations, NULL for every stored row, with checks that
  // pass NULL: the seed's organizations keep.
  "0528_organization_setup.sql",
  // 0548 (T-170c2a, N7) widens insurance_policies' check to allow loans: the
  // table is 0478's, after the seed's schema, so the seed holds no rows of it,
  // and every row the narrower check let in passes the wider one.
  "0548_policy_loans.sql",
  // 0557 (T-140b, N12) adds transcription_openings.columns and
  // transcriptions.table_data, NULL (free text) for every stored row, with
  // checks that pass NULL: 0554's tables came after the seed, which has none.
  "0557_transcription_tables.sql",
  // 0563 (T-123b, N14; built as 0516, renumbered by train-M3-8) adds the packs table and lets definition_events hold
  // the subject `pack` (no organization): its checks are widened, never
  // narrowed, so every stored event keeps.
  "0563_packs.sql",
  // 0567 (S-422, N1; built as 0438, renumbered by train-M3-9) lets second_step_enrolment_tokens.created_by_pass be
  // NULL and adds created_by_link, NULL, with a check that exactly one is
  // set: every stored token was made by a pass, so every row passes it.
  "0567_lost_code_by_email.sql",
  // 0568 (S-410, N1; built as 0439, renumbered by train-M3-9) re-hashes second_step_enrolment_tokens.token_hash
  // (SHA-256 of the stored hash) and swaps the always-NULL `presented` column
  // for an always-NULL `presented_proof`: every stored row passes.
  "0568_enrolment_token_proof.sql",
  // 0570 (T-196a, N8; built as 0482, renumbered by train-M3-9) rewrites spent_form_seals' form check with
  // `item_message`, wider: every seal the narrower check let in passes. The
  // table is 0434's, after the seed's schema, so the seed holds none.
  "0570_item_messages.sql",
  // 0580 (S-298, renumbered from 0551, N9) adds oai_datestamps.record_type_key, empty for every
  // stored row (the next pass fills it): a test of its own below.
  "0580_oai_set_of_each_record_type.sql",
  // 0586 (S-556a, N15; built as 0584, renumbered by train-M3-17) rewrites record_versions' action check with `restore`,
  // wider: every stored version (the seed's saves and deletions) passes it.
  "0586_deleted_record_restore.sql",
  // 0590 (S-507, N18; built as 0586, renumbered by train-M3-17) lets transcriptions.volunteer_email be NULL (wider) and
  // adds a delete guard: every stored row keeps. The table is 0554's, after
  // the seed's schema, so the seed holds none.
  "0590_transcription_purge.sql",
  // 0591 (S-418, N18; built as 0587, renumbered by train-M3-17) rewrites system_events' kind and shape checks with
  // `setup_test_mail`, wider: every stored event passes them.
  "0591_setup_test_mail_log.sql",
  // custom_roles' permission check with the NAGPRA permissions (T-171b1, N12);
  // the rows are untouched: a test of its own below.
  "0595_nagpra_marks.sql",
  // 0618 (T-140c, N12) rewrites spent_form_seals' form check with
  // `transcription`, wider: every seal the narrower check let in passes.
  "0618_transcription_seals.sql",
  // 0623 (S-610) rewrites record_cultural_labels' code check with the eight
  // Collections Care Notices, wider: every code the narrower check let in passes.
  "0623_collections_care_notices.sql",
  // 0624 (T-166) rewrites usage_counts' kind check with `scan`, wider: every
  // counter the narrower check let in passes.
  "0624_usage_counts_scans.sql",
  // 0625 (T-171d1) rewrites nagpra_document_events' action check with the
  // party and consultation changes, wider: every action the narrower check
  // let in passes.
  "0625_nagpra_consultations.sql",
  // 0627 (T-171d2) rewrites it again with the consultation files' adding
  // and taking off, wider: every action the narrower check let in passes.
  "0627_nagpra_consultation_files.sql",
  // 0635 (S-489) lets saved_reports.owner_id be NULL (wider) and adds
  // starter_key, NULL for every stored row, with checks a person's report
  // passes. The table is 0327's, after the seed's schema: a test of its own below.
  "0635_organization_reports.sql",
  // 0655 (T-171e) rewrites it again with the notice's days and the
  // repatriation requests, wider: every action the narrower check let in passes.
  "0655_nagpra_requests.sql",
  // 0701 (S-617) adds deed_form_links' accession, donor and first opening,
  // NULL for every stored link; 0811 (S-655) adds visitor_sessions.provider,
  // NULL for a sign-in by emailed code. Both tables are newer than the seed
  // (0207, 0660): their rows are written and upgraded by a test of their own below.
  "0701_deed_form_link_accessions.sql",
  "0811_visitor_providers.sql",
  // 0812 (T-176c) adds report_shares.allow_reply, false for every stored
  // link. The table is 0691's, after the seed's schema: a test of its own below.
  "0812_report_share_replies.sql",
  // 0816 (S-626) rewrites usage_counts' kind check with `page`, wider: every
  // counter the narrower check let in passes.
  "0816_usage_counts_pages.sql",
  // 0817 (S-523) rewrites recording_track_events' kind check with what was
  // asked and decided, wider: every line the narrower check let in passes.
  "0817_recording_track_holds.sql",
  // 0822 (S-619) adds file_text_wanted.backlog, false for every stored note.
  // The table is 0435's, after the seed's schema: a test of its own below.
  "0822_read_all_page_text.sql",
  // 0823 (S-501) adds oai_datestamps.kind, filled from each row's record: a
  // test of its own below (the table is 0037's, after the seed's schema).
  "0823_kind_of_each_shown_record.sql",
  // 0832 (S-519) lets definition_events hold a removed pack's `deleted`,
  // wider: every action the narrower check let in passes.
  "0832_packs_removed.sql",
  // 0834 (S-442) adds sessions.signed_in_with and a started provider
  // sign-in's session, NULL for every stored row, and rewrites a session's
  // check of its times, wider. A test of its own below.
  "0834_provider_reentry.sql",
  // 0836 (S-444) rewrites people_events' and sign_in_provider_events' kind
  // checks with an untied account, wider: every kind the narrower ones let
  // in passes (the seed's people events, 0321's comment above).
  "0836_provider_untied.sql",
  // 0837 (S-497) forgets sync_failures counted as `review_required` (their
  // copies are tried again, now to be proposed) and keeps every other. The
  // table is 0494's, after the seed's schema: a test of its own below.
  "0837_sync_reviews.sql",
  // 0838 (S-599) rewrites system_events' checks again with the saved owner's
  // sign-in, wider: every stored event passes them.
  "0838_owner_sign_in_log.sql",
  // 0839 (S-540) adds archivematica_transfers.own_folder, false (the shared
  // folder) for every stored transfer. The table is 0581's, after the seed's
  // schema: a test of its own below.
  "0839_archivematica_own_folders.sql",
  // 0854 (S-592) adds a role to preservation_copies and their waits, and what
  // a wait was tried as: `preservation` and `tiff` for every stored row. The
  // tables are 0574's, after the seed's schema: a test of its own below.
  "0854_normalization_rules.sql",
  // 0881 (S-952) adds assistant_settings.server_logs, off for every saved
  // row; the settings are otherwise unchanged. The table is 0260's, after
  // the seed's schema.
  "0881_server_logs_switch.sql",
  // 1000 (S-953) widens deletion_file_parts' kinds: its own test below keeps
  // what a deletion kept before it.
  "1000_deletion_transcriptions.sql",
  // 1040 (T-208a) moves each site's pages out of site_pages and its draft,
  // after the seed's schema: site-page-parts.migration.test.ts holds it to
  // losing nothing.
  "1040_site_page_parts.sql",
  // 1061 (T-207b) adds which exhibit to site_design_publications, a table
  // newer than the seed: exhibit-addresses.migration.test.ts keeps its rows.
  "1061_exhibit_publications.sql",
  // 1130 (S-2210) adds users.last_organization_id, NULL for every stored
  // person: 0252's case below carries people through it.
  "1130_last_organization.sql",
  // 1131 (S-1411) adds connector_grants.refreshed_at, NULL for every stored
  // connection, which leaves it as it was. The table is 0274's, after the
  // seed's schema.
  "1131_connector_lost_answer.sql",
  // 1170 (S-1431) widens deletion_record_parts' kinds: its own test below
  // keeps what a deletion kept before it.
  "1170_deletion_keeps_beside.sql",
  // 1171 (S-1430a) adds one kind more: the same test.
  "1171_deletion_keeps_stage.sql",
  // 1235 (S-1612) widens who may close a lapsed request to remove a system
  // manager: its own test below keeps every kind of request through it.
  "1235_lapsed_removals.sql",
  // 1401 (S-2860) rewrites usage_counts' kind check with `missed`, wider.
  "1401_missed_addresses.sql",
  // 1425 (S-2760) adds a picture's citation to site_media, NULL for every
  // stored one: its own test below.
  "1425_site_media_citation.sql",
  // 1430 (S-2810) adds a picture's folder, NULL for every stored one: the
  // same test.
  "1430_site_media_browser.sql",
  // 1445 (S-2900) adds heading and names to public_search_documents: its own
  // test below keeps what the last pass wrote.
  "1445_public_search_names.sql",
  // 1465 (T-215) widens deletion_file_parts' kinds by one: its own test below
  // keeps what a deletion kept before it.
  "1465_old_maps.sql",
  // 1483 (S-1721) adds file_text_wanted.pages_read, 0 for every stored note:
  // the test of 0822 below keeps notes through it.
  "1483_file_text_pages_read.sql",
  // 1484 (S-1970) adds inventory_entries.added, false for every entry made
  // before it: its own test below keeps them, as entries that were listed.
  "1484_inventory_found_unlisted.sql",
  // 1485 (S-3190) adds backup_runs' progress, attempt 1 and partial_kept false
  // for every run made before it, and an outcome: its own test below keeps them.
  "1485_backup_progress.sql",
  // 1501 (S-3300) sets how files are stored in a table it makes itself, still
  // empty: there is nothing stored to keep.
  "1501_staff_messages.sql",
  // 1502 (S-3310) adds what a person is emailed about tickets, on for everyone
  // who chose about messages before it: its own test below.
  "1502_staff_tickets.sql",
  // 1503 (S-3360) adds Junk, the page's language and a proved address to
  // visitors' messages, none of them set for one sent before it: its own test
  // below keeps them, read, answered or new.
  "1503_visitor_messages.sql",
  // 1504 (S-3330) adds invitations.by_site_manager, false for every one before
  // it, and rewrites people_events' kind and shape checks with one more kind
  // (the seed's events pass them): its own test below.
  "1504_site_manager_invitations.sql",
  // 1508 (S-3540) gives each stored storage place the site of the records in
  // it: storage-sites.migration.test.ts holds it to moving nothing.
  "1508_storage_sites.sql",
];

const PLACEHOLDER_HASH = "$scrypt$ln=14,r=8,p=5$" + "A".repeat(22) + "$" + "A".repeat(43);

const dirs: string[] = [];
const databases: TestDatabase[] = [];
const opened: Database[] = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((db) => db.close()));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

afterAll(async () => {
  await Promise.all(databases.splice(0).map((db) => db.drop()));
});

/** A directory holding the real migrations up to and including `last`. */
function migrationsUpTo(last: string): string {
  const dir = mkdtempSync(join(tmpdir(), "oculus-upgrade-"));
  dirs.push(dir);
  for (const name of readdirSync(defaultMigrationsDir())) {
    if (name <= last) copyFileSync(join(defaultMigrationsDir(), name), join(dir, name));
  }
  return dir;
}

interface Seeded {
  org: string;
  admin: string;
  member: string;
  siteA: string;
  siteB: string;
  shares: Record<"offered" | "accepted" | "declined" | "withdrawn" | "removed", string>;
  records: string[];
  throttleKeys: string[];
  signInKeys: string[];
  events: string[];
  alerts: string[];
}

async function insertRecord(
  q: Queryable,
  org: string,
  site: string,
  title: string,
): Promise<string> {
  const id = randomUUID();
  await q.execute(sql`
    INSERT INTO public.records
      (id, organization_id, kind, template_key, title, fields, created_at, updated_at,
       version, workflow_state, site_id)
    VALUES (${id}::uuid, ${org}::uuid, 'object', 'item', ${title}, '{}'::jsonb,
            date_trunc('milliseconds', clock_timestamp()), date_trunc('milliseconds', clock_timestamp()),
            1, 'draft', ${site}::uuid)`);
  await storeDirectVersion(q, org, id);
  return id;
}

/** Rows the code at SEEDED_AT could write, in each table a later file changes. */
async function seed(db: Database): Promise<Seeded> {
  const org = randomUUID();
  const admin = randomUUID();
  const siteA = randomUUID();
  const siteB = randomUUID();
  const records: string[] = [];
  await db.transaction(async (q) => {
    await q.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
    );
    await q.execute(sql`
      INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
      VALUES (${admin}::uuid, 'admin@example.test', 'Admin', ${PLACEHOLDER_HASH}, true, true)`);
    await q.execute(sql`
      INSERT INTO public.sites (organization_id, id, name)
      VALUES (${org}::uuid, ${siteA}::uuid, 'Archives'), (${org}::uuid, ${siteB}::uuid, 'Library')`);
    await q.execute(
      sql`INSERT INTO public.templates (organization_id, key) VALUES (${org}::uuid, 'item')`,
    );
    for (const title of ["One", "Two", "Three", "Four", "Five", "Six"]) {
      records.push(await insertRecord(q, org, siteA, title));
    }
  });
  // record_shares (0043): one share in each state the old schema knew.
  const offer = async (record: string): Promise<string> => {
    const id = randomUUID();
    await db.execute(sql`
      INSERT INTO public.record_shares
        (id, organization_id, record_id, target_organization_id, target_site_id, offered_by)
      VALUES (${id}::uuid, ${org}::uuid, ${record}::uuid, ${org}::uuid, ${siteB}::uuid, ${admin}::uuid)`);
    return id;
  };
  const decide = (id: string, state: "accepted" | "declined"): Promise<number> =>
    db.execute(sql`UPDATE public.record_shares
      SET state = ${state}, decided_by = ${admin}::uuid, decided_at = clock_timestamp()
      WHERE id = ${id}::uuid`);
  const end = (id: string, state: "withdrawn" | "removed"): Promise<number> =>
    db.execute(sql`UPDATE public.record_shares
      SET state = ${state}, ended_by = ${admin}::uuid, ended_at = clock_timestamp()
      WHERE id = ${id}::uuid`);
  const [r1, r2, r3, r4, r5] = records as [string, string, string, string, string];
  const shares = {
    offered: await offer(r1),
    accepted: await offer(r2),
    declined: await offer(r3),
    withdrawn: await offer(r4),
    removed: await offer(r5),
  };
  await decide(shares.accepted, "accepted");
  await decide(shares.declined, "declined");
  await end(shares.withdrawn, "withdrawn");
  await decide(shares.removed, "accepted");
  await end(shares.removed, "removed");
  // second_step_throttles (0040): every key shape the old check allowed.
  const throttleKeys = [
    `user:${admin}`,
    `session:${randomUUID()}`,
    "source:v4:192.0.2.10",
    "source:v6:2001:db8:0:1::/64",
    "source:other",
  ];
  for (const key of throttleKeys) {
    await db.execute(sql`INSERT INTO public.second_step_throttles (key, failures, last_failure_at)
      VALUES (${key}, 3, clock_timestamp())`);
  }
  // sign_in_throttles (0072): every key shape the check of 0016 allowed.
  const signInKeys = [
    `account:${"a".repeat(64)}`,
    `reset:account:${"b".repeat(64)}`,
    "source:v4:192.0.2.10",
    "reset:source:v4:192.0.2.10",
    "source:v6:2001:db8:0:1::/64",
    "reset:source:v6:2001:db8:1::/48",
    "source:other",
    `reauth:${randomUUID()}`,
  ];
  for (const key of signInKeys) {
    await db.execute(sql`INSERT INTO public.sign_in_throttles (key, failures, last_failure_at)
      VALUES (${key}, 2, clock_timestamp())`);
  }
  // system_events (0049): both kinds 0030 knew, with and without an actor.
  const events = [randomUUID(), randomUUID()];
  await db.execute(sql`INSERT INTO public.system_events (id, actor_id, kind, version, from_version)
    VALUES (${events[0]}::uuid, ${admin}::uuid, 'update_installed', '1.2.0', '1.1.3')`);
  await db.execute(sql`INSERT INTO public.system_events (id, actor_id, kind, version, from_version)
    VALUES (${events[1]}::uuid, NULL, 'update_rolled_back', '1.1.3', '1.2.0')`);
  // second_step_alerts (0055): two alerts, as D-077's wrong-code waits wrote them.
  const alerts = [randomUUID(), randomUUID()];
  for (const [i, id] of alerts.entries()) {
    await db.execute(sql`INSERT INTO public.second_step_alerts (id, user_id, failures)
      VALUES (${id}::uuid, ${admin}::uuid, ${5 + 10 * i})`);
  }
  // One grant of each built-in role, as 0013's CHECK allowed them (0143
  // replaces that CHECK with a shape check and a trigger for new grants).
  const member = randomUUID();
  await db.transaction(async (q) => {
    // A member joins by an invitation accepted in the same transaction.
    const invitation = randomUUID();
    await q.execute(sql`
      INSERT INTO public.invitations (organization_id, id, email, token_hash, invited_by, expires_at)
      VALUES (${org}::uuid, ${invitation}::uuid, 'member@example.test', sha256(${invitation}::bytea),
              ${admin}::uuid, now() + interval '1 day')`);
    await q.execute(sql`
      UPDATE public.invitations SET accepted_at = clock_timestamp(), accepted_by = ${member}::uuid
      WHERE id = ${invitation}::uuid`);
    await q.execute(sql`
      INSERT INTO public.users (id, email, display_name, password_hash, created_by_invitation)
      VALUES (${member}::uuid, 'member@example.test', 'Member', ${PLACEHOLDER_HASH},
              ${invitation}::uuid)`);
    await q.execute(sql`
      INSERT INTO public.organization_members (organization_id, user_id, invitation_id)
      VALUES (${org}::uuid, ${member}::uuid, ${invitation}::uuid)`);
    for (const role of BUILT_IN_ROLES) {
      await q.execute(sql`
        INSERT INTO public.role_assignments (organization_id, id, user_id, role, site_id, granted_by)
        VALUES (${org}::uuid, gen_random_uuid(), ${member}::uuid, ${role}, ${siteA}::uuid,
                ${admin}::uuid)`);
    }
  });
  return {
    org,
    admin,
    member,
    siteA,
    siteB,
    shares,
    records,
    throttleKeys,
    signInKeys,
    events,
    alerts,
  };
}

async function migratedTo(last: string | undefined): Promise<{ db: Database; url: string }> {
  const test = await freshDatabase();
  databases.push(test);
  const dir = last === undefined ? defaultMigrationsDir() : migrationsUpTo(last);
  await migrate({ connectionString: test.url, dir });
  const db = openDatabase(test.url, { max: 2 });
  opened.push(db);
  return { db, url: test.url };
}

describe("upgrading a database that holds data", () => {
  it(`keeps rows written at ${SEEDED_AT} through every later migration`, async () => {
    const { db, url } = await migratedTo(SEEDED_AT);
    const seeded = await seed(db);
    const before = await db.rows<{ id: string; state: string }>(
      sql`SELECT id::text AS id, state FROM public.record_shares ORDER BY id`,
    );

    const result = await migrate({ connectionString: url });
    expect(result.applied.length).toBeGreaterThan(0);
    expect((result.applied[0] ?? "") > SEEDED_AT).toBe(true);

    // Shares: same rows, same states (no record moved onto its share's site).
    expect(
      await db.rows<{ id: string; state: string }>(
        sql`SELECT id::text AS id, state FROM public.record_shares ORDER BY id`,
      ),
    ).toEqual(before);
    const states = Object.fromEntries(
      (
        await db.rows<{ id: string; state: string }>(
          sql`SELECT id::text AS id, state FROM public.record_shares`,
        )
      ).map((r) => [r.id, r.state]),
    );
    for (const [state, id] of Object.entries(seeded.shares)) expect(states[id]).toBe(state);

    // 0043's new life: deleting a record now ends its live shares as
    // `deleted` instead of taking them away with it.
    const offeredRecord = seeded.records[0] ?? "";
    await db.transaction(async (q) => {
      await q.execute(sql`
        INSERT INTO public.record_versions (organization_id, record_id, version, record, actor, action)
        SELECT organization_id, id, version + 1, public.record_snapshot(r), 'system:direct_sql', 'delete'
        FROM public.records r WHERE organization_id = ${seeded.org}::uuid AND id = ${offeredRecord}::uuid`);
      await q.execute(sql`DELETE FROM public.records
        WHERE organization_id = ${seeded.org}::uuid AND id = ${offeredRecord}::uuid`);
    });
    expect(
      await db.rows<{ state: string }>(
        sql`SELECT state FROM public.record_shares WHERE id = ${seeded.shares.offered}::uuid`,
      ),
    ).toEqual([{ state: "deleted" }]);

    // Throttles: every old key still there, still counting.
    expect(
      await db.rows<{ key: string; failures: number }>(
        sql`SELECT key, failures FROM public.second_step_throttles ORDER BY key`,
      ),
    ).toEqual([...seeded.throttleKeys].sort().map((key) => ({ key, failures: 3 })));
    // Sign-in counters (0072's wider key check): every old key kept.
    expect(
      await db.rows<{ key: string; failures: number }>(
        sql`SELECT key, failures FROM public.sign_in_throttles ORDER BY key`,
      ),
    ).toEqual([...seeded.signInKeys].sort().map((key) => ({ key, failures: 2 })));
    // The organization (0120): the approval step off, changed by no one.
    expect(
      await db.rows<{ on: boolean; by: string | null; at: string | null }>(sql`
        SELECT approval_required AS on, approval_changed_by::text AS by,
               approval_changed_at::text AS at
        FROM public.organizations WHERE id = ${seeded.org}::uuid`),
    ).toEqual([{ on: false, by: null, at: null }]);
    // …and (0195) no EAD settings, at version 0, changed by no one.
    expect(
      await db.rows(sql`
        SELECT ead_agency_code AS agency, ead_country_code AS country, ead_agency_name AS name,
               ead_language_name AS language, ead_settings_version AS version,
               ead_settings_changed_by::text AS by
        FROM public.organizations WHERE id = ${seeded.org}::uuid`),
    ).toEqual([{ agency: null, country: null, name: null, language: null, version: 0, by: null }]);
    // …with 0050's new counts at zero.
    expect(
      await db.rows<{ n: number }>(sql`SELECT count(*)::int AS n FROM public.second_step_throttles
        WHERE unexplained <> 0 OR told_round <> 0`),
    ).toEqual([{ n: 0 }]);
    // …and 0040's new key shape is now accepted beside them.
    await db.execute(sql`INSERT INTO public.second_step_throttles (key, failures)
      VALUES (${`wrong:${seeded.admin}`}, 1)`);

    // Roles (0143): every old grant kept under the new shape check; a new
    // grant still names a built-in role or one of the organization's own.
    expect(
      (
        await db.rows<{ role: string }>(
          sql`SELECT role FROM public.role_assignments WHERE user_id = ${seeded.member}::uuid`,
        )
      )
        .map((r) => r.role)
        .sort(),
    ).toEqual([...BUILT_IN_ROLES].sort());
    const grant = (role: string, site: string) => sql`
      INSERT INTO public.role_assignments (organization_id, id, user_id, role, site_id, granted_by)
      VALUES (${seeded.org}::uuid, gen_random_uuid(), ${seeded.member}::uuid, ${role},
              ${site}::uuid, ${seeded.admin}::uuid)`;
    await db.execute(grant("read_only", seeded.siteB));
    await expect(db.execute(grant("made_up", seeded.siteB))).rejects.toThrow(
      /built-in role or one of the organization/,
    );

    // The change log: both old rows, unchanged, the new columns empty.
    expect(
      await db.rows<{
        id: string;
        kind: string;
        version: string | null;
        from_version: string | null;
        file_count: number | null;
        source: string | null;
      }>(sql`SELECT id::text AS id, kind, version, from_version, file_count, source
             FROM public.system_events ORDER BY occurred_at, id`),
    ).toEqual(
      expect.arrayContaining([
        {
          id: seeded.events[0],
          kind: "update_installed",
          version: "1.2.0",
          from_version: "1.1.3",
          file_count: null,
          source: null,
        },
        {
          id: seeded.events[1],
          kind: "update_rolled_back",
          version: "1.1.3",
          from_version: "1.2.0",
          file_count: null,
          source: null,
        },
      ]),
    );

    // Alerts: both kept, the new column empty.
    expect(
      await db.rows<{ id: string; failures: number; last_code_at: string | null }>(sql`
        SELECT id::text AS id, failures, last_code_at::text AS last_code_at
        FROM public.second_step_alerts ORDER BY failures`),
    ).toEqual(seeded.alerts.map((id, i) => ({ id, failures: 5 + 10 * i, last_code_at: null })));

    // Every constraint the new files added holds for the old rows too.
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
  });

  it("keeps the change log's rows through 0128's new subject and shape checks", async () => {
    // Everything before 0128: the log as 0058 made it.
    const { db, url } = await migratedTo("0128");
    const org = randomUUID();
    const admin = randomUUID();
    const site = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${admin}::uuid, 'admin@example.test', 'Admin', ${PLACEHOLDER_HASH}, true, true)`);
      // A site made and renamed (an organization's rows, with a key), and
      // the System settings (no organization, no key).
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      await q.execute(sql`
        UPDATE public.sites SET name = 'Invented Archives' WHERE id = ${site}::uuid`);
      await q.execute(sql`
        INSERT INTO public.system_settings (settings, version, changed_by)
        VALUES ('{}'::jsonb, 1, ${admin}::uuid)
        ON CONFLICT (singleton) DO UPDATE
          SET settings = '{"upgrade":"test"}'::jsonb,
              version = public.system_settings.version + 1,
              changed_by = EXCLUDED.changed_by`);
    });
    const log = () =>
      db.rows<{ id: string; subject: string; action: string; row: string }>(sql`
        SELECT id::text AS id, subject, action, to_jsonb(d)::text AS row
        FROM public.definition_events d ORDER BY occurred_at, id`);
    const before = await log();
    expect(before.map((r) => `${r.subject} ${r.action}`).sort()).toEqual(
      expect.arrayContaining(["site changed", "site created"]),
    );
    expect(before.some((r) => r.subject === "system_settings")).toBe(true);

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0128_theme_events.sql");
    // Every row kept; the new rows are 0266's install of Reading Room, then
    // 0269's of the nineteen others (T-110b, D-222: an install with people
    // gets them, each logged as Oculus's own).
    const now = await log();
    const added = now.filter((r) => !before.some((b) => b.id === r.id));
    expect(added.map((r) => `${r.subject} ${r.action}`)).toEqual(
      STARTER_THEMES.map(() => "theme created"),
    );
    expect(JSON.parse(added[0]?.row ?? "{}")).toMatchObject({
      actor: "system:oculus",
      subject_key: "reading-room",
    });
    expect(
      added
        .map((r) => (JSON.parse(r.row) as { actor?: string; subject_key?: string }).subject_key)
        .sort(),
    ).toEqual(STARTER_THEMES.map((t) => t.key).sort());
    expect(new Set(added.map((r) => (JSON.parse(r.row) as { actor?: string }).actor))).toEqual(
      new Set(["system:oculus"]),
    );
    expect(now.filter((r) => before.some((b) => b.id === r.id))).toEqual(before);
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
    // And the old subjects still log through the replaced function.
    await db.execute(sql`UPDATE public.sites SET name = 'Archives again' WHERE id = ${site}::uuid`);
    expect((await log()).length).toBe(now.length + 1);
  });

  it("gives each record's latest version an identifier snapshot at 0123, and keeps the rest", async () => {
    // Everything before 0123: versions hold no identifiers.
    const { db, url } = await migratedTo("0122");
    const org = randomUUID();
    const site = randomUUID();
    let kept = "";
    let changed = "";
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      // Records name a registered template since T-012b.
      const template = await insertTemplateVersion(q, {
        key: "item",
        organizationId: org as OrganizationId,
        label: "Invented items",
        appliesTo: ["object"],
        fields: [
          {
            key: "note",
            label: "Note",
            kind: "long_text",
            required: false,
            repeatable: false,
            visibility: "public",
            inherited: false,
          },
        ],
      });
      if (!template.ok) throw new Error(JSON.stringify(template.issues));
      kept = await insertRecord(q, org, site, "Invented ledger");
      changed = await insertRecord(q, org, site, "Invented map");
      // A second version of one record: only that one is its latest.
      await q.execute(sql`
        UPDATE public.records SET title = 'Invented map, redrawn', version = 2,
          updated_at = date_trunc('milliseconds', clock_timestamp()) + interval '1 millisecond'
        WHERE organization_id = ${org}::uuid AND id = ${changed}::uuid`);
      await storeDirectVersion(q, org, changed);
    });
    const versions = () =>
      db.rows<{ record: string; version: number; identifiers: unknown; row: string }>(sql`
        SELECT record_id::text AS record, version, identifiers,
               (to_jsonb(v) - 'identifiers')::text AS row
        FROM public.record_versions v
        WHERE organization_id = ${org}::uuid ORDER BY record_id, version`);
    const before = await db.rows<{ record: string; version: number; row: string }>(sql`
      SELECT record_id::text AS record, version, to_jsonb(v)::text AS row
      FROM public.record_versions v
      WHERE organization_id = ${org}::uuid ORDER BY record_id, version`);
    expect(before).toHaveLength(3);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0123_identifier_versions.sql");
    const after = await versions();
    // Nothing else in any version changed.
    expect(after.map((v) => ({ record: v.record, version: v.version, row: v.row }))).toEqual(
      before,
    );
    const snapshot = (record: string, version: number) =>
      after.find((v) => v.record === record && v.version === version)?.identifiers;
    expect([snapshot(kept, 1), snapshot(changed, 1), snapshot(changed, 2)]).toEqual([{}, null, {}]);
    // The append-only guard is on again, firing always.
    expect(
      await db.rows(sql`SELECT tgenabled::text AS mode FROM pg_catalog.pg_trigger
        WHERE tgname = 'zzzz_record_versions_append_only'`),
    ).toEqual([{ mode: "A" }]);
    await expect(
      db.execute(sql`UPDATE public.record_versions SET identifiers = NULL
        WHERE organization_id = ${org}::uuid`),
    ).rejects.toThrow();
  });

  it("keeps custom roles through 0202, which then may manage people", async () => {
    const { db, url } = await migratedTo("0202");
    const org = randomUUID();
    const user = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${user}::uuid, 'upgrader@example.test', 'Upgrader', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(sql`
        INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
        VALUES (${org}::uuid, 'describer', 'Describer', ARRAY['records.view', 'records.edit'],
                ${user}::uuid)`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(c) AS row FROM public.custom_roles c WHERE organization_id = ${org}::uuid`);
    const before = await rows();
    const coordinator = sql`
      INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
      VALUES (${org}::uuid, 'coordinator', 'Coordinator', ARRAY['records.view', 'site.people'],
              ${user}::uuid)`;
    await expect(db.execute(coordinator)).rejects.toThrow();
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0202_custom_roles_manage_people.sql");
    expect(await rows()).toEqual(before);
    await db.execute(coordinator);
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
  });

  it("keeps custom roles through 0340, which then may hold the Finances permissions", async () => {
    const { db, url } = await migratedTo("0340");
    const org = randomUUID();
    const user = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${user}::uuid, 'upgrader@example.test', 'Upgrader', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(sql`
        INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
        VALUES (${org}::uuid, 'coordinator', 'Coordinator',
                ARRAY['records.view', 'donors.view', 'site.people'], ${user}::uuid)`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(c) AS row FROM public.custom_roles c WHERE organization_id = ${org}::uuid`);
    const before = await rows();
    const treasurer = (key: string, permissions: string) => sql`
      INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
      VALUES (${org}::uuid, ${key}, 'Treasurer', ${permissions}::text[], ${user}::uuid)`;
    await expect(
      db.execute(treasurer("treasurer", "{donors.view,finances.view,finances.edit}")),
    ).rejects.toThrow();
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0340_finances_permission.sql");
    expect(await rows()).toEqual(before);
    await db.execute(treasurer("treasurer", "{donors.view,finances.view,finances.edit}"));
    // Amounts only with donors.view, and recording them only with seeing them.
    await expect(db.execute(treasurer("t_two", "{finances.view}"))).rejects.toThrow();
    await expect(db.execute(treasurer("t_three", "{donors.view,finances.edit}"))).rejects.toThrow();
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
  });

  it("keeps custom roles through 0354, which then may hold the researcher permissions", async () => {
    const { db, url } = await migratedTo("0354");
    const org = randomUUID();
    const user = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${user}::uuid, 'upgrader@example.test', 'Upgrader', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(sql`
        INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
        VALUES (${org}::uuid, 'desk', 'Front desk', ARRAY['donors.view', 'donors.edit'],
                ${user}::uuid)`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(c) AS row FROM public.custom_roles c WHERE organization_id = ${org}::uuid`);
    const before = await rows();
    const reading = (permissions: string) => sql`
      INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
      VALUES (${org}::uuid, ${permissions.includes("view") ? "reading" : "reading_edit"}, 'Reading room',
              ${permissions}::text[], ${user}::uuid)`;
    await expect(db.execute(reading("{researchers.view,researchers.edit}"))).rejects.toThrow();
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0354_researcher_permissions.sql");
    expect(await rows()).toEqual(before);
    await db.execute(reading("{researchers.view,researchers.edit}"));
    // Editing comes with seeing.
    await expect(db.execute(reading("{researchers.edit}"))).rejects.toThrow();
    const [held] = await db.rows<{ p: string[] }>(
      sql`SELECT public.role_permissions(${org}::uuid, 'site_manager') AS p`,
    );
    expect(held?.p).toContain("researchers.view");
    expect(held?.p).toContain("researchers.edit");
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
  });

  it("keeps custom roles through 0595, which then may hold the NAGPRA permissions", async () => {
    const { db, url } = await migratedTo("0594");
    const org = randomUUID();
    const user = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${user}::uuid, 'upgrader@example.test', 'Upgrader', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(sql`
        INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
        VALUES (${org}::uuid, 'desk', 'Front desk',
                ARRAY['researchers.view', 'researchers.edit'], ${user}::uuid)`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(c) AS row FROM public.custom_roles c WHERE organization_id = ${org}::uuid`);
    const before = await rows();
    const officer = (key: string, permissions: string) => sql`
      INSERT INTO public.custom_roles (organization_id, key, label, permissions, updated_by)
      VALUES (${org}::uuid, ${key}, 'NAGPRA officer', ${permissions}::text[], ${user}::uuid)`;
    await expect(db.execute(officer("officer", "{nagpra.view}"))).rejects.toThrow();
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0595_nagpra_marks.sql");
    expect(await rows()).toEqual(before);
    await db.execute(officer("officer", "{records.view,nagpra.view,nagpra.edit}"));
    // Editing comes with seeing.
    await expect(db.execute(officer("o_two", "{nagpra.edit}"))).rejects.toThrow();
    // No built-in role holds them.
    const [held] = await db.rows<{ p: string[] }>(
      sql`SELECT public.role_permissions(${org}::uuid, 'site_manager') AS p`,
    );
    expect(held?.p).not.toContain("nagpra.view");
  });

  it("gives the site manager the Finances permissions at 0474, custom roles untouched", async () => {
    const { db, url } = await migratedTo("0437");
    const org = randomUUID();
    const held = async () => {
      const [row] = await db.rows<{ p: string[] }>(
        sql`SELECT public.role_permissions(${org}::uuid, 'site_manager') AS p`,
      );
      return row?.p ?? [];
    };
    expect(await held()).not.toContain("finances.view");
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0474_site_manager_finances.sql");
    expect(await held()).toEqual(expect.arrayContaining(["finances.view", "finances.edit"]));
    const [donors] = await db.rows<{ p: string[] }>(
      sql`SELECT public.role_permissions(${org}::uuid, 'donor_relations') AS p`,
    );
    expect(donors?.p).toEqual(["donors.view", "donors.edit"]);
  });

  it("keeps stored OAI datestamps through 0364, in no set until the next pass", async () => {
    const { db, url } = await migratedTo("0364");
    const org = randomUUID();
    const site = randomUUID();
    const record = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      await q.execute(sql`
        INSERT INTO public.oai_datestamps (organization_id, site_id, record_id, stamp, fingerprint, deleted)
        VALUES (${org}::uuid, ${site}::uuid, ${record}::uuid, '2026-12-01T10:00:00.123Z',
                ${"a".repeat(64)}, true)`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(d) AS row FROM public.oai_datestamps d WHERE organization_id = ${org}::uuid`);
    const before = await rows();
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0364_oai_set_of_each_record.sql");
    expect(await rows()).toEqual(
      before.map((r) => ({
        row: {
          ...r.row,
          collection_id: null,
          former_collection_id: null,
          // 0580 (S-298, renumbered from 0551) adds the type, empty until the next pass.
          record_type_key: null,
          // 0823 (S-501) adds the kind; this mark's record is gone.
          kind: null,
        },
      })),
    );
    await expect(
      db.execute(sql`UPDATE public.oai_datestamps SET collection_id = '00000000-0000-0000-0000-000000000000'::uuid
                     WHERE organization_id = ${org}::uuid`),
    ).rejects.toThrow();
  });

  it("keeps stored OAI datestamps through 0580, with no record type until the next pass", async () => {
    const { db, url } = await migratedTo("0435");
    const org = randomUUID();
    const site = randomUUID();
    const record = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      await q.execute(sql`
        INSERT INTO public.oai_datestamps (organization_id, site_id, record_id, stamp, fingerprint, deleted)
        VALUES (${org}::uuid, ${site}::uuid, ${record}::uuid, '2026-12-01T10:00:00.123Z',
                ${"b".repeat(64)}, false)`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(d) AS row FROM public.oai_datestamps d WHERE organization_id = ${org}::uuid`);
    const before = await rows();
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0580_oai_set_of_each_record_type.sql");
    expect(await rows()).toEqual(
      // 0823 (S-501) adds the kind; no record stands behind this row.
      before.map((r) => ({ row: { ...r.row, record_type_key: null, kind: null } })),
    );
    await expect(
      db.execute(sql`UPDATE public.oai_datestamps SET record_type_key = 'Not A Key'
                     WHERE organization_id = ${org}::uuid`),
    ).rejects.toThrow();
  });

  it("gives stored OAI datestamps their record's kind in 0823, moving no datestamp (S-501)", async () => {
    const { db, url } = await migratedTo("0823");
    const org = randomUUID();
    const site = randomUUID();
    const gone = randomUUID();
    let record = "";
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      await q.execute(sql`
        INSERT INTO public.templates (organization_id, key) VALUES (${org}::uuid, 'item')`);
      record = await insertRecord(q, org, site, "An invented lantern");
      for (const [id, deleted] of [
        [record, false],
        [gone, true],
      ] as const) {
        await q.execute(sql`
          INSERT INTO public.oai_datestamps
            (organization_id, site_id, record_id, stamp, fingerprint, deleted)
          VALUES (${org}::uuid, ${site}::uuid, ${id}::uuid, '2026-12-01T10:00:00.123Z',
                  ${"c".repeat(64)}, ${deleted})`);
      }
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(d) AS row FROM public.oai_datestamps d ORDER BY deleted`);
    const before = await rows();
    expect(before).toHaveLength(2);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0823_kind_of_each_shown_record.sql");
    expect(await rows()).toEqual([
      { row: { ...before[0]?.row, kind: "object" } },
      { row: { ...before[1]?.row, kind: null } },
    ]);
    await expect(
      db.execute(sql`UPDATE public.oai_datestamps SET kind = 'chair'`),
    ).rejects.toThrow();
  });

  it("keeps researchers' change log through 0381, which then takes the checkout kinds", async () => {
    const { db, url } = await migratedTo("0381");
    const org = randomUUID();
    const user = randomUUID();
    const researcher = randomUUID();
    const site = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${user}::uuid, 'upgrader@example.test', 'Upgrader', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(sql`
        INSERT INTO public.researcher_events (organization_id, researcher_id, site_id, kind, actor)
        VALUES (${org}::uuid, ${researcher}::uuid, ${site}::uuid, 'visit_added', ${user}::uuid)`);
    });
    const rows = () =>
      db.rows<{ kind: string }>(sql`
        SELECT kind FROM public.researcher_events WHERE organization_id = ${org}::uuid ORDER BY kind`);
    const add = (kind: string) => sql`
      INSERT INTO public.researcher_events (organization_id, researcher_id, site_id, kind, actor)
      VALUES (${org}::uuid, ${researcher}::uuid, ${site}::uuid, ${kind}, ${user}::uuid)`;
    await expect(db.execute(add("checked_out"))).rejects.toThrow();
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0381_reading_room_checkouts.sql");
    expect(await rows()).toEqual([{ kind: "visit_added" }]);
    await db.execute(add("checked_out"));
    await expect(db.execute(add("lost"))).rejects.toThrow();
  });

  it("keeps deed templates through 0204, each a family of one in its current version's language", async () => {
    const { db, url } = await migratedTo("0204");
    const org = randomUUID();
    const user = randomUUID();
    const draft = randomUUID();
    const retired = randomUUID();
    const definition = (language: string) =>
      JSON.stringify({ format: "oculus-deed-template", language, title: "A deed" });
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${user}::uuid, 'upgrader@example.test', 'Upgrader', ${PLACEHOLDER_HASH}, true, true)`);
      // A draft at version 1 in English; a template approved at version 1,
      // saved again in Spanish and then retired.
      await q.execute(sql`
        INSERT INTO public.deed_templates
          (organization_id, id, status, current_version, approved_version, created_by)
        VALUES (${org}::uuid, ${draft}::uuid, 'draft', 1, NULL, ${user}::uuid),
               (${org}::uuid, ${retired}::uuid, 'retired', 2, 1, ${user}::uuid)`);
      await q.execute(sql`
        INSERT INTO public.deed_template_versions
          (organization_id, template_id, version, definition, saved_by)
        VALUES (${org}::uuid, ${draft}::uuid, 1, ${definition("en")}::jsonb, ${user}::uuid),
               (${org}::uuid, ${retired}::uuid, 1, ${definition("en")}::jsonb, ${user}::uuid),
               (${org}::uuid, ${retired}::uuid, 2, ${definition("es")}::jsonb, ${user}::uuid)`);
    });
    const rows = () =>
      db.rows<{ id: string; row: Record<string, unknown> }>(sql`
        SELECT id::text AS id, to_jsonb(t) AS row FROM public.deed_templates t
        WHERE organization_id = ${org}::uuid ORDER BY id`);
    const before = await rows();
    expect(before).toHaveLength(2);

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0204_deed_template_translations.sql");
    const after = await rows();
    // Nothing else changed; each is its own family, in its current version's language.
    expect(
      after.map(({ id, row }) => {
        const { family_id: family, language, ...rest } = row;
        return { id, rest, family, language };
      }),
    ).toEqual(
      before.map(({ id, row }) => ({
        id,
        rest: row,
        family: id,
        language: id === retired ? "es" : "en",
      })),
    );
    // The change check is on again, firing always: the retired one stays as it is.
    expect(
      await db.rows(sql`SELECT tgenabled::text AS mode FROM pg_catalog.pg_trigger
        WHERE tgname = 'deed_templates_check_change'`),
    ).toEqual([{ mode: "A" }]);
    await expect(
      db.execute(sql`UPDATE public.deed_templates SET changed_at = now()
        WHERE organization_id = ${org}::uuid AND id = ${retired}::uuid`),
    ).rejects.toThrow();
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
  });

  it("keeps recorded EAD imports through 0208, and their originals can then be removed", async () => {
    const { db, url } = await migratedTo("0208");
    const org = randomUUID();
    const id = randomUUID();
    const kept = randomUUID();
    const original = Buffer.from("<ead>");
    const another = Buffer.from("<ead/>");
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      // One kept in its row only, one also in the files store (0201).
      await q.execute(sql`
        INSERT INTO public.ead_imports (organization_id, id, file_id, sha256, byte_size, content,
          original_name, unit_count, top_record_id, as_copy, created_by, in_store)
        VALUES (${org}::uuid, ${id}::uuid, 'invented-1', encode(sha256(${original}), 'hex'),
          5, ${original}, 'invented.xml', 3, NULL, false, 'system:test', false),
               (${org}::uuid, ${kept}::uuid, 'invented-2', encode(sha256(${another}), 'hex'),
          6, ${another}, 'invented-2.xml', 1, NULL, false, 'system:test', true)`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(i) - 'content_removed_at' - 'content_removed_by'
          - 'content_removal_reason' AS row
        FROM public.ead_imports i WHERE organization_id = ${org}::uuid ORDER BY id`);
    const before = await rows();
    expect(before).toHaveLength(2);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0208_ead_import_originals.sql");
    expect(await rows()).toEqual(before);
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
    await db.execute(sql`
      UPDATE public.ead_imports SET content = NULL, content_removed_at = clock_timestamp(),
        content_removed_by = 'system:test'
      WHERE organization_id = ${org}::uuid AND id = ${id}::uuid`);
    expect(
      await db.rows<{ gone: boolean; size: number }>(sql`
        SELECT content IS NULL AS gone, byte_size AS size FROM public.ead_imports
        WHERE organization_id = ${org}::uuid AND id = ${id}::uuid`),
    ).toEqual([{ gone: true, size: 5 }]);
    // One in the files store leaves it as it goes, or not at all.
    await expect(
      db.execute(sql`
        UPDATE public.ead_imports SET content = NULL, content_removed_at = clock_timestamp(),
          content_removed_by = 'system:test'
        WHERE organization_id = ${org}::uuid AND id = ${kept}::uuid`),
    ).rejects.toThrow();
    await db.execute(sql`
      UPDATE public.ead_imports SET content = NULL, in_store = false,
        content_removed_at = clock_timestamp(), content_removed_by = 'system:test'
      WHERE organization_id = ${org}::uuid AND id = ${kept}::uuid`);
    expect(
      await db.rows<{ held: number }>(sql`
        SELECT count(*)::int AS held FROM public.stored_contents
        WHERE organization_id = ${org}::uuid`),
    ).toEqual([{ held: 0 }]);
  });

  it("keeps scan results and their events through 0142's new columns and checks", async () => {
    // Everything before 0142: scans as 0048 made them.
    const { db, url } = await migratedTo("0142");
    const org = randomUUID();
    const hash = (c: string) => c.repeat(64);
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      // One content in each state a scan leaves, and a rescan request.
      for (const c of ["a", "b", "c", "d"]) {
        await q.execute(sql`
          INSERT INTO public.file_scans (organization_id, sha256, state)
          VALUES (${org}::uuid, ${hash(c)}, 'pending')`);
      }
      await q.execute(sql`
        UPDATE public.file_scans SET state = 'clean', next_attempt_at = NULL,
          scanned_at = clock_timestamp()
        WHERE organization_id = ${org}::uuid AND sha256 = ${hash("a")}`);
      await q.execute(sql`
        UPDATE public.file_scans SET state = 'infected', signature = 'Oculus.Invented.Marker',
          next_attempt_at = NULL, scanned_at = clock_timestamp(), quarantined_at = clock_timestamp()
        WHERE organization_id = ${org}::uuid AND sha256 = ${hash("b")}`);
      await q.execute(sql`
        UPDATE public.file_scans SET state = 'failed', failure = 'unavailable', attempts = 1
        WHERE organization_id = ${org}::uuid AND sha256 = ${hash("c")}`);
      await q.execute(sql`
        INSERT INTO public.file_scan_events (organization_id, id, kind, sha256, signature, failure,
          queued, actor)
        VALUES
          (${org}::uuid, gen_random_uuid(), 'clean', ${hash("a")}, NULL, NULL, NULL,
           'system:virus-scan'),
          (${org}::uuid, gen_random_uuid(), 'infected', ${hash("b")}, 'Oculus.Invented.Marker',
           NULL, NULL, 'system:virus-scan'),
          (${org}::uuid, gen_random_uuid(), 'failed', ${hash("c")}, NULL, 'unavailable', NULL,
           'system:virus-scan'),
          (${org}::uuid, gen_random_uuid(), 'rescan', NULL, NULL, NULL, 2,
           'system:virus-scan')`);
    });
    const scans = () =>
      db.rows<{ sha256: string; row: Record<string, unknown> }>(sql`
        SELECT sha256, to_jsonb(s) - 'released_at' AS row FROM public.file_scans s ORDER BY sha256`);
    const events = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(e) - 'reason' AS row FROM public.file_scan_events e
        ORDER BY kind, id`);
    const before = { scans: await scans(), events: await events() };
    expect(before.scans.map((s) => s.row.state)).toEqual([
      "clean",
      "infected",
      "failed",
      "pending",
    ]);
    expect(before.events).toHaveLength(4);

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0142_file_scan_release.sql");
    // Every row as it was, the new columns empty.
    expect({ scans: await scans(), events: await events() }).toEqual(before);
    expect(
      await db.rows<{ marked: number }>(sql`
        SELECT (SELECT count(*) FROM public.file_scans WHERE released_at IS NOT NULL)::integer
             + (SELECT count(*) FROM public.file_scan_events WHERE reason IS NOT NULL)::integer
               AS marked`),
    ).toEqual([{ marked: 0 }]);
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
    // And the old infected row can now be released, through the new function only.
    await expect(
      db.execute(sql`UPDATE public.file_scans SET state = 'clean', signature = NULL,
        quarantined_at = NULL WHERE organization_id = ${org}::uuid AND sha256 = ${hash("b")}`),
    ).rejects.toThrow(/stays quarantined/);
    expect(
      await db.rows<{ outcome: string }>(sql`
        SELECT public.release_file_quarantine(${org}::uuid, ${hash("b")},
          'Oculus.Invented.Marker', 'user:0f6b8a52-3c1e-4d7a-9b2f-5e8c1a7d3b90',
          'Flagged by mistake.') AS outcome`),
    ).toEqual([{ outcome: "released" }]);
    expect(
      await db.rows<{ state: string; released: boolean }>(sql`
        SELECT state, released_at IS NOT NULL AS released FROM public.file_scans
        WHERE organization_id = ${org}::uuid AND sha256 = ${hash("b")}`),
    ).toEqual([{ state: "pending", released: true }]);
  });

  it("writes the deed log from the accessions' kept history (0146), whoever saved them last", async () => {
    // Everything before 0146: accessions and their versions, no deed log.
    const { db, url } = await migratedTo("0146");
    const org = randomUUID();
    const pat = randomUUID();
    const lee = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${pat}::uuid, 'pat@example.test', 'Pat Invented', ${PLACEHOLDER_HASH}, true, true)`);
      // Lee: invited by Pat and accepted, the only way a second account is made.
      const invitation = randomUUID();
      await q.execute(sql`
        INSERT INTO public.invitations
          (organization_id, id, email, token_hash, invited_by, expires_at)
        VALUES (${org}::uuid, ${invitation}::uuid, 'lee@example.test', sha256('invented'::bytea),
                ${pat}::uuid, now() + interval '1 day')`);
      await q.execute(sql`
        UPDATE public.invitations SET accepted_at = clock_timestamp(), accepted_by = ${lee}::uuid
        WHERE id = ${invitation}::uuid`);
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, created_by_invitation)
        VALUES (${lee}::uuid, 'lee@example.test', 'Lee Invented', ${PLACEHOLDER_HASH},
                ${invitation}::uuid)`);
      await q.execute(sql`
        INSERT INTO public.organization_members (organization_id, user_id, invitation_id)
        VALUES (${org}::uuid, ${lee}::uuid, ${invitation}::uuid)`);
    });
    const definition = (id: string, number: string, extra: Record<string, unknown>) =>
      JSON.stringify({
        id,
        organizationId: org,
        number: { type: "accession_number", value: number },
        receivedOn: "2026-03-14",
        method: "gift",
        records: [],
        ...extra,
      });
    const insert = async (number: string, extra: Record<string, unknown>): Promise<string> => {
      const id = randomUUID();
      await db.execute(sql`INSERT INTO public.accessions
        (organization_id, id, definition, number_key, created_by, updated_by)
        VALUES (${org}::uuid, ${id}::uuid, ${definition(id, number, extra)}::jsonb, ${number},
                ${pat}::uuid, ${pat}::uuid)`);
      return id;
    };
    const resave = async (
      id: string,
      number: string,
      by: string,
      version: number,
      extra: Record<string, unknown>,
    ): Promise<void> => {
      await db.execute(sql`UPDATE public.accessions
        SET definition = ${definition(id, number, extra)}::jsonb, version = ${version}::integer,
            updated_by = ${by}::uuid
        WHERE id = ${id}::uuid`);
    };
    // Sent, then marked signed by Pat, then a note fixed by Lee.
    const signed = await insert("2026.001", { deedStatus: "sent" });
    const mark = { deedStatus: "signed", deedSignedOn: "2026-03-20" };
    await resave(signed, "2026.001", pat, 2, mark);
    await resave(signed, "2026.001", lee, 3, { ...mark, materials: "Invented: one box" });
    // Rows only direct SQL could have written: no deed status, and a day that isn't one.
    const bare = await insert("2026.002", {});
    const badDay = await insert("2026.003", { deedStatus: "signed", deedSignedOn: "2026-02-30" });

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0146_accession_deed_events.sql");
    const log = async (id: string) =>
      (
        await db.rows<{ v: number; f: string | null; t: string; d: string | null; by: string }>(sql`
          SELECT accession_version AS v, from_status AS f, to_status AS t,
                 to_char(signed_on, 'YYYY-MM-DD') AS d, recorded_by::text AS by
          FROM public.accession_deed_events WHERE accession_id = ${id}::uuid
          ORDER BY accession_version`)
      ).map((r) => [r.v, r.f, r.t, r.d, r.by]);
    // Pat marked it signed; Lee's later save changed nothing about the deed.
    expect(await log(signed)).toEqual([
      [1, null, "sent", null, pat],
      [2, "sent", "signed", "2026-03-20", pat],
    ]);
    expect(await log(bare)).toEqual([]);
    expect(await log(badDay)).toEqual([[1, null, "signed", null, pat]]);
    // And such rows still save afterwards, logged or left out the same way.
    await resave(bare, "2026.002", lee, 2, { materials: "Invented" });
    await resave(badDay, "2026.003", lee, 2, { deedStatus: "signed", deedSignedOn: "soon" });
    expect(await log(bare)).toEqual([]);
    expect(await log(badDay)).toEqual([
      [1, null, "signed", null, pat],
      [2, "signed", "signed", null, lee],
    ]);
  });

  it("keeps public search documents through 0155's new facet columns", async () => {
    // Everything before 0155: search documents as 0154 made them.
    const { db, url } = await migratedTo("0155");
    const org = randomUUID();
    const site = randomUUID();
    const records = [randomUUID(), randomUUID()];
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      for (const [n, record] of records.entries()) {
        await q.execute(sql`
          INSERT INTO public.public_search_documents (organization_id, site_id, record_id, document)
          VALUES (${org}::uuid, ${site}::uuid, ${record}::uuid,
            to_tsvector('simple', ${n === 0 ? "invented harbour ledger" : "invented lighthouse map"}))`);
      }
    });
    const documents = () =>
      db.rows<{ record: string; document: string }>(sql`
        SELECT record_id::text AS record, document::text AS document
        FROM public.public_search_documents
        WHERE organization_id = ${org}::uuid ORDER BY record_id`);
    const before = await documents();
    expect(before).toHaveLength(2);

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0155_public_search_facets.sql");

    // The same rows and words; no facet values until the next pass writes them.
    expect(await documents()).toEqual(before);
    expect(
      await db.rows<{ types: string[]; subjects: string[]; decades: number[] }>(sql`
        SELECT types, subjects, decades FROM public.public_search_documents
        WHERE organization_id = ${org}::uuid`),
    ).toEqual([
      { types: [], subjects: [], decades: [] },
      { types: [], subjects: [], decades: [] },
    ]);
    // And the new limits hold for them: at most 50 values of a kind.
    await expect(
      db.execute(sql`UPDATE public.public_search_documents
        SET decades = ARRAY(SELECT generate_series(1000, 1500, 10))
        WHERE organization_id = ${org}::uuid`),
    ).rejects.toThrow();
  });

  it("keeps public search documents through 0309's sort_fields, empty until the next pass", async () => {
    const { db, url } = await migratedTo("0309");
    const org = randomUUID();
    const site = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      await q.execute(sql`
        INSERT INTO public.public_search_documents (organization_id, site_id, record_id, document)
        VALUES (${org}::uuid, ${site}::uuid, ${randomUUID()}::uuid,
          to_tsvector('simple', 'invented mill'))`);
    });
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0309_public_search_field_sorts.sql");
    expect(
      await db.rows(sql`SELECT sort_fields FROM public.public_search_documents
        WHERE organization_id = ${org}::uuid`),
    ).toEqual([{ sort_fields: {} }]);
    await expect(
      db.execute(sql`UPDATE public.public_search_documents SET sort_fields = '[]'::jsonb
        WHERE organization_id = ${org}::uuid`),
    ).rejects.toThrow();
  });

  it("keeps public search documents through 1445's names, empty until the next pass (S-2900)", async () => {
    const { db, url } = await migratedTo("1445");
    const org = randomUUID();
    const site = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      await q.execute(sql`
        INSERT INTO public.public_search_documents
          (organization_id, site_id, record_id, document, subjects)
        VALUES (${org}::uuid, ${site}::uuid, ${randomUUID()}::uuid,
          to_tsvector('simple', 'invented mill'), ARRAY['Mills'])`);
    });
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("1445_public_search_names.sql");
    expect(
      await db.rows(sql`SELECT subjects, heading, names FROM public.public_search_documents
        WHERE organization_id = ${org}::uuid`),
    ).toEqual([{ subjects: ["Mills"], heading: null, names: [] }]);
    await expect(
      db.execute(sql`UPDATE public.public_search_documents SET heading = repeat('x', 201)
        WHERE organization_id = ${org}::uuid`),
    ).rejects.toThrow();
  });

  it("keeps public search documents through 0305's Research columns, empty until the next pass", async () => {
    const { db, url } = await migratedTo("0305");
    const org = randomUUID();
    const site = randomUUID();
    const record = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      await q.execute(sql`
        INSERT INTO public.public_search_documents
          (organization_id, site_id, record_id, document, types, decades)
        VALUES (${org}::uuid, ${site}::uuid, ${record}::uuid,
          to_tsvector('simple', 'invented harbour ledger'), ARRAY['Text'], ARRAY[1950])`);
    });
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0305_public_search_research.sql");
    expect(
      await db.rows(sql`
        SELECT document::text AS document, types, decades, places, collections, has_image,
               sort_title, sort_identifier, year_from, year_to, title_words::text AS title_words
        FROM public.public_search_documents WHERE organization_id = ${org}::uuid`),
    ).toEqual([
      {
        document: "'harbour':2 'invented':1 'ledger':3",
        types: ["Text"],
        decades: [1950],
        places: [],
        collections: [],
        has_image: false,
        sort_title: null,
        sort_identifier: null,
        year_from: null,
        year_to: null,
        title_words: "",
      },
    ]);
    // The new limits hold: years in order, at most 50 places.
    await expect(
      db.execute(sql`UPDATE public.public_search_documents SET year_from = 1960, year_to = 1950
        WHERE organization_id = ${org}::uuid`),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`UPDATE public.public_search_documents
        SET places = ARRAY(SELECT generate_series(1, 51)::text)
        WHERE organization_id = ${org}::uuid`),
    ).rejects.toThrow();
  });

  it("keeps recorded EAD imports through 0200's scan columns and 0201's in_store, as not scanned and not in the store", async () => {
    // Everything before 0200: imports as 0127 and 0139 made them.
    const { db, url } = await migratedTo("0200");
    const org = randomUUID();
    const contents = ["<ead>invented one</ead>", "<ead>invented two</ead>"];
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      // No top unit, as an import whose top unit was deleted later.
      for (const [index, content] of contents.entries()) {
        await q.execute(sql`
          INSERT INTO public.ead_imports (organization_id, id, file_id, sha256, byte_size, content,
            original_name, unit_count, as_copy, created_by)
          VALUES (${org}::uuid, gen_random_uuid(), 'invented', encode(sha256(${content}::bytea), 'hex'),
            octet_length(${content}::bytea), ${content}::bytea, 'invented.xml', 3,
            ${index === 1}, 'system:test')`);
      }
    });
    const imports = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(e) - 'scan' - 'scanned_at' - 'in_store'
          -- 0208's columns (S-097c), which every later run adds too: null for these rows.
          - 'content_removed_at' - 'content_removed_by' - 'content_removal_reason' AS row
        FROM public.ead_imports e
        ORDER BY sha256`);
    const before = await imports();
    expect(before).toHaveLength(2);

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0200_ead_import_scans.sql");
    expect(result.applied).toContain("0201_ead_originals_in_store.sql");
    // Every row as it was; nothing says an old original was scanned, or
    // that its bytes are in the files store: the file jobs don't count it.
    expect(await imports()).toEqual(before);
    expect(
      await db.rows<{ scan: string; at: string | null; in_store: boolean }>(sql`
        SELECT DISTINCT scan, scanned_at::text AS at, in_store FROM public.ead_imports`),
    ).toEqual([{ scan: "not_scanned", at: null, in_store: false }]);
    expect(
      await db.rows<{ removed: boolean }>(sql`
        SELECT DISTINCT content_removed_at IS NOT NULL AS removed FROM public.ead_imports`),
    ).toEqual([{ removed: false }]);
    expect(
      await db.rows<{ n: number; kept: boolean }>(sql`
        SELECT (SELECT count(*)::int FROM public.stored_contents
                WHERE organization_id = ${org}::uuid) AS n,
               bool_or(public.stored_content_kept(organization_id, sha256)) AS kept
        FROM public.ead_imports WHERE organization_id = ${org}::uuid`),
    ).toEqual([{ n: 0, kept: false }]);
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
    // And the result stays fixed, like the rest of the row.
    await expect(
      db.execute(sql`UPDATE public.ead_imports SET scan = 'clean', scanned_at = now()
                     WHERE organization_id = ${org}::uuid`),
    ).rejects.toMatchObject({ constraint: "ead_imports_fixed" });
    await expect(
      db.execute(sql`UPDATE public.ead_imports SET in_store = true
                     WHERE organization_id = ${org}::uuid`),
    ).rejects.toMatchObject({ constraint: "ead_imports_fixed" });
  });

  it("keeps proposed changes in every state through 0148's wider checks, then closes a stale one", async () => {
    // Everything before 0148: proposed changes as 0121 made them.
    const { db, url } = await migratedTo("0148");
    const org = randomUUID();
    const admin = randomUUID();
    const site = randomUUID();
    const changes = {
      pending: randomUUID(),
      approved: randomUUID(),
      rejected: randomUUID(),
      withdrawn: randomUUID(),
    };
    let record = "";
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${admin}::uuid, 'admin@example.test', 'Admin', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      await q.execute(sql`
        INSERT INTO public.templates (organization_id, key) VALUES (${org}::uuid, 'item')`);
      record = await insertRecord(q, org, site, "An invented lantern");
      for (const [state, id] of Object.entries(changes)) {
        // The decided ones are of other records (one change of a record waits at a time).
        await q.execute(sql`
          INSERT INTO public.pending_record_changes (organization_id, id, record_id, base_version,
            request, proposed_by)
          VALUES (${org}::uuid, ${id}::uuid,
            ${state === "pending" ? record : randomUUID()}::uuid, 1,
            '{"draft": {"title": "Proposed"}, "options": {}}'::jsonb, ${admin}::uuid)`);
        if (state !== "pending") {
          await q.execute(sql`
            UPDATE public.pending_record_changes
            SET state = ${state}, decided_by = ${admin}::uuid,
                applied_version = ${state === "approved" ? 2 : null}::integer
            WHERE id = ${id}::uuid`);
        }
      }
    });
    const rows = () =>
      db.rows<{ id: string; row: string }>(sql`
        SELECT id::text AS id, to_jsonb(p)::text AS row
        FROM public.pending_record_changes p ORDER BY id`);
    const before = await rows();
    expect(before).toHaveLength(4);

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0148_pending_changes_closed.sql");
    expect(await rows()).toEqual(before);
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
    // The old waiting change now closes itself when its record moves on,
    // and the decided ones stay as they were decided.
    await db.transaction(async (q) => {
      await q.execute(sql`
        UPDATE public.records SET version = version + 1, title = 'An invented lantern, renamed'
        WHERE id = ${record}::uuid`);
      await storeDirectVersion(q, org, record);
    });
    expect(
      await db.rows<{ id: string; state: string; why: string | null }>(sql`
        SELECT id::text AS id, state, decision_reason AS why
        FROM public.pending_record_changes ORDER BY state`),
    ).toEqual(
      [
        { id: changes.approved, state: "approved", why: null },
        { id: changes.pending, state: "closed", why: "record_changed" },
        { id: changes.rejected, state: "rejected", why: null },
        { id: changes.withdrawn, state: "withdrawn", why: null },
      ].sort((a, b) => a.state.localeCompare(b.state)),
    );
  });

  it("keeps held file changes in every state through 0251, and closes those of deleted assets", async () => {
    // Everything before 0251: holds as 0144 made them.
    const { db, url } = await migratedTo("0251");
    const org = randomUUID();
    const site = randomUUID();
    const actor = `user:${randomUUID()}`;
    const holds = {
      waiting: randomUUID(),
      orphaned: randomUUID(),
      approved: randomUUID(),
      rejected: randomUUID(),
      withdrawn: randomUUID(),
    };
    let record = "";
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      await q.execute(sql`
        INSERT INTO public.templates (organization_id, key) VALUES (${org}::uuid, 'item')`);
      record = await insertRecord(q, org, site, "An invented lantern");
      for (const [name, id] of Object.entries(holds)) {
        // Only the first is of a record that exists; the rest name records
        // gone or never there (no foreign key, 0144).
        await q.execute(sql`
          INSERT INTO public.stored_file_holds (organization_id, id, record_id, file_id, change,
            proposed_by)
          VALUES (${org}::uuid, ${id}::uuid, ${name === "waiting" ? record : randomUUID()}::uuid,
            ${randomUUID()}::uuid, 'attach', ${actor})`);
        if (name !== "waiting" && name !== "orphaned") {
          await q.execute(sql`
            UPDATE public.stored_file_holds SET state = ${name}, decided_by = ${actor}
            WHERE id = ${id}::uuid`);
        }
      }
    });
    const rows = () =>
      db.rows<{ id: string; state: string; why: string | null; decided: boolean }>(sql`
        SELECT id::text AS id, state, decision_reason AS why, decided_at IS NOT NULL AS decided
        FROM public.stored_file_holds ORDER BY id`);
    const before = await db.rows<{ n: number }>(
      sql`SELECT count(*)::integer AS n FROM public.stored_file_holds`,
    );
    expect(before).toEqual([{ n: 5 }]);

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0251_file_holds_closed.sql");
    const after = new Map((await rows()).map((r) => [r.id, r]));
    expect(after.get(holds.waiting)).toMatchObject({ state: "pending", why: null, decided: false });
    expect(after.get(holds.orphaned)).toMatchObject({
      state: "closed",
      why: "record_deleted",
      decided: true,
    });
    for (const name of ["approved", "rejected", "withdrawn"] as const) {
      expect(after.get(holds[name])).toMatchObject({ state: name, why: null, decided: true });
    }
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
  });

  it("keeps scrypt password hashes, a person's and a site's, through 0252, and takes Argon2id after it", async () => {
    // Everything before 0252: hashes as 0009 and 0072 allowed them.
    const { db, url } = await migratedTo("0252");
    const org = randomUUID();
    const admin = randomUUID();
    const site = randomUUID();
    const siteHash = "$scrypt$ln=14,r=8,p=5$" + "B".repeat(22) + "$" + "C".repeat(43);
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Upgrade test')`,
      );
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${admin}::uuid, 'admin@example.test', 'Admin', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      await q.execute(sql`
        INSERT INTO public.site_passwords (organization_id, site_id, password_hash, version, set_by)
        VALUES (${org}::uuid, ${site}::uuid, ${siteHash}, 1, ${admin}::uuid)`);
    });
    const argon = "$argon2id$v=19$m=19456,t=2,p=1$" + "D".repeat(22) + "$" + "E".repeat(43);
    // Not before 0252.
    await expect(
      db.execute(sql`UPDATE public.users SET password_hash = ${argon} WHERE id = ${admin}::uuid`),
    ).rejects.toMatchObject({ code: "23514" });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(u) AS row FROM public.users u
        UNION ALL SELECT to_jsonb(p) FROM public.site_passwords p ORDER BY 1`);
    const before = await rows();

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0252_argon2id_passwords.sql");
    // Columns added since (0433's users.language, NULL for every stored
    // person, and 1130's last_organization_id, NULL too) are left out: the
    // stored values are what must survive.
    const added = new Set(["language", "last_organization_id"]);
    const kept = (list: readonly { row: Record<string, unknown> }[]) =>
      list.map(({ row }) => Object.fromEntries(Object.entries(row).filter(([k]) => !added.has(k))));
    const after = await rows();
    expect(kept(after)).toEqual(kept(before));
    expect(after.every(({ row }) => (row.language ?? null) === null)).toBe(true);
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
    // Argon2id with today's settings is stored now, for a person and a site.
    await db.execute(
      sql`UPDATE public.users SET password_hash = ${argon} WHERE id = ${admin}::uuid`,
    );
    await db.execute(sql`
      UPDATE public.site_passwords
      SET password_hash = ${argon}, version = version + 1, set_at = clock_timestamp()
      WHERE site_id = ${site}::uuid`);
    // Other Argon2 settings and forms still aren't.
    for (const bad of [
      argon.replace("m=19456", "m=8"),
      argon.replace("$argon2id$", "$argon2i$"),
      argon.replace("v=19", "v=16"),
      argon + "A",
    ]) {
      await expect(
        db.execute(sql`UPDATE public.users SET password_hash = ${bad} WHERE id = ${admin}::uuid`),
      ).rejects.toMatchObject({ code: "23514" });
    }
    // And the scrypt setting every older hash has stays valid.
    await db.execute(
      sql`UPDATE public.users SET password_hash = ${PLACEHOLDER_HASH} WHERE id = ${admin}::uuid`,
    );
  });

  it("keeps an authenticator and its recovery codes through 0264, and takes an email factor only in its own shape", async () => {
    const { db, url } = await migratedTo("0264");
    const admin = randomUUID();
    const factor = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${admin}::uuid, 'admin@example.test', 'Admin', ${PLACEHOLDER_HASH}, true, true)`);
      // As set-up leaves them, written by the owner with the guards off for
      // this transaction only (as second-factor.fixtures.ts).
      await q.execute(
        sql`ALTER TABLE public.second_factors DISABLE TRIGGER second_factors_check_new`,
      );
      await q.execute(sql`ALTER TABLE public.second_step_recovery_codes
        DISABLE TRIGGER second_step_recovery_codes_check_new`);
      await q.execute(sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation, chain_length,
           last_step, enrol_session_id, created_at, confirmed_at, confirmed_xact)
        VALUES (${factor}::uuid, ${admin}::uuid, 'totp', 'active', ${Buffer.alloc(60, 1)},
                ${Buffer.alloc(32, 2)}, 3, 300, 5, gen_random_uuid(), clock_timestamp(),
                clock_timestamp(), pg_current_xact_id())`);
      await q.execute(sql`
        INSERT INTO public.second_step_recovery_codes
          (user_id, factor_id, set_id, code_hash, created_at, created_xact)
        VALUES (${admin}::uuid, ${factor}::uuid, gen_random_uuid(), ${Buffer.alloc(32, 3)},
                clock_timestamp(), pg_current_xact_id())`);
      await q.execute(
        sql`ALTER TABLE public.second_factors ENABLE ALWAYS TRIGGER second_factors_check_new`,
      );
      await q.execute(sql`ALTER TABLE public.second_step_recovery_codes
        ENABLE ALWAYS TRIGGER second_step_recovery_codes_check_new`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(f) - 'email' - 'replaces' AS row
        FROM public.second_factors f
        UNION ALL SELECT to_jsonb(c) FROM public.second_step_recovery_codes c ORDER BY 1`);
    const before = await rows();

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0264_emailed_codes.sql");
    expect(await rows()).toEqual(before);
    expect(
      await db.rows(sql`SELECT kind, email FROM public.second_factors WHERE id = ${factor}::uuid`),
    ).toEqual([{ kind: "totp", email: null }]);
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
    // An authenticator can't lose its secret or gain an address; an email
    // factor can't carry a secret, a chain or no address.
    await expect(
      db.execute(
        sql`UPDATE public.second_factors SET secret_box = NULL WHERE id = ${factor}::uuid`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
    const emailFactor = (
      box: Buffer | null,
      anchor: Buffer | null,
      email: string | null,
      chain: number,
    ) =>
      sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation,
           chain_length, last_step, enrol_session_id, created_at, email, revoked_at)
        VALUES (gen_random_uuid(), ${admin}::uuid, 'email', 'revoked', ${box}::bytea,
                ${anchor}::bytea, 0, ${chain}, -1, gen_random_uuid(), clock_timestamp(), ${email},
                clock_timestamp())`;
    await db.transaction(async (q) => {
      // The set-up guard (sessions, the address) is tested elsewhere: off
      // here, inside this transaction only, so the shape alone is checked
      // (on revoked rows, which the one-live-factor index leaves alone).
      await q.execute(
        sql`ALTER TABLE public.second_factors DISABLE TRIGGER second_factors_check_new`,
      );
      for (const [box, anchor, email, chain] of [
        [Buffer.alloc(60, 1), null, "admin@example.test", 1],
        [null, Buffer.alloc(32, 2), "admin@example.test", 1],
        [null, null, null, 1],
        [null, null, "admin@example.test", 300],
      ] as const) {
        await q.execute(sql`SAVEPOINT shape`);
        await expect(q.execute(emailFactor(box, anchor, email, chain))).rejects.toMatchObject({
          code: "23514",
        });
        await q.execute(sql`ROLLBACK TO SAVEPOINT shape`);
      }
      // Its own shape is taken.
      expect(await q.execute(emailFactor(null, null, "admin@example.test", 1))).toBe(1);
      await q.execute(
        sql`ALTER TABLE public.second_factors ENABLE ALWAYS TRIGGER second_factors_check_new`,
      );
    });
  });

  it("keeps passed second steps through 0265, and takes a desktop pass only without a factor", async () => {
    const { db, url } = await migratedTo("0265");
    const admin = randomUUID();
    const factor = randomUUID();
    const pass = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${admin}::uuid, 'admin@example.test', 'Admin', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(
        sql`ALTER TABLE public.second_factors DISABLE TRIGGER second_factors_check_new`,
      );
      await q.execute(sql`ALTER TABLE public.second_step_passes
        DISABLE TRIGGER second_step_passes_check_new`);
      await q.execute(sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation, chain_length,
           last_step, enrol_session_id, created_at, confirmed_at, confirmed_xact)
        VALUES (${factor}::uuid, ${admin}::uuid, 'totp', 'active', ${Buffer.alloc(60, 1)},
                ${Buffer.alloc(32, 2)}, 3, 300, 5, gen_random_uuid(), clock_timestamp(),
                clock_timestamp(), pg_current_xact_id())`);
      await q.execute(sql`
        INSERT INTO public.second_step_passes
          (id, user_id, factor_id, session_id, purpose, method, step, created_at, created_xact)
        VALUES (${pass}::uuid, ${admin}::uuid, ${factor}::uuid, gen_random_uuid(), 'sign_in',
                'totp', 5, clock_timestamp(), pg_current_xact_id())`);
      await q.execute(
        sql`ALTER TABLE public.second_factors ENABLE ALWAYS TRIGGER second_factors_check_new`,
      );
      await q.execute(sql`ALTER TABLE public.second_step_passes
        ENABLE ALWAYS TRIGGER second_step_passes_check_new`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(p) AS row FROM public.second_step_passes p ORDER BY 1`);
    const before = await rows();

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0265_desktop_mark.sql");
    expect(await rows()).toEqual(before);
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
    // A new database is no desktop install's: nothing marks it.
    expect(await db.rows(sql`SELECT public.desktop_install_marked() AS marked`)).toEqual([
      { marked: false },
    ]);
    // A desktop pass has no factor, and every other has one (the shape alone,
    // with the guard off inside this transaction only).
    await db.transaction(async (q) => {
      await q.execute(sql`ALTER TABLE public.second_step_passes
        DISABLE TRIGGER second_step_passes_check_new`);
      for (const [method, factorId] of [
        ["desktop", factor],
        ["totp", null],
      ] as const) {
        await q.execute(sql`SAVEPOINT shape`);
        await expect(
          q.execute(sql`
            INSERT INTO public.second_step_passes
              (id, user_id, factor_id, session_id, purpose, method, step, created_at, created_xact)
            VALUES (gen_random_uuid(), ${admin}::uuid, ${factorId}::uuid, gen_random_uuid(),
                    'sign_in', ${method}, ${method === "totp" ? 6 : null}::bigint,
                    clock_timestamp(), pg_current_xact_id())`),
        ).rejects.toMatchObject({ code: "23514" });
        await q.execute(sql`ROLLBACK TO SAVEPOINT shape`);
      }
      await q.execute(sql`ALTER TABLE public.second_step_passes
        ENABLE ALWAYS TRIGGER second_step_passes_check_new`);
    });
  });

  it("keeps factors and passes through 0268, with one factor in use and one being set up per person", async () => {
    const { db, url } = await migratedTo("0267");
    const person = randomUUID();
    const email = randomUUID();
    const totp = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${person}::uuid, 'mover@example.test', 'Mover', ${PLACEHOLDER_HASH}, true, true)`);
      // As set-up and a reset leave them, written by the owner with the
      // guards off for this transaction only (as second-factor.fixtures.ts).
      await q.execute(
        sql`ALTER TABLE public.second_factors DISABLE TRIGGER second_factors_check_new`,
      );
      await q.execute(sql`ALTER TABLE public.second_step_passes
        DISABLE TRIGGER second_step_passes_check_new`);
      await q.execute(sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation, chain_length,
           last_step, enrol_session_id, created_at, revoked_at)
        VALUES (${totp}::uuid, ${person}::uuid, 'totp', 'revoked', ${Buffer.alloc(60, 1)},
                ${Buffer.alloc(32, 2)}, 3, 300, 5, gen_random_uuid(), clock_timestamp(),
                clock_timestamp())`);
      await q.execute(sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, chain_length, ratchet_generation, last_step,
           enrol_session_id, created_at, confirmed_at, confirmed_xact, email)
        VALUES (${email}::uuid, ${person}::uuid, 'email', 'active', 1, 0, -1, gen_random_uuid(),
                clock_timestamp(), clock_timestamp(), pg_current_xact_id(), 'mover@example.test')`);
      await q.execute(sql`
        INSERT INTO public.second_step_passes
          (id, user_id, factor_id, session_id, purpose, method, created_at, created_xact)
        VALUES (gen_random_uuid(), ${person}::uuid, ${email}::uuid, gen_random_uuid(),
                'reauth', 'email', clock_timestamp(), pg_current_xact_id())`);
      await q.execute(
        sql`ALTER TABLE public.second_factors ENABLE ALWAYS TRIGGER second_factors_check_new`,
      );
      await q.execute(sql`ALTER TABLE public.second_step_passes
        ENABLE ALWAYS TRIGGER second_step_passes_check_new`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(f) - 'replaces' AS row FROM public.second_factors f
        UNION ALL SELECT to_jsonb(p) FROM public.second_step_passes p ORDER BY 1`);
    const before = await rows();

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0268_authenticator_move.sql");
    expect(await rows()).toEqual(before);
    expect(
      await db.rows(sql`SELECT replaces FROM public.second_factors
                        WHERE user_id = ${person}::uuid`),
    ).toEqual([{ replaces: null }, { replaces: null }]);
    expect(
      await db.rows<{ name: string }>(sql`
        SELECT conname AS name FROM pg_catalog.pg_constraint c
        JOIN pg_catalog.pg_namespace n ON n.oid = c.connamespace
        WHERE n.nspname = 'public' AND NOT c.convalidated`),
    ).toEqual([]);
    // Still one factor in use per person; a move only to an authenticator
    // (the shape alone, with the guard off inside this transaction only).
    await db.transaction(async (q) => {
      await q.execute(
        sql`ALTER TABLE public.second_factors DISABLE TRIGGER second_factors_check_new`,
      );
      const factor = (kind: string, state: string, replaces: string | null) => sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation, chain_length,
           last_step, enrol_session_id, created_at, confirmed_at, replaces, email)
        VALUES (gen_random_uuid(), ${person}::uuid, ${kind}, ${state},
                ${kind === "totp" ? Buffer.alloc(60, 1) : null}::bytea,
                ${kind === "totp" ? Buffer.alloc(32, 2) : null}::bytea, 0,
                ${kind === "totp" ? 300 : 1}, -1, gen_random_uuid(), clock_timestamp(),
                ${state === "active" ? new Date() : null}::timestamptz, ${replaces}::uuid,
                ${kind === "email" ? "mover@example.test" : null})`;
      for (const [kind, state, replaces, code] of [
        // The one-factor-in-use constraint (an exclusion, checked after each statement).
        ["totp", "active", null, "23P01"],
        ["email", "pending", email, "23514"],
      ] as const) {
        await q.execute(sql`SAVEPOINT shape`);
        await expect(q.execute(factor(kind, state, replaces))).rejects.toMatchObject({ code });
        await q.execute(sql`ROLLBACK TO SAVEPOINT shape`);
      }
      // A pending authenticator beside the factor in use is the move's shape.
      expect(await q.execute(factor("totp", "pending", email))).toBe(1);
      await q.execute(sql`SAVEPOINT shape`);
      await expect(q.execute(factor("totp", "pending", null))).rejects.toMatchObject({
        code: "23505",
      });
      await q.execute(sql`ROLLBACK TO SAVEPOINT shape`);
      await q.execute(
        sql`ALTER TABLE public.second_factors ENABLE ALWAYS TRIGGER second_factors_check_new`,
      );
    });
  });

  it("keeps passed second steps through 0363, and takes a password pass only without a factor", async () => {
    const { db, url } = await migratedTo("0363");
    const admin = randomUUID();
    const factor = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${admin}::uuid, 'admin@example.test', 'Admin', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(
        sql`ALTER TABLE public.second_factors DISABLE TRIGGER second_factors_check_new`,
      );
      await q.execute(sql`ALTER TABLE public.second_step_passes
        DISABLE TRIGGER second_step_passes_check_new`);
      await q.execute(sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation, chain_length,
           last_step, enrol_session_id, created_at, confirmed_at, confirmed_xact)
        VALUES (${factor}::uuid, ${admin}::uuid, 'totp', 'active', ${Buffer.alloc(60, 1)},
                ${Buffer.alloc(32, 2)}, 3, 300, 5, gen_random_uuid(), clock_timestamp(),
                clock_timestamp(), pg_current_xact_id())`);
      for (const [method, factorId, step] of [
        ["totp", factor, 5],
        ["desktop", null, null],
      ] as const) {
        await q.execute(sql`
          INSERT INTO public.second_step_passes
            (id, user_id, factor_id, session_id, purpose, method, step, created_at, created_xact)
          VALUES (gen_random_uuid(), ${admin}::uuid, ${factorId}::uuid, gen_random_uuid(),
                  'sign_in', ${method}, ${step}::bigint, clock_timestamp(), pg_current_xact_id())`);
      }
      await q.execute(
        sql`ALTER TABLE public.second_factors ENABLE ALWAYS TRIGGER second_factors_check_new`,
      );
      await q.execute(sql`ALTER TABLE public.second_step_passes
        ENABLE ALWAYS TRIGGER second_step_passes_check_new`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(p) AS row FROM public.second_step_passes p ORDER BY 1`);
    const before = await rows();

    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0363_sign_in_rules.sql");
    expect(await rows()).toEqual(before);
    // No rule stored: the password alone isn't allowed.
    expect(await db.rows(sql`SELECT public.sign_in_password_only_allowed() AS allowed`)).toEqual([
      { allowed: false },
    ]);
    // A password pass has no factor (the shape alone, with the guard off
    // inside this transaction only).
    await db.transaction(async (q) => {
      await q.execute(sql`ALTER TABLE public.second_step_passes
        DISABLE TRIGGER second_step_passes_check_new`);
      await q.execute(sql`SAVEPOINT shape`);
      await expect(
        q.execute(sql`
          INSERT INTO public.second_step_passes
            (id, user_id, factor_id, session_id, purpose, method, created_at, created_xact)
          VALUES (gen_random_uuid(), ${admin}::uuid, ${factor}::uuid, gen_random_uuid(),
                  'sign_in', 'password', clock_timestamp(), pg_current_xact_id())`),
      ).rejects.toMatchObject({ code: "23514" });
      await q.execute(sql`ROLLBACK TO SAVEPOINT shape`);
      expect(
        await q.execute(sql`
          INSERT INTO public.second_step_passes
            (id, user_id, factor_id, session_id, purpose, method, created_at, created_xact)
          VALUES (gen_random_uuid(), ${admin}::uuid, NULL, gen_random_uuid(),
                  'sign_in', 'password', clock_timestamp(), pg_current_xact_id())`),
      ).toBe(1);
      await q.execute(sql`ALTER TABLE public.second_step_passes
        ENABLE ALWAYS TRIGGER second_step_passes_check_new`);
    });
  });

  it("keeps passed second steps through 0422, and takes an enrol pass's shape", async () => {
    const { db, url } = await migratedTo("0419");
    const admin = randomUUID();
    const factor = randomUUID();
    await db.transaction(async (q) => {
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${admin}::uuid, 'admin@example.test', 'Admin', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(
        sql`ALTER TABLE public.second_factors DISABLE TRIGGER second_factors_check_new`,
      );
      await q.execute(sql`ALTER TABLE public.second_step_passes
        DISABLE TRIGGER second_step_passes_check_new`);
      await q.execute(sql`
        INSERT INTO public.second_factors
          (id, user_id, kind, state, secret_box, ratchet_anchor, ratchet_generation, chain_length,
           last_step, enrol_session_id, created_at, confirmed_at, confirmed_xact)
        VALUES (${factor}::uuid, ${admin}::uuid, 'totp', 'active', ${Buffer.alloc(60, 1)},
                ${Buffer.alloc(32, 2)}, 3, 300, 5, gen_random_uuid(), clock_timestamp(),
                clock_timestamp(), pg_current_xact_id())`);
      for (const [purpose, method, factorId, step] of [
        ["sign_in", "totp", factor, 5],
        ["reauth", "password", null, null],
      ] as const) {
        await q.execute(sql`
          INSERT INTO public.second_step_passes
            (id, user_id, factor_id, session_id, purpose, method, step, created_at, created_xact)
          VALUES (gen_random_uuid(), ${admin}::uuid, ${factorId}::uuid, gen_random_uuid(),
                  ${purpose}, ${method}, ${step}::bigint, clock_timestamp(), pg_current_xact_id())`);
      }
      await q.execute(
        sql`ALTER TABLE public.second_factors ENABLE ALWAYS TRIGGER second_factors_check_new`,
      );
      await q.execute(sql`ALTER TABLE public.second_step_passes
        ENABLE ALWAYS TRIGGER second_step_passes_check_new`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(sql`
        SELECT to_jsonb(p) AS row FROM public.second_step_passes p ORDER BY 1`);
    const before = await rows();
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0422_set_up_from_account.sql");
    expect(await rows()).toEqual(before);
    // The purpose check now takes `enrol` (the shape alone, guard off here only).
    await db.transaction(async (q) => {
      await q.execute(sql`ALTER TABLE public.second_step_passes
        DISABLE TRIGGER second_step_passes_check_new`);
      expect(
        await q.execute(sql`
          INSERT INTO public.second_step_passes
            (id, user_id, factor_id, session_id, purpose, method, step, created_at, created_xact)
          VALUES (gen_random_uuid(), ${admin}::uuid, ${factor}::uuid, gen_random_uuid(),
                  'enrol', 'totp', 6, clock_timestamp(), pg_current_xact_id())`),
      ).toBe(1);
      await q.execute(sql`ALTER TABLE public.second_step_passes
        ENABLE ALWAYS TRIGGER second_step_passes_check_new`);
    });
  });

  it("keeps people's saved reports through 0635, which then takes the organization's own", async () => {
    const { db, url } = await migratedTo("0628");
    const org = randomUUID();
    const person = randomUUID();
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    await db.execute(sql`
      INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
      VALUES (${person}::uuid, 'keeper@example.test', 'Keeper', ${PLACEHOLDER_HASH}, true, true)`);
    await db.execute(sql`
      INSERT INTO public.saved_reports (organization_id, id, owner_id, name, definition, version)
      VALUES (${org}::uuid, ${randomUUID()}::uuid, ${person}::uuid, 'Kept', '{}'::jsonb, 1)`);
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(r) - 'starter_key' AS row FROM public.saved_reports r ORDER BY 1`,
      );
    const before = await rows();
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0635_organization_reports.sql");
    expect(await rows()).toEqual(before);
    const add = (owner: string | null, starter: string | null) =>
      db.execute(sql`
        INSERT INTO public.saved_reports
          (organization_id, id, owner_id, starter_key, name, definition, version)
        VALUES (${org}::uuid, ${randomUUID()}::uuid, ${owner}::uuid, ${starter}::text, 'New',
                '{}'::jsonb, 1)`);
    expect(await add(null, "objects-by-name")).toBe(1);
    expect(await add(null, null)).toBe(1);
    // One of each ready-made report, and never a person's.
    await expect(add(null, "objects-by-name")).rejects.toMatchObject({ code: "23505" });
    await expect(add(person, "books-by-author")).rejects.toMatchObject({ code: "23514" });
    // An organization's report never becomes a person's.
    await expect(
      db.execute(sql`UPDATE public.saved_reports
        SET owner_id = ${person}::uuid, starter_key = NULL, version = 2
        WHERE starter_key = 'objects-by-name'`),
    ).rejects.toMatchObject({ code: "23000" });
  });

  it("keeps donors' links and visitors' sign-ins through 0701 and 0811, with nothing made up", async () => {
    const { db, url } = await migratedTo("0700");
    const [org, person, site, template, visitor] = Array.from({ length: 5 }, () => randomUUID());
    const [open, revoked] = [randomUUID(), randomUUID()];
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
      );
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${person}::uuid, 'keeper@example.test', 'Keeper', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(sql`
        INSERT INTO public.sites (organization_id, id, name)
        VALUES (${org}::uuid, ${site}::uuid, 'Archives')`);
      await q.execute(sql`
        INSERT INTO public.deed_templates
          (organization_id, id, family_id, language, status, current_version, approved_version, created_by)
        VALUES (${org}::uuid, ${template}::uuid, ${template}::uuid, 'en', 'draft', 1, NULL, ${person}::uuid)`);
      await q.execute(sql`
        INSERT INTO public.deed_template_versions
          (organization_id, template_id, version, definition, saved_by)
        VALUES (${org}::uuid, ${template}::uuid, 1,
                '{"format": "oculus-deed-template", "language": "en", "title": "A deed"}'::jsonb,
                ${person}::uuid)`);
      await q.execute(sql`
        INSERT INTO public.deed_form_links
          (organization_id, id, site_id, template_id, token_hash, note, created_by, created_at, expires_at)
        SELECT ${org}::uuid, l.id, ${site}::uuid, ${template}::uuid, l.hash, 'For a donor',
               ${person}::uuid, now(), now() + interval '7 days'
        FROM (VALUES (${open}::uuid, ${"a".repeat(64)}), (${revoked}::uuid, ${"b".repeat(64)})) l (id, hash)`);
      await q.execute(sql`
        UPDATE public.deed_form_links SET revoked_at = clock_timestamp(), revoked_by = ${person}::uuid
        WHERE id = ${revoked}::uuid`);
      await q.execute(sql`
        INSERT INTO public.visitor_accounts (organization_id, site_id, id, email)
        VALUES (${org}::uuid, ${site}::uuid, ${visitor}::uuid, 'visitor@example.test')`);
      await q.execute(sql`
        INSERT INTO public.visitor_sessions
          (token_hash, organization_id, site_id, visitor_id, created_at, expires_at)
        VALUES (${"c".repeat(64)}, ${org}::uuid, ${site}::uuid, ${visitor}::uuid, now(),
                now() + interval '1 day')`);
    });
    const rows = async () => ({
      links: await db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(l) AS row FROM public.deed_form_links l ORDER BY l.token_hash`,
      ),
      sessions: await db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(v) AS row FROM public.visitor_sessions v`,
      ),
    });
    const before = await rows();
    expect(before.links).toHaveLength(2);
    expect(before.sessions).toHaveLength(1);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0701_deed_form_link_accessions.sql");
    expect(result.applied).toContain("0811_visitor_providers.sql");
    expect(await rows()).toEqual({
      links: before.links.map(({ row }) => ({
        row: { ...row, accession_id: null, donor_id: null, opened_at: null },
      })),
      sessions: before.sessions.map(({ row }) => ({ row: { ...row, provider: null } })),
    });
    // An open link is stamped as opened once; a revoked one never is.
    const opened = (id: string) =>
      db.execute(
        sql`UPDATE public.deed_form_links SET opened_at = clock_timestamp() WHERE id = ${id}::uuid`,
      );
    expect(await opened(open)).toBe(1);
    await expect(opened(open)).rejects.toMatchObject({ code: "23000" });
    await expect(opened(revoked)).rejects.toMatchObject({ code: "23000" });
  });

  it("keeps shared reports' links through 0812, none taking replies", async () => {
    const { db, url } = await migratedTo("0812");
    const org = randomUUID();
    const person = randomUUID();
    const box = randomUUID();
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    await db.execute(sql`
      INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
      VALUES (${person}::uuid, 'keeper@example.test', 'Keeper', ${PLACEHOLDER_HASH}, true, true)`);
    // The container's own row isn't what this checks: its reference waits.
    await db.transaction(async (q) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      await q.execute(sql`
        INSERT INTO public.report_shares
          (organization_id, id, kind, report_id, location_id, token_hash, created_by, expires_at)
        VALUES (${org}::uuid, ${randomUUID()}::uuid, 'assessment', ${randomUUID()}::uuid,
                ${box}::uuid, ${"a".repeat(64)}, ${person}::uuid,
                clock_timestamp() + interval '1 day')`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(s) AS row FROM public.report_shares s`,
      );
    const [before] = await rows();
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0812_report_share_replies.sql");
    expect(await rows()).toEqual([{ row: { ...before?.row, allow_reply: false } }]);
  });

  it("keeps preservation copies and their waits through 0854, all as TIFF masters", async () => {
    const { db, url } = await migratedTo("0854");
    const org = randomUUID();
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    // The stored files themselves aren't what this checks.
    await db.transaction(async (q) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      await q.execute(sql`
        INSERT INTO public.preservation_copies
          (organization_id, source_sha256, sha256, byte_size, media_type, width, height,
           made_with, made_by)
        VALUES (${org}::uuid, ${"a".repeat(64)}, ${"b".repeat(64)}, 1234, 'image/tiff', 40, 30,
                'Oculus TIFF copier 1', 'system:preservation')`);
      for (const [digit, reason] of ["unsupported", "too_large", "no_room"].entries())
        await q.execute(sql`
          INSERT INTO public.preservation_copy_waits
            (organization_id, source_sha256, reason, copier, retry_at)
          VALUES (${org}::uuid, ${String(digit).repeat(64)}, ${reason}, 'Oculus TIFF copier 1',
                  clock_timestamp())`);
    });
    interface Row {
      row: Record<string, unknown>;
    }
    const copies = () =>
      db.rows<Row>(sql`SELECT to_jsonb(c) AS row FROM public.preservation_copies c`);
    const waits = () =>
      db.rows<Row>(
        sql`SELECT to_jsonb(w) AS row FROM public.preservation_copy_waits w ORDER BY source_sha256`,
      );
    const [copiesBefore, waitsBefore] = [await copies(), await waits()];
    expect([copiesBefore.length, waitsBefore.length]).toEqual([1, 3]);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0854_normalization_rules.sql");
    expect(await copies()).toEqual(
      copiesBefore.map(({ row }) => ({ row: { ...row, role: "preservation" } })),
    );
    expect(await waits()).toEqual(
      waitsBefore.map(({ row }) => ({ row: { ...row, role: "preservation", target: "tiff" } })),
    );
  });

  it("keeps notes of files to read through 0822 and 1483, none of them backlog or begun", async () => {
    const { db, url } = await migratedTo("0822");
    const org = randomUUID();
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    // The file itself isn't what this checks: its reference waits.
    await db.transaction(async (q) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      for (const problem of [null, "failed", "unreadable"]) {
        await q.execute(sql`
          INSERT INTO public.file_text_wanted (organization_id, file_id, requested_by, problem)
          VALUES (${org}::uuid, ${randomUUID()}::uuid, 'system:upload', ${problem})`);
      }
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(w) AS row FROM public.file_text_wanted w ORDER BY file_id`,
      );
    const before = await rows();
    expect(before).toHaveLength(3);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0822_read_all_page_text.sql");
    expect(result.applied).toContain("1483_file_text_pages_read.sql");
    expect(await rows()).toEqual(
      before.map((r) => ({ row: { ...r.row, backlog: false, pages_read: 0 } })),
    );
  });

  it("keeps an inventory's entries through 1484, each as one that was listed", async () => {
    const { db, url } = await migratedTo("1483");
    const [org, person, open, finished] = Array.from({ length: 4 }, () => randomUUID());
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    // The site, person and records aren't what this checks: their references wait.
    await db.transaction(async (q) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      await q.execute(sql`
        INSERT INTO public.inventories
          (organization_id, id, site_id, name, scope, started_by)
        VALUES
          (${org}::uuid, ${open}::uuid, ${randomUUID()}::uuid, 'Store', '{"kind":"site"}',
           ${person}::uuid),
          (${org}::uuid, ${finished}::uuid, ${randomUUID()}::uuid, 'Attic', '{"kind":"site"}',
           ${person}::uuid)`);
      for (const inventory of [open, finished]) {
        for (const outcome of ["pending", "in_place", "missing"]) {
          const checked = outcome !== "pending";
          await q.execute(sql`
            INSERT INTO public.inventory_entries
              (organization_id, inventory_id, record_id, outcome, checked_by, checked_at)
            VALUES (${org}::uuid, ${inventory}::uuid, ${randomUUID()}::uuid, ${outcome},
                    ${checked ? person : null}::uuid,
                    CASE WHEN ${checked}::boolean THEN now() END)`);
        }
      }
      await q.execute(sql`
        UPDATE public.inventories
        SET state = 'finished', finished_by = ${person}::uuid, finished_at = now(),
            version = version + 1
        WHERE id = ${finished}::uuid`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(e) AS row FROM public.inventory_entries e
            ORDER BY inventory_id, record_id`,
      );
    const before = await rows();
    expect(before).toHaveLength(6);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("1484_inventory_found_unlisted.sql");
    expect(await rows()).toEqual(before.map((r) => ({ row: { ...r.row, added: false } })));
    // What an inventory listed is never taken off, open or finished.
    for (const inventory of [open, finished]) {
      await expect(
        db.execute(
          sql`DELETE FROM public.inventory_entries WHERE inventory_id = ${inventory}::uuid`,
        ),
      ).rejects.toMatchObject({ constraint: "inventory_entries_kept" });
    }
  });

  it("keeps backup runs through 1485, ended or under way", async () => {
    const { db, url } = await migratedTo("1484");
    await db.execute(sql`
      INSERT INTO public.backup_runs
        (id, kind, started_at, finished_at, outcome, file_name, byte_count, error_code)
      VALUES
        (${randomUUID()}::uuid, 'full', '2026-01-01', '2026-01-02', 'ok',
         'oculus-full-20260101T000000Z-0a1b2c3d.oculus-full.tar', 5, NULL),
        (${randomUUID()}::uuid, 'database', '2026-01-03', '2026-01-04', 'failed', NULL, NULL,
         'no_tools'),
        (${randomUUID()}::uuid, 'full', '2026-01-05', NULL, NULL, NULL, NULL, NULL)`);
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(r) AS row FROM public.backup_runs r ORDER BY started_at`,
      );
    const before = await rows();
    expect(before).toHaveLength(3);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("1485_backup_progress.sql");
    const added = {
      step: null,
      files_done: null,
      files_total: null,
      bytes_done: null,
      bytes_total: null,
      asked: null,
      paused_at: null,
      attempt: 1,
      resumed_bytes: null,
      partial_kept: false,
    };
    expect(await rows()).toEqual(before.map((r) => ({ row: { ...r.row, ...added } })));
  });

  it("keeps who turned the messages email off through 1502, with tickets on", async () => {
    const { db, url } = await migratedTo("1502");
    const [org, off, on] = Array.from({ length: 3 }, () => randomUUID());
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    // The people aren't what this checks: their references wait.
    await db.transaction(async (q) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      await q.execute(sql`
        INSERT INTO public.staff_mail_choices (organization_id, user_id, messages)
        VALUES (${org}::uuid, ${off}::uuid, false), (${org}::uuid, ${on}::uuid, true)`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(c) AS row FROM public.staff_mail_choices c ORDER BY messages`,
      );
    const before = await rows();
    expect(before.map((r) => r.row.messages)).toEqual([false, true]);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("1502_staff_tickets.sql");
    expect(await rows()).toEqual(before.map((r) => ({ row: { ...r.row, tickets: true } })));
  });

  it("keeps visitors' messages through 1503, none of them junk", async () => {
    const { db, url } = await migratedTo("1503");
    const [org, person, fresh, answered] = Array.from({ length: 4 }, () => randomUUID());
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    // The site, person and records aren't what this checks: their references wait.
    await db.transaction(async (q) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      await q.execute(sql`
        INSERT INTO public.item_messages
          (organization_id, id, site_id, record_id, kind, urgent, sender_name, sender_email,
           message)
        VALUES
          (${org}::uuid, ${fresh}::uuid, ${randomUUID()}::uuid, ${randomUUID()}::uuid, 'privacy',
           true, 'Invented Visitor', 'visitor@example.test', 'See https://example.test/a'),
          (${org}::uuid, ${answered}::uuid, ${randomUUID()}::uuid, ${randomUUID()}::uuid,
           'know_more', false, 'Invented Neighbor', 'neighbor@example.test',
           'That is the depot.')`);
      await q.execute(sql`
        UPDATE public.item_messages
        SET state = 'answered', state_changed_by = ${person}::uuid, state_changed_at = now(),
            note = 'Thanked', note_by = ${person}::uuid, note_at = now()
        WHERE id = ${answered}::uuid`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(m) AS row FROM public.item_messages m ORDER BY id`,
      );
    const before = await rows();
    expect(before).toHaveLength(2);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("1503_visitor_messages.sql");
    const added = {
      language: null,
      words_hash: null,
      confirmed_at: null,
      junk: null,
      junk_by: null,
      junk_at: null,
    };
    expect(await rows()).toEqual(before.map((r) => ({ row: { ...r.row, ...added } })));
    // What was sent still never changes.
    await expect(
      db.execute(sql`UPDATE public.item_messages SET message = 'Other words'`),
    ).rejects.toMatchObject({ constraint: "item_messages_as_sent" });
  });

  it("keeps a choice about email, and visitors' messages with none in Junk, through 1503", async () => {
    const { db, url } = await migratedTo("1502");
    const [org, person] = [randomUUID(), randomUUID()];
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    // The site, person and records aren't what this checks: their references wait.
    await db.transaction(async (q) => {
      await q.execute(sql`SET LOCAL session_replication_role = replica`);
      for (const kind of ["know_more", "privacy"]) {
        await q.execute(sql`
          INSERT INTO public.item_messages (organization_id, id, site_id, record_id, kind, urgent,
            sender_name, sender_email, message)
          VALUES (${org}::uuid, ${randomUUID()}::uuid, ${randomUUID()}::uuid,
            ${randomUUID()}::uuid, ${kind}, ${kind === "privacy"}, 'Kept Visitor',
            'visitor@example.test', 'See www.example.net')`);
      }
      await q.execute(sql`
        UPDATE public.item_messages SET state = 'answered', state_changed_by = ${person}::uuid,
          state_changed_at = now(), note = 'Called back.', note_by = ${person}::uuid,
          note_at = now() WHERE kind = 'privacy'`);
      await q.execute(sql`
        INSERT INTO public.staff_mail_choices (organization_id, user_id, messages)
        VALUES (${org}::uuid, ${person}::uuid, false)`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(m) AS row FROM public.item_messages m ORDER BY kind`,
      );
    const before = await rows();
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("1503_visitor_messages.sql");
    expect(await db.rows(sql`SELECT messages, tickets FROM public.staff_mail_choices`)).toEqual([
      { messages: false, tickets: true },
    ]);
    const added = {
      language: null,
      words_hash: null,
      confirmed_at: null,
      junk: null,
      junk_by: null,
      junk_at: null,
    };
    expect(await rows()).toEqual(before.map((r) => ({ row: { ...r.row, ...added } })));
    await expect(
      db.execute(sql`UPDATE public.item_messages SET message = 'Changed'`),
    ).rejects.toMatchObject({ constraint: "item_messages_as_sent" });
  });

  it("keeps pending invitations through 1504, as a system manager's", async () => {
    const { db, url } = await migratedTo("1503");
    const [org, person, id] = [randomUUID(), randomUUID(), randomUUID()];
    await db.transaction(async (q) => {
      await q.execute(
        sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
      );
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${person}::uuid, 'keeper@example.test', 'Keeper', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(sql`
        INSERT INTO public.invitations (organization_id, id, email, token_hash, invited_by, expires_at)
        VALUES (${org}::uuid, ${id}::uuid, 'new@example.test', decode(repeat('ab', 32), 'hex'),
          ${person}::uuid, now() + interval '7 days')`);
      await q.execute(sql`
        INSERT INTO public.people_events (organization_id, id, actor_id, kind, invitation_id)
        VALUES (${org}::uuid, ${randomUUID()}::uuid, ${person}::uuid, 'invited', ${id}::uuid)`);
    });
    const row = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(i) AS row FROM public.invitations i`,
      );
    const before = await row();
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("1504_site_manager_invitations.sql");
    expect(await row()).toEqual(before.map((r) => ({ row: { ...r.row, by_site_manager: false } })));
    // Without a role, as a system manager may send one; still withdrawn once.
    await db.execute(sql`UPDATE public.invitations SET revoked_at = now(),
      revoked_by = ${person}::uuid WHERE id = ${id}::uuid`);
  });

  it("keeps sign-ins under way through 0834, as sign-ins with the password", async () => {
    const { db, url } = await migratedTo("0702");
    const [person, session, provider] = Array.from({ length: 3 }, () => randomUUID());
    await db.transaction(async (q) => {
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${person}::uuid, 'keeper@example.test', 'Keeper', ${PLACEHOLDER_HASH}, true, true)`);
      await q.execute(sql`
        INSERT INTO public.sessions
          (id, token_hash, user_id, stage, signed_in_at, created_at, last_seen_at, rotated_at,
           password_at, idle_seconds, absolute_seconds, expires_at)
        SELECT ${session}::uuid, ${Buffer.alloc(32, 1)}, ${person}::uuid, 'second_step', t, t, t, t, t,
               1800, 28800, t + interval '10 minutes'
        FROM (SELECT clock_timestamp() AS t) c`);
      await q.execute(sql`
        INSERT INTO public.sign_in_providers
          (id, label, issuer, client_id, client_secret_sealed, client_secret_hint, email_domains,
           enabled, changed_by)
        VALUES (${provider}::uuid, 'Workspace', 'https://idp.example.test', 'client',
                ${Buffer.alloc(60, 2)}, 'WXYZ', '{example.test}', true, ${person}::uuid)`);
      await q.execute(sql`
        INSERT INTO public.sign_in_provider_states
          (state_hash, provider_id, code_challenge, nonce, redirect_uri, expires_at)
        VALUES (${Buffer.alloc(32, 3)}, ${provider}::uuid, ${"c".repeat(43)}, ${"n".repeat(43)},
                'https://admin.example.test/api/sign-in/provider/callback',
                clock_timestamp() + interval '9 minutes')`);
    });
    const rows = async () => ({
      sessions: await db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(s) AS row FROM public.sessions s`,
      ),
      states: await db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(s) AS row FROM public.sign_in_provider_states s`,
      ),
    });
    const before = await rows();
    expect(before.sessions).toHaveLength(1);
    expect(before.states).toHaveLength(1);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0834_provider_reentry.sql");
    expect(await rows()).toEqual({
      sessions: before.sessions.map(({ row }) => ({ row: { ...row, signed_in_with: null } })),
      states: before.states.map(({ row }) => ({ row: { ...row, session_id: null } })),
    });
    // The narrower rule still holds for a password's session.
    await expect(
      db.execute(sql`
        INSERT INTO public.sessions
          (id, token_hash, user_id, stage, signed_in_at, created_at, last_seen_at, rotated_at,
           password_at, idle_seconds, absolute_seconds, expires_at)
        SELECT gen_random_uuid(), ${Buffer.alloc(32, 9)}, ${person}::uuid, 'second_step', t, t, t, t,
               t - interval '24 hours', 1800, 28800, t + interval '10 minutes'
        FROM (SELECT clock_timestamp() AS t) c`),
    ).rejects.toMatchObject({ constraint: "sessions_new_pending" });
  });

  it("forgets only the sync failures that were refusals for review, through 0837", async () => {
    const { db, url } = await migratedTo("0702");
    const [org, person, set, key, link] = Array.from({ length: 5 }, () => randomUUID());
    const [refused, other] = [randomUUID(), randomUUID()];
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    await db.execute(sql`
      INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
      VALUES (${person}::uuid, 'keeper@example.test', 'Keeper', ${PLACEHOLDER_HASH}, true, true)`);
    await db.execute(sql`
      INSERT INTO public.sync_keys (organization_id, id, name, set_id, key_hash, hint, created_by)
      VALUES (${org}::uuid, ${key}::uuid, 'Another install', ${set}::uuid, ${"a".repeat(64)},
              'abcd', ${person}::uuid)`);
    await db.execute(sql`
      INSERT INTO public.sync_links
        (organization_id, id, name, base_url, remote_key_box, remote_key_hint, sync_key_id,
         direction, every_minutes, created_by)
      VALUES (${org}::uuid, ${link}::uuid, 'Another install', 'https://there.example.org',
              ${Buffer.alloc(80, 1)}, 'abcd', ${key}::uuid, 'both', 60, ${person}::uuid)`);
    await db.execute(sql`
      INSERT INTO public.sync_failures (organization_id, link_id, record_id, failures, code)
      VALUES (${org}::uuid, ${link}::uuid, ${refused}::uuid, 3, 'review_required'),
             (${org}::uuid, ${link}::uuid, ${other}::uuid, 2, 'files_missing')`);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0837_sync_reviews.sql");
    expect(
      await db.rows(sql`SELECT record_id::text AS id, failures, code FROM public.sync_failures`),
    ).toEqual([{ id: other, failures: 2, code: "files_missing" }]);
  });

  it("keeps Archivematica transfers through 0839, each in the shared folder it was made in", async () => {
    const { db, url } = await migratedTo("0702");
    const [org, bag, transfer] = Array.from({ length: 3 }, () => randomUUID());
    const by = `user:${randomUUID()}`;
    const name = "oculus-bag-20261215T103000Z-0a1b2c3d";
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    await db.execute(sql`
      INSERT INTO public.bag_exports (organization_id, id, scope, contents, name, asked_by)
      VALUES (${org}::uuid, ${bag}::uuid, 'site', 'full', ${name}, ${by})`);
    await db.execute(sql`
      INSERT INTO public.archivematica_transfers
        (organization_id, id, bag_id, bag_name, contents, asked_by)
      VALUES (${org}::uuid, ${transfer}::uuid, ${bag}::uuid, ${name}, 'full', ${by})`);
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(t) AS row FROM public.archivematica_transfers t`,
      );
    const before = await rows();
    expect(before).toHaveLength(1);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("0839_archivematica_own_folders.sql");
    expect(await rows()).toEqual(before.map(({ row }) => ({ row: { ...row, own_folder: false } })));
  });

  it("keeps what a deletion kept of its files through 1000, and still guards it", async () => {
    const { db, url } = await migratedTo("0980");
    const [org, file] = [randomUUID(), randomUUID()];
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    await db.execute(sql`
      INSERT INTO public.deletion_file_parts (organization_id, file_id, kind, part, content)
      SELECT ${org}::uuid, ${file}::uuid, k, 1, '{"text": "Invented words"}'::jsonb
      FROM unnest(ARRAY['text', 'words', 'track', 'adjustment', 'tag']) AS k`);
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(p) AS row FROM public.deletion_file_parts p ORDER BY kind`,
      );
    const before = await rows();
    expect(before).toHaveLength(5);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("1000_deletion_transcriptions.sql");
    expect(await rows()).toEqual(before);
    await expect(
      db.execute(sql`UPDATE public.deletion_file_parts SET content = '{}'::jsonb`),
    ).rejects.toMatchObject({ constraint: "deletion_parts_as_kept" });
    await expect(
      db.execute(sql`
        INSERT INTO public.deletion_file_parts (organization_id, file_id, kind, part, content)
        VALUES (${org}::uuid, ${file}::uuid, 'unknown', 1, '{}'::jsonb)`),
    ).rejects.toMatchObject({ constraint: "deletion_file_parts_kind_check" });
  });

  it("keeps what a deletion kept of its record through 1170, and still guards it", async () => {
    const { db, url } = await migratedTo("1132");
    const [org, record] = [randomUUID(), randomUUID()];
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    await db.execute(sql`
      INSERT INTO public.deletion_record_parts (organization_id, record_id, kind, part, content)
      SELECT ${org}::uuid, ${record}::uuid, k, 1, '{"page": 1}'::jsonb
      FROM unnest(ARRAY['opening', 'progress']) AS k`);
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(p) AS row FROM public.deletion_record_parts p ORDER BY kind`,
      );
    const before = await rows();
    expect(before).toHaveLength(2);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("1170_deletion_keeps_beside.sql");
    expect(result.applied).toContain("1171_deletion_keeps_stage.sql");
    expect(await rows()).toEqual(before);
    const keep = (kind: string) =>
      db.execute(sql`
        INSERT INTO public.deletion_record_parts (organization_id, record_id, kind, part, content)
        VALUES (${org}::uuid, ${record}::uuid, ${kind}, 1, '{}'::jsonb)`);
    // Only what is there beside a record can be kept, and only of a kind known.
    await expect(keep("position")).rejects.toMatchObject({ constraint: "deletion_parts_true" });
    await expect(keep("stage")).rejects.toMatchObject({ constraint: "deletion_parts_true" });
    await expect(keep("unknown")).rejects.toMatchObject({
      constraint: "deletion_record_parts_kind_check",
    });
  });

  it("leaves a site's pictures as they were through 1425, still public, and checks a citation", async () => {
    const { db, url } = await migratedTo("1172");
    const [org, site, media] = [randomUUID(), randomUUID(), randomUUID()];
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    await db.execute(sql`INSERT INTO public.sites (organization_id, id, name)
      VALUES (${org}::uuid, ${site}::uuid, 'Kept site')`);
    await db.execute(sql`
      INSERT INTO public.site_media (organization_id, site_id, id, sha256, byte_size, media_type,
        width, height, description, set_by)
      VALUES (${org}::uuid, ${site}::uuid, ${media}::uuid, ${"a".repeat(64)}, 10, 'image/png',
        4, 3, 'A lamp', ${`user:${randomUUID()}`})`);
    const row = async () =>
      (
        await db.rows<{ row: Record<string, unknown> }>(
          sql`SELECT to_jsonb(m) AS row FROM public.site_media m`,
        )
      )[0]?.row;
    const seen = async () =>
      (
        await db.rows<{ seen: { version: number } | null }>(sql`
          SELECT public.public_site_media(${org}::uuid, ${site}::uuid, ${media}::uuid) AS seen`)
      )[0]?.seen;
    const before = await row();
    expect(await seen()).toMatchObject({ version: 1 });
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("1425_site_media_citation.sql");
    expect(await row()).toEqual({
      ...before,
      ...{ title: null, creator: null, made: null, holder: null },
      ...{ source_url: null, credit_line: null, permission: null, folder_id: null },
    });
    // Nobody was asked about it, so visitors still see it; one nobody is sure of, they don't.
    expect(await seen()).toMatchObject({ version: 1, citation: {} });
    const set = (column: string, value: string) =>
      db.execute(sql`
        UPDATE public.site_media SET version = version + 1,
          source_url = CASE WHEN ${column} = 'source_url' THEN ${value} ELSE source_url END,
          permission = CASE WHEN ${column} = 'permission' THEN ${value} ELSE permission END`);
    await expect(set("source_url", "javascript:alert(1)")).rejects.toMatchObject({
      constraint: "site_media_source_url",
    });
    await expect(set("permission", "perhaps")).rejects.toMatchObject({
      constraint: "site_media_permission",
    });
    await set("permission", "unsure");
    expect(await seen()).toBeNull();
  });

  it("keeps what a deletion kept of its files through 1465, and an old map now", async () => {
    const { db, url } = await migratedTo("1440");
    const [org, file] = [randomUUID(), randomUUID()];
    await db.execute(
      sql`INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Kept Archive')`,
    );
    await db.execute(sql`
      INSERT INTO public.deletion_file_parts (organization_id, file_id, kind, part, content)
      SELECT ${org}::uuid, ${file}::uuid, k, 1, '{"text": "Invented words"}'::jsonb
      FROM unnest(ARRAY['text', 'words', 'track', 'adjustment', 'tag']) AS k`);
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(p) AS row FROM public.deletion_file_parts p ORDER BY kind`,
      );
    const before = await rows();
    expect(before).toHaveLength(5);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("1465_old_maps.sql");
    expect(await rows()).toEqual(before);
    const keep = (kind: string) =>
      db.execute(sql`
        INSERT INTO public.deletion_file_parts (organization_id, file_id, kind, part, content)
        VALUES (${org}::uuid, ${file}::uuid, ${kind}, 1, '{}'::jsonb)`);
    await keep("old_map");
    // A transcription is still kept only as it is.
    await expect(keep("transcription")).rejects.toMatchObject({
      constraint: "deletion_parts_true",
    });
    await expect(keep("unknown")).rejects.toMatchObject({
      constraint: "deletion_file_parts_kind_check",
    });
  });

  it("keeps requests to remove a system manager through 1235, open, lapsed and closed", async () => {
    const { db, url } = await migratedTo("1173");
    const [org, invitation, first, second] = [
      randomUUID(),
      randomUUID(),
      randomUUID(),
      randomUUID(),
    ];
    // Rows as they were left, written by the owner with the guards off.
    await db.transaction(async (q) => {
      await q.execute(sql`ALTER TABLE public.users DISABLE TRIGGER USER`);
      await q.execute(sql`ALTER TABLE public.system_manager_removals DISABLE TRIGGER USER`);
      await q.execute(sql`
        INSERT INTO public.users (id, email, display_name, password_hash, system_admin, bootstrap)
        VALUES (${first}::uuid, 'first@example.org', 'Invented First', ${PLACEHOLDER_HASH},
                true, true)`);
      await q.execute(sql`
        INSERT INTO public.organizations (id, name) VALUES (${org}::uuid, 'Invented Archive')`);
      await q.execute(sql`
        INSERT INTO public.invitations
          (organization_id, id, email, token_hash, invited_by, expires_at)
        VALUES (${org}::uuid, ${invitation}::uuid, 'second@example.org',
                sha256(${invitation}::bytea), ${first}::uuid, now() + interval '1 day')`);
      await q.execute(sql`
        UPDATE public.invitations
        SET accepted_at = clock_timestamp(), accepted_by = ${second}::uuid
        WHERE id = ${invitation}::uuid`);
      await q.execute(sql`
        INSERT INTO public.users
          (id, email, display_name, password_hash, system_admin, created_by_invitation)
        VALUES (${second}::uuid, 'second@example.org', 'Invented Second', ${PLACEHOLDER_HASH},
                true, ${invitation}::uuid)`);
      await q.execute(sql`
        INSERT INTO public.organization_members (organization_id, user_id, invitation_id)
        VALUES (${org}::uuid, ${second}::uuid, ${invitation}::uuid)`);
      await q.execute(sql`
        INSERT INTO public.system_manager_removals
          (id, user_id, action, requested_by, requested_at, cancelled_by, cancelled_at)
        VALUES
          (${randomUUID()}::uuid, ${second}::uuid, 'demote', ${first}::uuid,
           now() - interval '9 days', NULL, NULL),
          (${randomUUID()}::uuid, ${second}::uuid, 'disable', ${first}::uuid, now(), NULL, NULL),
          (${randomUUID()}::uuid, ${second}::uuid, 'demote', ${second}::uuid,
           now() - interval '20 days', ${second}::uuid, now() - interval '19 days'),
          (${randomUUID()}::uuid, ${second}::uuid, 'disable', ${first}::uuid,
           now() - interval '20 days', ${first}::uuid, now() - interval '19 days')`);
    });
    const rows = () =>
      db.rows<{ row: Record<string, unknown> }>(
        sql`SELECT to_jsonb(r) AS row FROM public.system_manager_removals r ORDER BY id`,
      );
    const before = await rows();
    expect(before).toHaveLength(4);
    const result = await migrate({ connectionString: url });
    expect(result.applied).toContain("1235_lapsed_removals.sql");
    expect(await rows()).toEqual(before);
    // The person it is about closes the lapsed one, never the open one.
    const close = (action: string) =>
      db.execute(sql`
        UPDATE public.system_manager_removals SET cancelled_by = ${second}::uuid, cancelled_at = now()
        WHERE action = ${action} AND cancelled_at IS NULL`);
    expect(await close("demote")).toBe(1);
    await expect(close("disable")).rejects.toMatchObject({
      constraint: "system_manager_removals_own_cancel",
    });
  });

  it("names every later migration that changes an existing table", () => {
    const changes =
      /^(ALTER TABLE (ONLY )?public\.\w+\s+(ADD|DROP|ALTER|RENAME)\b|UPDATE public\.|DELETE FROM public\.)/im;
    const later = readdirSync(defaultMigrationsDir())
      .filter((name) => MIGRATION_FILE.test(name) && name > SEEDED_AT)
      .filter((name) => changes.test(readFileSync(join(defaultMigrationsDir(), name), "utf8")));
    // A new file here needs rows for what it changes in `seed`, and its name
    // in COVERED (S-065).
    expect(later).toEqual(COVERED);
  });
});
